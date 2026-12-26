import {
  isValidNickname,
  isValidRoomCode,
  normalizeRoomCode,
  sanitizeNickname,
} from '../src/game/protocol';
import { MatchmakerDO } from './durable-objects/Matchmaking';
import { MatchRoomDO } from './durable-objects/Room';
import {
  allocateUniquePrivateRoom,
  getRoomStubByCode,
} from './services/roomRegistry';
import type { Env } from './types/env';
import {
  errorResponse,
  isAllowedOrigin,
  isValidSessionToken,
  jsonResponse,
  readBoundedJsonBody,
  SlidingWindowLimiter,
  validatePartialRoomConfig,
} from './utils/validation';

export { MatchRoomDO, MatchmakerDO };

const apiLimiter = new SlidingWindowLimiter();

function getClientIpKey(request: Request): string {
  return request.headers.get('CF-Connecting-IP') ?? 'local';
}

function getMatchmakerStub(env: Env): DurableObjectStub {
  const id = env.MATCHMAKER.idFromName('global-quickmatch-v1');
  return env.MATCHMAKER.get(id);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    if (pathname === '/api/health') {
      if (request.method !== 'GET') {
        return errorResponse(405, 'method_not_allowed', 'Method not allowed.');
      }
      return jsonResponse({ ok: true, service: 'split-worker', nowMs: Date.now() });
    }

    // Room creation
    if (pathname === '/api/rooms') {
      if (request.method !== 'POST') {
        return errorResponse(405, 'method_not_allowed', 'Method not allowed.');
      }
      if (!apiLimiter.allow(`create:${getClientIpKey(request)}`, 12, 60_000)) {
        return errorResponse(429, 'rate_limited', 'Too many room creation requests.');
      }

      const body = await readBoundedJsonBody<{
        nickname?: unknown;
        sessionToken?: unknown;
        config?: unknown;
      }>(request);
      if (!body.ok) return errorResponse(body.status, body.code, body.message);

      if (typeof body.data.nickname !== 'string' || !isValidNickname(body.data.nickname)) {
        return errorResponse(400, 'invalid_nickname', 'Nickname must be 2-16 characters.');
      }
      if (!isValidSessionToken(body.data.sessionToken)) {
        return errorResponse(400, 'invalid_session', 'Valid session token is required.');
      }
      let parsedConfig = undefined;
      if (body.data.config !== undefined) {
        const cfg = validatePartialRoomConfig(body.data.config);
        if (!cfg) {
          return errorResponse(400, 'invalid_config', 'Invalid room settings.');
        }
        parsedConfig = cfg;
      }

      const created = await allocateUniquePrivateRoom(env, {
        hostNickname: sanitizeNickname(body.data.nickname),
        hostSessionToken: body.data.sessionToken,
        config: parsedConfig,
      });
      if (!created) {
        return errorResponse(503, 'room_allocation_failed', 'Unable to allocate room right now.');
      }

      return jsonResponse({ ok: true, roomCode: created.roomCode, roomId: created.roomId }, 201);
    }

    // Room metadata probe (strictly rate-limited against enumeration)
    if (pathname.startsWith('/api/rooms/')) {
      if (request.method !== 'GET') {
        return errorResponse(405, 'method_not_allowed', 'Method not allowed.');
      }
      if (!apiLimiter.allow(`probe:${getClientIpKey(request)}`, 30, 60_000)) {
        return errorResponse(429, 'rate_limited', 'Too many room lookups.');
      }
      const rawCode = pathname.slice('/api/rooms/'.length).replace(/\/+$/, '');
      const code = normalizeRoomCode(rawCode);
      if (!isValidRoomCode(code)) {
        return errorResponse(400, 'invalid_room_code', 'Invalid room code format.');
      }
      const stub = getRoomStubByCode(env, code);
      return stub.fetch('https://internal/probe', { method: 'GET' });
    }

    // Matchmaking HTTP routes
    if (pathname === '/api/matchmaking/enqueue') {
      if (request.method !== 'POST') {
        return errorResponse(405, 'method_not_allowed', 'Method not allowed.');
      }
      if (!apiLimiter.allow(`queue:${getClientIpKey(request)}`, 20, 60_000)) {
        return errorResponse(429, 'rate_limited', 'Too many matchmaking requests.');
      }
      return getMatchmakerStub(env).fetch('https://internal/enqueue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: request.body,
      });
    }

    if (pathname === '/api/matchmaking/cancel') {
      if (request.method !== 'POST') {
        return errorResponse(405, 'method_not_allowed', 'Method not allowed.');
      }
      return getMatchmakerStub(env).fetch('https://internal/cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: request.body,
      });
    }

    if (pathname === '/api/matchmaking/status') {
      if (request.method !== 'GET') {
        return errorResponse(405, 'method_not_allowed', 'Method not allowed.');
      }
      return getMatchmakerStub(env).fetch('https://internal/status', { method: 'GET' });
    }

    // Room WebSocket upgrade
    if (pathname.startsWith('/ws/room/')) {
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
        return errorResponse(426, 'upgrade_required', 'Expected WebSocket upgrade.');
      }
      if (!isAllowedOrigin(request, env.ALLOWED_ORIGINS)) {
        return errorResponse(403, 'forbidden_origin', 'Origin is not permitted.');
      }
      const rawCode = pathname.slice('/ws/room/'.length).replace(/\/+$/, '');
      const code = normalizeRoomCode(rawCode);
      if (!isValidRoomCode(code)) {
        return errorResponse(400, 'invalid_room_code', 'Invalid room code format.');
      }
      const stub = getRoomStubByCode(env, code);
      return stub.fetch(request);
    }

    // Quick Match WebSocket upgrade
    if (pathname === '/ws/queue') {
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
        return errorResponse(426, 'upgrade_required', 'Expected WebSocket upgrade.');
      }
      if (!isAllowedOrigin(request, env.ALLOWED_ORIGINS)) {
        return errorResponse(403, 'forbidden_origin', 'Origin is not permitted.');
      }
      return getMatchmakerStub(env).fetch(request);
    }

    // Unknown /api or /ws route guard (never fall through to SPA HTML)
    if (pathname.startsWith('/api/') || pathname.startsWith('/ws/')) {
      return errorResponse(404, 'not_found', 'API route not found.');
    }

    // Static assets + SPA routing (?room=CODE preserved automatically)
    return env.ASSETS.fetch(request);
  },
};
