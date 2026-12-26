import type { AuthoritativeMatchState } from '../../src/game/matchEngine';
import type { RoomConfig, RoomPhase } from '../../src/game/protocol';
import type { PlayerId } from '../../src/game/rules';

export interface Env {
  ASSETS: Fetcher;
  MATCH_ROOM: DurableObjectNamespace;
  MATCHMAKER: DurableObjectNamespace;
  ALLOWED_ORIGINS?: string;
}

export type DeadlineKind =
  | 'turn_timeout'
  | 'phase_advance'
  | 'disconnect_forfeit'
  | 'join_timeout'
  | 'room_expire';

export interface ScheduledDeadline {
  id: string;
  kind: DeadlineKind;
  atMs: number;
  matchId: string | null;
  roundId: string | null;
  revision: number | null;
}

export interface StoredPlayerSeat {
  role: PlayerId;
  nickname: string;
  sessionToken: string;
  connected: boolean;
  rematchAccepted: boolean;
  disconnectedAtMs: number | null;
}

export interface RoomStorageState {
  roomId: string;
  roomCode: string;
  isPrivate: boolean;
  createdAtMs: number;
  lastActivityAtMs: number;
  phase: RoomPhase;
  pausedFromPhase: RoomPhase | null;
  pausedTurnRemainingMs: number | null;
  pausedPhaseRemainingMs: number | null;
  config: RoomConfig;
  players: {
    player1: StoredPlayerSeat | null;
    player2: StoredPlayerSeat | null;
  };
  match: AuthoritativeMatchState | null;
  turnDeadlineMs: number | null;
  phaseDeadlineMs: number | null;
  reconnectDeadlineMs: number | null;
  deadlines: ScheduledDeadline[];
}

export interface RoomSocketAttachment {
  role: PlayerId | null;
  sessionToken: string | null;
  msgWindowStartMs: number;
  msgCount: number;
}

export interface QueueSocketAttachment {
  sessionToken: string | null;
  nickname: string | null;
  msgWindowStartMs: number;
  msgCount: number;
}
