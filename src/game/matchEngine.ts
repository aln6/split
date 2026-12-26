import {
  applyMove,
  createInitialGameState,
  DEFAULT_RULES_CONFIG,
  GameMove,
  GameState,
  getOpponent,
  PlayerId,
} from './rules';

export type MatchFinishReason = 'knockout' | 'forfeit' | 'disconnect_timeout';

export interface MatchEngineConfig {
  splitGrantsExtraTurn: boolean;
  drawRepetitionLimit?: number;
  eliminationThreshold?: number;
}

export interface AuthoritativeMatchState {
  matchId: string;
  roundId: string;
  roundNumber: number;
  roundStarter: PlayerId;
  scores: { player1: number; player2: number };
  matchWinner: PlayerId | null;
  finishReason: MatchFinishReason | null;
  game: GameState;
  stateRevision: number;
  processedActionIds: string[];
}

export type MoveValidationError =
  | 'match_finished'
  | 'round_not_playing'
  | 'wrong_player'
  | 'duplicate_action'
  | 'stale_revision'
  | 'invalid_move';

export interface ApplyAuthoritativeMoveResult {
  ok: true;
  state: AuthoritativeMatchState;
  nextRoundWonBy: PlayerId | null;
  isRoundDraw: boolean;
  matchFinished: boolean;
}

export interface ApplyAuthoritativeMoveError {
  ok: false;
  error: MoveValidationError;
}

const MAX_RETAINED_ACTION_IDS = 32;

export function createInitialMatchState(
  matchId: string,
  firstRoundStarter: PlayerId,
): AuthoritativeMatchState {
  return {
    matchId,
    roundId: `${matchId}-r1`,
    roundNumber: 1,
    roundStarter: firstRoundStarter,
    scores: { player1: 0, player2: 0 },
    matchWinner: null,
    finishReason: null,
    game: createInitialGameState(firstRoundStarter),
    stateRevision: 1,
    processedActionIds: [],
  };
}

/**
 * Pure server-authoritative move execution with idempotency (actionId) and
 * optimistic concurrency (expectedRevision) guards.
 */
export function validateAndApplyAuthoritativeMove(
  state: AuthoritativeMatchState,
  move: GameMove,
  config: MatchEngineConfig,
  meta: { actionId: string; expectedRevision?: number },
): ApplyAuthoritativeMoveResult | ApplyAuthoritativeMoveError {
  if (state.matchWinner !== null) {
    return { ok: false, error: 'match_finished' };
  }
  if (state.game.status !== 'playing') {
    return { ok: false, error: 'round_not_playing' };
  }
  if (state.processedActionIds.includes(meta.actionId)) {
    return { ok: false, error: 'duplicate_action' };
  }
  if (
    typeof meta.expectedRevision === 'number' &&
    meta.expectedRevision !== state.stateRevision
  ) {
    return { ok: false, error: 'stale_revision' };
  }
  if (move.player !== state.game.currentPlayer) {
    return { ok: false, error: 'wrong_player' };
  }

  const nextGame = applyMove(state.game, move, {
    ...DEFAULT_RULES_CONFIG,
    ...config,
  });
  if (!nextGame) {
    return { ok: false, error: 'invalid_move' };
  }

  const nextActionIds = [...state.processedActionIds, meta.actionId].slice(
    -MAX_RETAINED_ACTION_IDS,
  );
  const nextRevision = state.stateRevision + 1;

  if (nextGame.status === 'draw') {
    return {
      ok: true,
      nextRoundWonBy: null,
      isRoundDraw: true,
      matchFinished: false,
      state: {
        ...state,
        game: nextGame,
        stateRevision: nextRevision,
        processedActionIds: nextActionIds,
      },
    };
  }

  if (nextGame.status === 'won' && nextGame.winner) {
    const rw = nextGame.winner;
    const nextScores = {
      player1: state.scores.player1 + (rw === 'player1' ? 1 : 0),
      player2: state.scores.player2 + (rw === 'player2' ? 1 : 0),
    };
    const matchFinished = nextScores[rw] >= 2;
    return {
      ok: true,
      nextRoundWonBy: rw,
      isRoundDraw: false,
      matchFinished,
      state: {
        ...state,
        scores: nextScores,
        matchWinner: matchFinished ? rw : null,
        finishReason: matchFinished ? 'knockout' : null,
        game: nextGame,
        stateRevision: nextRevision,
        processedActionIds: nextActionIds,
      },
    };
  }

  return {
    ok: true,
    nextRoundWonBy: null,
    isRoundDraw: false,
    matchFinished: false,
    state: {
      ...state,
      game: nextGame,
      stateRevision: nextRevision,
      processedActionIds: nextActionIds,
    },
  };
}

/**
 * Advances to the next Best-of-3 round (alternating starter) or replays
 * a drawn round without changing round number, starter, or scores.
 */
export function advanceMatchRound(
  state: AuthoritativeMatchState,
): AuthoritativeMatchState | null {
  if (state.matchWinner !== null) return null;
  if (state.game.status === 'playing') return null;

  const isDraw = state.game.status === 'draw';
  const nextRoundNumber = isDraw ? state.roundNumber : state.roundNumber + 1;
  const nextStarter = isDraw ? state.roundStarter : getOpponent(state.roundStarter);
  const nextRoundId = isDraw
    ? `${state.matchId}-r${nextRoundNumber}-d${state.stateRevision + 1}`
    : `${state.matchId}-r${nextRoundNumber}`;

  return {
    ...state,
    roundId: nextRoundId,
    roundNumber: nextRoundNumber,
    roundStarter: nextStarter,
    game: createInitialGameState(nextStarter),
    stateRevision: state.stateRevision + 1,
  };
}

/**
 * Passes turn to opponent on turn timer expiration without mutating hands
 * or incrementing 3-fold repetition counters.
 */
export function applyTurnTimeout(
  state: AuthoritativeMatchState,
): AuthoritativeMatchState | null {
  if (state.matchWinner !== null || state.game.status !== 'playing') {
    return null;
  }
  const nextPlayer = getOpponent(state.game.currentPlayer);
  return {
    ...state,
    stateRevision: state.stateRevision + 1,
    game: {
      ...state.game,
      currentPlayer: nextPlayer,
      selectedHandId: null,
      targetHandId: null,
      interactionMode: 'idle',
      turnNumber: state.game.turnNumber + 1,
    },
  };
}

/**
 * Resolves voluntary leave or reconnection-window expiry as an authoritative forfeit.
 */
export function applyMatchForfeit(
  state: AuthoritativeMatchState,
  forfeitingPlayer: PlayerId,
  reason: 'forfeit' | 'disconnect_timeout' = 'forfeit',
): AuthoritativeMatchState {
  if (state.matchWinner !== null) return state;
  const winner = getOpponent(forfeitingPlayer);
  return {
    ...state,
    matchWinner: winner,
    finishReason: reason,
    stateRevision: state.stateRevision + 1,
    game: {
      ...state.game,
      status: 'won',
      winner,
      selectedHandId: null,
      targetHandId: null,
      interactionMode: 'idle',
    },
  };
}
