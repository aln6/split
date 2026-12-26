import { DurableObject } from 'cloudflare:workers';
import {
  advanceMatchRound,
  applyMatchForfeit,
  applyTurnTimeout,
  createInitialMatchState,
  validateAndApplyAuthoritativeMove,
} from '../../src/game/matchEngine';
import {
  DEFAULT_PRIVATE_ROOM_CONFIG,
  QUICK_MATCH_CONFIG,
  RoomConfig,
  RoomSnapshotPayload,
  ServerWsMessage,
} from '../../src/game/protocol';
import { getOpponent, PlayerId } from '../../src/game/rules';
import type {
  Env,
  RoomSocketAttachment,
  RoomStorageState,
  StoredPlayerSeat,
} from '../types/env';
import {
  popDueDeadlines,
  removeDeadlinesByKind,
  syncStorageAlarm,
  upsertDeadline,
} from '../utils/deadlines';
import {
  constantTimeEqual,
  errorResponse,
  generateRoomId,
  isValidSessionToken,
  jsonResponse,
  parseClientWsMessage,
  readBoundedJsonBody,
  validatePartialRoomConfig,
} from '../utils/validation';

const STORAGE_KEY = 'room';
const ROOM_IDLE_TTL_MS = 15 * 60 * 1000;
const DISCONNECT_GRACE_MS = 30 * 1000;
const ABANDONED_TTL_MS = 60 * 1000;
const QUICK_MATCH_JOIN_MS = 15 * 1000;
/** Classroom, desk and hands: only before round 1 (client: matchIntro.fullTotalSec) */
const MATCH_INTRO_MS = 4300;
const INTRO_DURATION_MS = 2250;
const FINAL_ROUND_INTRO_MS = 2550;
const ATTACK_CINEMATIC_MS = 1050;
const SPLIT_CINEMATIC_MS = 2450;
const FINAL_ATTACK_CINEMATIC_MS = 5100;
const SPLIT_DRAW_CINEMATIC_MS = 3800;
const WS_MAX_MSGS_PER_WINDOW = 30;
const WS_RATE_WINDOW_MS = 5000;

function randomStarter(): PlayerId {
  const byte = new Uint8Array(1);
  crypto.getRandomValues(byte);
  return (byte[0] & 1) === 0 ? 'player1' : 'player2';
}

function getMoveCinematicMs(
  moveType: 'attack' | 'split',
  roundEnded: boolean,
): number {
  if (moveType === 'attack') {
    return roundEnded ? FINAL_ATTACK_CINEMATIC_MS : ATTACK_CINEMATIC_MS;
  }
  return roundEnded ? SPLIT_DRAW_CINEMATIC_MS : SPLIT_CINEMATIC_MS;
}

export class MatchRoomDO extends DurableObject<Env> {
  private roomState: RoomStorageState | null = null;
  private mutationQueue: Promise<unknown> = Promise.resolve();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    void this.ctx.blockConcurrencyWhile(async () => {
      this.roomState =
        (await this.ctx.storage.get<RoomStorageState>(STORAGE_KEY)) ?? null;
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

  private async ensureLoaded(): Promise<RoomStorageState | null> {
    if (!this.roomState) {
      this.roomState =
        (await this.ctx.storage.get<RoomStorageState>(STORAGE_KEY)) ?? null;
    }
    return this.roomState;
  }

  private async persistAndSyncAlarm(state: RoomStorageState): Promise<void> {
    this.roomState = state;
    await this.ctx.storage.put(STORAGE_KEY, state);
    await syncStorageAlarm(this.ctx.storage, state.deadlines);
  }

  private getRoleSockets(): Map<PlayerId, WebSocket> {
    const map = new Map<PlayerId, WebSocket>();
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() as RoomSocketAttachment | null;
      if (att?.role) {
        map.set(att.role, ws);
      }
    }
    return map;
  }

  private syncSeatConnectionFlags(state: RoomStorageState): void {
    const live = this.getRoleSockets();
    if (state.players.player1) {
      state.players.player1.connected = live.has('player1');
    }
    if (state.players.player2) {
      state.players.player2.connected = live.has('player2');
    }
  }

  private sendWs(ws: WebSocket, msg: ServerWsMessage): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // Ignore already closing sockets
    }
  }

  private broadcastMessage(msg: ServerWsMessage): void {
    const serialized = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() as RoomSocketAttachment | null;
      if (!att?.role) continue;
      try {
        ws.send(serialized);
      } catch {
        // Ignore broken sockets; close handler reconciles presence
      }
    }
  }

  private buildSnapshotFor(
    state: RoomStorageState,
    youRole: PlayerId,
    nowMs = Date.now(),
  ): RoomSnapshotPayload {
    const toPresence = (seat: StoredPlayerSeat | null) =>
      seat
        ? {
            role: seat.role,
            nickname: seat.nickname,
            connected: seat.connected,
            rematchAccepted: seat.rematchAccepted,
            disconnectedAtMs: seat.disconnectedAtMs,
          }
        : null;

    return {
      roomCode: state.roomCode,
      isPrivate: state.isPrivate,
      phase: state.phase,
      config: state.config,
      youRole,
      players: {
        player1: toPresence(state.players.player1),
        player2: toPresence(state.players.player2),
      },
      matchId: state.match?.matchId ?? null,
      roundId: state.match?.roundId ?? null,
      roundNumber: state.match?.roundNumber ?? 0,
      roundStarter: state.match?.roundStarter ?? 'player1',
      scores: state.match?.scores ?? { player1: 0, player2: 0 },
      matchWinner: state.match?.matchWinner ?? null,
      finishReason: state.match?.finishReason ?? null,
      game: state.match?.game ?? null,
      stateRevision: state.match?.stateRevision ?? 0,
      serverNowMs: nowMs,
      turnDeadlineMs: state.turnDeadlineMs,
      phaseDeadlineMs: state.phaseDeadlineMs,
      reconnectDeadlineMs: state.reconnectDeadlineMs,
    };
  }

  private broadcastSnapshots(state: RoomStorageState, nowMs = Date.now()): void {
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() as RoomSocketAttachment | null;
      if (!att?.role) continue;
      this.sendWs(ws, {
        type: 'room_snapshot',
        snapshot: this.buildSnapshotFor(state, att.role, nowMs),
      });
    }
  }

  private startNewMatchLocked(state: RoomStorageState, nowMs: number): void {
    const matchId = generateRoomId();
    const starter = randomStarter();
    state.match = createInitialMatchState(matchId, starter);
    state.phase = 'intro';
    state.pausedFromPhase = null;
    state.pausedTurnRemainingMs = null;
    state.pausedPhaseRemainingMs = null;
    state.turnDeadlineMs = null;
    state.reconnectDeadlineMs = null;
    state.phaseDeadlineMs = nowMs + MATCH_INTRO_MS;
    state.lastActivityAtMs = nowMs;

    if (state.players.player1) state.players.player1.rematchAccepted = false;
    if (state.players.player2) state.players.player2.rematchAccepted = false;

    state.deadlines = removeDeadlinesByKind(state.deadlines, [
      'turn_timeout',
      'phase_advance',
      'disconnect_forfeit',
      'join_timeout',
    ]);
    state.deadlines = upsertDeadline(state.deadlines, {
      kind: 'phase_advance',
      atMs: state.phaseDeadlineMs,
      matchId: state.match.matchId,
      roundId: state.match.roundId,
      revision: state.match.stateRevision,
    });
    state.deadlines = upsertDeadline(state.deadlines, {
      kind: 'room_expire',
      atMs: nowMs + ROOM_IDLE_TTL_MS,
      matchId: null,
      roundId: null,
      revision: null,
    });
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/init-room' && request.method === 'POST') {
      const body = await readBoundedJsonBody<{
        roomCode: string;
        isPrivate: boolean;
        hostNickname: string;
        hostSessionToken: string;
        config?: Partial<RoomConfig>;
        ttlMs?: number;
      }>(request);
      if (!body.ok) return errorResponse(body.status, body.code, body.message);

      return this.enqueue(async () => {
        const existing = await this.ensureLoaded();
        if (existing && existing.phase !== 'closed') {
          return errorResponse(409, 'room_exists', 'Room code already allocated.');
        }
        const nowMs = Date.now();
        const cfg: RoomConfig = {
          ...DEFAULT_PRIVATE_ROOM_CONFIG,
          ...(validatePartialRoomConfig(body.data.config) ?? {}),
        };
        const ttlMs =
          typeof body.data.ttlMs === 'number' && body.data.ttlMs >= 1000
            ? Math.min(ROOM_IDLE_TTL_MS, body.data.ttlMs)
            : ROOM_IDLE_TTL_MS;

        const state: RoomStorageState = {
          roomId: generateRoomId(),
          roomCode: body.data.roomCode,
          isPrivate: body.data.isPrivate,
          createdAtMs: nowMs,
          lastActivityAtMs: nowMs,
          phase: 'waiting',
          pausedFromPhase: null,
          pausedTurnRemainingMs: null,
          pausedPhaseRemainingMs: null,
          config: cfg,
          players: {
            player1: {
              role: 'player1',
              nickname: body.data.hostNickname,
              sessionToken: body.data.hostSessionToken,
              connected: false,
              rematchAccepted: false,
              disconnectedAtMs: null,
            },
            player2: null,
          },
          match: null,
          turnDeadlineMs: null,
          phaseDeadlineMs: null,
          reconnectDeadlineMs: null,
          deadlines: [
            {
              id: `room_expire:${nowMs + ttlMs}:0`,
              kind: 'room_expire',
              atMs: nowMs + ttlMs,
              matchId: null,
              roundId: null,
              revision: null,
            },
          ],
        };
        await this.persistAndSyncAlarm(state);
        return jsonResponse({ ok: true, roomId: state.roomId, roomCode: state.roomCode }, 201);
      });
    }

    if (url.pathname === '/init-quickmatch' && request.method === 'POST') {
      const body = await readBoundedJsonBody<{
        roomCode: string;
        player1: { nickname: string; sessionToken: string };
        player2: { nickname: string; sessionToken: string };
      }>(request);
      if (!body.ok) return errorResponse(body.status, body.code, body.message);

      return this.enqueue(async () => {
        const existing = await this.ensureLoaded();
        if (existing && existing.phase !== 'closed') {
          return errorResponse(409, 'room_exists', 'Room code already allocated.');
        }
        const nowMs = Date.now();
        const state: RoomStorageState = {
          roomId: generateRoomId(),
          roomCode: body.data.roomCode,
          isPrivate: false,
          createdAtMs: nowMs,
          lastActivityAtMs: nowMs,
          phase: 'ready',
          pausedFromPhase: null,
          pausedTurnRemainingMs: null,
          pausedPhaseRemainingMs: null,
          config: { ...QUICK_MATCH_CONFIG },
          players: {
            player1: {
              role: 'player1',
              nickname: body.data.player1.nickname,
              sessionToken: body.data.player1.sessionToken,
              connected: false,
              rematchAccepted: false,
              disconnectedAtMs: null,
            },
            player2: {
              role: 'player2',
              nickname: body.data.player2.nickname,
              sessionToken: body.data.player2.sessionToken,
              connected: false,
              rematchAccepted: false,
              disconnectedAtMs: null,
            },
          },
          match: null,
          turnDeadlineMs: null,
          phaseDeadlineMs: null,
          reconnectDeadlineMs: null,
          deadlines: [
            {
              id: `room_expire:${nowMs + ROOM_IDLE_TTL_MS}:0`,
              kind: 'room_expire',
              atMs: nowMs + ROOM_IDLE_TTL_MS,
              matchId: null,
              roundId: null,
              revision: null,
            },
            {
              id: `join_timeout:${nowMs + QUICK_MATCH_JOIN_MS}:0`,
              kind: 'join_timeout',
              atMs: nowMs + QUICK_MATCH_JOIN_MS,
              matchId: null,
              roundId: null,
              revision: null,
            },
          ],
        };
        await this.persistAndSyncAlarm(state);
        return jsonResponse({ ok: true, roomId: state.roomId, roomCode: state.roomCode }, 201);
      });
    }

    if (url.pathname === '/probe' && request.method === 'GET') {
      return this.enqueue(async () => {
        const state = await this.ensureLoaded();
        if (!state || state.phase === 'closed') {
          return errorResponse(404, 'room_not_found', 'Room not found or has expired.');
        }
        const seatCount =
          (state.players.player1 ? 1 : 0) + (state.players.player2 ? 1 : 0);
        return jsonResponse({
          ok: true,
          roomCode: state.roomCode,
          isPrivate: state.isPrivate,
          phase: state.phase,
          seatCount,
          isFull: seatCount >= 2,
          config: state.config,
          hostNickname: state.players.player1?.nickname ?? null,
        });
      });
    }

    if (request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      return this.enqueue(async () => {
        const state = await this.ensureLoaded();
        if (!state || state.phase === 'closed') {
          return errorResponse(404, 'room_not_found', 'Room not found or has expired.');
        }

        const pair = new WebSocketPair();
        const [client, server] = Object.values(pair);
        const attachment: RoomSocketAttachment = {
          role: null,
          sessionToken: null,
          msgWindowStartMs: Date.now(),
          msgCount: 0,
        };
        this.ctx.acceptWebSocket(server);
        server.serializeAttachment(attachment);
        return new Response(null, { status: 101, webSocket: client });
      });
    }

    return errorResponse(404, 'not_found', 'Endpoint not found.');
  }

  async webSocketMessage(
    ws: WebSocket,
    raw: string | ArrayBuffer,
  ): Promise<void> {
    await this.enqueue(async () => {
      const nowMs = Date.now();
      const att = (ws.deserializeAttachment() as RoomSocketAttachment | null) ?? {
        role: null,
        sessionToken: null,
        msgWindowStartMs: nowMs,
        msgCount: 0,
      };

      // Per-socket sliding message rate limit
      if (nowMs - att.msgWindowStartMs > WS_RATE_WINDOW_MS) {
        att.msgWindowStartMs = nowMs;
        att.msgCount = 1;
      } else {
        att.msgCount += 1;
      }
      ws.serializeAttachment(att);
      if (att.msgCount > WS_MAX_MSGS_PER_WINDOW) {
        this.sendWs(ws, {
          type: 'error',
          code: 'rate_limited',
          message: 'Too many messages sent.',
        });
        return;
      }

      const parsed = parseClientWsMessage(raw);
      if (!parsed.ok) {
        this.sendWs(ws, { type: 'error', code: parsed.code, message: parsed.message });
        return;
      }

      const state = await this.ensureLoaded();
      if (!state || state.phase === 'closed') {
        this.sendWs(ws, {
          type: 'error',
          code: 'room_closed',
          message: 'Room is no longer active.',
        });
        try {
          ws.close(4004, 'Room closed');
        } catch {
          // Ignore close error
        }
        return;
      }

      const msg = parsed.message;
      if (msg.type === 'ping') {
        this.sendWs(ws, { type: 'pong', clientSentMs: msg.clientSentMs, serverNowMs: nowMs });
        return;
      }

      if (msg.type === 'join_room') {
        await this.handleJoinRoom(ws, att, state, msg.nickname, msg.sessionToken, nowMs);
        return;
      }

      // All subsequent messages require authenticated seat attachment
      if (!att.role || !att.sessionToken) {
        this.sendWs(ws, {
          type: 'error',
          code: 'unauthorized',
          message: 'Authenticate with join_room first.',
        });
        return;
      }

      const seat = state.players[att.role];
      if (!seat || !constantTimeEqual(seat.sessionToken, att.sessionToken)) {
        this.sendWs(ws, {
          type: 'error',
          code: 'invalid_session',
          message: 'Session credentials are not valid for this room.',
        });
        return;
      }

      state.lastActivityAtMs = nowMs;

      switch (msg.type) {
        case 'update_room_config': {
          if (att.role !== 'player1') {
            this.sendWs(ws, {
              type: 'error',
              code: 'forbidden',
              message: 'Only the host can update room settings.',
            });
            return;
          }
          if (!state.isPrivate || (state.phase !== 'waiting' && state.phase !== 'ready')) {
            this.sendWs(ws, {
              type: 'error',
              code: 'invalid_phase',
              message: 'Room settings can only change before the match starts.',
            });
            return;
          }
          state.config = { ...state.config, ...msg.config };
          await this.persistAndSyncAlarm(state);
          this.broadcastSnapshots(state, nowMs);
          return;
        }

        case 'start_match': {
          if (att.role !== 'player1') {
            this.sendWs(ws, {
              type: 'error',
              code: 'forbidden',
              message: 'Only the host can start the match.',
            });
            return;
          }
          this.syncSeatConnectionFlags(state);
          if (
            state.phase !== 'ready' ||
            !state.players.player1?.connected ||
            !state.players.player2?.connected
          ) {
            this.sendWs(ws, {
              type: 'error',
              code: 'players_not_ready',
              message: 'Both players must be connected to start.',
            });
            return;
          }
          this.startNewMatchLocked(state, nowMs);
          await this.persistAndSyncAlarm(state);
          const match = state.match!;
          this.broadcastMessage({
            type: 'round_started',
            matchId: match.matchId,
            roundId: match.roundId,
            roundNumber: match.roundNumber,
            roundStarter: match.roundStarter,
            scores: match.scores,
            game: match.game,
            stateRevision: match.stateRevision,
            serverNowMs: nowMs,
            phaseDeadlineMs: state.phaseDeadlineMs!,
            turnDeadlineMs: null,
          });
          return;
        }

        case 'submit_move': {
          const match = state.match;
          if (!match) {
            this.sendWs(ws, {
              type: 'move_rejected',
              actionId: msg.actionId,
              reason: 'no_active_match',
              stateRevision: 0,
            });
            return;
          }
          if (state.phase !== 'playing') {
            this.sendWs(ws, {
              type: 'move_rejected',
              actionId: msg.actionId,
              reason: 'invalid_phase',
              stateRevision: match.stateRevision,
            });
            return;
          }
          if (msg.matchId !== match.matchId || msg.roundId !== match.roundId) {
            this.sendWs(ws, {
              type: 'move_rejected',
              actionId: msg.actionId,
              reason: 'stale_round_or_match',
              stateRevision: match.stateRevision,
            });
            return;
          }
          // Authoritative: enforce move.player matches the authenticated socket's role
          if (msg.move.player !== att.role) {
            this.sendWs(ws, {
              type: 'move_rejected',
              actionId: msg.actionId,
              reason: 'player_impersonation',
              stateRevision: match.stateRevision,
            });
            return;
          }

          const res = validateAndApplyAuthoritativeMove(
            match,
            msg.move,
            { splitGrantsExtraTurn: state.config.splitGrantsExtraTurn },
            { actionId: msg.actionId, expectedRevision: msg.expectedRevision },
          );
          if (!res.ok) {
            this.sendWs(ws, {
              type: 'move_rejected',
              actionId: msg.actionId,
              reason: res.error,
              stateRevision: match.stateRevision,
            });
            return;
          }

          state.match = res.state;
          const roundEnded = res.state.game.status !== 'playing';
          const isFinalAttack = msg.move.type === 'attack' && roundEnded;
          const cinematicMs = getMoveCinematicMs(msg.move.type, roundEnded);

          state.phase = 'cinematic';
          state.turnDeadlineMs = null;
          state.phaseDeadlineMs = nowMs + cinematicMs;
          state.deadlines = removeDeadlinesByKind(state.deadlines, ['turn_timeout', 'phase_advance']);
          state.deadlines = upsertDeadline(state.deadlines, {
            kind: 'phase_advance',
            atMs: state.phaseDeadlineMs,
            matchId: res.state.matchId,
            roundId: res.state.roundId,
            revision: res.state.stateRevision,
          });
          state.deadlines = upsertDeadline(state.deadlines, {
            kind: 'room_expire',
            atMs: nowMs + ROOM_IDLE_TTL_MS,
            matchId: null,
            roundId: null,
            revision: null,
          });

          await this.persistAndSyncAlarm(state);
          this.broadcastMessage({
            type: 'move_accepted',
            actionId: msg.actionId,
            move: msg.move,
            isFinalAttack,
            stateRevision: res.state.stateRevision,
            roundNumber: res.state.roundNumber,
            scores: res.state.scores,
            game: res.state.game,
            matchWinner: res.state.matchWinner,
            serverNowMs: nowMs,
            turnDeadlineMs: null,
            phase: state.phase,
            phaseDeadlineMs: state.phaseDeadlineMs,
          });
          return;
        }

        case 'request_rematch': {
          if (state.phase !== 'match_end') {
            this.sendWs(ws, {
              type: 'error',
              code: 'invalid_phase',
              message: 'Rematch is only available after the match ends.',
            });
            return;
          }
          seat.rematchAccepted = msg.accepted;
          const p1Accepted = Boolean(state.players.player1?.rematchAccepted);
          const p2Accepted = Boolean(state.players.player2?.rematchAccepted);
          this.syncSeatConnectionFlags(state);

          if (
            p1Accepted &&
            p2Accepted &&
            state.players.player1?.connected &&
            state.players.player2?.connected
          ) {
            this.startNewMatchLocked(state, nowMs);
            await this.persistAndSyncAlarm(state);
            const match = state.match!;
            this.broadcastMessage({
              type: 'round_started',
              matchId: match.matchId,
              roundId: match.roundId,
              roundNumber: match.roundNumber,
              roundStarter: match.roundStarter,
              scores: match.scores,
              game: match.game,
              stateRevision: match.stateRevision,
              serverNowMs: nowMs,
              phaseDeadlineMs: state.phaseDeadlineMs!,
              turnDeadlineMs: null,
            });
            return;
          }

          await this.persistAndSyncAlarm(state);
          this.broadcastMessage({
            type: 'rematch_state',
            player1Accepted: p1Accepted,
            player2Accepted: p2Accepted,
          });
          return;
        }

        case 'leave_match': {
          await this.handleVoluntaryLeave(ws, state, att.role, nowMs);
          return;
        }
      }
    });
  }

  private async handleJoinRoom(
    ws: WebSocket,
    att: RoomSocketAttachment,
    state: RoomStorageState,
    nickname: string,
    sessionToken: string,
    nowMs: number,
  ): Promise<void> {
    if (!isValidSessionToken(sessionToken)) {
      this.sendWs(ws, { type: 'error', code: 'invalid_session', message: 'Invalid session.' });
      return;
    }

    let assignedRole: PlayerId | null = null;
    if (
      state.players.player1 &&
      constantTimeEqual(state.players.player1.sessionToken, sessionToken)
    ) {
      assignedRole = 'player1';
      state.players.player1.nickname = nickname;
    } else if (
      state.players.player2 &&
      constantTimeEqual(state.players.player2.sessionToken, sessionToken)
    ) {
      assignedRole = 'player2';
      state.players.player2.nickname = nickname;
    } else {
      // New seat candidate
      if (state.players.player1 && state.players.player2) {
        this.sendWs(ws, {
          type: 'error',
          code: 'room_full',
          message: 'This room already has two players.',
        });
        try {
          ws.close(4003, 'Room full');
        } catch {
          // Ignore close error
        }
        return;
      }
      if (state.phase !== 'waiting') {
        this.sendWs(ws, {
          type: 'error',
          code: 'match_in_progress',
          message: 'This match is already underway or finished.',
        });
        try {
          ws.close(4004, 'Match in progress');
        } catch {
          // Ignore close error
        }
        return;
      }
      assignedRole = 'player2';
      state.players.player2 = {
        role: 'player2',
        nickname,
        sessionToken,
        connected: true,
        rematchAccepted: false,
        disconnectedAtMs: null,
      };
      state.phase = 'ready';
    }

    // Supersede any older WebSocket attached to this same player role (multi-tab guard)
    for (const existingWs of this.ctx.getWebSockets()) {
      if (existingWs === ws) continue;
      const otherAtt = existingWs.deserializeAttachment() as RoomSocketAttachment | null;
      if (otherAtt?.role === assignedRole) {
        otherAtt.role = null;
        otherAtt.sessionToken = null;
        existingWs.serializeAttachment(otherAtt);
        try {
          existingWs.close(4001, 'Superseded by newer session');
        } catch {
          // Ignore close error
        }
      }
    }

    att.role = assignedRole;
    att.sessionToken = sessionToken;
    ws.serializeAttachment(att);

    const seat = state.players[assignedRole]!;
    seat.connected = true;
    seat.disconnectedAtMs = null;
    state.lastActivityAtMs = nowMs;

    // Recover from paused_disconnect if both players are now connected
    this.syncSeatConnectionFlags(state);
    if (
      (state.phase === 'intro' || state.phase === 'playing' || state.phase === 'cinematic') &&
      !state.players[getOpponent(assignedRole)]?.connected
    ) {
      // A server restart drops sockets without a close event, so the match was never paused
      this.freezeMatch(state, nowMs);
    }
    if (
      state.phase === 'paused_disconnect' &&
      state.players.player1?.connected &&
      state.players.player2?.connected
    ) {
      const resumePhase = state.pausedFromPhase ?? 'playing';
      state.phase = resumePhase;
      state.pausedFromPhase = null;
      state.reconnectDeadlineMs = null;
      state.deadlines = removeDeadlinesByKind(state.deadlines, ['disconnect_forfeit']);

      if (resumePhase === 'playing' && state.match) {
        if (state.pausedTurnRemainingMs && state.pausedTurnRemainingMs > 0) {
          state.turnDeadlineMs = nowMs + state.pausedTurnRemainingMs;
          state.deadlines = upsertDeadline(state.deadlines, {
            kind: 'turn_timeout',
            atMs: state.turnDeadlineMs,
            matchId: state.match.matchId,
            roundId: state.match.roundId,
            revision: state.match.stateRevision,
          });
        } else {
          state.turnDeadlineMs = state.config.turnTimerSec
            ? nowMs + state.config.turnTimerSec * 1000
            : null;
          if (state.turnDeadlineMs) {
            state.deadlines = upsertDeadline(state.deadlines, {
              kind: 'turn_timeout',
              atMs: state.turnDeadlineMs,
              matchId: state.match.matchId,
              roundId: state.match.roundId,
              revision: state.match.stateRevision,
            });
          }
        }
      } else if (
        (resumePhase === 'intro' || resumePhase === 'cinematic') &&
        state.match
      ) {
        const rem = Math.max(400, state.pausedPhaseRemainingMs ?? 800);
        state.phaseDeadlineMs = nowMs + rem;
        state.deadlines = upsertDeadline(state.deadlines, {
          kind: 'phase_advance',
          atMs: state.phaseDeadlineMs,
          matchId: state.match.matchId,
          roundId: state.match.roundId,
          revision: state.match.stateRevision,
        });
      }
      state.pausedTurnRemainingMs = null;
      state.pausedPhaseRemainingMs = null;
    } else if (state.phase === 'paused_disconnect') {
      // First player back after both dropped: give the other a fresh grace window
      state.reconnectDeadlineMs = nowMs + DISCONNECT_GRACE_MS;
      state.deadlines = upsertDeadline(state.deadlines, {
        kind: 'disconnect_forfeit',
        atMs: state.reconnectDeadlineMs,
        matchId: state.match?.matchId ?? null,
        roundId: state.match?.roundId ?? null,
        revision: state.match?.stateRevision ?? null,
      });
    }

    // For Quick Match rooms: auto-start once both players have joined
    if (
      !state.isPrivate &&
      state.phase === 'ready' &&
      !state.match &&
      state.players.player1?.connected &&
      state.players.player2?.connected
    ) {
      this.startNewMatchLocked(state, nowMs);
    }

    state.deadlines = upsertDeadline(state.deadlines, {
      kind: 'room_expire',
      atMs: nowMs + ROOM_IDLE_TTL_MS,
      matchId: null,
      roundId: null,
      revision: null,
    });

    await this.persistAndSyncAlarm(state);
    this.broadcastSnapshots(state, nowMs);
  }

  private async handleVoluntaryLeave(
    ws: WebSocket,
    state: RoomStorageState,
    role: PlayerId,
    nowMs: number,
  ): Promise<void> {
    const isActiveMatch =
      state.match !== null &&
      state.match.matchWinner === null &&
      (state.phase === 'intro' ||
        state.phase === 'playing' ||
        state.phase === 'cinematic' ||
        state.phase === 'paused_disconnect');

    if (isActiveMatch && state.match) {
      const finalized = applyMatchForfeit(state.match, role, 'forfeit');
      state.match = finalized;
      state.phase = 'match_end';
      state.turnDeadlineMs = null;
      state.phaseDeadlineMs = null;
      state.reconnectDeadlineMs = null;
      state.deadlines = removeDeadlinesByKind(state.deadlines, [
        'turn_timeout',
        'phase_advance',
        'disconnect_forfeit',
      ]);
      if (state.players[role]) {
        state.players[role]!.connected = false;
      }
      await this.persistAndSyncAlarm(state);
      this.broadcastMessage({
        type: 'player_left',
        role,
        reason: 'forfeit',
      });
      this.broadcastMessage({
        type: 'match_ended',
        winner: finalized.matchWinner!,
        reason: 'forfeit',
        scores: finalized.scores,
        stateRevision: finalized.stateRevision,
        serverNowMs: nowMs,
      });
    } else {
      if (state.isPrivate && role === 'player2' && state.phase === 'ready') {
        state.players.player2 = null;
        state.phase = 'waiting';
      } else {
        state.phase = 'closed';
        state.deadlines = [];
      }
      await this.persistAndSyncAlarm(state);
      this.broadcastMessage({
        type: 'player_left',
        role,
        reason: 'left_room',
      });
      this.broadcastSnapshots(state, nowMs);
    }

    const att = ws.deserializeAttachment() as RoomSocketAttachment | null;
    if (att) {
      att.role = null;
      att.sessionToken = null;
      ws.serializeAttachment(att);
    }
    try {
      ws.close(1000, 'Left room');
    } catch {
      // Ignore close error
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    await this.handleSocketDisconnect(ws);
    try {
      // Complete the closing handshake so the peer does not see an abnormal close
      ws.close(1000);
    } catch {
      // Already closed
    }
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.handleSocketDisconnect(ws);
  }

  private freezeMatch(state: RoomStorageState, nowMs: number): void {
    if (state.phase === 'paused_disconnect') return;
    state.pausedFromPhase = state.phase;
    state.pausedTurnRemainingMs =
      state.turnDeadlineMs !== null ? Math.max(0, state.turnDeadlineMs - nowMs) : null;
    state.pausedPhaseRemainingMs =
      state.phaseDeadlineMs !== null ? Math.max(0, state.phaseDeadlineMs - nowMs) : null;
    state.phase = 'paused_disconnect';
    state.turnDeadlineMs = null;
    state.phaseDeadlineMs = null;
    state.deadlines = removeDeadlinesByKind(state.deadlines, ['turn_timeout', 'phase_advance']);
  }

  private async handleSocketDisconnect(ws: WebSocket): Promise<void> {
    await this.enqueue(async () => {
      const att = ws.deserializeAttachment() as RoomSocketAttachment | null;
      if (!att?.role) return;

      const state = await this.ensureLoaded();
      if (!state || state.phase === 'closed') return;

      const seat = state.players[att.role];
      if (!seat) return;

      const live = this.getRoleSockets();
      // Only treat as disconnected if no newer active socket replaced it
      if (live.has(att.role) && live.get(att.role) !== ws) {
        return;
      }

      const nowMs = Date.now();
      const role = att.role;
      seat.connected = false;
      seat.disconnectedAtMs = nowMs;
      seat.rematchAccepted = false;

      // A closing socket can linger in getWebSockets(); detach it so it never counts as live
      ws.serializeAttachment({ ...att, role: null, sessionToken: null });

      const otherRole = getOpponent(role);
      const otherConnected = Boolean(live.has(otherRole));

      const isMatchActive =
        state.match !== null &&
        state.match.matchWinner === null &&
        (state.phase === 'intro' ||
          state.phase === 'playing' ||
          state.phase === 'cinematic' ||
          state.phase === 'paused_disconnect');

      if (isMatchActive) {
        // Freeze the match first, so it can resume even if both players drop at once
        this.freezeMatch(state, nowMs);

        if (!otherConnected) {
          // Both players disconnected: do not award false winner, expire room cleanly.
          state.reconnectDeadlineMs = null;
          state.deadlines = removeDeadlinesByKind(state.deadlines, [
            'turn_timeout',
            'phase_advance',
            'disconnect_forfeit',
          ]);
          state.deadlines = upsertDeadline(state.deadlines, {
            kind: 'room_expire',
            atMs: nowMs + ABANDONED_TTL_MS,
            matchId: null,
            roundId: null,
            revision: null,
          });
          await this.persistAndSyncAlarm(state);
          return;
        }

        state.reconnectDeadlineMs = nowMs + DISCONNECT_GRACE_MS;
        state.deadlines = removeDeadlinesByKind(state.deadlines, [
          'turn_timeout',
          'phase_advance',
        ]);
        state.deadlines = upsertDeadline(state.deadlines, {
          kind: 'disconnect_forfeit',
          atMs: state.reconnectDeadlineMs,
          matchId: state.match?.matchId ?? null,
          roundId: state.match?.roundId ?? null,
          revision: state.match?.stateRevision ?? null,
        });

        await this.persistAndSyncAlarm(state);
        this.broadcastMessage({
          type: 'player_presence',
          role: att.role,
          connected: false,
          phase: state.phase,
          reconnectDeadlineMs: state.reconnectDeadlineMs,
          serverNowMs: nowMs,
        });
        return;
      }

      if (!state.players.player1?.connected && !state.players.player2?.connected) {
        state.deadlines = upsertDeadline(state.deadlines, {
          kind: 'room_expire',
          atMs: nowMs + ABANDONED_TTL_MS,
          matchId: null,
          roundId: null,
          revision: null,
        });
      }

      await this.persistAndSyncAlarm(state);
      this.broadcastMessage({
        type: 'player_presence',
        role: att.role,
        connected: false,
        phase: state.phase,
        reconnectDeadlineMs: null,
        serverNowMs: nowMs,
      });
    });
  }

  async alarm(): Promise<void> {
    await this.enqueue(async () => {
      const state = await this.ensureLoaded();
      if (!state || state.phase === 'closed') return;

      const nowMs = Date.now();
      const { due, remaining } = popDueDeadlines(state.deadlines, nowMs);
      state.deadlines = remaining;

      if (due.length === 0) {
        await syncStorageAlarm(this.ctx.storage, state.deadlines);
        return;
      }

      for (const deadline of due) {
        if (deadline.kind === 'room_expire') {
          this.syncSeatConnectionFlags(state);
          if (!state.players.player1?.connected && !state.players.player2?.connected) {
            state.phase = 'closed';
            state.deadlines = [];
            this.roomState = null;
            await this.ctx.storage.deleteAll();
            return;
          }
          // Still active sockets: extend idle TTL cleanly
          state.deadlines = upsertDeadline(state.deadlines, {
            kind: 'room_expire',
            atMs: nowMs + ROOM_IDLE_TTL_MS,
            matchId: null,
            roundId: null,
            revision: null,
          });
          continue;
        }

        if (deadline.kind === 'join_timeout') {
          if (state.match || state.phase !== 'ready') continue;
          // A paired opponent never connected: release whoever did
          state.phase = 'closed';
          state.deadlines = [];
          this.broadcastSnapshots(state, nowMs);
          break;
        }

        const match = state.match;
        if (!match || deadline.matchId !== match.matchId) continue;

        if (deadline.kind === 'phase_advance') {
          if (
            deadline.roundId !== match.roundId ||
            deadline.revision !== match.stateRevision
          ) {
            continue;
          }

          if (state.phase === 'intro') {
            state.phase = 'playing';
            state.phaseDeadlineMs = null;
            state.turnDeadlineMs = state.config.turnTimerSec
              ? nowMs + state.config.turnTimerSec * 1000
              : null;
            if (state.turnDeadlineMs !== null) {
              state.deadlines = upsertDeadline(state.deadlines, {
                kind: 'turn_timeout',
                atMs: state.turnDeadlineMs,
                matchId: match.matchId,
                roundId: match.roundId,
                revision: match.stateRevision,
              });
            }
            this.broadcastSnapshots(state, nowMs);
          } else if (state.phase === 'cinematic') {
            if (match.matchWinner !== null) {
              state.phase = 'match_end';
              state.phaseDeadlineMs = null;
              state.turnDeadlineMs = null;
              this.broadcastMessage({
                type: 'match_ended',
                winner: match.matchWinner,
                reason: match.finishReason ?? 'knockout',
                scores: match.scores,
                stateRevision: match.stateRevision,
                serverNowMs: nowMs,
              });
            } else if (match.game.status !== 'playing') {
              const nextMatch = advanceMatchRound(match);
              if (nextMatch) {
                state.match = nextMatch;
                const isFinalRound =
                  nextMatch.scores.player1 === 1 && nextMatch.scores.player2 === 1;
                state.phase = 'intro';
                state.phaseDeadlineMs =
                  nowMs + (isFinalRound ? FINAL_ROUND_INTRO_MS : INTRO_DURATION_MS);
                state.turnDeadlineMs = null;
                state.deadlines = upsertDeadline(state.deadlines, {
                  kind: 'phase_advance',
                  atMs: state.phaseDeadlineMs,
                  matchId: nextMatch.matchId,
                  roundId: nextMatch.roundId,
                  revision: nextMatch.stateRevision,
                });
                this.broadcastMessage({
                  type: 'round_started',
                  matchId: nextMatch.matchId,
                  roundId: nextMatch.roundId,
                  roundNumber: nextMatch.roundNumber,
                  roundStarter: nextMatch.roundStarter,
                  scores: nextMatch.scores,
                  game: nextMatch.game,
                  stateRevision: nextMatch.stateRevision,
                  serverNowMs: nowMs,
                  phaseDeadlineMs: state.phaseDeadlineMs,
                  turnDeadlineMs: null,
                });
              }
            } else {
              state.phase = 'playing';
              state.phaseDeadlineMs = null;
              state.turnDeadlineMs = state.config.turnTimerSec
                ? nowMs + state.config.turnTimerSec * 1000
                : null;
              if (state.turnDeadlineMs !== null) {
                state.deadlines = upsertDeadline(state.deadlines, {
                  kind: 'turn_timeout',
                  atMs: state.turnDeadlineMs,
                  matchId: match.matchId,
                  roundId: match.roundId,
                  revision: match.stateRevision,
                });
              }
              this.broadcastSnapshots(state, nowMs);
            }
          }
          continue;
        }

        if (deadline.kind === 'turn_timeout') {
          if (
            state.phase !== 'playing' ||
            deadline.roundId !== match.roundId ||
            deadline.revision !== match.stateRevision
          ) {
            continue;
          }
          const timedOutPlayer = match.game.currentPlayer;
          const nextMatch = applyTurnTimeout(match);
          if (!nextMatch) continue;
          state.match = nextMatch;
          state.turnDeadlineMs = state.config.turnTimerSec
            ? nowMs + state.config.turnTimerSec * 1000
            : null;
          if (state.turnDeadlineMs !== null) {
            state.deadlines = upsertDeadline(state.deadlines, {
              kind: 'turn_timeout',
              atMs: state.turnDeadlineMs,
              matchId: nextMatch.matchId,
              roundId: nextMatch.roundId,
              revision: nextMatch.stateRevision,
            });
          }
          this.broadcastMessage({
            type: 'turn_timeout',
            timedOutPlayer,
            nextPlayer: nextMatch.game.currentPlayer,
            turnNumber: nextMatch.game.turnNumber,
            stateRevision: nextMatch.stateRevision,
            serverNowMs: nowMs,
            turnDeadlineMs: state.turnDeadlineMs,
          });
          continue;
        }

        if (deadline.kind === 'disconnect_forfeit') {
          if (state.phase !== 'paused_disconnect') continue;
          this.syncSeatConnectionFlags(state);
          const p1Up = Boolean(state.players.player1?.connected);
          const p2Up = Boolean(state.players.player2?.connected);
          if (p1Up && p2Up) continue;
          if (!p1Up && !p2Up) {
            // Both abandoned: expire without winner
            state.phase = 'closed';
            state.deadlines = [];
            this.roomState = null;
            await this.ctx.storage.deleteAll();
            return;
          }

          const missingRole: PlayerId = p1Up ? 'player2' : 'player1';
          const finalized = applyMatchForfeit(match, missingRole, 'disconnect_timeout');
          state.match = finalized;
          state.phase = 'match_end';
          state.turnDeadlineMs = null;
          state.phaseDeadlineMs = null;
          state.reconnectDeadlineMs = null;
          this.broadcastMessage({
            type: 'match_ended',
            winner: finalized.matchWinner!,
            reason: 'disconnect_timeout',
            scores: finalized.scores,
            stateRevision: finalized.stateRevision,
            serverNowMs: nowMs,
          });
        }
      }

      await this.persistAndSyncAlarm(state);
    });
  }
}
