import { create } from 'zustand';
import {
  applyMove,
  createInitialGameState,
  DEFAULT_RULES_CONFIG,
  GameMove,
  GameState,
  getOpponent,
  getValidSplitOptions,
  HandId,
  HandState,
  isHandActive,
  PLAYER_HAND_IDS,
  PlayerId,
} from '../game/rules';
import {
  AiDecisionResult,
  chooseComputerMove,
  Difficulty,
} from '../game/ai';
import { handAnimationCoordinator } from '../hands/animationCoordinator';
import { emitGameEvent } from '../audio/gameEvents';
import { useAppStore } from './useAppStore';
import { useCinematicStore } from '../cinematics/cinematicStore';
import { CINEMATIC_TIMING } from '../cinematics/cinematicConfig';

export type GameMode = 'pvc' | 'local' | 'online';

export const AI_TIMING = {
  minDelayMs: 520,
  maxDelayMs: 1120,
} as const;

type OnlineMoveHandler = (move: GameMove) => void;
let onlineMoveHandler: OnlineMoveHandler | null = null;

export function registerOnlineMoveHandler(handler: OnlineMoveHandler | null): void {
  onlineMoveHandler = handler;
}

interface GameStoreState extends GameState {
  gameMode: GameMode;
  difficulty: Difficulty;
  isAiThinking: boolean;
  isOnlineMovePending: boolean;
  lastAiDecision: AiDecisionResult | null;
  hoveredHandId: HandId | null;
  matchGeneration: number;
  roundNumber: number;
  scores: { player1: number; player2: number };
  roundStarter: PlayerId;
  matchWinner: PlayerId | null;
  /** Local matches: the end scene has finished and the results card is up */
  isMatchResultOpen: boolean;
  isRoundTransitioning: boolean;
  roundBannerText: string | null;
  splitFeedbackText: string | null;

  setGameMode: (mode: GameMode) => void;
  setDifficulty: (difficulty: Difficulty) => void;
  setHoveredHand: (id: HandId | null) => void;
  clickHand: (id: HandId) => void;
  clearSelection: () => void;
  performEqualSplit: () => void;
  restartMatch: () => void;
  pauseMatch: () => void;
  resumeMatch: () => void;
  exitToMainMenu: () => void;
  cancelPendingAi: () => void;
  scheduleComputerTurnIfNeeded: () => void;

  // Authoritative online bridge mutations
  setOnlineMovePending: (pending: boolean) => void;
  setOnlineAnimationLock: (locked: boolean) => void;
  setOnlineSplitFeedback: (text: string | null) => void;
  commitOnlineVisualHands: (hands: Record<HandId, HandState>) => void;
  applyOnlineMatchSnapshot: (params: {
    game: GameState;
    roundNumber: number;
    roundStarter: PlayerId;
    scores: { player1: number; player2: number };
    matchWinner: PlayerId | null;
    isRoundTransitioning: boolean;
  }) => void;
  syncOnlineAuthorityMetadata: (params: {
    currentPlayer: PlayerId;
    status: GameState['status'];
    winner: PlayerId | null;
    turnNumber: number;
    scores: { player1: number; player2: number };
    matchWinner: PlayerId | null;
    isRoundTransitioning: boolean;
  }) => void;
  applyOnlineMoveOutcome: (params: {
    game: GameState;
    scores: { player1: number; player2: number };
    matchWinner: PlayerId | null;
  }) => void;
  applyOnlineTurnTimeout: (params: {
    nextPlayer: PlayerId;
    turnNumber: number;
  }) => void;
  applyOnlineMatchEnded: (params: {
    winner: PlayerId;
    scores: { player1: number; player2: number };
  }) => void;
}

let aiThinkingTimer: ReturnType<typeof setTimeout> | null = null;
let roundTransitionTimer: ReturnType<typeof setTimeout> | null = null;
let splitFeedbackTimer: ReturnType<typeof setTimeout> | null = null;

function clearAiTimer() {
  if (aiThinkingTimer !== null) {
    clearTimeout(aiThinkingTimer);
    aiThinkingTimer = null;
  }
}

function clearRoundTimers() {
  if (roundTransitionTimer !== null) {
    clearTimeout(roundTransitionTimer);
    roundTransitionTimer = null;
  }
  if (splitFeedbackTimer !== null) {
    clearTimeout(splitFeedbackTimer);
    splitFeedbackTimer = null;
  }
}

function pickRandomStarter(): PlayerId {
  return Math.random() < 0.5 ? 'player1' : 'player2';
}

export function getStarterSubtitle(starter: PlayerId, mode: GameMode): string {
  if (mode === 'pvc') {
    return starter === 'player1' ? 'YOU START FIRST' : 'COMPUTER STARTS FIRST';
  }
  return starter === 'player1' ? 'PLAYER 1 STARTS' : 'PLAYER 2 STARTS';
}

export const useGameStore = create<GameStoreState>((set, get) => {
  const getRulesConfig = () => {
    const s = get();
    return {
      ...DEFAULT_RULES_CONFIG,
      splitGrantsExtraTurn: s.gameMode === 'pvc' && s.difficulty !== 'hard',
    };
  };

  const exitToMainMenuInternal = (keepBlackFade = false) => {
    clearAiTimer();
    clearRoundTimers();
    handAnimationCoordinator.cancelAll();
    useCinematicStore.getState().cancelAllCinematics(keepBlackFade);
    useAppStore.getState().setPaused(false);
    useAppStore.getState().setEnteringMatch(false);
    useAppStore.getState().setScreen('main');
    const starter = pickRandomStarter();
    set((state) => ({
      ...createInitialGameState(starter),
      gameMode: state.gameMode,
      difficulty: state.difficulty,
      isAiThinking: false,
      lastAiDecision: null,
      hoveredHandId: null,
      matchGeneration: state.matchGeneration + 1,
      roundNumber: 1,
      scores: { player1: 0, player2: 0 },
      roundStarter: starter,
      matchWinner: null,
      isMatchResultOpen: false,
      isRoundTransitioning: false,
      roundBannerText: null,
      splitFeedbackText: null,
    }));
    if (keepBlackFade) {
      useCinematicStore.getState().fadeFromBlackAfterReturn();
    }
  };

  const handleRoundEnded = (nextState: GameState, token: number, fromFinalAttack = false) => {
    const cur = get();
    if (cur.matchGeneration !== token) return;

    const cinematics = useCinematicStore.getState();

    if (nextState.status === 'draw') {
      if (!fromFinalAttack) {
        const sub =
          cur.gameMode === 'pvc'
            ? `YOU ${cur.scores.player1} — ${cur.scores.player2} COMPUTER`
            : `P1 ${cur.scores.player1} — ${cur.scores.player2} P2`;
        cinematics.showLiveResult('ROUND DRAW', sub, {
          tone: 'neutral',
          variant: 'roundResult',
          holdDurationMs: 1250,
        });
      }
      cinematics.transitionToRoundOutcome('draw');

      set({
        ...nextState,
        isTransitioning: false,
        isRoundTransitioning: true,
        roundBannerText: null,
        hoveredHandId: null,
      });

      const delay = useAppStore.getState().reducedMotion
        ? 280
        : CINEMATIC_TIMING.roundHold.drawSec * 1000;
      roundTransitionTimer = setTimeout(() => {
        roundTransitionTimer = null;
        const latest = get();
        if (latest.matchGeneration !== token) return;
        set({
          ...createInitialGameState(latest.roundStarter),
          isRoundTransitioning: false,
          roundBannerText: null,
          splitFeedbackText: null,
          hoveredHandId: null,
        });
        useAppStore.getState().setEnteringMatch(true);
        handAnimationCoordinator.runMatchIntroEntrance();
        useCinematicStore.getState().startMatchIntro(
          {
            eyebrow: 'ROUND DRAW · REPLAY',
            title: `ROUND ${latest.roundNumber}`,
            subtitle: getStarterSubtitle(latest.roundStarter, latest.gameMode),
          },
          () => {
            if (get().matchGeneration !== token) return;
            useAppStore.getState().setEnteringMatch(false);
            scheduleComputerTurnIfNeeded();
          },
          'roundIntro',
        );
      }, delay);
      return;
    }

    const roundWinner = nextState.winner;
    if (!roundWinner) return;

    const nextScores = {
      player1: cur.scores.player1 + (roundWinner === 'player1' ? 1 : 0),
      player2: cur.scores.player2 + (roundWinner === 'player2' ? 1 : 0),
    };
    const wonByP1 = roundWinner === 'player1';
    const isDefeat = cur.gameMode === 'pvc' && !wonByP1;

    if (nextScores[roundWinner] >= 2) {
      if (!fromFinalAttack) {
        const title =
          cur.gameMode === 'pvc'
            ? wonByP1
              ? 'MATCH WON'
              : 'MATCH LOST'
            : `${wonByP1 ? 'PLAYER 1' : 'PLAYER 2'} WINS`;
        cinematics.showLiveResult(title, `FINAL SCORE: ${nextScores.player1} — ${nextScores.player2}`, {
          tone: isDefeat ? 'loss' : 'win',
          variant: 'matchResult',
          holdDurationMs: isDefeat ? 2750 : 2600,
        });
      }

      set({
        ...nextState,
        scores: nextScores,
        matchWinner: roundWinner,
        isTransitioning: false,
        isRoundTransitioning: true,
        roundBannerText: null,
        hoveredHandId: null,
      });
      emitGameEvent('matchCompleted', {
        status: 'won',
        winner: roundWinner,
        turnNumber: nextState.turnNumber,
      });
      handAnimationCoordinator.runMatchEndGesture(roundWinner);
      cinematics.startMatchFinishCinematic(isDefeat ? 'defeat' : 'victory', () => {
        if (get().matchGeneration !== token) return;
        set({ isMatchResultOpen: true });
      });
      return;
    }

    if (!fromFinalAttack) {
      const title =
        cur.gameMode === 'pvc'
          ? wonByP1
            ? 'ROUND WON'
            : 'ROUND LOST'
          : `${wonByP1 ? 'PLAYER 1' : 'PLAYER 2'} WINS ROUND ${cur.roundNumber}`;
      const sub =
        cur.gameMode === 'pvc'
          ? `YOU ${nextScores.player1} — ${nextScores.player2} COMPUTER`
          : `P1 ${nextScores.player1} — ${nextScores.player2} P2`;
      cinematics.showLiveResult(title, sub, {
        tone: isDefeat ? 'loss' : 'win',
        variant: 'roundResult',
        holdDurationMs: isDefeat ? 1350 : 1250,
      });
    }

    cinematics.transitionToRoundOutcome(isDefeat ? 'defeat' : 'victory');
    if (!isDefeat) {
      handAnimationCoordinator.runVictoryGesture(roundWinner);
    }

    set({
      ...nextState,
      scores: nextScores,
      isTransitioning: false,
      isRoundTransitioning: true,
      roundBannerText: null,
      hoveredHandId: null,
    });

    const reduced = useAppStore.getState().reducedMotion;
    const nextRoundNum = cur.roundNumber + 1;
    const nextStarter = getOpponent(cur.roundStarter);
    const isFinalRound = nextScores.player1 === 1 && nextScores.player2 === 1;
    const holdMs = reduced
      ? 250
      : (isDefeat ? CINEMATIC_TIMING.roundHold.lossSec : CINEMATIC_TIMING.roundHold.winSec) * 1000;

    roundTransitionTimer = setTimeout(() => {
      roundTransitionTimer = null;
      const latest = get();
      if (latest.matchGeneration !== token) return;
      set({
        ...createInitialGameState(nextStarter),
        roundNumber: nextRoundNum,
        roundStarter: nextStarter,
        isRoundTransitioning: false,
        roundBannerText: null,
        splitFeedbackText: null,
        hoveredHandId: null,
      });
      useAppStore.getState().setEnteringMatch(true);
      handAnimationCoordinator.runMatchIntroEntrance();
      useCinematicStore.getState().startMatchIntro(
        {
          eyebrow: isFinalRound
            ? `DECIDING ROUND · ${nextScores.player1} — ${nextScores.player2}`
            : latest.gameMode === 'pvc'
              ? `YOU ${nextScores.player1} — ${nextScores.player2} COMPUTER`
              : `P1 ${nextScores.player1} — ${nextScores.player2} P2`,
          title: isFinalRound ? 'FINAL ROUND' : `ROUND ${nextRoundNum}`,
          subtitle: getStarterSubtitle(nextStarter, latest.gameMode),
          isFinalRound,
        },
        () => {
          if (get().matchGeneration !== token) return;
          useAppStore.getState().setEnteringMatch(false);
          scheduleComputerTurnIfNeeded();
        },
        'roundIntro',
      );
    }, holdMs);
  };

  const executeAttackMove = (attackerId: HandId, targetId: HandId) => {
    const state = get();
    if (state.status !== 'playing' || state.isTransitioning || state.isRoundTransitioning) return;

    const clicked = state.hands[targetId];
    if (!clicked) return;

    const prevTargetCount = clicked.fingerCount;
    const nextState = applyMove(
      state,
      {
        type: 'attack',
        player: state.currentPlayer,
        attackerId,
        targetId,
      },
      getRulesConfig(),
    );
    if (!nextState) {
      emitGameEvent('invalidAction', { reason: 'prohibited-attack' });
      return;
    }

    const token = state.matchGeneration;
    const actingPlayer = state.currentPlayer;
    const nextTargetCount = nextState.hands[targetId].fingerCount;
    const isFinalAttack = nextState.status !== 'playing';
    const slowScale = isFinalAttack && !useAppStore.getState().reducedMotion ? 0.25 : 1;

    if (isFinalAttack) {
      useCinematicStore.getState().startFinalAttackCinematic(attackerId, targetId);
    }

    set({
      selectedHandId: null,
      targetHandId: null,
      interactionMode: 'idle',
      hoveredHandId: null,
      isTransitioning: true,
      isAiThinking: false,
    });

    emitGameEvent('attackStarted', {
      attackerId,
      targetId,
      player: actingPlayer,
    });

    handAnimationCoordinator.runAttackSequence({
      attackerId,
      targetId,
      timeScale: slowScale,
      isKnockout: nextTargetCount === 0,
      onContact: () => {
        if (get().matchGeneration !== token) return;
        set({ hands: nextState.hands });
        emitGameEvent('physicalContact', {
          attackerId,
          targetId,
          nextTargetCount,
        });
        emitGameEvent('fingerTransition', {
          handId: targetId,
          fromCount: prevTargetCount,
          toCount: nextTargetCount,
        });
        if (nextTargetCount === 0) {
          emitGameEvent('handEliminated', {
            handId: targetId,
            owner: clicked.owner,
          });
        }
        if (isFinalAttack) {
          const cur = get();
          useCinematicStore.getState().triggerImpactShake();
          if (nextState.status === 'draw') {
            const p1 = cur.scores.player1;
            const p2 = cur.scores.player2;
            const sub = cur.gameMode === 'pvc' ? `YOU ${p1} — ${p2} COMPUTER` : `P1 ${p1} — ${p2} P2`;
            useCinematicStore.getState().showLiveResult('ROUND DRAW', sub, {
              tone: 'neutral',
              variant: 'roundResult',
              holdDurationMs: 3250,
            });
          } else if (nextState.winner) {
            const rw = nextState.winner;
            const p1 = cur.scores.player1 + (rw === 'player1' ? 1 : 0);
            const p2 = cur.scores.player2 + (rw === 'player2' ? 1 : 0);
            const isMatchEnd = (rw === 'player1' ? p1 : p2) >= 2;
            const tone = rw === 'player1' || cur.gameMode === 'local' ? 'win' : 'loss';
            const title = isMatchEnd
              ? cur.gameMode === 'pvc'
                ? rw === 'player1'
                  ? 'MATCH WON'
                  : 'MATCH LOST'
                : `${rw === 'player1' ? 'PLAYER 1' : 'PLAYER 2'} WINS`
              : cur.gameMode === 'pvc'
                ? rw === 'player1'
                  ? 'ROUND WON'
                  : 'ROUND LOST'
                : `${rw === 'player1' ? 'PLAYER 1' : 'PLAYER 2'} WINS ROUND ${cur.roundNumber}`;
            const sub = isMatchEnd
              ? `FINAL SCORE: ${p1} — ${p2}`
              : cur.gameMode === 'pvc'
                ? `YOU ${p1} — ${p2} COMPUTER`
                : `P1 ${p1} — ${p2} P2`;
            useCinematicStore.getState().showLiveResult(title, sub, {
              tone,
              variant: isMatchEnd ? 'matchResult' : 'roundResult',
              holdDurationMs: isMatchEnd
                ? tone === 'loss'
                  ? 4700
                  : 4550
                : tone === 'loss'
                  ? 3350
                  : 3250,
            });
          }
        }
      },
      onDeskContact: () => {
        if (get().matchGeneration !== token) return;
        emitGameEvent('deskContact', { handId: attackerId });
      },
      onComplete: () => {
        if (get().matchGeneration !== token) return;
        set({
          ...nextState,
          isTransitioning: false,
          hoveredHandId: null,
        });
        emitGameEvent('turnCompleted', {
          nextPlayer: nextState.currentPlayer,
          turnNumber: nextState.turnNumber,
        });
        if (nextState.status !== 'playing') {
          handleRoundEnded(nextState, token, isFinalAttack);
          return;
        }
        scheduleComputerTurnIfNeeded();
      },
    });
  };

  const executeSplitMove = (left: number, right: number) => {
    const state = get();
    if (state.status !== 'playing' || state.isTransitioning || state.isRoundTransitioning) return;

    const nextState = applyMove(
      state,
      {
        type: 'split',
        player: state.currentPlayer,
        left,
        right,
      },
      getRulesConfig(),
    );
    if (!nextState) return;

    const token = state.matchGeneration;
    const actingPlayer = state.currentPlayer;
    const [leftId, rightId] = PLAYER_HAND_IDS[actingPlayer];
    const prevLeft = state.hands[leftId].fingerCount;
    const prevRight = state.hands[rightId].fingerCount;
    const seat = actingPlayer === 'player1' ? 'near' : 'far';

    set({
      selectedHandId: null,
      targetHandId: null,
      interactionMode: 'idle',
      hoveredHandId: null,
      isTransitioning: true,
      isAiThinking: false,
    });

    emitGameEvent('splitStarted', { player: actingPlayer, left, right });
    useCinematicStore.getState().startSplitCinematic(actingPlayer);
    const splitScale = useAppStore.getState().reducedMotion ? 1 : 0.42;

    handAnimationCoordinator.runSplitSequence({
      leftId,
      rightId,
      seat,
      timeScale: splitScale,
      onRedistribute: () => {
        if (get().matchGeneration !== token) return;
        set({ hands: nextState.hands });
        useCinematicStore.getState().triggerImpactShake();
        useCinematicStore.getState().showLiveResult('SPLIT', '', {
          tone: 'neutral',
          variant: 'split',
          holdDurationMs: 1220,
        });
        emitGameEvent('splitPalmContact', { player: actingPlayer, left, right });
        emitGameEvent('fingerTransition', {
          handId: leftId,
          fromCount: prevLeft,
          toCount: left,
        });
        emitGameEvent('fingerTransition', {
          handId: rightId,
          fromCount: prevRight,
          toCount: right,
        });
        if (prevLeft === 0 && left > 0) {
          emitGameEvent('handRevived', {
            handId: leftId,
            owner: actingPlayer,
            toCount: left,
          });
        }
        if (prevRight === 0 && right > 0) {
          emitGameEvent('handRevived', {
            handId: rightId,
            owner: actingPlayer,
            toCount: right,
          });
        }
      },
      onDeskContact: () => {
        if (get().matchGeneration !== token) return;
        emitGameEvent('deskContact', { handId: leftId });
      },
      onComplete: () => {
        if (get().matchGeneration !== token) return;
        useCinematicStore.getState().endSplitCinematic();
        const curMode = get().gameMode;
        const extraTurn = getRulesConfig().splitGrantsExtraTurn;
        const feedback = extraTurn
          ? actingPlayer === 'player1'
            ? 'EXTRA TURN — YOUR MOVE'
            : "EXTRA TURN — COMPUTER'S MOVE"
          : curMode === 'pvc'
            ? actingPlayer === 'player1'
              ? "SPLIT — COMPUTER'S TURN"
              : 'SPLIT — YOUR TURN'
            : actingPlayer === 'player1'
              ? "SPLIT — PLAYER 2'S TURN"
              : "SPLIT — PLAYER 1'S TURN";

        set({
          ...nextState,
          isTransitioning: false,
          hoveredHandId: null,
          splitFeedbackText: feedback,
        });
        if (splitFeedbackTimer) clearTimeout(splitFeedbackTimer);
        splitFeedbackTimer = setTimeout(() => {
          splitFeedbackTimer = null;
          if (get().matchGeneration === token) {
            set({ splitFeedbackText: null });
          }
        }, 2200);

        emitGameEvent('splitCompleted', { player: actingPlayer, left, right });
        emitGameEvent('turnCompleted', {
          nextPlayer: nextState.currentPlayer,
          turnNumber: nextState.turnNumber,
        });
        if (nextState.status !== 'playing') {
          handleRoundEnded(nextState, token, false);
          return;
        }
        scheduleComputerTurnIfNeeded();
      },
    });
  };

  const scheduleComputerTurnIfNeeded = () => {
    clearAiTimer();
    const state = get();
    const app = useAppStore.getState();
    if (
      app.screen !== 'playing' ||
      app.isPaused ||
      app.isEnteringMatch ||
      state.gameMode !== 'pvc' ||
      state.status !== 'playing' ||
      state.currentPlayer !== 'player2' ||
      state.isTransitioning
    ) {
      return;
    }

    const token = state.matchGeneration;
    const delayMs =
      AI_TIMING.minDelayMs +
      Math.random() * (AI_TIMING.maxDelayMs - AI_TIMING.minDelayMs);

    set({ isAiThinking: true });

    aiThinkingTimer = setTimeout(() => {
      aiThinkingTimer = null;
      const current = get();
      const curApp = useAppStore.getState();
      if (
        curApp.screen !== 'playing' ||
        curApp.isPaused ||
        curApp.isEnteringMatch ||
        current.matchGeneration !== token ||
        current.gameMode !== 'pvc' ||
        current.status !== 'playing' ||
        current.currentPlayer !== 'player2' ||
        current.isTransitioning
      ) {
        return;
      }

      const decision = chooseComputerMove(current, current.difficulty);
      if (!decision) {
        // No legal moves available (e.g. 4-4 vs 4-4 deadlock): stop safely
        set({ isAiThinking: false, lastAiDecision: null });
        return;
      }

      // Re-check generation & state before dispatching move
      const latest = get();
      if (
        latest.matchGeneration !== token ||
        latest.status !== 'playing' ||
        latest.currentPlayer !== 'player2'
      ) {
        return;
      }

      set({ lastAiDecision: decision });

      if (decision.move.type === 'attack') {
        executeAttackMove(decision.move.attackerId, decision.move.targetId);
      } else {
        executeSplitMove(decision.move.left, decision.move.right);
      }
    }, delayMs);
  };

  const initialStarter = pickRandomStarter();

  return {
    ...createInitialGameState(initialStarter),
    gameMode: 'pvc',
    difficulty: 'medium',
    isAiThinking: false,
    isOnlineMovePending: false,
    lastAiDecision: null,
    hoveredHandId: null,
    matchGeneration: 0,
    roundNumber: 1,
    scores: { player1: 0, player2: 0 },
    roundStarter: initialStarter,
    matchWinner: null,
    isMatchResultOpen: false,
    isRoundTransitioning: false,
    roundBannerText: null,
    splitFeedbackText: null,

    scheduleComputerTurnIfNeeded,

    cancelPendingAi: () => {
      clearAiTimer();
      set({ isAiThinking: false });
    },

    setOnlineMovePending: (pending) => set({ isOnlineMovePending: pending }),
    setOnlineAnimationLock: (locked) => set({ isTransitioning: locked }),
    setOnlineSplitFeedback: (text) => set({ splitFeedbackText: text }),
    commitOnlineVisualHands: (hands) => set({ hands }),

    applyOnlineMatchSnapshot: ({
      game,
      roundNumber,
      roundStarter,
      scores,
      matchWinner,
      isRoundTransitioning,
    }) => {
      clearAiTimer();
      clearRoundTimers();
      set((state) => ({
        ...game,
        gameMode: 'online',
        isAiThinking: false,
        isOnlineMovePending: false,
        lastAiDecision: null,
        hoveredHandId: null,
        matchGeneration: state.matchGeneration + 1,
        roundNumber,
        scores,
        roundStarter,
        matchWinner,
        isRoundTransitioning,
        roundBannerText: null,
        splitFeedbackText: null,
        isTransitioning: false,
      }));
    },

    syncOnlineAuthorityMetadata: ({
      currentPlayer,
      status,
      winner,
      turnNumber,
      scores,
      matchWinner,
      isRoundTransitioning,
    }) => {
      set({
        currentPlayer,
        status,
        winner,
        turnNumber,
        scores,
        matchWinner,
        isRoundTransitioning,
        isOnlineMovePending: false,
      });
    },

    applyOnlineMoveOutcome: ({ game, scores, matchWinner }) => {
      set({
        ...game,
        scores,
        matchWinner,
        isTransitioning: false,
        isOnlineMovePending: false,
        hoveredHandId: null,
        isRoundTransitioning: game.status !== 'playing' && matchWinner === null,
      });
    },

    applyOnlineTurnTimeout: ({ nextPlayer, turnNumber }) => {
      set({
        currentPlayer: nextPlayer,
        turnNumber,
        selectedHandId: null,
        targetHandId: null,
        interactionMode: 'idle',
        hoveredHandId: null,
        isOnlineMovePending: false,
      });
    },

    applyOnlineMatchEnded: ({ winner, scores }) => {
      set({
        status: 'won',
        winner,
        matchWinner: winner,
        scores,
        isTransitioning: false,
        isRoundTransitioning: true,
        isOnlineMovePending: false,
        selectedHandId: null,
        targetHandId: null,
        interactionMode: 'idle',
        hoveredHandId: null,
      });
    },

    setGameMode: (mode) => {
      clearAiTimer();
      clearRoundTimers();
      handAnimationCoordinator.cancelAll();
      const starter = pickRandomStarter();
      set((state) => ({
        ...createInitialGameState(starter),
        gameMode: mode,
        difficulty: state.difficulty,
        isAiThinking: false,
        lastAiDecision: null,
        hoveredHandId: null,
        matchGeneration: state.matchGeneration + 1,
        roundNumber: 1,
        scores: { player1: 0, player2: 0 },
        roundStarter: starter,
        matchWinner: null,
        isMatchResultOpen: false,
        isRoundTransitioning: false,
        roundBannerText: null,
        splitFeedbackText: null,
      }));
    },

    setDifficulty: (difficulty) => {
      clearAiTimer();
      clearRoundTimers();
      handAnimationCoordinator.cancelAll();
      const starter = pickRandomStarter();
      set((state) => ({
        ...createInitialGameState(starter),
        gameMode: state.gameMode,
        difficulty,
        isAiThinking: false,
        lastAiDecision: null,
        hoveredHandId: null,
        matchGeneration: state.matchGeneration + 1,
        roundNumber: 1,
        scores: { player1: 0, player2: 0 },
        roundStarter: starter,
        matchWinner: null,
        isMatchResultOpen: false,
        isRoundTransitioning: false,
        roundBannerText: null,
        splitFeedbackText: null,
      }));
    },

    setHoveredHand: (id) => set({ hoveredHandId: id }),

    clearSelection: () => {
      const state = get();
      if (state.status !== 'playing' || state.isTransitioning) return;
      if (state.gameMode !== 'local' && state.currentPlayer === 'player2') return;
      if (state.selectedHandId === null && state.interactionMode === 'idle') return;
      set({
        selectedHandId: null,
        targetHandId: null,
        interactionMode: 'idle',
      });
    },

    clickHand: (id) => {
      const state = get();
      const app = useAppStore.getState();
      if (app.screen !== 'playing' || app.isPaused || app.isEnteringMatch) return;
      if (
        state.status !== 'playing' ||
        state.isTransitioning ||
        state.isRoundTransitioning ||
        state.matchWinner !== null ||
        state.isAiThinking ||
        state.isOnlineMovePending
      ) {
        return;
      }
      if (state.gameMode !== 'local' && state.currentPlayer === 'player2') return;

      const clicked = state.hands[id];
      if (!clicked) return;

      if (clicked.owner === state.currentPlayer) {
        if (!isHandActive(clicked)) return;

        if (state.selectedHandId === id && state.interactionMode === 'targeting') {
          set({
            selectedHandId: null,
            targetHandId: null,
            interactionMode: 'idle',
          });
        } else {
          set({
            selectedHandId: id,
            targetHandId: null,
            interactionMode: 'targeting',
          });
          emitGameEvent('handSelected', { handId: id, player: state.currentPlayer });
        }
        return;
      }

      if (state.interactionMode === 'targeting' && state.selectedHandId !== null) {
        if (state.gameMode === 'online') {
          onlineMoveHandler?.({
            type: 'attack',
            player: state.currentPlayer,
            attackerId: state.selectedHandId,
            targetId: id,
          });
          return;
        }
        executeAttackMove(state.selectedHandId, id);
      }
    },

    performEqualSplit: () => {
      const state = get();
      const app = useAppStore.getState();
      if (app.screen !== 'playing' || app.isPaused || app.isEnteringMatch) return;
      if (
        state.status !== 'playing' ||
        state.isTransitioning ||
        state.isRoundTransitioning ||
        state.matchWinner !== null ||
        state.isAiThinking ||
        state.isOnlineMovePending
      ) {
        return;
      }
      if (state.gameMode !== 'local' && state.currentPlayer === 'player2') return;

      const [option] = getValidSplitOptions(state);
      if (!option) return;

      if (state.gameMode === 'online') {
        onlineMoveHandler?.({
          type: 'split',
          player: state.currentPlayer,
          left: option.left,
          right: option.right,
        });
        return;
      }

      executeSplitMove(option.left, option.right);
    },

    restartMatch: () => {
      if (get().gameMode === 'online') return;
      clearAiTimer();
      clearRoundTimers();
      handAnimationCoordinator.cancelAll();
      useCinematicStore.getState().cancelAllCinematics();
      useAppStore.getState().setPaused(false);
      useAppStore.getState().setEnteringMatch(true);
      const starter = pickRandomStarter();
      let newToken = 0;
      let mode: GameMode = 'pvc';
      let diff: Difficulty = 'medium';
      set((state) => {
        newToken = state.matchGeneration + 1;
        mode = state.gameMode;
        diff = state.difficulty;
        return {
          ...createInitialGameState(starter),
          gameMode: state.gameMode,
          difficulty: state.difficulty,
          isAiThinking: false,
          lastAiDecision: null,
          hoveredHandId: null,
          matchGeneration: newToken,
          roundNumber: 1,
          scores: { player1: 0, player2: 0 },
          roundStarter: starter,
          matchWinner: null,
          isMatchResultOpen: false,
          isRoundTransitioning: false,
          roundBannerText: null,
          splitFeedbackText: null,
        };
      });
      handAnimationCoordinator.runMatchIntroEntrance();
      useCinematicStore.getState().startMatchIntro(
        {
          eyebrow: mode === 'pvc' ? `VS COMPUTER · ${diff.toUpperCase()}` : 'LOCAL TWO PLAYER',
          title: 'ROUND 1',
          subtitle: getStarterSubtitle(starter, mode),
        },
        () => {
          if (get().matchGeneration !== newToken) return;
          useAppStore.getState().setEnteringMatch(false);
          scheduleComputerTurnIfNeeded();
        },
        'roundIntro',
      );
    },

    pauseMatch: () => {
      clearAiTimer();
      set({ isAiThinking: false, hoveredHandId: null });
      useAppStore.getState().setPaused(true);
    },

    resumeMatch: () => {
      useAppStore.getState().setPaused(false);
      scheduleComputerTurnIfNeeded();
    },

    exitToMainMenu: () => {
      exitToMainMenuInternal(false);
    },
  };
});
