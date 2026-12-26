import type { GameMove, GameState, HandId, HandState, PlayerId } from './rules';

const MIRROR_HAND_ID: Record<HandId, HandId> = {
  'player-left': 'opponent-left',
  'player-right': 'opponent-right',
  'opponent-left': 'player-left',
  'opponent-right': 'player-right',
};

/**
 * Maps a canonical server HandId ('player1' at player-*, 'player2' at opponent-*)
 * to the local viewer's desk slot so the viewer always sees their own hands near (+Z).
 */
export function toVisualHandId(canonicalId: HandId, perspective: PlayerId): HandId {
  return perspective === 'player1' ? canonicalId : MIRROR_HAND_ID[canonicalId];
}

/**
 * Maps a local viewer's desk HandId back to the canonical server HandId.
 */
export function toCanonicalHandId(visualId: HandId, perspective: PlayerId): HandId {
  return perspective === 'player1' ? visualId : MIRROR_HAND_ID[visualId];
}

export function toVisualPlayer(canonicalPlayer: PlayerId, perspective: PlayerId): PlayerId {
  if (perspective === 'player1') return canonicalPlayer;
  return canonicalPlayer === 'player1' ? 'player2' : 'player1';
}

export function toCanonicalPlayer(visualPlayer: PlayerId, perspective: PlayerId): PlayerId {
  return toVisualPlayer(visualPlayer, perspective);
}

export function toCanonicalMove(visualMove: GameMove, perspective: PlayerId): GameMove {
  if (perspective === 'player1') return visualMove;
  if (visualMove.type === 'attack') {
    return {
      type: 'attack',
      player: toCanonicalPlayer(visualMove.player, perspective),
      attackerId: toCanonicalHandId(visualMove.attackerId, perspective),
      targetId: toCanonicalHandId(visualMove.targetId, perspective),
    };
  }
  return {
    type: 'split',
    player: toCanonicalPlayer(visualMove.player, perspective),
    left: visualMove.left,
    right: visualMove.right,
  };
}

export function toVisualMove(canonicalMove: GameMove, perspective: PlayerId): GameMove {
  return toCanonicalMove(canonicalMove, perspective);
}

/**
 * Projects a canonical server GameState into the viewer's perspective
 * without mutating finger values, left/right handedness, or rules ownership.
 */
export function projectGameStateForPerspective(
  state: GameState,
  perspective: PlayerId,
): GameState {
  if (perspective === 'player1') return state;

  const projectHand = (canonicalId: HandId): HandState => {
    const src = state.hands[canonicalId];
    const visualId = toVisualHandId(canonicalId, perspective);
    const visualOwner = toVisualPlayer(src.owner, perspective);
    return {
      ...src,
      id: visualId,
      owner: visualOwner,
      seat: visualOwner === 'player1' ? 'near' : 'far',
    };
  };

  return {
    ...state,
    hands: {
      'player-left': projectHand('opponent-left'),
      'player-right': projectHand('opponent-right'),
      'opponent-left': projectHand('player-left'),
      'opponent-right': projectHand('player-right'),
    },
    currentPlayer: toVisualPlayer(state.currentPlayer, perspective),
    selectedHandId: state.selectedHandId
      ? toVisualHandId(state.selectedHandId, perspective)
      : null,
    targetHandId: state.targetHandId
      ? toVisualHandId(state.targetHandId, perspective)
      : null,
    winner: state.winner ? toVisualPlayer(state.winner, perspective) : null,
    moveHistory: state.moveHistory.map((m) => toVisualMove(m, perspective)),
  };
}
