import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { useSceneStore } from '../state/useSceneStore';
import { useGameStore } from '../state/useGameStore';
import { useAppStore } from '../state/useAppStore';
import { useMultiplayerStore } from '../state/useMultiplayerStore';
import { getOnlineClockOffsetMs } from '../online/onlineMatchBridge';
import { getValidSplitOptions, PLAYER_HAND_IDS, getOpponent } from '../game/rules';
import { emitGameEvent } from '../audio/gameEvents';
import { useCinematicStore, type CinematicTone, type CinematicVariant } from '../cinematics/cinematicStore';
import { CINEMATIC_TIMING } from '../cinematics/cinematicConfig';
import { SettingsPanel } from './MenuOverlay';
import logoImg from '../logo.png';

function FullscreenEnterIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M8 3H5a2 2 0 0 0-2 2v3" />
      <path d="M21 8V5a2 2 0 0 0-2-2h-3" />
      <path d="M3 16v3a2 2 0 0 0 2 2h3" />
      <path d="M16 21h3a2 2 0 0 0 2-2v-3" />
    </svg>
  );
}

function FullscreenExitIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 14h6v6" />
      <path d="M20 10h-6V4" />
      <path d="M14 10l7-7" />
      <path d="M3 21l7-7" />
    </svg>
  );
}

function PauseIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
      <line x1="9" y1="5" x2="9" y2="19" />
      <line x1="15" y1="5" x2="15" y2="19" />
    </svg>
  );
}

interface CinematicTypographyProps {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  tone: CinematicTone;
  variant: CinematicVariant;
  holdDurationMs: number;
}

function getTypographyTiming(variant: CinematicVariant, holdDurationMs: number) {
  switch (variant) {
    case 'split':
      return {
        inDur: 220,
        outDur: 200,
        ruleDelay: 65,
        subDelay: 110,
        exitDelay: Math.max(420, holdDurationMs - 280),
      };
    case 'finalRound':
      return {
        inDur: 420,
        outDur: 320,
        ruleDelay: 125,
        subDelay: 205,
        exitDelay: Math.max(980, holdDurationMs - 380),
      };
    case 'round':
      return {
        inDur: 340,
        outDur: 280,
        ruleDelay: 95,
        subDelay: 165,
        exitDelay: Math.max(820, holdDurationMs - 340),
      };
    case 'matchResult':
      return {
        inDur: 440,
        outDur: 360,
        ruleDelay: 135,
        subDelay: 225,
        exitDelay: Math.max(1350, holdDurationMs - 460),
      };
    case 'roundResult':
    default:
      return {
        inDur: 380,
        outDur: 320,
        ruleDelay: 115,
        subDelay: 195,
        exitDelay: Math.max(760, holdDurationMs - 400),
      };
  }
}

function CinematicTypography({
  eyebrow,
  title,
  subtitle,
  tone,
  variant,
  holdDurationMs,
}: CinematicTypographyProps) {
  const t = getTypographyTiming(variant, holdDurationMs);
  const style = {
    '--typo-in-dur': `${t.inDur}ms`,
    '--typo-out-dur': `${t.outDur}ms`,
    '--typo-rule-delay': `${t.ruleDelay}ms`,
    '--typo-sub-delay': `${t.subDelay}ms`,
    '--typo-exit-delay': `${t.exitDelay}ms`,
  } as CSSProperties;

  return (
    <div
      className={`cinematic-typo-stage is-tone-${tone} is-variant-${variant}`}
      style={style}
      role="status"
      aria-live="polite"
    >
      {eyebrow && (
        <div className="cinematic-mask-line is-eyebrow">
          <div className="cinematic-exit-wrap">
            <p className="cinematic-typo-eyebrow">{eyebrow}</p>
          </div>
        </div>
      )}
      <div className="cinematic-mask-line is-title">
        <div className="cinematic-exit-wrap">
          <h2 className="cinematic-typo-title">{title}</h2>
        </div>
      </div>
      <div className="cinematic-rule-exit">
        <span className="cinematic-typo-rule" aria-hidden="true" />
      </div>
      {subtitle && (
        <div className="cinematic-mask-line is-sub">
          <div className="cinematic-exit-wrap">
            <p className="cinematic-typo-sub">{subtitle}</p>
          </div>
        </div>
      )}
    </div>
  );
}

function OnlineTurnTimerBadge() {
  const turnDeadlineMs = useMultiplayerStore((s) => s.snapshot?.turnDeadlineMs ?? null);
  const turnTimerSec = useMultiplayerStore((s) => s.snapshot?.config.turnTimerSec ?? null);
  const onlinePhase = useMultiplayerStore((s) => s.snapshot?.phase ?? 'waiting');

  const [nowTick, setNowTick] = useState(() => Date.now());

  useEffect(() => {
    if (onlinePhase !== 'playing' || turnDeadlineMs === null) return;
    setNowTick(Date.now());
    const id = setInterval(() => setNowTick(Date.now()), 250);
    return () => clearInterval(id);
  }, [onlinePhase, turnDeadlineMs]);

  if (turnTimerSec === null) {
    return (
      <span className="online-timer-badge" aria-label="Unlimited turn timer">
        ∞
      </span>
    );
  }

  if (onlinePhase !== 'playing' || turnDeadlineMs === null) {
    return (
      <span className="online-timer-badge is-paused" aria-label="Turn timer paused">
        --
      </span>
    );
  }

  const remainingSec = Math.max(
    0,
    Math.ceil((turnDeadlineMs - (nowTick + getOnlineClockOffsetMs())) / 1000),
  );
  const isLow = remainingSec <= 5;

  return (
    <span
      className={`online-timer-badge${isLow ? ' is-low-time' : ''}`}
      aria-label={`${remainingSec} seconds remaining`}
    >
      {remainingSec}s
    </span>
  );
}

function OnlineReconnectOverlay({
  onRequestLeave,
}: {
  onRequestLeave: () => void;
}) {
  const connectionStatus = useMultiplayerStore((s) => s.connectionStatus);
  const onlinePhase = useMultiplayerStore((s) => s.snapshot?.phase ?? 'waiting');
  const reconnectDeadlineMs = useMultiplayerStore(
    (s) => s.snapshot?.reconnectDeadlineMs ?? null,
  );
  const snap = useMultiplayerStore((s) => s.snapshot);
  const retryConnection = useMultiplayerStore((s) => s.retryConnection);
  const hasGivenUp = connectionStatus === 'error' || connectionStatus === 'disconnected';

  const [nowTick, setNowTick] = useState(() => Date.now());

  useEffect(() => {
    if (onlinePhase !== 'paused_disconnect' || reconnectDeadlineMs === null) return;
    setNowTick(Date.now());
    const id = setInterval(() => setNowTick(Date.now()), 500);
    return () => clearInterval(id);
  }, [onlinePhase, reconnectDeadlineMs]);

  const oppName = snap ? snap.players[getOpponent(snap.youRole)]?.nickname ?? 'Opponent' : 'Opponent';
  const isSelfDisconnected =
    connectionStatus === 'connecting' ||
    connectionStatus === 'reconnecting' ||
    connectionStatus === 'error' ||
    connectionStatus === 'disconnected';

  const remSec =
    reconnectDeadlineMs !== null
      ? Math.max(0, Math.ceil((reconnectDeadlineMs - (nowTick + getOnlineClockOffsetMs())) / 1000))
      : null;

  return (
    <div className="result-backdrop" role="status" aria-live="polite">
      <div className="pause-card">
        <h2 className="result-title">
          {hasGivenUp ? 'CONNECTION LOST' : isSelfDisconnected ? 'RECONNECTING' : 'OPPONENT PAUSED'}
        </h2>
        <p className="result-subtitle">
          {hasGivenUp
            ? 'Check your internet connection, then try again.'
            : isSelfDisconnected
              ? 'Connection interrupted. Waiting to restore match...'
              : `${oppName} disconnected.${remSec !== null ? ` Waiting ${remSec}s for reconnect.` : ''}`}
        </p>
        <div className="pause-actions">
          {hasGivenUp && (
            <button
              type="button"
              className="menu-btn-primary"
              onClick={() => {
                emitGameEvent('uiClick', { kind: 'primary' });
                void retryConnection();
              }}
            >
              Try Again
            </button>
          )}
          <button
            type="button"
            className="menu-btn-secondary online-leave-btn"
            onClick={onRequestLeave}
          >
            Leave Match
          </button>
        </div>
      </div>
    </div>
  );
}

/** Skip button plus Space / Enter / Esc, for scenes that allow it. */
function CinematicSkip() {
  const skipScene = useCinematicStore((s) => s.skipScene);

  useEffect(() => {
    if (!skipScene) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== ' ' && e.key !== 'Enter' && e.key !== 'Escape') return;
      e.preventDefault();
      // Esc must not also open the pause menu
      e.stopImmediatePropagation();
      skipScene();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [skipScene]);

  if (!skipScene) return null;
  return (
    <button type="button" className="cinematic-skip-btn" onClick={skipScene}>
      Skip
    </button>
  );
}

function LocalMatchResult() {
  const gameMode = useGameStore((s) => s.gameMode);
  const difficulty = useGameStore((s) => s.difficulty);
  const scores = useGameStore((s) => s.scores);
  const winner = useGameStore((s) => s.matchWinner);
  const restartMatch = useGameStore((s) => s.restartMatch);
  const exitToMainMenu = useGameStore((s) => s.exitToMainMenu);
  const isPvc = gameMode === 'pvc';
  const title = isPvc
    ? winner === 'player1'
      ? 'MATCH WON'
      : 'MATCH LOST'
    : `PLAYER ${winner === 'player1' ? 1 : 2} WINS`;

  return (
    <div className="result-backdrop is-scenic" role="dialog" aria-modal="true" aria-label="Match result">
      <div className="pause-card">
        <h2 className="result-title">{title}</h2>
        <p className="online-result-score">
          <span className="scoreboard-name">{isPvc ? 'You' : 'Player 1'}</span>
          <strong>
            {scores.player1} — {scores.player2}
          </strong>
          <span className="scoreboard-name">{isPvc ? 'Computer' : 'Player 2'}</span>
        </p>
        {isPvc && (
          <p className="result-subtitle">
            {difficulty.charAt(0).toUpperCase() + difficulty.slice(1)} difficulty
          </p>
        )}
        <div className="pause-actions">
          <button
            type="button"
            className="menu-btn-primary"
            autoFocus
            onClick={() => {
              emitGameEvent('uiClick', { kind: 'primary' });
              restartMatch();
            }}
          >
            Play Again
          </button>
          {isPvc && (
            <button
              type="button"
              className="menu-btn-secondary"
              onClick={() => {
                emitGameEvent('uiClick', { kind: 'secondary' });
                exitToMainMenu();
                useAppStore.getState().setScreen('difficulty');
              }}
            >
              Change Difficulty
            </button>
          )}
          <button
            type="button"
            className="menu-btn-secondary"
            onClick={() => {
              emitGameEvent('uiClick', { kind: 'secondary' });
              exitToMainMenu();
            }}
          >
            Main Menu
          </button>
        </div>
      </div>
    </div>
  );
}

function OnlineMatchResult() {
  const snap = useMultiplayerStore((s) => s.snapshot);
  const isConnected = useMultiplayerStore((s) => s.connectionStatus === 'connected');
  const setRematchAccepted = useMultiplayerStore((s) => s.setRematchAccepted);
  const leaveRoom = useMultiplayerStore((s) => s.leaveRoom);
  if (!snap) return null;

  const oppRole = getOpponent(snap.youRole);
  const you = snap.players[snap.youRole];
  const opp = snap.players[oppRole];
  const youWon = snap.matchWinner === snap.youRole;
  const oppName = opp?.nickname ?? 'Opponent';
  const oppPresent = Boolean(opp?.connected);
  const youAccepted = Boolean(you?.rematchAccepted);

  const rematchStatus = !isConnected
    ? 'Reconnecting...'
    : !oppPresent
      ? `${oppName} has left.`
      : youAccepted
        ? `Waiting for ${oppName}...`
        : opp?.rematchAccepted
          ? `${oppName} wants a rematch.`
          : 'Play again with the same settings?';

  return (
    <div className="result-backdrop is-scenic" role="dialog" aria-modal="true" aria-label="Match result">
      <div className="pause-card">
        <h2 className="result-title">{youWon ? 'MATCH WON' : 'MATCH LOST'}</h2>
        <p className="online-result-score">
          <span className="scoreboard-name">{you?.nickname ?? 'You'}</span>
          <strong>
            {snap.scores[snap.youRole]} — {snap.scores[oppRole]}
          </strong>
          <span className="scoreboard-name">{oppName}</span>
        </p>
        <p className="result-subtitle" role="status">
          {rematchStatus}
        </p>
        <div className="pause-actions">
          <button
            type="button"
            className="menu-btn-primary"
            disabled={!isConnected || !oppPresent}
            aria-pressed={youAccepted}
            onClick={() => {
              emitGameEvent('uiClick', { kind: 'primary' });
              setRematchAccepted(!youAccepted);
            }}
          >
            {youAccepted ? 'Cancel Rematch' : 'Rematch'}
          </button>
          <button
            type="button"
            className="menu-btn-secondary"
            onClick={() => {
              emitGameEvent('uiClick', { kind: 'secondary' });
              leaveRoom('main');
            }}
          >
            Main Menu
          </button>
        </div>
      </div>
    </div>
  );
}

export function GameHud() {
  const screen = useAppStore((s) => s.screen);
  const isPaused = useAppStore((s) => s.isPaused);
  const isEnteringMatch = useAppStore((s) => s.isEnteringMatch);
  const introBanner = useCinematicStore((s) => s.introBanner);
  const defeatMoodActive = useCinematicStore((s) => s.defeatMoodActive);
  const letterboxActive = useCinematicStore((s) => s.letterboxActive);
  const liveResultText = useCinematicStore((s) => s.liveResultText);
  const activeSequence = useCinematicStore((s) => s.activeSequence);
  const [pauseSettingsOpen, setPauseSettingsOpen] = useState(false);
  const [confirmLeaveOpen, setConfirmLeaveOpen] = useState(false);

  const isSceneReady = useSceneStore((s) => s.isSceneReady);
  const isFullscreen = useSceneStore((s) => s.isFullscreen);
  const setIsFullscreen = useSceneStore((s) => s.setIsFullscreen);

  const hands = useGameStore((s) => s.hands);
  const gameMode = useGameStore((s) => s.gameMode);
  const isAiThinking = useGameStore((s) => s.isAiThinking);
  const isOnlineMovePending = useGameStore((s) => s.isOnlineMovePending);
  const currentPlayer = useGameStore((s) => s.currentPlayer);
  const selectedHandId = useGameStore((s) => s.selectedHandId);
  const targetHandId = useGameStore((s) => s.targetHandId);
  const interactionMode = useGameStore((s) => s.interactionMode);
  const status = useGameStore((s) => s.status);
  const winner = useGameStore((s) => s.winner);
  const roundNumber = useGameStore((s) => s.roundNumber);
  const scores = useGameStore((s) => s.scores);
  const matchWinner = useGameStore((s) => s.matchWinner);
  const isLocalResultOpen = useGameStore((s) => s.isMatchResultOpen);
  const isRoundTransitioning = useGameStore((s) => s.isRoundTransitioning);
  const splitFeedbackText = useGameStore((s) => s.splitFeedbackText);
  const turnNumber = useGameStore((s) => s.turnNumber);
  const moveHistory = useGameStore((s) => s.moveHistory);
  const positionCounts = useGameStore((s) => s.positionCounts);
  const isTransitioning = useGameStore((s) => s.isTransitioning);

  const onlineSnapshot = useMultiplayerStore((s) => s.snapshot);
  const onlineConnectionStatus = useMultiplayerStore((s) => s.connectionStatus);
  const isMatchResultVisible = useMultiplayerStore((s) => s.isMatchResultVisible);

  const performEqualSplit = useGameStore((s) => s.performEqualSplit);
  const restartMatch = useGameStore((s) => s.restartMatch);
  const pauseMatch = useGameStore((s) => s.pauseMatch);
  const resumeMatch = useGameStore((s) => s.resumeMatch);
  const exitToMainMenu = useGameStore((s) => s.exitToMainMenu);

  const splitOptions = useMemo(
    () =>
      getValidSplitOptions({
        hands,
        currentPlayer,
        selectedHandId,
        targetHandId,
        interactionMode,
        status,
        winner,
        turnNumber,
        moveHistory,
        positionCounts,
        isTransitioning,
      }),
    [
      hands,
      currentPlayer,
      selectedHandId,
      targetHandId,
      interactionMode,
      status,
      winner,
      turnNumber,
      moveHistory,
      positionCounts,
      isTransitioning,
    ],
  );

  const isHumanTurn = gameMode === 'local' || currentPlayer === 'player1';
  const isOnlinePlayingReady =
    gameMode !== 'online' ||
    (onlineConnectionStatus === 'connected' &&
      onlineSnapshot?.phase === 'playing' &&
      !isOnlineMovePending);
  const canSplit =
    screen === 'playing' &&
    !isPaused &&
    !isEnteringMatch &&
    !isRoundTransitioning &&
    isOnlinePlayingReady &&
    isHumanTurn &&
    status === 'playing' &&
    !isTransitioning &&
    !isAiThinking &&
    splitOptions.length > 0;

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Blocked by browser policy
    }
  };

  useEffect(() => {
    return () => {
      useGameStore.getState().cancelPendingAi();
    };
  }, []);

  useEffect(() => {
    if (screen !== 'playing') {
      setPauseSettingsOpen(false);
      setConfirmLeaveOpen(false);
    }
  }, [screen]);

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (screen !== 'playing') return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'f' || e.key === 'F') {
        void toggleFullscreen();
      } else if (e.key === '1' || e.key === '2') {
        if (!isPaused && status === 'playing') {
          const game = useGameStore.getState();
          const idx = e.key === '1' ? 0 : 1;
          const targetPlayer =
            game.interactionMode === 'targeting' && game.selectedHandId
              ? getOpponent(game.currentPlayer)
              : game.currentPlayer;
          game.clickHand(PLAYER_HAND_IDS[targetPlayer][idx]);
        }
      } else if ((e.key === 's' || e.key === 'S') && !isPaused && status === 'playing') {
        useGameStore.getState().performEqualSplit();
      } else if (e.key === 'Escape') {
        if (pauseSettingsOpen) {
          setPauseSettingsOpen(false);
        } else if (isPaused) {
          resumeMatch();
        } else if (interactionMode === 'targeting') {
          useGameStore.getState().clearSelection();
        } else if (status === 'playing') {
          pauseMatch();
        }
      }
    };

    document.addEventListener('fullscreenchange', onFullscreenChange);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [
    screen,
    isPaused,
    pauseSettingsOpen,
    interactionMode,
    status,
    setIsFullscreen,
    pauseMatch,
    resumeMatch,
  ]);

  if (screen !== 'playing') return null;

  const localName =
    gameMode === 'online' && onlineSnapshot
      ? onlineSnapshot.players[onlineSnapshot.youRole]?.nickname ?? 'YOU'
      : gameMode === 'pvc'
        ? 'YOU'
        : 'P1';
  const oppName =
    gameMode === 'online' && onlineSnapshot
      ? onlineSnapshot.players[getOpponent(onlineSnapshot.youRole)]?.nickname ?? 'OPPONENT'
      : gameMode === 'pvc'
        ? 'COMPUTER'
        : 'P2';

  const turnText =
    status === 'won'
      ? gameMode === 'pvc' || gameMode === 'online'
        ? winner === 'player1'
          ? 'You win.'
          : 'You lose.'
        : `${winner === 'player1' ? 'Player 1' : 'Player 2'} wins.`
      : status === 'draw'
        ? 'Draw.'
        : gameMode === 'pvc' || gameMode === 'online'
          ? currentPlayer === 'player1'
            ? 'YOUR TURN'
            : "OPPONENT'S TURN"
          : currentPlayer === 'player1'
            ? "Player 1's turn."
            : "Player 2's turn.";

  const subHint =
    status === 'playing' && !isPaused
      ? gameMode === 'pvc' && currentPlayer === 'player2'
        ? isAiThinking
          ? 'Thinking'
          : 'Moving'
        : gameMode === 'online'
          ? isOnlineMovePending
            ? 'Syncing'
            : currentPlayer === 'player2'
              ? isTransitioning
                ? 'Moving'
                : oppName
              : interactionMode === 'targeting'
                ? 'Tap opponent hand'
                : 'Select your hand'
          : interactionMode === 'targeting'
            ? 'Tap opponent hand'
            : 'Select your hand'
      : '';

  const showOnlineDisconnectOverlay =
    gameMode === 'online' &&
    matchWinner === null &&
    (onlineConnectionStatus === 'connecting' ||
      onlineConnectionStatus === 'reconnecting' ||
      onlineConnectionStatus === 'error' ||
      onlineConnectionStatus === 'disconnected' ||
      onlineSnapshot?.phase === 'paused_disconnect');

  return (
    <>
      <div className={`cinematic-letterbox-top${letterboxActive ? ' is-active' : ''}`} aria-hidden="true" />
      <div className={`cinematic-letterbox-bottom${letterboxActive ? ' is-active' : ''}`} aria-hidden="true" />
      {defeatMoodActive && <div className="cinematic-defeat-vignette" aria-hidden="true" />}
      {liveResultText && (
        <div className="cinematic-live-layer" key={`live-${liveResultText.variant}-${liveResultText.title}-${liveResultText.subtitle}`}>
          <CinematicTypography
            title={liveResultText.title}
            subtitle={liveResultText.subtitle || undefined}
            tone={liveResultText.tone}
            variant={liveResultText.variant}
            holdDurationMs={liveResultText.holdDurationMs}
          />
        </div>
      )}
      {introBanner && (
        <div
          className="cinematic-intro-overlay"
          key={`intro-${introBanner.title}-${introBanner.subtitle}`}
          style={
            {
              '--match-intro-duration': `${
                introBanner.isFinalRound
                  ? CINEMATIC_TIMING.matchIntro.finalRoundBannerSec
                  : CINEMATIC_TIMING.matchIntro.bannerDurationSec
              }s`,
            } as CSSProperties
          }
        >
          <div className="cinematic-intro-vignette" aria-hidden="true" />
          <CinematicTypography
            eyebrow={introBanner.eyebrow}
            title={introBanner.title}
            subtitle={introBanner.subtitle}
            tone={introBanner.tone ?? 'neutral'}
            variant={introBanner.isFinalRound ? 'finalRound' : 'round'}
            holdDurationMs={
              (introBanner.isFinalRound
                ? CINEMATIC_TIMING.matchIntro.finalRoundBannerSec
                : CINEMATIC_TIMING.matchIntro.bannerDurationSec) * 1000
            }
          />
        </div>
      )}
      <header
        className={`hud-layer${
          isSceneReady &&
          !isEnteringMatch &&
          !isRoundTransitioning &&
          activeSequence === 'none' &&
          matchWinner === null
            ? ' is-ready'
            : ''
        }`}
        aria-label="Game controls"
      >
        <div className="hud-top-row">
          <div className="brand-mark">
            <img src={logoImg} alt="SPLIT" className="brand-logo" decoding="async" />
          </div>

          <div className="hud-center-stack">
            <div className="scoreboard-pill" aria-label="Match score">
              <span className="scoreboard-round">ROUND {roundNumber} · BEST OF 3</span>
              <span className="scoreboard-score">
                <span className="scoreboard-name">{localName}</span>{' '}
                <strong>{scores.player1}</strong> — <strong>{scores.player2}</strong>{' '}
                <span className="scoreboard-name">{oppName}</span>
              </span>
              {gameMode === 'online' && <OnlineTurnTimerBadge />}
            </div>

            <div className="turn-pill" role="status" aria-live="polite">
              <span className={`turn-dot ${currentPlayer}`} aria-hidden="true" />
              <span className="turn-player">{splitFeedbackText ?? turnText}</span>
              {!splitFeedbackText && subHint && (
                <>
                  <span className="turn-sep" aria-hidden="true">·</span>
                  <span className="turn-instruction">{subHint}</span>
                </>
              )}
            </div>
          </div>

          <div className="hud-top-actions">
            <button
              type="button"
              className="hud-btn hud-btn-icon"
              onClick={() => {
                emitGameEvent('uiClick', { kind: 'secondary' });
                pauseMatch();
              }}
              aria-label="Pause game"
              title="Pause (Esc)"
            >
              <PauseIcon />
            </button>
            <button
              type="button"
              className="hud-btn hud-btn-icon"
              onClick={() => {
                emitGameEvent('uiClick', { kind: 'toggle' });
                void toggleFullscreen();
              }}
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
              title={isFullscreen ? 'Exit fullscreen (F)' : 'Enter fullscreen (F)'}
            >
              {isFullscreen ? <FullscreenExitIcon /> : <FullscreenEnterIcon />}
            </button>
          </div>
        </div>

        <div className="hud-bottom-row">
          <div className="hud-bottom-controls">
            <button
              type="button"
              className="hud-btn hud-split-btn"
              onClick={performEqualSplit}
              disabled={!canSplit}
              aria-label="Split fingers equally between your hands"
            >
              Split
            </button>
          </div>
        </div>
      </header>

      {showOnlineDisconnectOverlay && !isPaused && (
        <OnlineReconnectOverlay
          onRequestLeave={() => {
            setConfirmLeaveOpen(true);
            pauseMatch();
          }}
        />
      )}

      <CinematicSkip />
      {gameMode === 'online' && isMatchResultVisible && <OnlineMatchResult />}
      {gameMode !== 'online' && isLocalResultOpen && <LocalMatchResult />}

      {isPaused && status === 'playing' && matchWinner === null && (
        <div className="result-backdrop" role="dialog" aria-modal="true" aria-label="Paused">
          {pauseSettingsOpen ? (
            <SettingsPanel onBack={() => setPauseSettingsOpen(false)} />
          ) : confirmLeaveOpen && gameMode === 'online' ? (
            <div className="pause-card">
              <h2 className="result-title">LEAVE MATCH?</h2>
              <p className="result-subtitle">
                Leaving an active online match counts as a forfeit and awards the win to{' '}
                {oppName}.
              </p>
              <div className="pause-actions">
                <button
                  type="button"
                  className="menu-btn-primary"
                  onClick={() => {
                    emitGameEvent('uiClick', { kind: 'secondary' });
                    setConfirmLeaveOpen(false);
                  }}
                >
                  Stay in Match
                </button>
                <button
                  type="button"
                  className="menu-btn-secondary online-leave-btn"
                  onClick={() => {
                    emitGameEvent('uiClick', { kind: 'primary' });
                    setConfirmLeaveOpen(false);
                    useMultiplayerStore.getState().leaveRoom('main');
                  }}
                >
                  Confirm Forfeit
                </button>
              </div>
            </div>
          ) : (
            <div className="pause-card">
              <h2 className="result-title">PAUSED</h2>
              <div className="pause-actions">
                <button
                  type="button"
                  className="menu-btn-primary"
                  onClick={() => {
                    setConfirmLeaveOpen(false);
                    resumeMatch();
                  }}
                >
                  Resume
                </button>
                {gameMode !== 'online' && (
                  <button type="button" className="menu-btn-secondary" onClick={restartMatch}>
                    Restart Match
                  </button>
                )}
                <button
                  type="button"
                  className="menu-btn-secondary"
                  onClick={() => setPauseSettingsOpen(true)}
                >
                  Settings
                </button>
                {gameMode === 'online' ? (
                  <button
                    type="button"
                    className="menu-btn-ghost online-leave-btn"
                    onClick={() => {
                      emitGameEvent('uiClick', { kind: 'secondary' });
                      setConfirmLeaveOpen(true);
                    }}
                  >
                    Leave Match
                  </button>
                ) : (
                  <button type="button" className="menu-btn-ghost" onClick={() => exitToMainMenu()}>
                    Main Menu
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
}
