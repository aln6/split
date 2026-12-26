import {
  ClientWsMessage,
  isValidNickname,
  isValidTurnTimerOption,
  MAX_WS_MESSAGE_BYTES,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  RoomConfig,
  sanitizeNickname,
} from '../../src/game/protocol';
import type { GameMove, HandId, PlayerId } from '../../src/game/rules';

const SESSION_TOKEN_REGEX = /^[A-Za-z0-9_-]{20,96}$/;
const ACTION_ID_REGEX = /^[A-Za-z0-9_-]{6,64}$/;
const VALID_HAND_IDS = new Set<HandId>([
  'player-left',
  'player-right',
  'opponent-left',
  'opponent-right',
]);

export function generateRoomCode(): string {
  // ROOM_CODE_ALPHABET has 32 chars (power of 2), so (byte & 31) is uniform without modulo bias.
  const bytes = new Uint8Array(ROOM_CODE_LENGTH);
  crypto.getRandomValues(bytes);
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
    code += ROOM_CODE_ALPHABET[bytes[i] & 31];
  }
  return code;
}

export function generateRoomId(): string {
  return crypto.randomUUID();
}

export function isValidSessionToken(token: unknown): token is string {
  return typeof token === 'string' && SESSION_TOKEN_REGEX.test(token);
}

export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function isAllowedOrigin(request: Request, configuredOrigins = ''): boolean {
  const origin = request.headers.get('Origin');
  if (!origin) return false;

  try {
    const originUrl = new URL(origin);
    const reqUrl = new URL(request.url);
    if (originUrl.host === reqUrl.host) {
      return true;
    }

    const isLocalReq =
      reqUrl.hostname === 'localhost' || reqUrl.hostname === '127.0.0.1';
    const isLocalOrigin =
      originUrl.hostname === 'localhost' || originUrl.hostname === '127.0.0.1';
    if (isLocalReq && isLocalOrigin) {
      return true;
    }

    if (configuredOrigins.trim()) {
      const allowed = configuredOrigins
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (allowed.includes(originUrl.origin)) {
        return true;
      }
    }
  } catch {
    return false;
  }

  return false;
}

export function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

export function errorResponse(
  status: number,
  code: string,
  message: string,
): Response {
  return jsonResponse({ ok: false, code, message }, status);
}

export async function readBoundedJsonBody<T>(
  request: Request,
  maxBytes = 4096,
): Promise<{ ok: true; data: T } | { ok: false; status: number; code: string; message: string }> {
  const contentLength = request.headers.get('Content-Length');
  if (contentLength && Number(contentLength) > maxBytes) {
    return {
      ok: false,
      status: 413,
      code: 'payload_too_large',
      message: 'Request body exceeds maximum allowed size.',
    };
  }

  let text = '';
  try {
    text = await request.text();
  } catch {
    return { ok: false, status: 400, code: 'invalid_body', message: 'Failed to read body.' };
  }

  if (new TextEncoder().encode(text).byteLength > maxBytes) {
    return {
      ok: false,
      status: 413,
      code: 'payload_too_large',
      message: 'Request body exceeds maximum allowed size.',
    };
  }

  try {
    return { ok: true, data: JSON.parse(text) as T };
  } catch {
    return { ok: false, status: 400, code: 'invalid_json', message: 'Malformed JSON body.' };
  }
}

export function validatePartialRoomConfig(
  raw: unknown,
): Partial<RoomConfig> | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const out: Partial<RoomConfig> = {};

  if ('splitGrantsExtraTurn' in obj) {
    if (typeof obj.splitGrantsExtraTurn !== 'boolean') return null;
    out.splitGrantsExtraTurn = obj.splitGrantsExtraTurn;
  }
  if ('turnTimerSec' in obj) {
    if (!isValidTurnTimerOption(obj.turnTimerSec)) return null;
    out.turnTimerSec = obj.turnTimerSec;
  }
  return out;
}

function isPlayerId(val: unknown): val is PlayerId {
  return val === 'player1' || val === 'player2';
}

function isHandId(val: unknown): val is HandId {
  return typeof val === 'string' && VALID_HAND_IDS.has(val as HandId);
}

function parseMovePayload(raw: unknown): GameMove | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (!isPlayerId(obj.player)) return null;

  if (obj.type === 'attack') {
    if (!isHandId(obj.attackerId) || !isHandId(obj.targetId)) return null;
    return {
      type: 'attack',
      player: obj.player,
      attackerId: obj.attackerId,
      targetId: obj.targetId,
    };
  }

  if (obj.type === 'split') {
    if (
      typeof obj.left !== 'number' ||
      typeof obj.right !== 'number' ||
      !Number.isInteger(obj.left) ||
      !Number.isInteger(obj.right)
    ) {
      return null;
    }
    return {
      type: 'split',
      player: obj.player,
      left: obj.left,
      right: obj.right,
    };
  }

  return null;
}

export function parseClientWsMessage(
  raw: string | ArrayBuffer,
): { ok: true; message: ClientWsMessage } | { ok: false; code: string; message: string } {
  let text: string;
  if (typeof raw === 'string') {
    if (new TextEncoder().encode(raw).byteLength > MAX_WS_MESSAGE_BYTES) {
      return { ok: false, code: 'message_too_large', message: 'Message exceeds byte limit.' };
    }
    text = raw;
  } else {
    if (raw.byteLength > MAX_WS_MESSAGE_BYTES) {
      return { ok: false, code: 'message_too_large', message: 'Message exceeds byte limit.' };
    }
    text = new TextDecoder().decode(raw);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, code: 'invalid_json', message: 'Malformed WebSocket JSON.' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, code: 'invalid_message', message: 'Message must be a JSON object.' };
  }

  const obj = parsed as Record<string, unknown>;
  switch (obj.type) {
    case 'join_room': {
      if (typeof obj.nickname !== 'string' || !isValidNickname(obj.nickname)) {
        return { ok: false, code: 'invalid_nickname', message: 'Nickname must be 2-16 characters.' };
      }
      if (!isValidSessionToken(obj.sessionToken)) {
        return { ok: false, code: 'invalid_session', message: 'Invalid session credentials.' };
      }
      return {
        ok: true,
        message: {
          type: 'join_room',
          nickname: sanitizeNickname(obj.nickname),
          sessionToken: obj.sessionToken,
        },
      };
    }

    case 'update_room_config': {
      const cfg = validatePartialRoomConfig(obj.config);
      if (!cfg) {
        return { ok: false, code: 'invalid_config', message: 'Invalid room configuration.' };
      }
      return { ok: true, message: { type: 'update_room_config', config: cfg } };
    }

    case 'start_match':
      return { ok: true, message: { type: 'start_match' } };

    case 'submit_move': {
      if (typeof obj.actionId !== 'string' || !ACTION_ID_REGEX.test(obj.actionId)) {
        return { ok: false, code: 'invalid_action_id', message: 'Invalid action identifier.' };
      }
      if (typeof obj.matchId !== 'string' || obj.matchId.length < 4 || obj.matchId.length > 64) {
        return { ok: false, code: 'invalid_match_id', message: 'Invalid match identifier.' };
      }
      if (typeof obj.roundId !== 'string' || obj.roundId.length < 4 || obj.roundId.length > 80) {
        return { ok: false, code: 'invalid_round_id', message: 'Invalid round identifier.' };
      }
      if (typeof obj.expectedRevision !== 'number' || !Number.isInteger(obj.expectedRevision)) {
        return { ok: false, code: 'invalid_revision', message: 'Invalid expected revision.' };
      }
      const move = parseMovePayload(obj.move);
      if (!move) {
        return { ok: false, code: 'invalid_move_payload', message: 'Malformed move payload.' };
      }
      return {
        ok: true,
        message: {
          type: 'submit_move',
          actionId: obj.actionId,
          matchId: obj.matchId,
          roundId: obj.roundId,
          expectedRevision: obj.expectedRevision,
          move,
        },
      };
    }

    case 'request_rematch': {
      if (typeof obj.accepted !== 'boolean') {
        return { ok: false, code: 'invalid_rematch', message: 'Rematch acceptance must be boolean.' };
      }
      return { ok: true, message: { type: 'request_rematch', accepted: obj.accepted } };
    }

    case 'leave_match':
      return { ok: true, message: { type: 'leave_match' } };

    case 'ping': {
      if (typeof obj.clientSentMs !== 'number' || !Number.isFinite(obj.clientSentMs)) {
        return { ok: false, code: 'invalid_ping', message: 'Invalid ping timestamp.' };
      }
      return { ok: true, message: { type: 'ping', clientSentMs: obj.clientSentMs } };
    }

    default:
      return { ok: false, code: 'unknown_message_type', message: 'Unsupported message type.' };
  }
}

export class SlidingWindowLimiter {
  private readonly hits = new Map<string, number[]>();

  allow(key: string, maxRequests: number, windowMs: number, nowMs = Date.now()): boolean {
    const cutoff = nowMs - windowMs;
    const recent = (this.hits.get(key) ?? []).filter((ts) => ts > cutoff);
    if (recent.length >= maxRequests) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(nowMs);
    this.hits.set(key, recent);
    if (this.hits.size > 512) {
      for (const [k, list] of this.hits) {
        if (list.every((ts) => ts <= cutoff)) {
          this.hits.delete(k);
        }
      }
    }
    return true;
  }
}
