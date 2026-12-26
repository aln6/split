import type { Env } from '../types/env';
import type { RoomConfig, RoomPhase } from '../../src/game/protocol';
import { generateRoomCode } from '../utils/validation';

export function getRoomStubByCode(env: Env, roomCode: string): DurableObjectStub {
  const id = env.MATCH_ROOM.idFromName(roomCode.toUpperCase());
  return env.MATCH_ROOM.get(id);
}

/**
 * Allocates a collision-free 6-character room code against MatchRoomDO.
 */
export async function allocateUniquePrivateRoom(
  env: Env,
  params: {
    hostNickname: string;
    hostSessionToken: string;
    config?: Partial<RoomConfig>;
  },
): Promise<{ roomCode: string; roomId: string } | null> {
  const maxAttempts = 6;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const roomCode = generateRoomCode();
    const stub = getRoomStubByCode(env, roomCode);
    const res = await stub.fetch('https://internal/init-room', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roomCode,
        isPrivate: true,
        hostNickname: params.hostNickname,
        hostSessionToken: params.hostSessionToken,
        config: params.config,
      }),
    });
    if (res.status === 201) {
      const data = (await res.json()) as { roomId: string };
      return { roomCode, roomId: data.roomId };
    }
  }
  return null;
}

export async function allocateQuickMatchRoom(
  env: Env,
  params: {
    player1: { nickname: string; sessionToken: string };
    player2: { nickname: string; sessionToken: string };
  },
): Promise<{ roomCode: string; roomId: string } | null> {
  const maxAttempts = 6;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const roomCode = generateRoomCode();
    const stub = getRoomStubByCode(env, roomCode);
    const res = await stub.fetch('https://internal/init-quickmatch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roomCode,
        player1: params.player1,
        player2: params.player2,
      }),
    });
    if (res.status === 201) {
      const data = (await res.json()) as { roomId: string };
      return { roomCode, roomId: data.roomId };
    }
  }
  return null;
}

/**
 * True while a room can still be joined or resumed by its seated players.
 */
export async function isRoomResumable(env: Env, roomCode: string): Promise<boolean> {
  const res = await getRoomStubByCode(env, roomCode).fetch('https://internal/probe');
  if (!res.ok) return false;
  const data = (await res.json()) as { phase: RoomPhase };
  return data.phase !== 'match_end' && data.phase !== 'closed';
}
