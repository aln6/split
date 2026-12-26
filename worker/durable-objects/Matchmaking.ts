import { DurableObject } from 'cloudflare:workers';
import { isValidNickname, sanitizeNickname } from '../../src/game/protocol';
import { allocateQuickMatchRoom, isRoomResumable } from '../services/roomRegistry';
import type { Env, QueueSocketAttachment } from '../types/env';
import {
  errorResponse,
  isValidSessionToken,
  jsonResponse,
  readBoundedJsonBody,
} from '../utils/validation';

interface QueueEntry {
  sessionToken: string;
  nickname: string;
  joinedAtMs: number;
  expiresAtMs: number;
}

interface MatchmakingStorage {
  entries: QueueEntry[];
  matchedRooms: Record<string, { roomCode: string; expiresAtMs: number }>;
}

const STORAGE_KEY = 'matchmaking';
const QUEUE_TTL_MS = 60 * 1000;
const MATCH_RECORD_TTL_MS = 2 * 60 * 1000;

export class MatchmakerDO extends DurableObject<Env> {
  private state: MatchmakingStorage = { entries: [], matchedRooms: {} };
  private mutationQueue: Promise<unknown> = Promise.resolve();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    void this.ctx.blockConcurrencyWhile(async () => {
      const loaded = await this.ctx.storage.get<MatchmakingStorage>(STORAGE_KEY);
      if (loaded) {
        this.state = loaded;
      }
    });
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.mutationQueue.then(fn, fn);
    this.mutationQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async persistAndSchedule(nowMs: number): Promise<void> {
    await this.ctx.storage.put(STORAGE_KEY, this.state);
    let earliest: number | null = null;
    for (const e of this.state.entries) {
      if (earliest === null || e.expiresAtMs < earliest) {
        earliest = e.expiresAtMs;
      }
    }
    for (const rec of Object.values(this.state.matchedRooms)) {
      if (earliest === null || rec.expiresAtMs < earliest) {
        earliest = rec.expiresAtMs;
      }
    }
    if (earliest !== null) {
      await this.ctx.storage.setAlarm(Math.max(nowMs + 250, earliest));
    } else {
      await this.ctx.storage.deleteAlarm();
    }
  }

  private pruneExpired(nowMs: number): void {
    this.state.entries = this.state.entries.filter((e) => e.expiresAtMs > nowMs);
    for (const [token, rec] of Object.entries(this.state.matchedRooms)) {
      if (rec.expiresAtMs <= nowMs) {
        delete this.state.matchedRooms[token];
      }
    }
  }

  private notifyMatchedSocket(
    sessionToken: string,
    payload: { roomCode: string; opponentNickname: string },
  ): void {
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() as QueueSocketAttachment | null;
      if (att?.sessionToken === sessionToken) {
        try {
          ws.send(
            JSON.stringify({
              type: 'match_found',
              roomCode: payload.roomCode,
              opponentNickname: payload.opponentNickname,
            }),
          );
        } catch {
          // Ignore broken sockets
        }
      }
    }
  }

  private async tryPairPlayers(nowMs: number): Promise<{
    paired: boolean;
    matchedTokens: Map<string, { roomCode: string; opponentNickname: string }>;
  }> {
    const matchedTokens = new Map<
      string,
      { roomCode: string; opponentNickname: string }
    >();
    if (this.state.entries.length < 2) {
      return { paired: false, matchedTokens };
    }

    const first = this.state.entries[0];
    const secondIdx = this.state.entries.findIndex(
      (e, idx) => idx > 0 && e.sessionToken !== first.sessionToken,
    );
    if (secondIdx === -1) {
      return { paired: false, matchedTokens };
    }
    const second = this.state.entries[secondIdx];

    const allocated = await allocateQuickMatchRoom(this.env, {
      player1: { nickname: first.nickname, sessionToken: first.sessionToken },
      player2: { nickname: second.nickname, sessionToken: second.sessionToken },
    });
    if (!allocated) {
      return { paired: false, matchedTokens };
    }

    // Remove paired entries atomically
    this.state.entries = this.state.entries.filter(
      (e) =>
        e.sessionToken !== first.sessionToken &&
        e.sessionToken !== second.sessionToken,
    );
    const expiresAtMs = nowMs + MATCH_RECORD_TTL_MS;
    this.state.matchedRooms[first.sessionToken] = {
      roomCode: allocated.roomCode,
      expiresAtMs,
    };
    this.state.matchedRooms[second.sessionToken] = {
      roomCode: allocated.roomCode,
      expiresAtMs,
    };

    const p1Info = {
      roomCode: allocated.roomCode,
      opponentNickname: second.nickname,
    };
    const p2Info = {
      roomCode: allocated.roomCode,
      opponentNickname: first.nickname,
    };
    matchedTokens.set(first.sessionToken, p1Info);
    matchedTokens.set(second.sessionToken, p2Info);
    this.notifyMatchedSocket(first.sessionToken, p1Info);
    this.notifyMatchedSocket(second.sessionToken, p2Info);

    return { paired: true, matchedTokens };
  }

  private async enqueuePlayer(
    sessionToken: string,
    nickname: string,
    nowMs: number,
  ): Promise<
    | { status: 'queued'; queuePosition: number }
    | { status: 'matched'; roomCode: string; opponentNickname: string }
    | { status: 'already_matched'; roomCode: string }
  > {
    this.pruneExpired(nowMs);

    const existingMatch = this.state.matchedRooms[sessionToken];
    if (existingMatch) {
      if (await isRoomResumable(this.env, existingMatch.roomCode)) {
        return { status: 'already_matched', roomCode: existingMatch.roomCode };
      }
      // That match already finished or was abandoned: queue for a new opponent
      delete this.state.matchedRooms[sessionToken];
    }

    const existingIdx = this.state.entries.findIndex(
      (e) => e.sessionToken === sessionToken,
    );
    const entry: QueueEntry = {
      sessionToken,
      nickname,
      joinedAtMs: existingIdx >= 0 ? this.state.entries[existingIdx].joinedAtMs : nowMs,
      expiresAtMs: nowMs + QUEUE_TTL_MS,
    };
    if (existingIdx >= 0) {
      this.state.entries[existingIdx] = entry;
    } else {
      this.state.entries.push(entry);
    }

    const pairing = await this.tryPairPlayers(nowMs);
    await this.persistAndSchedule(nowMs);

    const matchForSelf = pairing.matchedTokens.get(sessionToken);
    if (matchForSelf) {
      return {
        status: 'matched',
        roomCode: matchForSelf.roomCode,
        opponentNickname: matchForSelf.opponentNickname,
      };
    }

    const pos =
      this.state.entries.findIndex((e) => e.sessionToken === sessionToken) + 1;
    return { status: 'queued', queuePosition: Math.max(1, pos) };
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      const attachment: QueueSocketAttachment = {
        sessionToken: null,
        nickname: null,
        msgWindowStartMs: Date.now(),
        msgCount: 0,
      };
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment(attachment);
      return new Response(null, { status: 101, webSocket: client });
    }

    if (url.pathname === '/enqueue' && request.method === 'POST') {
      const body = await readBoundedJsonBody<{
        sessionToken: string;
        nickname: string;
      }>(request);
      if (!body.ok) return errorResponse(body.status, body.code, body.message);
      if (!isValidSessionToken(body.data.sessionToken)) {
        return errorResponse(400, 'invalid_session', 'Invalid session credentials.');
      }
      if (typeof body.data.nickname !== 'string' || !isValidNickname(body.data.nickname)) {
        return errorResponse(400, 'invalid_nickname', 'Nickname must be 2-16 characters.');
      }

      return this.enqueue(async () => {
        const res = await this.enqueuePlayer(
          body.data.sessionToken,
          sanitizeNickname(body.data.nickname),
          Date.now(),
        );
        return jsonResponse({ ok: true, ...res });
      });
    }

    if (url.pathname === '/cancel' && request.method === 'POST') {
      const body = await readBoundedJsonBody<{ sessionToken: string }>(request);
      if (!body.ok) return errorResponse(body.status, body.code, body.message);
      if (!isValidSessionToken(body.data.sessionToken)) {
        return errorResponse(400, 'invalid_session', 'Invalid session credentials.');
      }

      return this.enqueue(async () => {
        const nowMs = Date.now();
        this.pruneExpired(nowMs);
        const before = this.state.entries.length;
        this.state.entries = this.state.entries.filter(
          (e) => e.sessionToken !== body.data.sessionToken,
        );
        delete this.state.matchedRooms[body.data.sessionToken];
        await this.persistAndSchedule(nowMs);
        return jsonResponse({ ok: true, removed: this.state.entries.length < before });
      });
    }

    if (url.pathname === '/status' && request.method === 'GET') {
      return this.enqueue(async () => {
        const nowMs = Date.now();
        this.pruneExpired(nowMs);
        await this.persistAndSchedule(nowMs);
        return jsonResponse({ ok: true, queueSize: this.state.entries.length });
      });
    }

    return errorResponse(404, 'not_found', 'Matchmaking endpoint not found.');
  }

  async webSocketMessage(
    ws: WebSocket,
    raw: string | ArrayBuffer,
  ): Promise<void> {
    await this.enqueue(async () => {
      const nowMs = Date.now();
      const att = (ws.deserializeAttachment() as QueueSocketAttachment | null) ?? {
        sessionToken: null,
        nickname: null,
        msgWindowStartMs: nowMs,
        msgCount: 0,
      };
      if (nowMs - att.msgWindowStartMs > 5000) {
        att.msgWindowStartMs = nowMs;
        att.msgCount = 1;
      } else {
        att.msgCount += 1;
      }
      ws.serializeAttachment(att);
      if (att.msgCount > 20) {
        ws.send(JSON.stringify({ type: 'error', code: 'rate_limited', message: 'Slow down.' }));
        return;
      }

      let parsed: Record<string, unknown>;
      try {
        const txt = typeof raw === 'string' ? raw : new TextDecoder().decode(raw);
        if (txt.length > 1024) throw new Error('too_large');
        parsed = JSON.parse(txt) as Record<string, unknown>;
      } catch {
        ws.send(JSON.stringify({ type: 'error', code: 'invalid_message', message: 'Invalid JSON.' }));
        return;
      }

      if (parsed.type === 'ping') {
        if (att.sessionToken) {
          const entry = this.state.entries.find((e) => e.sessionToken === att.sessionToken);
          if (entry) {
            entry.expiresAtMs = nowMs + QUEUE_TTL_MS;
            await this.persistAndSchedule(nowMs);
          }
        }
        ws.send(JSON.stringify({ type: 'pong', serverNowMs: nowMs }));
        return;
      }

      if (parsed.type === 'join_queue') {
        if (
          !isValidSessionToken(parsed.sessionToken) ||
          typeof parsed.nickname !== 'string' ||
          !isValidNickname(parsed.nickname)
        ) {
          ws.send(
            JSON.stringify({
              type: 'error',
              code: 'invalid_credentials',
              message: 'Valid nickname and session token required.',
            }),
          );
          return;
        }
        const token = parsed.sessionToken;
        const nick = sanitizeNickname(parsed.nickname);
        att.sessionToken = token;
        att.nickname = nick;
        ws.serializeAttachment(att);

        const result = await this.enqueuePlayer(token, nick, nowMs);
        if (result.status === 'queued') {
          ws.send(JSON.stringify({ type: 'queued', queuePosition: result.queuePosition }));
        } else if (result.status === 'already_matched') {
          ws.send(
            JSON.stringify({
              type: 'match_found',
              roomCode: result.roomCode,
              opponentNickname: null,
            }),
          );
        }
        return;
      }

      if (parsed.type === 'leave_queue' && att.sessionToken) {
        this.state.entries = this.state.entries.filter(
          (e) => e.sessionToken !== att.sessionToken,
        );
        await this.persistAndSchedule(nowMs);
        ws.send(JSON.stringify({ type: 'queue_left' }));
      }
    });
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    await this.enqueue(async () => {
      const att = ws.deserializeAttachment() as QueueSocketAttachment | null;
      if (!att?.sessionToken) return;
      const token = att.sessionToken;
      ws.serializeAttachment({ ...att, sessionToken: null });

      // A reconnect or second tab may still be waiting on this entry
      const stillWaiting = this.ctx.getWebSockets().some((other) => {
        if (other === ws) return false;
        const otherAtt = other.deserializeAttachment() as QueueSocketAttachment | null;
        return otherAtt?.sessionToken === token;
      });
      if (stillWaiting) return;

      const nowMs = Date.now();
      this.state.entries = this.state.entries.filter(
        (e) => e.sessionToken !== token,
      );
      this.pruneExpired(nowMs);
      await this.persistAndSchedule(nowMs);
    });
    try {
      ws.close(1000);
    } catch {
      // Already closed
    }
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws);
  }

  async alarm(): Promise<void> {
    await this.enqueue(async () => {
      const nowMs = Date.now();
      this.pruneExpired(nowMs);
      await this.persistAndSchedule(nowMs);
    });
  }
}
