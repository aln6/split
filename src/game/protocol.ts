import type { GameMove, GameState, PlayerId } from './rules';
import type { MatchFinishReason } from './matchEngine';

export type TurnTimerOption = 15 | 30 | 60 | null;

export interface RoomConfig {
  splitGrantsExtraTurn: boolean;
  turnTimerSec: TurnTimerOption;
}

export const DEFAULT_PRIVATE_ROOM_CONFIG: RoomConfig = {
  splitGrantsExtraTurn: true,
  turnTimerSec: 30,
};

export const QUICK_MATCH_CONFIG: RoomConfig = {
  splitGrantsExtraTurn: true,
  turnTimerSec: 30,
};

export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 6;
export const NICKNAME_MIN_LENGTH = 2;
export const NICKNAME_MAX_LENGTH = 16;
export const MAX_WS_MESSAGE_BYTES = 2048;

export type RoomPhase =
  | 'waiting'
  | 'ready'
  | 'intro'
  | 'playing'
  | 'cinematic'
  | 'paused_disconnect'
  | 'round_end'
  | 'match_end'
  | 'closed';

export interface OnlinePlayerPresence {
  role: PlayerId;
  nickname: string;
  connected: boolean;
  rematchAccepted: boolean;
  disconnectedAtMs: number | null;
}

export interface RoomSnapshotPayload {
  roomCode: string;
  isPrivate: boolean;
  phase: RoomPhase;
  config: RoomConfig;
  youRole: PlayerId;
  players: {
    player1: OnlinePlayerPresence | null;
    player2: OnlinePlayerPresence | null;
  };
  matchId: string | null;
  roundId: string | null;
  roundNumber: number;
  roundStarter: PlayerId;
  scores: { player1: number; player2: number };
  matchWinner: PlayerId | null;
  finishReason: MatchFinishReason | null;
  game: GameState | null;
  stateRevision: number;
  serverNowMs: number;
  turnDeadlineMs: number | null;
  phaseDeadlineMs: number | null;
  reconnectDeadlineMs: number | null;
}

export type ClientWsMessage =
  | { type: 'join_room'; nickname: string; sessionToken: string }
  | { type: 'update_room_config'; config: Partial<RoomConfig> }
  | { type: 'start_match' }
  | {
      type: 'submit_move';
      actionId: string;
      matchId: string;
      roundId: string;
      expectedRevision: number;
      move: GameMove;
    }
  | { type: 'request_rematch'; accepted: boolean }
  | { type: 'leave_match' }
  | { type: 'ping'; clientSentMs: number };

export type ServerWsMessage =
  | { type: 'room_snapshot'; snapshot: RoomSnapshotPayload }
  | {
      type: 'move_accepted';
      actionId: string;
      move: GameMove;
      isFinalAttack: boolean;
      stateRevision: number;
      roundNumber: number;
      scores: { player1: number; player2: number };
      game: GameState;
      matchWinner: PlayerId | null;
      serverNowMs: number;
      turnDeadlineMs: number | null;
      phase: RoomPhase;
      phaseDeadlineMs: number | null;
    }
  | { type: 'move_rejected'; actionId: string; reason: string; stateRevision: number }
  | {
      type: 'turn_timeout';
      timedOutPlayer: PlayerId;
      nextPlayer: PlayerId;
      turnNumber: number;
      stateRevision: number;
      serverNowMs: number;
      turnDeadlineMs: number | null;
    }
  | {
      type: 'round_started';
      matchId: string;
      roundId: string;
      roundNumber: number;
      roundStarter: PlayerId;
      scores: { player1: number; player2: number };
      game: GameState;
      stateRevision: number;
      serverNowMs: number;
      phaseDeadlineMs: number;
      turnDeadlineMs: number | null;
    }
  | {
      type: 'match_ended';
      winner: PlayerId;
      reason: MatchFinishReason;
      scores: { player1: number; player2: number };
      stateRevision: number;
      serverNowMs: number;
    }
  | {
      type: 'player_presence';
      role: PlayerId;
      connected: boolean;
      phase: RoomPhase;
      reconnectDeadlineMs: number | null;
      serverNowMs: number;
    }
  | {
      type: 'rematch_state';
      player1Accepted: boolean;
      player2Accepted: boolean;
    }
  | { type: 'player_left'; role: PlayerId; reason: 'left_room' | 'forfeit' }
  | { type: 'pong'; clientSentMs: number; serverNowMs: number }
  | { type: 'error'; code: string; message: string };

export function sanitizeNickname(raw: string): string {
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isValidNickname(raw: string): boolean {
  const clean = sanitizeNickname(raw);
  return clean.length >= NICKNAME_MIN_LENGTH && clean.length <= NICKNAME_MAX_LENGTH;
}

export function normalizeRoomCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function isValidRoomCode(raw: string): boolean {
  const norm = normalizeRoomCode(raw);
  if (norm.length !== ROOM_CODE_LENGTH) return false;
  for (let i = 0; i < norm.length; i++) {
    if (!ROOM_CODE_ALPHABET.includes(norm[i])) return false;
  }
  return true;
}

export function isValidTurnTimerOption(val: unknown): val is TurnTimerOption {
  return val === null || val === 15 || val === 30 || val === 60;
}
