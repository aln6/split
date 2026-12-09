import { create } from 'zustand';
import {
  applyMove,
  createInitialGameState,
  GameState,
  getValidSplitOptions,
  HandId,
  isHandActive,
  PLAYER_HAND_IDS,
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
}

let aiThinkingTimer: ReturnType<typeof setTimeout> | null = null;

function clearAiTimer() {
  if (aiThinkingTimer !== null) {
    clearTimeout(aiThinkingTimer);
    aiThinkingTimer = null;
  }
}

export const useGameStore = create<GameStoreState>((set, get) => {
  const executeAttackMove = (attackerId: HandId, targetId: HandId) => {
    const state = get();
    if (state.status !== 'playing' || state.isTransitioning) return;

    const clicked = state.hands[targetId];
    if (!clicked) return;

    const prevTargetCount = clicked.fingerCount;
    const nextState = applyMove(state, {
      type: 'attack',
      player: state.currentPlayer,
      attackerId,
      targetId,
    });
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
          emitGameEvent('matchCompleted', {
            status: nextState.status,
            winner: nextState.winner,
            turnNumber: nextState.turnNumber,
          });
          if (nextState.status === 'draw') {
            useCinematicStore.getState().startResultCinematic('draw');
          } else {
            const wonByP1 = nextState.winner === 'player1';
            const isDefeat = get().gameMode === 'pvc' && !wonByP1;
            useCinematicStore.getState().startResultCinematic(isDefeat ? 'defeat' : 'victory');
            if (nextState.winner) {
              handAnimationCoordinator.runVictoryGesture(nextState.winner);
            }
          }
          return;
        }
        scheduleComputerTurnIfNeeded();
      },
    });
  };

  const executeSplitMove = (left: number, right: number) => {
    const state = get();
    if (state.status !== 'playing' || state.isTransitioning) return;

    const nextState = applyMove(state, {
      type: 'split',
      player: state.currentPlayer,
      left,
      right,
    });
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
        set({
          ...nextState,
          isTransitioning: false,
          hoveredHandId: null,
        });
        emitGameEvent('splitCompleted', { player: actingPlayer, left, right });
        emitGameEvent('turnCompleted', {
          nextPlayer: nextState.currentPlayer,
          turnNumber: nextState.turnNumber,
        });
        if (nextState.status !== 'playing') {
          emitGameEvent('matchCompleted', {
            status: nextState.status,
            winner: nextState.winner,
            turnNumber: nextState.turnNumber,
          });
          if (nextState.status === 'draw') {
            useCinematicStore.getState().startResultCinematic('draw');
          } else {
            const wonByP1 = nextState.winner === 'player1';
            const isDefeat = get().gameMode === 'pvc' && !wonByP1;
            useCinematicStore.getState().startResultCinematic(isDefeat ? 'defeat' : 'victory');
            if (nextState.winner) {
              handAnimationCoordinator.runVictoryGesture(nextState.winner);
            }
          }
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

  return {
    ...createInitialGameState(),
    gameMode: 'pvc',
    difficulty: 'medium',
    isAiThinking: false,
    lastAiDecision: null,
    hoveredHandId: null,
    matchGeneration: 0,

    cancelPendingAi: () => {
      clearAiTimer();
      set({ isAiThinking: false });
    },

    setGameMode: (mode) => {
      clearAiTimer();
      handAnimationCoordinator.cancelAll();
      set((state) => ({
        ...createInitialGameState(),
        gameMode: mode,
        difficulty: state.difficulty,
        isAiThinking: false,
        lastAiDecision: null,
        hoveredHandId: null,
        matchGeneration: state.matchGeneration + 1,
      }));
    },

    setDifficulty: (difficulty) => {
      clearAiTimer();
      handAnimationCoordinator.cancelAll();
      set((state) => ({
        ...createInitialGameState(),
        gameMode: state.gameMode,
        difficulty,
        isAiThinking: false,
        lastAiDecision: null,
        hoveredHandId: null,
        matchGeneration: state.matchGeneration + 1,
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
      handAnimationCoordinator.cancelAll();
      useCinematicStore.getState().cancelAllCinematics();
      useAppStore.getState().setPaused(false);
      set((state) => ({
        ...createInitialGameState(),
        gameMode: state.gameMode,
        difficulty: state.difficulty,
        isAiThinking: false,
        lastAiDecision: null,
        hoveredHandId: null,
        matchGeneration: state.matchGeneration + 1,
      }));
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
      handAnimationCoordinator.cancelAll();
      useCinematicStore.getState().cancelAllCinematics();
      useAppStore.getState().setPaused(false);
      useAppStore.getState().setEnteringMatch(false);
      useAppStore.getState().setScreen('main');
      set((state) => ({
        ...createInitialGameState(),
        gameMode: state.gameMode,
        difficulty: state.difficulty,
        isAiThinking: false,
        lastAiDecision: null,
        hoveredHandId: null,
        matchGeneration: state.matchGeneration + 1,
      }));
    },
  };
});
