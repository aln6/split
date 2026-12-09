import {
  applyMove,
  DEFAULT_RULES_CONFIG,
  GameMove,
  GameState,
  getOpponent,
  getValidMoves,
  getValidSplitOptions,
  isHandActive,
  PLAYER_HAND_IDS,
  PlayerId,
  serializePosition,
} from './rules';
import { getRetrogradeTable, PositionOutcome } from './solver';

export type Difficulty = 'easy' | 'medium' | 'hard';

export interface CandidateMoveAnalysis {
  move: GameMove;
  label: string;
  score: number;
  outcome: PositionOutcome;
  dtm: number | null;
  repeatsPosition: boolean;
  reason: string;
}

export interface RejectedAlternative {
  label: string;
  reason: string;
}

export interface AiDecisionResult {
  move: GameMove;
  difficulty: Difficulty;
  positionKey: string;
  positionClassification: PositionOutcome;
  estimatedDtm: number | null;
  legalMovesCount: number;
  evaluation: number;
  searchDepth: number;
  evaluatedPositions: number;
  cachedPositions: number;
  decisionTimeMs: number;
  cycleDetected: boolean;
  rationale: string;
  repetitionNote: string | null;
  rejectedAlternatives: RejectedAlternative[];
  candidates: CandidateMoveAnalysis[];
}

export interface AiConfig {
  easyRandomness: number;
  mediumDepth: number;
  mediumNoise: number;
  mediumMaxNodes: number;
  hardRepetitionDepth: number;
}

export const DEFAULT_AI_CONFIG: AiConfig = {
  easyRandomness: 1.0,
  mediumDepth: 4,
  mediumNoise: 1.4,
  mediumMaxNodes: 4500,
  hardRepetitionDepth: 6,
};

const WIN_SCORE = 10000;

export function formatMoveLabel(move: GameMove): string {
  if (move.type === 'attack') {
    const a = move.attackerId.replace('opponent-', 'P2-').replace('player-', 'P1-');
    const t = move.targetId.replace('opponent-', 'P2-').replace('player-', 'P1-');
    return `${a} → ${t}`;
  }
  return `Split ${move.left}·${move.right}`;
}

function movesEqual(a: GameMove, b: GameMove): boolean {
  if (a.type !== b.type || a.player !== b.player) return false;
  if (a.type === 'attack' && b.type === 'attack') {
    return a.attackerId === b.attackerId && a.targetId === b.targetId;
  }
  if (a.type === 'split' && b.type === 'split') {
    return a.left === b.left && a.right === b.right;
  }
  return false;
}

function isRecentRepeatMove(state: GameState, move: GameMove): boolean {
  const recent = state.moveHistory.slice(-6);
  return recent.some((m) => movesEqual(m, move));
}

/**
 * Heuristic position evaluation for Medium's bounded search.
 * Evaluates active hands, elimination threats, rollover threats, mobility,
 * equal-split/revival options, and repetition risk.
 */
export function evaluatePosition(
  state: GameState,
  perspectivePlayer: PlayerId,
  ply = 0,
): number {
  if (state.status === 'won') {
    return state.winner === perspectivePlayer ? WIN_SCORE - ply : -WIN_SCORE + ply;
  }
  if (state.status === 'draw') {
    return 0;
  }

  const opp = getOpponent(perspectivePlayer);
  const [myL, myR] = PLAYER_HAND_IDS[perspectivePlayer].map((id) => state.hands[id]);
  const [opL, opR] = PLAYER_HAND_IDS[opp].map((id) => state.hands[id]);

  const myActive = (isHandActive(myL) ? 1 : 0) + (isHandActive(myR) ? 1 : 0);
  const opActive = (isHandActive(opL) ? 1 : 0) + (isHandActive(opR) ? 1 : 0);

  let score = (myActive - opActive) * 32;

  const myState: GameState =
    state.currentPlayer === perspectivePlayer
      ? state
      : { ...state, currentPlayer: perspectivePlayer };
  const opState: GameState =
    state.currentPlayer === opp ? state : { ...state, currentPlayer: opp };

  const myMoves = getValidMoves(myState);
  const opMoves = getValidMoves(opState);

  score += (myMoves.length - opMoves.length) * 4;

  let myElimThreats = 0;
  let myRolloverThreats = 0;
  for (const m of myMoves) {
    if (m.type !== 'attack') continue;
    const sum =
      state.hands[m.attackerId].fingerCount + state.hands[m.targetId].fingerCount;
    if (sum === DEFAULT_RULES_CONFIG.eliminationThreshold) myElimThreats += 1;
    else if (sum > DEFAULT_RULES_CONFIG.eliminationThreshold) myRolloverThreats += 1;
  }

  let opElimThreats = 0;
  for (const m of opMoves) {
    if (m.type !== 'attack') continue;
    const sum =
      state.hands[m.attackerId].fingerCount + state.hands[m.targetId].fingerCount;
    if (sum === DEFAULT_RULES_CONFIG.eliminationThreshold) opElimThreats += 1;
  }

  if (myElimThreats > 0) {
    score += state.currentPlayer === perspectivePlayer ? 22 : 12;
  }
  if (myRolloverThreats > 0) {
    score += 4;
  }
  if (opElimThreats > 0) {
    score -= state.currentPlayer === opp ? 24 : 14;
  }

  if (getValidSplitOptions(myState).length > 0) {
    score += myActive === 1 ? 15 : 6;
  }
  if (getValidSplitOptions(opState).length > 0) {
    score -= opActive === 1 ? 13 : 4;
  }

  const posKey = serializePosition(state.hands, state.currentPlayer);
  const reps = state.positionCounts[posKey] ?? 0;
  if (reps >= 2) {
    score += score > 0 ? -14 : 6;
  }

  return score;
}

function orderMoves(state: GameState, moves: GameMove[]): GameMove[] {
  return [...moves].sort((a, b) => {
    const scoreMove = (m: GameMove) => {
      if (m.type === 'attack') {
        const sum =
          state.hands[m.attackerId].fingerCount + state.hands[m.targetId].fingerCount;
        if (sum === DEFAULT_RULES_CONFIG.eliminationThreshold) return 3;
        return 2;
      }
      return 1;
    };
    return scoreMove(b) - scoreMove(a);
  });
}

function selectEasyMove(
  state: GameState,
  moves: GameMove[],
  config: AiConfig,
): {
  move: GameMove;
  evaluation: number;
  candidates: CandidateMoveAnalysis[];
} {
  const chosen =
    config.easyRandomness <= 0 || moves.length === 1
      ? moves[0]
      : moves[Math.floor(Math.random() * moves.length)];
  const sim = applyMove(state, chosen);
  const evalScore = sim ? evaluatePosition(sim, state.currentPlayer) : 0;

  return {
    move: chosen,
    evaluation: Math.round(evalScore * 10) / 10,
    candidates: moves.map((m) => ({
      move: m,
      label: formatMoveLabel(m),
      score: m === chosen ? Math.round(evalScore * 10) / 10 : 0,
      outcome: 'DRAW',
      dtm: null,
      repeatsPosition: false,
      reason: m === chosen ? 'Selected randomly (Easy difficulty)' : 'Legal alternative',
    })),
  };
}

function selectMediumMove(
  state: GameState,
  moves: GameMove[],
  config: AiConfig,
): {
  move: GameMove;
  evaluation: number;
  evaluatedPositions: number;
  cachedPositions: number;
  cycleDetected: boolean;
  candidates: CandidateMoveAnalysis[];
} {
  const aiPlayer = state.currentPlayer;
  let evaluatedPositions = 0;
  let cachedPositions = 0;
  let budgetExhausted = false;
  const tt = new Map<string, { score: number; flag: 'exact' | 'lower' | 'upper' }>();

  const negamax = (
    node: GameState,
    depth: number,
    alpha: number,
    beta: number,
    ply: number,
  ): { score: number; repSensitive: boolean } => {
    if (evaluatedPositions >= config.mediumMaxNodes) {
      budgetExhausted = true;
      return {
        score: evaluatePosition(node, node.currentPlayer, ply),
        repSensitive: false,
      };
    }

    evaluatedPositions += 1;

    if (node.status === 'won') {
      return { score: -(WIN_SCORE - ply), repSensitive: false };
    }
    if (node.status === 'draw') {
      return { score: 0, repSensitive: true };
    }
    if (depth <= 0) {
      return {
        score: evaluatePosition(node, node.currentPlayer, ply),
        repSensitive: false,
      };
    }

    const posKey = serializePosition(node.hands, node.currentPlayer);
    const repCount = node.positionCounts[posKey] ?? 0;
    const ttKey = `${posKey}#${depth}#${repCount}`;
    const hit = tt.get(ttKey);
    if (hit) {
      cachedPositions += 1;
      if (hit.flag === 'exact') return { score: hit.score, repSensitive: false };
      if (hit.flag === 'lower' && hit.score > alpha) alpha = hit.score;
      else if (hit.flag === 'upper' && hit.score < beta) beta = hit.score;
      if (alpha >= beta) return { score: hit.score, repSensitive: false };
    }

    const legal = orderMoves(node, getValidMoves(node));
    if (legal.length === 0) {
      return { score: 0, repSensitive: false };
    }

    const origAlpha = alpha;
    let best = -Infinity;
    let anyRep = false;

    for (const m of legal) {
      const next = applyMove(node, m, MEDIUM_RULES);
      if (!next) continue;
      const sameTurn = next.currentPlayer === node.currentPlayer;
      const child = sameTurn
        ? negamax(next, depth - 1, alpha, beta, ply + 1)
        : negamax(next, depth - 1, -beta, -alpha, ply + 1);
      const val = sameTurn ? child.score : -child.score;
      if (child.repSensitive) anyRep = true;
      if (val > best) best = val;
      if (val > alpha) alpha = val;
      if (alpha >= beta || budgetExhausted) break;
    }

    if (!anyRep && !budgetExhausted) {
      const flag = best <= origAlpha ? 'upper' : best >= beta ? 'lower' : 'exact';
      tt.set(ttKey, { score: best, flag });
    }

    return { score: best, repSensitive: anyRep };
  };

  const ordered = orderMoves(state, moves);
  const analyzed: CandidateMoveAnalysis[] = [];
  let cycleDetected = false;

  const MEDIUM_RULES = { ...DEFAULT_RULES_CONFIG, splitGrantsExtraTurn: true };

  for (const move of ordered) {
    const next = applyMove(state, move, MEDIUM_RULES);
    if (!next) continue;

    const nextKey = serializePosition(next.hands, next.currentPlayer);
    const prevReps = state.positionCounts[nextKey] ?? 0;
    const recentRepeat = isRecentRepeatMove(state, move);
    const repeatsPosition = prevReps >= 1 || recentRepeat;
    if (repeatsPosition) cycleDetected = true;

    let score: number;
    let outcome: PositionOutcome = 'DRAW';
    let reason = `Evaluated at ${config.mediumDepth}-ply tactical lookahead`;

    if (next.status === 'won' && next.winner === aiPlayer) {
      score = WIN_SCORE - 1;
      outcome = 'WIN';
      reason = 'Immediate winning attack';
    } else if (next.status === 'draw') {
      score = 0;
      outcome = 'DRAW';
      reason = 'Triggers 3-fold repetition draw';
    } else {
      const res = negamax(next, config.mediumDepth - 1, -Infinity, Infinity, 1);
      score = -res.score;
      outcome = score > 500 ? 'WIN' : score < -500 ? 'LOSS' : 'DRAW';
      if (outcome === 'WIN') reason = 'Tactical search finds winning continuation';
      else if (outcome === 'LOSS') reason = 'Opponent has strong tactical reply';
      else if (repeatsPosition) reason = 'Repeats previously seen position/move';
    }

    // Cycle-breaking preference among non-losing moves
    const cycleAdjust =
      outcome !== 'LOSS' && repeatsPosition ? -(prevReps * 4 + (recentRepeat ? 2 : 0)) : 0;
    const noise = (Math.random() * 2 - 1) * config.mediumNoise;

    analyzed.push({
      move,
      label: formatMoveLabel(move),
      score: Math.round((score + cycleAdjust + noise) * 10) / 10,
      outcome,
      dtm: null,
      repeatsPosition,
      reason,
    });
  }

  analyzed.sort((a, b) => b.score - a.score);
  return {
    move: analyzed[0].move,
    evaluation: analyzed[0].score,
    evaluatedPositions,
    cachedPositions,
    cycleDetected,
    candidates: analyzed,
  };
}

interface HardCandidateInternal extends CandidateMoveAnalysis {
  outcomeTier: number; // 2 = WIN, 1 = DRAW, 0 = LOSS
  cyclePenalty: number;
  mobilityScore: number;
}

function selectHardMove(
  state: GameState,
  moves: GameMove[],
  config: AiConfig,
): {
  move: GameMove;
  evaluation: number;
  evaluatedPositions: number;
  cachedPositions: number;
  positionOutcome: PositionOutcome;
  estimatedDtm: number | null;
  cycleDetected: boolean;
  rationale: string;
  repetitionNote: string | null;
  rejectedAlternatives: RejectedAlternative[];
  candidates: CandidateMoveAnalysis[];
} {
  const aiPlayer = state.currentPlayer;
  const table = getRetrogradeTable();
  const rootKey = serializePosition(state.hands, aiPlayer);
  const rootEntry = table.entries.get(rootKey);
  const rootReps = state.positionCounts[rootKey] ?? 0;
  let evaluatedPositions = 0;
  let cachedPositions = table.entries.size;

  const scoreRetrograde = (node: GameState, ply: number): number => {
    const key = serializePosition(node.hands, node.currentPlayer);
    const entry = table.entries.get(key);
    if (!entry) return 0;
    if (entry.outcome === 'WIN') return WIN_SCORE - ply - entry.dtm;
    if (entry.outcome === 'LOSS') return -(WIN_SCORE - ply - entry.dtm);
    return 0;
  };

  const searchWithRepetition = (
    node: GameState,
    depth: number,
    alpha: number,
    beta: number,
    ply: number,
  ): number => {
    evaluatedPositions += 1;

    if (node.status === 'won') {
      return -(WIN_SCORE - ply);
    }
    if (node.status === 'draw') {
      return 0;
    }

    if (depth <= 0) {
      cachedPositions += 1;
      return scoreRetrograde(node, ply);
    }

    const legal = orderMoves(node, getValidMoves(node));
    if (legal.length === 0) return 0;

    let best = -Infinity;
    for (const m of legal) {
      const next = applyMove(node, m);
      if (!next) continue;
      const val = -searchWithRepetition(next, depth - 1, -beta, -alpha, ply + 1);
      if (val > best) best = val;
      if (val > alpha) alpha = val;
      if (alpha >= beta) break;
    }

    return best;
  };

  const ordered = orderMoves(state, moves);
  const candidates: HardCandidateInternal[] = [];
  let cycleDetected = rootReps >= 2;

  const MEDIUM_RULES = { ...DEFAULT_RULES_CONFIG, splitGrantsExtraTurn: true };

  for (const move of ordered) {
    const next = applyMove(state, move, MEDIUM_RULES);
    if (!next) continue;

    const nextKey = serializePosition(next.hands, next.currentPlayer);
    const prevReps = state.positionCounts[nextKey] ?? 0;
    const recentRepeat = isRecentRepeatMove(state, move);
    const repeatsPosition = prevReps >= 1 || recentRepeat;
    if (repeatsPosition) cycleDetected = true;

    if (next.status === 'won' && next.winner === aiPlayer) {
      candidates.push({
        move,
        label: formatMoveLabel(move),
        score: WIN_SCORE - 1,
        outcome: 'WIN',
        dtm: 1,
        repeatsPosition: false,
        outcomeTier: 2,
        cyclePenalty: 0,
        mobilityScore: 0,
        reason: 'Immediate winning move (eliminates last opponent hand)',
      });
      continue;
    }

    if (next.status === 'draw') {
      const savesLoss = rootEntry?.outcome === 'LOSS';
      candidates.push({
        move,
        label: formatMoveLabel(move),
        score: 0,
        outcome: 'DRAW',
        dtm: null,
        repeatsPosition: true,
        outcomeTier: 1,
        cyclePenalty: savesLoss ? 0 : 100,
        mobilityScore: 0,
        reason: savesLoss
          ? 'Forces 3-fold repetition draw from losing board'
          : 'Triggers immediate 3-fold repetition draw',
      });
      continue;
    }

    const childRetro = table.entries.get(nextKey);
    const score = -searchWithRepetition(
      next,
      config.hardRepetitionDepth - 1,
      -Infinity,
      Infinity,
      1,
    );

    let outcome: PositionOutcome = 'DRAW';
    let outcomeTier = 1;
    let dtm: number | null = null;
    if (score > 500) {
      outcome = 'WIN';
      outcomeTier = 2;
      dtm = childRetro && childRetro.outcome === 'LOSS' ? childRetro.dtm + 1 : null;
    } else if (score < -500) {
      outcome = 'LOSS';
      outcomeTier = 0;
      dtm = childRetro && childRetro.outcome === 'WIN' ? childRetro.dtm + 1 : null;
    }

    // Cycle penalty is applied strictly as a tie-breaker within equal outcome tiers
    const cyclePenalty = prevReps * 10 + (recentRepeat ? 4 : 0);
    const nextMobility = getValidMoves(next).length;
    const splitBonus = move.type === 'split' && repeatsPosition === false ? 0.5 : 0;
    const mobilityScore = nextMobility * 0.1 + splitBonus;

    let reason: string;
    if (outcome === 'WIN') {
      reason =
        dtm !== null
          ? `Preserves forced win (est. ${dtm} ${dtm === 1 ? 'ply' : 'plies'})`
          : 'Preserves forced winning line';
    } else if (outcome === 'DRAW') {
      if (rootEntry?.outcome === 'LOSS') {
        reason = 'Escapes theoretical loss via repetition draw';
      } else if (repeatsPosition) {
        reason = 'Preserves draw, but repeats visited position';
      } else if (move.type === 'split') {
        reason = 'Equal split breaks cycle while preserving draw';
      } else {
        reason = 'Explores non-repeating line while preserving draw';
      }
    } else {
      reason =
        dtm !== null
          ? `Allows opponent forced win in ${dtm} plies`
          : 'Allows opponent winning response';
    }

    candidates.push({
      move,
      label: formatMoveLabel(move),
      score: Math.round(score * 10) / 10,
      outcome,
      dtm,
      repeatsPosition,
      outcomeTier,
      cyclePenalty,
      mobilityScore,
      reason,
    });
  }

  // Generalized lexicographic ranking:
  // 1. Outcome tier (WIN > DRAW > LOSS)
  // 2. If WIN: shorter DTM first, then non-repeating
  // 3. If DRAW: lower cyclePenalty first (prefer cycle-breaking moves!), then higher mobility/split richness
  // 4. If LOSS: longer survival (higher score / higher DTM)
  candidates.sort((a, b) => {
    if (a.outcomeTier !== b.outcomeTier) return b.outcomeTier - a.outcomeTier;
    if (a.outcomeTier === 2) {
      if (Math.abs(b.score - a.score) > 0.05) return b.score - a.score;
      return a.cyclePenalty - b.cyclePenalty;
    }
    if (a.outcomeTier === 1) {
      if (a.cyclePenalty !== b.cyclePenalty) return a.cyclePenalty - b.cyclePenalty;
      if (b.mobilityScore !== a.mobilityScore) return b.mobilityScore - a.mobilityScore;
      return b.score - a.score;
    }
    return b.score - a.score;
  });

  const best = candidates[0];
  const rejectedAlternatives: RejectedAlternative[] = candidates.slice(1).map((alt) => {
    let rejReason: string;
    if (alt.outcomeTier < best.outcomeTier) {
      rejReason =
        alt.outcome === 'LOSS'
          ? `Allows opponent forced win (${alt.reason.toLowerCase()})`
          : 'Produces worse outcome than forced win';
    } else if (best.outcomeTier === 1 && alt.cyclePenalty > best.cyclePenalty) {
      rejReason = 'Repeats visited cycle while non-repeating draw exists';
    } else if (best.outcomeTier === 2 && alt.score < best.score) {
      rejReason = 'Longer path to victory';
    } else {
      rejReason = alt.reason;
    }
    return { label: alt.label, reason: rejReason };
  });

  let rationale = best.reason;
  if (rejectedAlternatives.length > 0 && best.outcomeTier > candidates[1].outcomeTier) {
    rationale = `${best.reason} (rejects ${rejectedAlternatives[0].label}: ${rejectedAlternatives[0].reason.toLowerCase()})`;
  } else if (
    best.outcomeTier === 1 &&
    candidates.some((c) => c.cyclePenalty > best.cyclePenalty)
  ) {
    rationale = `${best.reason} (avoids repeating cycle)`;
  }

  const repetitionNote = cycleDetected
    ? best.repeatsPosition
      ? 'Cycle/repetition present; kept for best mathematical outcome'
      : 'Cycle detected; selected non-repeating alternative of equal/better value'
    : null;

  return {
    move: best.move,
    evaluation: best.score,
    evaluatedPositions,
    cachedPositions,
    positionOutcome: rootEntry ? rootEntry.outcome : best.outcome,
    estimatedDtm:
      best.dtm ?? (rootEntry && Number.isFinite(rootEntry.dtm) ? rootEntry.dtm : null),
    cycleDetected,
    rationale,
    repetitionNote,
    rejectedAlternatives,
    candidates: candidates.map(({ outcomeTier: _ot, cyclePenalty: _cp, mobilityScore: _ms, ...rest }) => rest),
  };
}

/**
 * Pure, stateless computer move selector.
 * Returns null if the match has ended or no legal moves exist.
 */
export function chooseComputerMove(
  state: GameState,
  difficulty: Difficulty,
  config: AiConfig = DEFAULT_AI_CONFIG,
): AiDecisionResult | null {
  if (state.status !== 'playing') return null;

  const legalMoves = getValidMoves(state);
  if (legalMoves.length === 0) return null;

  const positionKey = serializePosition(state.hands, state.currentPlayer);
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();

  if (difficulty === 'easy') {
    const res = selectEasyMove(state, legalMoves, config);
    const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return {
      move: res.move,
      difficulty,
      positionKey,
      positionClassification: 'DRAW',
      estimatedDtm: null,
      legalMovesCount: legalMoves.length,
      evaluation: res.evaluation,
      searchDepth: 1,
      evaluatedPositions: 1,
      cachedPositions: 0,
      decisionTimeMs: Math.max(0.1, Math.round((t1 - t0) * 10) / 10),
      cycleDetected: false,
      rationale: 'Random legal move (Easy difficulty)',
      repetitionNote: null,
      rejectedAlternatives: [],
      candidates: res.candidates,
    };
  }

  if (difficulty === 'medium') {
    const res = selectMediumMove(state, legalMoves, config);
    const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return {
      move: res.move,
      difficulty,
      positionKey,
      positionClassification: res.candidates[0].outcome,
      estimatedDtm: null,
      legalMovesCount: legalMoves.length,
      evaluation: res.evaluation,
      searchDepth: config.mediumDepth,
      evaluatedPositions: res.evaluatedPositions,
      cachedPositions: res.cachedPositions,
      decisionTimeMs: Math.max(0.1, Math.round((t1 - t0) * 10) / 10),
      cycleDetected: res.cycleDetected,
      rationale: res.candidates[0].reason,
      repetitionNote: res.cycleDetected ? 'Cycle-aware tie-breaking active' : null,
      rejectedAlternatives: res.candidates.slice(1).map((c) => ({
        label: c.label,
        reason: `${c.outcome} (${c.score})`,
      })),
      candidates: res.candidates,
    };
  }

  const res = selectHardMove(state, legalMoves, config);
  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    move: res.move,
    difficulty,
    positionKey,
    positionClassification: res.positionOutcome,
    estimatedDtm: res.estimatedDtm,
    legalMovesCount: legalMoves.length,
    evaluation: res.evaluation,
    searchDepth: config.hardRepetitionDepth,
    evaluatedPositions: res.evaluatedPositions,
    cachedPositions: res.cachedPositions,
    decisionTimeMs: Math.max(0.1, Math.round((t1 - t0) * 10) / 10),
    cycleDetected: res.cycleDetected,
    rationale: res.rationale,
    repetitionNote: res.repetitionNote,
    rejectedAlternatives: res.rejectedAlternatives,
    candidates: res.candidates,
  };
}
