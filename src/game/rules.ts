import type { HandSide, PlayerSeat } from './types';

export type PlayerId = 'player1' | 'player2';
export type HandId =
  | 'player-left'
  | 'player-right'
  | 'opponent-left'
  | 'opponent-right';

export type InteractionMode = 'idle' | 'targeting';
export type MatchStatus = 'playing' | 'won' | 'draw';

export interface HandState {
  id: HandId;
  owner: PlayerId;
  seat: PlayerSeat;
  side: HandSide;
  fingerCount: number;
}

export type GameMove =
  | {
      type: 'attack';
      player: PlayerId;
      attackerId: HandId;
      targetId: HandId;
    }
  | {
      type: 'split';
      player: PlayerId;
      left: number;
      right: number;
    };

export interface SplitOption {
  left: number;
  right: number;
  label: string;
}

export interface GameRulesConfig {
  eliminationThreshold: number;
  drawRepetitionLimit: number;
}

export const DEFAULT_RULES_CONFIG: GameRulesConfig = {
  eliminationThreshold: 5,
  drawRepetitionLimit: 3,
};

export interface GameState {
  hands: Record<HandId, HandState>;
  currentPlayer: PlayerId;
  selectedHandId: HandId | null;
  targetHandId: HandId | null;
  interactionMode: InteractionMode;
  status: MatchStatus;
  winner: PlayerId | null;
  turnNumber: number;
  moveHistory: GameMove[];
  positionCounts: Record<string, number>;
  isTransitioning: boolean;
}

export const PLAYER_HAND_IDS: Record<PlayerId, readonly [HandId, HandId]> = {
  player1: ['player-left', 'player-right'],
  player2: ['opponent-left', 'opponent-right'],
};

export function isHandActive(hand: HandState): boolean {
  return hand.fingerCount > 0;
}

export function getOpponent(player: PlayerId): PlayerId {
  return player === 'player1' ? 'player2' : 'player1';
}

export function serializePosition(
  hands: Record<HandId, HandState>,
  currentPlayer: PlayerId,
): string {
  return `${hands['player-left'].fingerCount},${hands['player-right'].fingerCount}|${hands['opponent-left'].fingerCount},${hands['opponent-right'].fingerCount}|${currentPlayer}`;
}

export function createInitialGameState(startingPlayer: PlayerId = 'player1'): GameState {
  const hands: Record<HandId, HandState> = {
    'player-left': {
      id: 'player-left',
      owner: 'player1',
      seat: 'near',
      side: 'left',
      fingerCount: 1,
    },
    'player-right': {
      id: 'player-right',
      owner: 'player1',
      seat: 'near',
      side: 'right',
      fingerCount: 1,
    },
    'opponent-left': {
      id: 'opponent-left',
      owner: 'player2',
      seat: 'far',
      side: 'left',
      fingerCount: 1,
    },
    'opponent-right': {
      id: 'opponent-right',
      owner: 'player2',
      seat: 'far',
      side: 'right',
      fingerCount: 1,
    },
  };

  const initialKey = serializePosition(hands, startingPlayer);

  return {
    hands,
    currentPlayer: startingPlayer,
    selectedHandId: null,
    targetHandId: null,
    interactionMode: 'idle',
    status: 'playing',
    winner: null,
    turnNumber: 1,
    moveHistory: [],
    positionCounts: { [initialKey]: 1 },
    isTransitioning: false,
  };
}

/**
 * Centralized attack calculation:
 * Adds attacker fingers to target using modulo 5 rollover (5 -> 0, 6 -> 1, 7 -> 2).
 * Callers must validate via isValidAttack (which prohibits 4-vs-4 attacks).
 */
export function computeAttackResult(
  attackerCount: number,
  targetCount: number,
  config: GameRulesConfig = DEFAULT_RULES_CONFIG,
): number {
  return (attackerCount + targetCount) % config.eliminationThreshold;
}

export function isValidAttack(
  state: Pick<GameState, 'status' | 'hands' | 'currentPlayer'>,
  attackerId: HandId,
  targetId: HandId,
): boolean {
  if (state.status !== 'playing') return false;
  const attacker = state.hands[attackerId];
  const target = state.hands[targetId];
  if (!attacker || !target) return false;
  if (attacker.owner !== state.currentPlayer) return false;
  if (target.owner === state.currentPlayer) return false;
  if (!isHandActive(attacker) || !isHandActive(target)) return false;
  // Explicit rule: 4-versus-4 attacks are prohibited
  if (attacker.fingerCount === 4 && target.fingerCount === 4) return false;
  return true;
}

export function getValidAttacks(state: GameState): GameMove[] {
  if (state.status !== 'playing') return [];
  const ownIds = PLAYER_HAND_IDS[state.currentPlayer];
  const oppIds = PLAYER_HAND_IDS[getOpponent(state.currentPlayer)];
  const moves: GameMove[] = [];

  for (const attackerId of ownIds) {
    for (const targetId of oppIds) {
      if (!isValidAttack(state, attackerId, targetId)) continue;
      moves.push({
        type: 'attack',
        player: state.currentPlayer,
        attackerId,
        targetId,
      });
    }
  }
  return moves;
}

/**
 * Dynamically generates the valid equal split option for the current player, if any.
 * Splitting is allowed ONLY when one hand is 0 and the other is 2 or 4:
 * [2,0]->[1,1], [0,2]->[1,1], [4,0]->[2,2], [0,4]->[2,2].
 */
export function getValidSplitOptions(state: GameState): SplitOption[] {
  if (state.status !== 'playing') return [];
  const [leftId, rightId] = PLAYER_HAND_IDS[state.currentPlayer];
  const curLeft = state.hands[leftId].fingerCount;
  const curRight = state.hands[rightId].fingerCount;

  const isRevivableTwo =
    (curLeft === 0 && curRight === 2) || (curRight === 0 && curLeft === 2);
  const isRevivableFour =
    (curLeft === 0 && curRight === 4) || (curRight === 0 && curLeft === 4);

  if (!isRevivableTwo && !isRevivableFour) return [];

  const half = isRevivableTwo ? 1 : 2;
  return [
    {
      left: half,
      right: half,
      label: `${half} · ${half}`,
    },
  ];
}

export function isValidSplit(
  state: GameState,
  left: number,
  right: number,
): boolean {
  if (state.status !== 'playing') return false;
  if (!Number.isInteger(left) || !Number.isInteger(right)) return false;
  if (left !== right || (left !== 1 && left !== 2)) return false;

  const [leftId, rightId] = PLAYER_HAND_IDS[state.currentPlayer];
  const curLeft = state.hands[leftId].fingerCount;
  const curRight = state.hands[rightId].fingerCount;
  const expectedTotal = left * 2;

  return (
    (curLeft === 0 && curRight === expectedTotal) ||
    (curRight === 0 && curLeft === expectedTotal)
  );
}

export function getValidMoves(state: GameState): GameMove[] {
  const attacks = getValidAttacks(state);
  const splits: GameMove[] = getValidSplitOptions(state).map((opt) => ({
    type: 'split',
    player: state.currentPlayer,
    left: opt.left,
    right: opt.right,
  }));
  return [...attacks, ...splits];
}

export function checkMatchResult(
  hands: Record<HandId, HandState>,
  positionCounts: Record<string, number>,
  nextPlayer: PlayerId,
  config: GameRulesConfig = DEFAULT_RULES_CONFIG,
): { status: MatchStatus; winner: PlayerId | null } {
  const p1Alive =
    isHandActive(hands['player-left']) || isHandActive(hands['player-right']);
  const p2Alive =
    isHandActive(hands['opponent-left']) || isHandActive(hands['opponent-right']);

  if (!p1Alive) {
    return { status: 'won', winner: 'player2' };
  }
  if (!p2Alive) {
    return { status: 'won', winner: 'player1' };
  }

  const posKey = serializePosition(hands, nextPlayer);
  if ((positionCounts[posKey] ?? 0) >= config.drawRepetitionLimit) {
    return { status: 'draw', winner: null };
  }

  return { status: 'playing', winner: null };
}

export function applyMove(
  state: GameState,
  move: GameMove,
  config: GameRulesConfig & { splitGrantsExtraTurn?: boolean } = DEFAULT_RULES_CONFIG,
): GameState | null {
  if (state.status !== 'playing') return null;
  if (move.player !== state.currentPlayer) return null;

  const nextHands: Record<HandId, HandState> = {
    'player-left': { ...state.hands['player-left'] },
    'player-right': { ...state.hands['player-right'] },
    'opponent-left': { ...state.hands['opponent-left'] },
    'opponent-right': { ...state.hands['opponent-right'] },
  };

  if (move.type === 'attack') {
    if (!isValidAttack(state, move.attackerId, move.targetId)) return null;
    const attacker = nextHands[move.attackerId];
    const target = nextHands[move.targetId];
    target.fingerCount = computeAttackResult(
      attacker.fingerCount,
      target.fingerCount,
      config,
    );
  } else {
    if (!isValidSplit(state, move.left, move.right)) return null;
    const [leftId, rightId] = PLAYER_HAND_IDS[state.currentPlayer];
    nextHands[leftId].fingerCount = move.left;
    nextHands[rightId].fingerCount = move.right;
  }

  const nextPlayer =
    move.type === 'split' && config.splitGrantsExtraTurn
      ? state.currentPlayer
      : getOpponent(state.currentPlayer);
  const posKey = serializePosition(nextHands, nextPlayer);
  const nextPositionCounts = {
    ...state.positionCounts,
    [posKey]: (state.positionCounts[posKey] ?? 0) + 1,
  };

  const result = checkMatchResult(nextHands, nextPositionCounts, nextPlayer, config);

  return {
    hands: nextHands,
    currentPlayer: result.status === 'playing' ? nextPlayer : state.currentPlayer,
    selectedHandId: null,
    targetHandId: null,
    interactionMode: 'idle',
    status: result.status,
    winner: result.winner,
    turnNumber: result.status === 'playing' ? state.turnNumber + 1 : state.turnNumber,
    moveHistory: [...state.moveHistory, move],
    positionCounts: nextPositionCounts,
    isTransitioning: false,
  };
}

export function serializeGameState(state: GameState): string {
  return JSON.stringify(state);
}

export function deserializeGameState(raw: string): GameState {
  return JSON.parse(raw) as GameState;
}
