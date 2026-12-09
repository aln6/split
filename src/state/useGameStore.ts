import { create } from 'zustand';
import {
  applyMove,
  createInitialGameState,
  DEFAULT_RULES_CONFIG,
  GameState,
  getOpponent,
  getValidSplitOptions,
  HandId,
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

export type GameMode = 'pvc' | 'local';

export const AI_TIMING = {
  minDelayMs: 520,
  maxDelayMs: 1120,
} as const;

interface GameStoreState extends GameState {
  gameMode: GameMode;
  difficulty: Difficulty;
  isAiThinking: boolean;
  lastAiDecision: AiDecisionResult | null;
  hoveredHandId: HandId | null;
  matchGeneration: number;
  roundNumber: number;
  scores: { player1: number; player2: number };
  roundStarter: PlayerId;
  matchWinner: PlayerId | null;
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

export const useGameStore = create<GameStoreState>((set, get) => {
  const getRulesConfig = () => {
    const s = get();
    return {
      ...DEFAULT_RULES_CONFIG,
      splitGrantsExtraTurn: s.gameMode === 'pvc' && s.difficulty !== 'hard',
    };
  };

  const handleRoundEnded = (nextState: GameState, token: number) => {
    const cur = get();
    if (cur.matchGeneration !== token) return;

    if (nextState.status === 'draw') {
      set({
        ...nextState,
        isTransitioning: false,
        isRoundTransitioning: true,
        roundBannerText: 'ROUND DRAW — PLAY AGAIN',
        hoveredHandId: null,
      });
      const delay = useAppStore.getState().reducedMotion ? 250 : 2000;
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
        scheduleComputerTurnIfNeeded();
      }, delay);
      return;
    }

    const roundWinner = nextState.winner;
    if (!roundWinner) return;

    const nextScores = {
      player1: cur.scores.player1 + (roundWinner === 'player1' ? 1 : 0),
      player2: cur.scores.player2 + (roundWinner === 'player2' ? 1 : 0),
    };

    if (nextScores[roundWinner] >= 2) {
      set({
        ...nextState,
        scores: nextScores,
        matchWinner: roundWinner,
        isTransitioning: false,
        isRoundTransitioning: false,
        roundBannerText: null,
        hoveredHandId: null,
      });
      emitGameEvent('matchCompleted', {
        status: 'won',
        winner: roundWinner,
        turnNumber: nextState.turnNumber,
      });
      const wonByP1 = roundWinner === 'player1';
      const isDefeat = cur.gameMode === 'pvc' && !wonByP1;
      useCinematicStore.getState().startResultCinematic(isDefeat ? 'defeat' : 'victory');
      handAnimationCoordinator.runVictoryGesture(roundWinner);
      return;
    }

    const winLabel =
      cur.gameMode === 'pvc'
        ? roundWinner === 'player1'
          ? 'ROUND WON'
          : 'ROUND LOST'
        : `${roundWinner === 'player1' ? 'PLAYER 1' : 'PLAYER 2'} WINS ROUND ${cur.roundNumber}`;

    set({
      ...nextState,
      scores: nextScores,
      isTransitioning: false,
      isRoundTransitioning: true,
      roundBannerText: winLabel,
      hoveredHandId: null,
    });

    const reduced = useAppStore.getState().reducedMotion;
    const nextRoundNum = cur.roundNumber + 1;
    const nextStarter = getOpponent(cur.roundStarter);
    const nextBanner =
      nextScores.player1 === 1 && nextScores.player2 === 1
        ? 'FINAL ROUND'
        : `ROUND ${nextRoundNum}`;

    roundTransitionTimer = setTimeout(() => {
      roundTransitionTimer = null;
      if (get().matchGeneration !== token) return;
      set({ roundBannerText: nextBanner });
      roundTransitionTimer = setTimeout(() => {
        roundTransitionTimer = null;
        if (get().matchGeneration !== token) return;
        set({
          ...createInitialGameState(nextStarter),
          roundNumber: nextRoundNum,
          roundStarter: nextStarter,
          isRoundTransitioning: false,
          roundBannerText: null,
          splitFeedbackText: null,
          hoveredHandId: null,
        });
        scheduleComputerTurnIfNeeded();
      }, reduced ? 150 : 1000);
    }, reduced ? 150 : 1150);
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
          handleRoundEnded(nextState, token);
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
    useCinematicStore.getState().triggerSplitFocus(actingPlayer);

    handAnimationCoordinator.runSplitSequence({
      leftId,
      rightId,
      seat,
      onRedistribute: () => {
        if (get().matchGeneration !== token) return;
        set({ hands: nextState.hands });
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
          handleRoundEnded(nextState, token);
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
    lastAiDecision: null,
    hoveredHandId: null,
    matchGeneration: 0,
    roundNumber: 1,
    scores: { player1: 0, player2: 0 },
    roundStarter: initialStarter,
    matchWinner: null,
    isRoundTransitioning: false,
    roundBannerText: null,
    splitFeedbackText: null,

    scheduleComputerTurnIfNeeded,

    cancelPendingAi: () => {
      clearAiTimer();
      set({ isAiThinking: false });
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
        isRoundTransitioning: false,
        roundBannerText: null,
        splitFeedbackText: null,
      }));
    },

    setHoveredHand: (id) => set({ hoveredHandId: id }),

    clearSelection: () => {
      const state = get();
      if (state.status !== 'playing' || state.isTransitioning) return;
      if (state.gameMode === 'pvc' && state.currentPlayer === 'player2') return;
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
      if (state.status !== 'playing' || state.isTransitioning || state.isAiThinking) return;
      if (state.gameMode === 'pvc' && state.currentPlayer === 'player2') return;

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
        executeAttackMove(state.selectedHandId, id);
      }
    },

    performEqualSplit: () => {
      const state = get();
      const app = useAppStore.getState();
      if (app.screen !== 'playing' || app.isPaused || app.isEnteringMatch) return;
      if (state.status !== 'playing' || state.isTransitioning || state.isAiThinking) return;
      if (state.gameMode === 'pvc' && state.currentPlayer === 'player2') return;

      const [option] = getValidSplitOptions(state);
      if (!option) return;

      executeSplitMove(option.left, option.right);
    },

    restartMatch: () => {
      clearAiTimer();
      clearRoundTimers();
      handAnimationCoordinator.cancelAll();
      useCinematicStore.getState().cancelAllCinematics();
      useAppStore.getState().setPaused(false);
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
        isRoundTransitioning: false,
        roundBannerText: null,
        splitFeedbackText: null,
      }));
      scheduleComputerTurnIfNeeded();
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
      clearAiTimer();
      clearRoundTimers();
      handAnimationCoordinator.cancelAll();
      useCinematicStore.getState().cancelAllCinematics();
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
        isRoundTransitioning: false,
        roundBannerText: null,
        splitFeedbackText: null,
      }));
    },
  };
});
