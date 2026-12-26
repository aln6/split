import type { RoomConfig, RoomPhase } from '../game/protocol';

export interface CreateRoomResponse {
  ok: true;
  roomCode: string;
  roomId: string;
}

export interface ProbeRoomResponse {
  ok: true;
  roomCode: string;
  isPrivate: boolean;
  phase: RoomPhase;
  seatCount: number;
  isFull: boolean;
  config: RoomConfig;
  hostNickname: string | null;
}

export interface ApiErrorResult {
  ok: false;
  code: string;
  message: string;
  status: number;
}

export function mapOnlineErrorMessage(code: string, fallback?: string): string {
  switch (code) {
    case 'room_not_found':
      return 'Room not found or has expired.';
    case 'room_full':
      return 'This room is already full (2/2 players).';
    case 'match_in_progress':
      return 'This match has already started or ended.';
    case 'room_closed':
      return 'This room has been closed.';
    case 'invalid_room_code':
      return 'Enter a valid 6-character room code.';
    case 'invalid_nickname':
      return 'Nickname must be 2 to 16 characters.';
    case 'players_not_ready':
      return 'Waiting for both players to connect.';
    case 'rate_limited':
      return 'Too many requests. Please wait a moment and try again.';
    case 'server_unavailable':
    case 'network_error':
      return 'Unable to reach multiplayer server. Check your connection and retry.';
    default:
      return fallback || 'Something went wrong with the room connection.';
  }
}

async function parseError(res: Response): Promise<ApiErrorResult> {
  try {
    const data = (await res.json()) as { code?: string; message?: string };
    const code = data.code ?? 'server_error';
    return {
      ok: false,
      code,
      message: mapOnlineErrorMessage(code, data.message),
      status: res.status,
    };
  } catch {
    return {
      ok: false,
      code: res.status >= 500 ? 'server_unavailable' : 'request_failed',
      message: mapOnlineErrorMessage(
        res.status >= 500 ? 'server_unavailable' : 'request_failed',
      ),
      status: res.status,
    };
  }
}

export async function createPrivateRoomApi(params: {
  nickname: string;
  sessionToken: string;
  config: RoomConfig;
}): Promise<CreateRoomResponse | ApiErrorResult> {
  try {
    const res = await fetch('/api/rooms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    if (!res.ok) {
      return parseError(res);
    }
    const data = (await res.json()) as CreateRoomResponse;
    if (!data?.roomCode) {
      return {
        ok: false,
        code: 'invalid_response',
        message: 'Server returned an invalid room response.',
        status: 500,
      };
    }
    return data;
  } catch {
    return {
      ok: false,
      code: 'server_unavailable',
      message: mapOnlineErrorMessage('server_unavailable'),
      status: 0,
    };
  }
}

export async function probeRoomApi(
  roomCode: string,
): Promise<ProbeRoomResponse | ApiErrorResult> {
  try {
    const res = await fetch(`/api/rooms/${encodeURIComponent(roomCode)}`, {
      method: 'GET',
      cache: 'no-store',
    });
    if (!res.ok) {
      return parseError(res);
    }
    const data = (await res.json()) as ProbeRoomResponse;
    if (!data?.roomCode) {
      return {
        ok: false,
        code: 'invalid_response',
        message: 'Server returned an invalid room state.',
        status: 500,
      };
    }
    return data;
  } catch {
    return {
      ok: false,
      code: 'server_unavailable',
      message: mapOnlineErrorMessage('server_unavailable'),
      status: 0,
    };
  }
}
