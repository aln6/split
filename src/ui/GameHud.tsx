import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { useSceneStore } from '../state/useSceneStore';
import { useGameStore } from '../state/useGameStore';
import { useAppStore } from '../state/useAppStore';
import { getValidSplitOptions, PLAYER_HAND_IDS, getOpponent } from '../game/rules';
import { emitGameEvent } from '../audio/gameEvents';
import { useCinematicStore, type CinematicTone, type CinematicVariant } from '../cinematics/cinematicStore';
import { CINEMATIC_TIMING } from '../cinematics/cinematicConfig';
import { SettingsPanel } from './MenuOverlay';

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

  const cameraMode = useSceneStore((s) => s.cameraMode);
  const setCameraMode = useSceneStore((s) => s.setCameraMode);
  const toggleCameraMode = useSceneStore((s) => s.toggleCameraMode);
  const isSceneReady = useSceneStore((s) => s.isSceneReady);
  const isFullscreen = useSceneStore((s) => s.isFullscreen);
  const setIsFullscreen = useSceneStore((s) => s.setIsFullscreen);

  const hands = useGameStore((s) => s.hands);
  const gameMode = useGameStore((s) => s.gameMode);
  const isAiThinking = useGameStore((s) => s.isAiThinking);
  const currentPlayer = useGameStore((s) => s.currentPlayer);
  const selectedHandId = useGameStore((s) => s.selectedHandId);
  const targetHandId = useGameStore((s) => s.targetHandId);
  const interactionMode = useGameStore((s) => s.interactionMode);
  const status = useGameStore((s) => s.status);
  const winner = useGameStore((s) => s.winner);
  const roundNumber = useGameStore((s) => s.roundNumber);
  const scores = useGameStore((s) => s.scores);
  const matchWinner = useGameStore((s) => s.matchWinner);
  const isRoundTransitioning = useGameStore((s) => s.isRoundTransitioning);
  const splitFeedbackText = useGameStore((s) => s.splitFeedbackText);
  const turnNumber = useGameStore((s) => s.turnNumber);
  const moveHistory = useGameStore((s) => s.moveHistory);
  const positionCounts = useGameStore((s) => s.positionCounts);
  const isTransitioning = useGameStore((s) => s.isTransitioning);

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
  const canSplit =
    screen === 'playing' &&
    !isPaused &&
    !isEnteringMatch &&
    !isRoundTransitioning &&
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
    }
  }, [screen]);

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (screen !== 'playing') return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'v' || e.key === 'V') {
        toggleCameraMode();
      } else if (e.key === 'f' || e.key === 'F') {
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
    toggleCameraMode,
    pauseMatch,
    resumeMatch,
  ]);

  if (screen !== 'playing') return null;

  const turnText =
    status === 'won'
      ? gameMode === 'pvc'
        ? winner === 'player1'
          ? 'You win.'
          : 'You lose.'
        : `${winner === 'player1' ? 'Player 1' : 'Player 2'} wins.`
      : status === 'draw'
        ? 'Draw.'
        : gameMode === 'pvc'
          ? currentPlayer === 'player1'
            ? "Your turn."
            : "Opponent's turn."
          : currentPlayer === 'player1'
            ? "Player 1's turn."
            : "Player 2's turn.";

  const subHint =
    status === 'playing' && !isPaused
      ? gameMode === 'pvc' && currentPlayer === 'player2'
        ? isAiThinking
          ? 'Thinking'
          : 'Moving'
        : interactionMode === 'targeting'
          ? 'Tap opponent hand'
          : 'Select your hand'
      : '';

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
          <div className="brand-mark" aria-label="SPLIT">
            <span className="brand-wordmark">SPLIT</span>
            <span className="brand-dot" aria-hidden="true" />
          </div>

          <div className="hud-center-stack">
            <div className="scoreboard-pill" aria-label="Match score">
              <span className="scoreboard-round">ROUND {roundNumber} · BEST OF 3</span>
              <span className="scoreboard-score">
                {gameMode === 'pvc' ? 'YOU' : 'P1'}{' '}
                <strong>{scores.player1}</strong> — <strong>{scores.player2}</strong>{' '}
                {gameMode === 'pvc' ? 'COMPUTER' : 'P2'}
              </span>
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

            <nav className="hud-pill" aria-label="Camera perspective">
              <button
                type="button"
                className={`hud-btn${cameraMode === 'seated' ? ' is-active' : ''}`}
                onClick={() => {
                  emitGameEvent('uiClick', { kind: 'toggle' });
                  setCameraMode('seated');
                }}
                aria-pressed={cameraMode === 'seated'}
              >
                <span>Seated</span>
              </button>
              <button
                type="button"
                className={`hud-btn${cameraMode === 'topDown' ? ' is-active' : ''}`}
                onClick={() => {
                  emitGameEvent('uiClick', { kind: 'toggle' });
                  setCameraMode('topDown');
                }}
                aria-pressed={cameraMode === 'topDown'}
              >
                <span>Top View</span>
                <span className="hud-kbd" aria-hidden="true">V</span>
              </button>
            </nav>
          </div>
        </div>
      </header>

      {isPaused && status === 'playing' && matchWinner === null && (
        <div className="result-backdrop" role="dialog" aria-modal="true" aria-label="Paused">
          {pauseSettingsOpen ? (
            <SettingsPanel onBack={() => setPauseSettingsOpen(false)} />
          ) : (
            <div className="pause-card">
              <h2 className="result-title">PAUSED</h2>
              <div className="pause-actions">
                <button type="button" className="menu-btn-primary" onClick={resumeMatch}>
                  Resume
                </button>
                <button type="button" className="menu-btn-secondary" onClick={restartMatch}>
                  Restart Match
                </button>
                <button
                  type="button"
                  className="menu-btn-secondary"
                  onClick={() => setPauseSettingsOpen(true)}
                >
                  Settings
                </button>
                <button type="button" className="menu-btn-ghost" onClick={exitToMainMenu}>
                  Main Menu
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
}
