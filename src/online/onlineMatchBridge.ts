import { emitGameEvent } from '../audio/gameEvents';
import { useCinematicStore } from '../cinematics/cinematicStore';
import {
  projectGameStateForPerspective,
  toCanonicalMove,
  toVisualMove,
  toVisualPlayer,
} from '../game/perspective';
import {
  GameMove,
  getOpponent,
  isValidAttack,
  isValidSplit,
  PLAYER_HAND_IDS,
  PlayerId,
} from '../game/rules';
import {
  RoomPhase,
  RoomSnapshotPayload,
  ServerWsMessage,
} from '../game/protocol';
import { handAnimationCoordinator } from '../hands/animationCoordinator';
import { useAppStore } from '../state/useAppStore';
import {
  registerOnlineMoveHandler,
  useGameStore,
} from '../state/useGameStore';
import { roomSocketClient } from './roomSocketClient';

interface BridgeState {
  activeMatchId: string | null;
  activeRoundId: string | null;
  youRole: PlayerId;
  serverPhase: RoomPhase;
  lastAppliedRevision: number;
  lastAnimatedActionId: string | null;
  lastIntroRoundKey: string | null;
  localNickname: string;
  opponentNickname: string;
  serverClockOffsetMs: number;
  feedbackTimer: ReturnType<typeof setTimeout> | null;
  /** The end-of-match scene is playing, so the results card must wait */
  isFinishing: boolean;
  onMatchResultReady: (() => void) | null;
}

const bridge: BridgeState = {
  activeMatchId: null,
  activeRoundId: null,
  youRole: 'player1',
  serverPhase: 'waiting',
  lastAppliedRevision: 0,
  lastAnimatedActionId: null,
  lastIntroRoundKey: null,
  localNickname: 'You',
  opponentNickname: 'Opponent',
  serverClockOffsetMs: 0,
  feedbackTimer: null,
  isFinishing: false,
  onMatchResultReady: null,
};

let initialized = false;

function clearTimers(): void {
  if (bridge.feedbackTimer !== null) {
    clearTimeout(bridge.feedbackTimer);
    bridge.feedbackTimer = null;
  }
  bridge.isFinishing = false;
}

function generateActionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '').slice(0, 24);
  }
  return `act_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function projectScores(
  canonicalScores: { player1: number; player2: number },
  youRole: PlayerId,
): { player1: number; player2: number } {
  return youRole === 'player1'
    ? { ...canonicalScores }
    : { player1: canonicalScores.player2, player2: canonicalScores.player1 };
}

function setTransientSplitFeedback(text: string, durationMs = 2200): void {
  if (bridge.feedbackTimer !== null) {
    clearTimeout(bridge.feedbackTimer);
  }
  useGameStore.getState().setOnlineSplitFeedback(text);
  bridge.feedbackTimer = setTimeout(() => {
    bridge.feedbackTimer = null;
    if (useGameStore.getState().gameMode === 'online') {
      useGameStore.getState().setOnlineSplitFeedback(null);
    }
  }, durationMs);
}

export function getOnlineClockOffsetMs(): number {
  return bridge.serverClockOffsetMs;
}

export function resetOnlineMatchBridge(): void {
  clearTimers();
  bridge.activeMatchId = null;
  bridge.activeRoundId = null;
  bridge.youRole = 'player1';
  bridge.serverPhase = 'waiting';
  bridge.lastAppliedRevision = 0;
  bridge.lastAnimatedActionId = null;
  bridge.lastIntroRoundKey = null;
  bridge.localNickname = 'You';
  bridge.opponentNickname = 'Opponent';
}

export function registerOnlineMatchResultCallback(fn: () => void): void {
  bridge.onMatchResultReady = fn;
}

/** Lets the win/loss cinematic breathe, then hands over to the results panel. */
function scheduleMatchResult(youWon: boolean): void {
  useCinematicStore.getState().startMatchFinishCinematic(youWon ? 'victory' : 'defeat', () => {
    bridge.isFinishing = false;
    bridge.onMatchResultReady?.();
  });
  bridge.isFinishing = true;
}

export function ensureOnlineBridgeRegistered(): void {
  if (initialized) return;
  initialized = true;

  registerOnlineMoveHandler((visualMove: GameMove) => {
    const gs = useGameStore.getState();
    if (gs.gameMode !== 'online' || gs.isOnlineMovePending || gs.isTransitioning) {
      return;
    }
    if (bridge.serverPhase !== 'playing') return;
    if (!bridge.activeMatchId || !bridge.activeRoundId) return;

    // Local pre-flight rule validation (server remains authoritative)
    if (visualMove.type === 'attack') {
      if (!isValidAttack(gs, visualMove.attackerId, visualMove.targetId)) {
        emitGameEvent('invalidAction', { reason: 'prohibited-attack' });
        return;
      }
    } else if (!isValidSplit(gs, visualMove.left, visualMove.right)) {
      emitGameEvent('invalidAction', { reason: 'invalid-split' });
      return;
    }

    const canonicalMove = toCanonicalMove(visualMove, bridge.youRole);
    const actionId = generateActionId();

    gs.setOnlineMovePending(true);
    gs.clearSelection();

    const sent = roomSocketClient.send({
      type: 'submit_move',
      actionId,
      matchId: bridge.activeMatchId,
      roundId: bridge.activeRoundId,
      expectedRevision: bridge.lastAppliedRevision,
      move: canonicalMove,
    });

    if (!sent) {
      useGameStore.getState().setOnlineMovePending(false);
    }
  });
}

function playRoundIntroIfNeeded(params: {
  roundId: string;
  roundNumber: number;
  visualStarter: PlayerId;
  visualScores: { player1: number; player2: number };
}): void {
  if (bridge.lastIntroRoundKey === params.roundId) {
    return;
  }
  bridge.lastIntroRoundKey = params.roundId;

  const isFinalRound =
    params.visualScores.player1 === 1 && params.visualScores.player2 === 1;
  const oppUpper = bridge.opponentNickname.toUpperCase();
  const app = useAppStore.getState();
  app.setEnteringMatch(true);

  // A replayed draw is also round 1, but gets the short intro the server allows for
  const isMatchOpening = params.roundId.endsWith('-r1');
  handAnimationCoordinator.runMatchIntroEntrance(isMatchOpening);
  useCinematicStore.getState().startMatchIntro(
    {
      eyebrow:
        params.roundNumber === 1
          ? `ONLINE MATCH · VS ${oppUpper}`
          : isFinalRound
            ? `DECIDING ROUND · ${params.visualScores.player1} — ${params.visualScores.player2}`
            : `YOU ${params.visualScores.player1} — ${params.visualScores.player2} ${oppUpper}`,
      title: isFinalRound ? 'FINAL ROUND' : `ROUND ${params.roundNumber}`,
      subtitle:
        params.visualStarter === 'player1'
          ? 'YOU START FIRST'
          : `${oppUpper} STARTS FIRST`,
      isFinalRound,
      versus: {
        eyebrow: 'BEST OF 3',
        title: `VS ${oppUpper}`,
        subtitle: 'ONLINE MATCH',
      },
    },
    () => {
      if (useGameStore.getState().gameMode !== 'online') return;
      useAppStore.getState().setEnteringMatch(false);
    },
    isMatchOpening ? 'matchIntro' : 'roundIntro',
    // The server decides when play starts, for both players at once
    false,
  );
}

function enterPlayingSceneIfNeeded(): void {
  const app = useAppStore.getState();
  if (app.screen !== 'playing') {
    app.setPaused(false);
    app.setScreen('playing');
  }
}

export function handleOnlineBridgeMessage(msg: ServerWsMessage): void {
  ensureOnlineBridgeRegistered();

  if ('serverNowMs' in msg && typeof msg.serverNowMs === 'number') {
    bridge.serverClockOffsetMs = msg.serverNowMs - Date.now();
  }

  switch (msg.type) {
    case 'room_snapshot': {
      handleRoomSnapshot(msg.snapshot);
      return;
    }

    case 'round_started': {
      const matchId = msg.matchId;
      const roundId = msg.roundId;
      if (
        bridge.activeMatchId === matchId &&
        bridge.activeRoundId === roundId &&
        msg.stateRevision <= bridge.lastAppliedRevision
      ) {
        return;
      }

      clearTimers();
      handAnimationCoordinator.cancelAll();
      useCinematicStore.getState().cancelAllCinematics();
      if (bridge.activeMatchId !== matchId) {
        // Rematch: drop any menu left open from the previous match
        useAppStore.getState().setPaused(false);
      }

      bridge.activeMatchId = matchId;
      bridge.activeRoundId = roundId;
      bridge.lastAppliedRevision = msg.stateRevision;
      bridge.lastAnimatedActionId = null;
      bridge.serverPhase = 'intro';

      const projectedGame = projectGameStateForPerspective(msg.game, bridge.youRole);
      const visualScores = projectScores(msg.scores, bridge.youRole);
      const visualStarter = toVisualPlayer(msg.roundStarter, bridge.youRole);

      useGameStore.getState().applyOnlineMatchSnapshot({
        game: projectedGame,
        roundNumber: msg.roundNumber,
        roundStarter: visualStarter,
        scores: visualScores,
        matchWinner: null,
        isRoundTransitioning: false,
      });

      enterPlayingSceneIfNeeded();
      playRoundIntroIfNeeded({
        roundId,
        roundNumber: msg.roundNumber,
        visualStarter,
        visualScores,
      });
      return;
    }

    case 'move_accepted': {
      if (
        msg.actionId === bridge.lastAnimatedActionId ||
        msg.stateRevision <= bridge.lastAppliedRevision
      ) {
        return;
      }
      bridge.lastAnimatedActionId = msg.actionId;
      bridge.lastAppliedRevision = msg.stateRevision;
      bridge.serverPhase = msg.phase;

      const gs = useGameStore.getState();
      gs.setOnlineMovePending(false);

      const visualMove = toVisualMove(msg.move, bridge.youRole);
      const projectedGame = projectGameStateForPerspective(msg.game, bridge.youRole);
      const visualScores = projectScores(msg.scores, bridge.youRole);
      const visualMatchWinner = msg.matchWinner
        ? toVisualPlayer(msg.matchWinner, bridge.youRole)
        : null;

      const matchIdAtDispatch = bridge.activeMatchId;
      const roundIdAtDispatch = bridge.activeRoundId;
      const prevHands = gs.hands;
      const reduced = useAppStore.getState().reducedMotion;

      gs.setOnlineAnimationLock(true);

      if (visualMove.type === 'attack') {
        const prevTargetCount = prevHands[visualMove.targetId].fingerCount;
        const nextTargetCount = projectedGame.hands[visualMove.targetId].fingerCount;
        const isFinalAttack = msg.isFinalAttack;
        const slowScale = isFinalAttack && !reduced ? 0.25 : 1;

        if (isFinalAttack) {
          useCinematicStore
            .getState()
            .startFinalAttackCinematic(visualMove.attackerId, visualMove.targetId);
        }

        emitGameEvent('attackStarted', {
          attackerId: visualMove.attackerId,
          targetId: visualMove.targetId,
          player: visualMove.player,
        });

        handAnimationCoordinator.runAttackSequence({
          attackerId: visualMove.attackerId,
          targetId: visualMove.targetId,
          timeScale: slowScale,
          isKnockout: nextTargetCount === 0,
          onContact: () => {
            if (bridge.activeMatchId !== matchIdAtDispatch || bridge.activeRoundId !== roundIdAtDispatch) {
              return;
            }
            useGameStore.getState().commitOnlineVisualHands(projectedGame.hands);
            emitGameEvent('physicalContact', {
              attackerId: visualMove.attackerId,
              targetId: visualMove.targetId,
              nextTargetCount,
            });
            emitGameEvent('fingerTransition', {
              handId: visualMove.targetId,
              fromCount: prevTargetCount,
              toCount: nextTargetCount,
            });
            if (nextTargetCount === 0) {
              emitGameEvent('handEliminated', {
                handId: visualMove.targetId,
                owner: projectedGame.hands[visualMove.targetId].owner,
              });
            }
            if (isFinalAttack) {
              useCinematicStore.getState().triggerImpactShake();
              const oppUpper = bridge.opponentNickname.toUpperCase();
              if (projectedGame.status === 'draw') {
                useCinematicStore.getState().showLiveResult(
                  'ROUND DRAW',
                  `YOU ${visualScores.player1} — ${visualScores.player2} ${oppUpper}`,
                  { tone: 'neutral', variant: 'roundResult', holdDurationMs: 3250 },
                );
              } else if (projectedGame.winner) {
                const youWonRound = projectedGame.winner === 'player1';
                const isMatchEnd = visualMatchWinner !== null;
                const tone = youWonRound ? 'win' : 'loss';
                const title = isMatchEnd
                  ? youWonRound
                    ? 'MATCH WON'
                    : 'MATCH LOST'
                  : youWonRound
                    ? 'ROUND WON'
                    : 'ROUND LOST';
                const sub = isMatchEnd
                  ? `FINAL SCORE: ${visualScores.player1} — ${visualScores.player2}`
                  : `YOU ${visualScores.player1} — ${visualScores.player2} ${oppUpper}`;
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
            if (bridge.activeMatchId !== matchIdAtDispatch) return;
            emitGameEvent('deskContact', { handId: visualMove.attackerId });
          },
          onComplete: () => {
            if (bridge.activeMatchId !== matchIdAtDispatch || bridge.activeRoundId !== roundIdAtDispatch) {
              return;
            }
            const curGame = useGameStore.getState();
            curGame.applyOnlineMoveOutcome({
              game: projectedGame,
              scores: visualScores,
              matchWinner: visualMatchWinner,
            });
            emitGameEvent('turnCompleted', {
              nextPlayer: projectedGame.currentPlayer,
              turnNumber: projectedGame.turnNumber,
            });

            if (isFinalAttack) {
              if (projectedGame.status === 'draw') {
                useCinematicStore.getState().transitionToRoundOutcome('draw');
              } else if (projectedGame.winner) {
                const youWonRound = projectedGame.winner === 'player1';
                useCinematicStore
                  .getState()
                  .transitionToRoundOutcome(youWonRound ? 'victory' : 'defeat');
                if (visualMatchWinner !== null) {
                  handAnimationCoordinator.runMatchEndGesture(visualMatchWinner);
                } else if (youWonRound) {
                  handAnimationCoordinator.runVictoryGesture('player1');
                }
                if (visualMatchWinner !== null) {
                  emitGameEvent('matchCompleted', {
                    status: 'won',
                    winner: visualMatchWinner,
                    turnNumber: projectedGame.turnNumber,
                  });
                }
              }
            }
          },
        });
      } else {
        const [leftId, rightId] = PLAYER_HAND_IDS[visualMove.player];
        const prevLeft = prevHands[leftId].fingerCount;
        const prevRight = prevHands[rightId].fingerCount;
        const seat = visualMove.player === 'player1' ? 'near' : 'far';
        const splitScale = reduced ? 1 : 0.42;

        emitGameEvent('splitStarted', {
          player: visualMove.player,
          left: visualMove.left,
          right: visualMove.right,
        });
        useCinematicStore.getState().startSplitCinematic(visualMove.player);

        handAnimationCoordinator.runSplitSequence({
          leftId,
          rightId,
          seat,
          timeScale: splitScale,
          onRedistribute: () => {
            if (bridge.activeMatchId !== matchIdAtDispatch || bridge.activeRoundId !== roundIdAtDispatch) {
              return;
            }
            useGameStore.getState().commitOnlineVisualHands(projectedGame.hands);
            useCinematicStore.getState().triggerImpactShake();
            useCinematicStore.getState().showLiveResult('SPLIT', '', {
              tone: 'neutral',
              variant: 'split',
              holdDurationMs: 1220,
            });
            emitGameEvent('splitPalmContact', {
              player: visualMove.player,
              left: visualMove.left,
              right: visualMove.right,
            });
            emitGameEvent('fingerTransition', {
              handId: leftId,
              fromCount: prevLeft,
              toCount: visualMove.left,
            });
            emitGameEvent('fingerTransition', {
              handId: rightId,
              fromCount: prevRight,
              toCount: visualMove.right,
            });
            if (prevLeft === 0 && visualMove.left > 0) {
              emitGameEvent('handRevived', {
                handId: leftId,
                owner: visualMove.player,
                toCount: visualMove.left,
              });
            }
            if (prevRight === 0 && visualMove.right > 0) {
              emitGameEvent('handRevived', {
                handId: rightId,
                owner: visualMove.player,
                toCount: visualMove.right,
              });
            }
          },
          onDeskContact: () => {
            if (bridge.activeMatchId !== matchIdAtDispatch) return;
            emitGameEvent('deskContact', { handId: leftId });
          },
          onComplete: () => {
            if (bridge.activeMatchId !== matchIdAtDispatch || bridge.activeRoundId !== roundIdAtDispatch) {
              return;
            }
            useCinematicStore.getState().endSplitCinematic();
            useGameStore.getState().applyOnlineMoveOutcome({
              game: projectedGame,
              scores: visualScores,
              matchWinner: visualMatchWinner,
            });

            const keptTurn = projectedGame.currentPlayer === visualMove.player;
            const oppUpper = bridge.opponentNickname.toUpperCase();
            const feedback = keptTurn
              ? visualMove.player === 'player1'
                ? 'EXTRA TURN — YOUR MOVE'
                : `EXTRA TURN — ${oppUpper}`
              : projectedGame.currentPlayer === 'player1'
                ? 'SPLIT — YOUR TURN'
                : `SPLIT — ${oppUpper}'S TURN`;
            setTransientSplitFeedback(feedback);

            emitGameEvent('splitCompleted', {
              player: visualMove.player,
              left: visualMove.left,
              right: visualMove.right,
            });
            emitGameEvent('turnCompleted', {
              nextPlayer: projectedGame.currentPlayer,
              turnNumber: projectedGame.turnNumber,
            });

            if (projectedGame.status === 'draw') {
              useCinematicStore.getState().transitionToRoundOutcome('draw');
              useCinematicStore.getState().showLiveResult(
                'ROUND DRAW',
                `YOU ${visualScores.player1} — ${visualScores.player2} ${oppUpper}`,
                { tone: 'neutral', variant: 'roundResult', holdDurationMs: 1250 },
              );
            }
          },
        });
      }
      return;
    }

    case 'move_rejected': {
      useGameStore.getState().setOnlineMovePending(false);
      useGameStore.getState().clearSelection();
      emitGameEvent('invalidAction', { reason: msg.reason });
      return;
    }

    case 'turn_timeout': {
      bridge.lastAppliedRevision = Math.max(bridge.lastAppliedRevision, msg.stateRevision);
      const visualTimedOut = toVisualPlayer(msg.timedOutPlayer, bridge.youRole);
      const visualNext = toVisualPlayer(msg.nextPlayer, bridge.youRole);

      useGameStore.getState().applyOnlineTurnTimeout({
        nextPlayer: visualNext,
        turnNumber: msg.turnNumber,
      });

      const oppUpper = bridge.opponentNickname.toUpperCase();
      setTransientSplitFeedback(
        visualTimedOut === 'player1'
          ? `TIME UP — ${oppUpper}'S TURN`
          : `${oppUpper} TIMED OUT — YOUR TURN`,
        2400,
      );
      emitGameEvent('turnCompleted', {
        nextPlayer: visualNext,
        turnNumber: msg.turnNumber,
      });
      return;
    }

    case 'player_presence': {
      bridge.serverPhase = msg.phase;
      if (msg.phase === 'paused_disconnect') {
        useGameStore.getState().setOnlineMovePending(false);
        useGameStore.getState().clearSelection();
      }
      return;
    }

    case 'match_ended': {
      bridge.serverPhase = 'match_end';
      bridge.lastAppliedRevision = Math.max(bridge.lastAppliedRevision, msg.stateRevision);
      const visualWinner = toVisualPlayer(msg.winner, bridge.youRole);
      const visualScores = projectScores(msg.scores, bridge.youRole);
      const youWon = visualWinner === 'player1';

      useGameStore.getState().applyOnlineMatchEnded({
        winner: visualWinner,
        scores: visualScores,
      });

      if (msg.reason === 'knockout') {
        // Knockout result text and gesture already started during finalAttack
        scheduleMatchResult(youWon);
      } else {
        // Forfeit or disconnect timeout
        handAnimationCoordinator.cancelAll();
        useCinematicStore.getState().cancelAllCinematics();
        useAppStore.getState().setEnteringMatch(false);
        const oppUpper = bridge.opponentNickname.toUpperCase();
        const loser = youWon ? oppUpper : 'YOU';
        const sub = `${loser} ${
          msg.reason === 'disconnect_timeout' ? 'DISCONNECTED' : 'FORFEITED'
        } · FINAL ${visualScores.player1} — ${visualScores.player2}`;

        useCinematicStore.getState().showLiveResult(
          youWon ? 'MATCH WON' : 'MATCH LOST',
          sub,
          {
            tone: youWon ? 'win' : 'loss',
            variant: 'matchResult',
            holdDurationMs: 2600,
          },
        );
        emitGameEvent('matchCompleted', {
          status: 'won',
          winner: visualWinner,
          turnNumber: useGameStore.getState().turnNumber,
        });
        handAnimationCoordinator.runMatchEndGesture(visualWinner);
        scheduleMatchResult(youWon);
      }
      return;
    }

    case 'error': {
      useGameStore.getState().setOnlineMovePending(false);
      return;
    }
  }
}

function handleRoomSnapshot(snap: RoomSnapshotPayload): void {
  bridge.youRole = snap.youRole;
  bridge.serverPhase = snap.phase;

  const localSeat = snap.players[snap.youRole];
  const oppSeat = snap.players[getOpponent(snap.youRole)];
  bridge.localNickname = localSeat?.nickname ?? 'You';
  bridge.opponentNickname = oppSeat?.nickname ?? 'Opponent';

  const isInGameplay =
    snap.phase === 'intro' ||
    snap.phase === 'playing' ||
    snap.phase === 'cinematic' ||
    snap.phase === 'paused_disconnect' ||
    snap.phase === 'round_end' ||
    snap.phase === 'match_end';

  if (!isInGameplay || !snap.game || !snap.matchId || !snap.roundId) {
    return;
  }

  const prevMatchId = bridge.activeMatchId;
  const prevRoundId = bridge.activeRoundId;
  bridge.activeMatchId = snap.matchId;
  bridge.activeRoundId = snap.roundId;

  const projectedGame = projectGameStateForPerspective(snap.game, snap.youRole);
  const visualScores = projectScores(snap.scores, snap.youRole);
  const visualStarter = toVisualPlayer(snap.roundStarter, snap.youRole);
  const visualMatchWinner = snap.matchWinner
    ? toVisualPlayer(snap.matchWinner, snap.youRole)
    : null;

  const gs = useGameStore.getState();
  const isNewMatchOrRound =
    prevMatchId !== snap.matchId || prevRoundId !== snap.roundId;
  const missedEvents =
    snap.stateRevision > bridge.lastAppliedRevision || isNewMatchOrRound;

  if (missedEvents) {
    bridge.lastAppliedRevision = snap.stateRevision;
    if (!gs.isTransitioning) {
      handAnimationCoordinator.cancelAll();
    } else {
      // Missed newer authoritative events while animating; snap safely to server authority
      handAnimationCoordinator.cancelAll();
      gs.setOnlineAnimationLock(false);
    }
    gs.applyOnlineMatchSnapshot({
      game: projectedGame,
      roundNumber: snap.roundNumber,
      roundStarter: visualStarter,
      scores: visualScores,
      matchWinner: visualMatchWinner,
      isRoundTransitioning: snap.phase === 'round_end',
    });
  } else {
    // Same revision (e.g. phase advanced intro -> playing, or cinematic -> playing):
    // preserve smooth tail of local return-to-rest animation without snapping!
    gs.syncOnlineAuthorityMetadata({
      currentPlayer: projectedGame.currentPlayer,
      status: projectedGame.status,
      winner: projectedGame.winner,
      turnNumber: projectedGame.turnNumber,
      scores: visualScores,
      matchWinner: visualMatchWinner,
      isRoundTransitioning: snap.phase === 'round_end',
    });
  }

  enterPlayingSceneIfNeeded();

  if (snap.phase === 'match_end' && !bridge.isFinishing) {
    // Rejoined after the finish: no cinematic to wait for
    handAnimationCoordinator.cancelAll();
    useCinematicStore.getState().cancelAllCinematics();
    bridge.onMatchResultReady?.();
  }

  if (snap.phase === 'intro') {
    playRoundIntroIfNeeded({
      roundId: snap.roundId,
      roundNumber: snap.roundNumber,
      visualStarter,
      visualScores,
    });
  } else if (useAppStore.getState().isEnteringMatch) {
    useAppStore.getState().setEnteringMatch(false);
  }
}
