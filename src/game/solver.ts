import {
  applyMove,
  createInitialGameState,
  GameMove,
  GameState,
  getOpponent,
  getValidMoves,
  PlayerId,
  serializePosition,
} from './rules';

export type PositionOutcome = 'WIN' | 'LOSS' | 'DRAW' | 'UNRESOLVED';

export interface RetrogradeEntry {
  outcome: PositionOutcome;
  /** Distance to mate in plies (0 for terminal, Infinity for DRAW/UNRESOLVED) */
  dtm: number;
  reachableFromStart: boolean;
}

export interface RetrogradeTable {
  entries: Map<string, RetrogradeEntry>;
  reachableCount: number;
  totalStates: number;
  winCount: number;
  lossCount: number;
  drawCount: number;
  unresolvedCount: number;
  solveTimeMs: number;
}

interface GraphNode {
  outcome: PositionOutcome | 'UNKNOWN';
  dtm: number;
  reachableFromStart: boolean;
  succs: { move: GameMove; nextKey: string }[];
}

function makeBoardState(
  p1L: number,
  p1R: number,
  p2L: number,
  p2R: number,
  currentPlayer: PlayerId,
): GameState {
  const s = createInitialGameState();
  s.hands['player-left'].fingerCount = p1L;
  s.hands['player-right'].fingerCount = p1R;
  s.hands['opponent-left'].fingerCount = p2L;
  s.hands['opponent-right'].fingerCount = p2R;
  s.currentPlayer = currentPlayer;
  s.positionCounts = {};
  return s;
}

let cachedTable: RetrogradeTable | null = null;

/**
 * Computes (once) and caches the exact retrograde solution over the complete
 * 1,250-state SPLIT board graph, marking reachability from (1,1|1,1|player1).
 */
export function getRetrogradeTable(): RetrogradeTable {
  if (cachedTable) return cachedTable;

  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const graph = new Map<string, GraphNode>();

  for (let p1L = 0; p1L <= 4; p1L++) {
    for (let p1R = 0; p1R <= 4; p1R++) {
      for (let p2L = 0; p2L <= 4; p2L++) {
        for (let p2R = 0; p2R <= 4; p2R++) {
          for (const player of ['player1', 'player2'] as const) {
            const s = makeBoardState(p1L, p1R, p2L, p2R, player);
            const key = serializePosition(s.hands, player);
            const myDead =
              player === 'player1' ? p1L === 0 && p1R === 0 : p2L === 0 && p2R === 0;
            const oppDead =
              player === 'player1' ? p2L === 0 && p2R === 0 : p1L === 0 && p1R === 0;

            if (myDead) {
              graph.set(key, {
                outcome: 'LOSS',
                dtm: 0,
                reachableFromStart: false,
                succs: [],
              });
            } else if (oppDead) {
              graph.set(key, {
                outcome: 'WIN',
                dtm: 0,
                reachableFromStart: false,
                succs: [],
              });
            } else {
              const moves = getValidMoves(s);
              const succs: { move: GameMove; nextKey: string }[] = [];
              for (const move of moves) {
                const ns = applyMove(s, move);
                if (!ns) continue;
                // Note: applyMove keeps currentPlayer on terminal win, so flip to loser for graph key
                const nextPlayer =
                  ns.status === 'won' ? getOpponent(player) : ns.currentPlayer;
                const nextKey = serializePosition(ns.hands, nextPlayer);
                succs.push({ move, nextKey });
              }
              graph.set(key, {
                outcome: succs.length === 0 ? 'UNRESOLVED' : 'UNKNOWN',
                dtm: Infinity,
                reachableFromStart: false,
                succs,
              });
            }
          }
        }
      }
    }
  }

  // Mark reachable states via BFS from initial match state (1,1|1,1|player1)
  const startKey = '1,1|1,1|player1';
  const queue: string[] = [startKey];
  const startNode = graph.get(startKey);
  if (startNode) startNode.reachableFromStart = true;

  let reachableCount = startNode ? 1 : 0;
  let head = 0;
  while (head < queue.length) {
    const curKey = queue[head++];
    const curNode = graph.get(curKey);
    if (!curNode) continue;
    for (const { nextKey } of curNode.succs) {
      const child = graph.get(nextKey);
      if (child && !child.reachableFromStart) {
        child.reachableFromStart = true;
        reachableCount += 1;
        queue.push(nextKey);
      }
    }
  }

  // Fixed-point retrograde backward induction
  let changed = true;
  while (changed) {
    changed = false;
    for (const node of graph.values()) {
      if (node.outcome !== 'UNKNOWN') continue;

      let bestWinDtm = Infinity;
      let allSuccsWin = true;
      let maxLossDtm = 0;

      for (const { nextKey } of node.succs) {
        const child = graph.get(nextKey);
        if (!child) continue;

        if (child.outcome === 'LOSS') {
          if (child.dtm + 1 < bestWinDtm) {
            bestWinDtm = child.dtm + 1;
          }
        }
        if (child.outcome !== 'WIN') {
          allSuccsWin = false;
        } else if (child.dtm + 1 > maxLossDtm) {
          maxLossDtm = child.dtm + 1;
        }
      }

      if (bestWinDtm < Infinity) {
        node.outcome = 'WIN';
        node.dtm = bestWinDtm;
        changed = true;
      } else if (allSuccsWin && node.succs.length > 0) {
        node.outcome = 'LOSS';
        node.dtm = maxLossDtm;
        changed = true;
      }
    }
  }

  const entries = new Map<string, RetrogradeEntry>();
  let winCount = 0;
  let lossCount = 0;
  let drawCount = 0;
  let unresolvedCount = 0;

  for (const [key, node] of graph) {
    const finalOutcome: PositionOutcome =
      node.outcome === 'UNKNOWN' ? 'DRAW' : node.outcome;
    if (finalOutcome === 'WIN') winCount += 1;
    else if (finalOutcome === 'LOSS') lossCount += 1;
    else if (finalOutcome === 'DRAW') drawCount += 1;
    else unresolvedCount += 1;

    entries.set(key, {
      outcome: finalOutcome,
      dtm: node.dtm,
      reachableFromStart: node.reachableFromStart,
    });
  }

  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();

  cachedTable = {
    entries,
    reachableCount,
    totalStates: entries.size,
    winCount,
    lossCount,
    drawCount,
    unresolvedCount,
    solveTimeMs: Math.max(0.1, Math.round((t1 - t0) * 10) / 10),
  };

  return cachedTable;
}
