import { OpeningTitles } from './OpeningTitles';
import { useEffect, useRef, useState } from 'react';
import { useAppStore, GraphicsQuality } from '../state/useAppStore';
import { useGameStore, getStarterSubtitle } from '../state/useGameStore';
import { useMultiplayerStore } from '../state/useMultiplayerStore';
import { useSceneStore } from '../state/useSceneStore';
import { emitGameEvent } from '../audio/gameEvents';
import { isHapticsSupported } from '../haptics/haptics';
import { useCinematicStore } from '../cinematics/cinematicStore';
import { handAnimationCoordinator } from '../hands/animationCoordinator';
import { HomeScreen } from './HomeScreen';
import {
  OnlineCreatePanel,
  OnlineJoinPanel,
  OnlineLobbyPanel,
  OnlineMenuPanel,
  OnlineNicknamePanel,
  OnlineQuickMatchPanel,
} from './OnlineMultiplayerPanels';
import { isResumingActiveRoom } from '../online/sessionIdentity';
import type { Difficulty } from '../game/ai';

const DIFFICULTIES: readonly { id: Difficulty; title: string; desc: string; rule: string }[] = [
  { id: 'easy', title: 'Easy', desc: 'A forgiving opponent.', rule: 'SPLIT grants an extra turn.' },
  { id: 'medium', title: 'Medium', desc: 'A smarter, tactical opponent.', rule: 'SPLIT grants an extra turn.' },
  { id: 'hard', title: 'Hard', desc: 'Advanced strategy. Every move matters.', rule: 'SPLIT ends your turn. No extra moves.' },
];

export function SettingsPanel({ onBack }: { onBack: () => void }) {
  const graphicsQuality = useAppStore((s) => s.graphicsQuality);
  const reducedMotion = useAppStore((s) => s.reducedMotion);
  const masterVolume = useAppStore((s) => s.masterVolume);
  const ambienceVolume = useAppStore((s) => s.ambienceVolume);
  const sfxVolume = useAppStore((s) => s.sfxVolume);
  const musicVolume = useAppStore((s) => s.musicVolume);
  const muted = useAppStore((s) => s.muted);
  const hapticsEnabled = useAppStore((s) => s.hapticsEnabled);

  const setGraphicsQuality = useAppStore((s) => s.setGraphicsQuality);
  const setReducedMotion = useAppStore((s) => s.setReducedMotion);
  const setMasterVolume = useAppStore((s) => s.setMasterVolume);
  const setAmbienceVolume = useAppStore((s) => s.setAmbienceVolume);
  const setSfxVolume = useAppStore((s) => s.setSfxVolume);
  const setMusicVolume = useAppStore((s) => s.setMusicVolume);
  const setMuted = useAppStore((s) => s.setMuted);
  const setHapticsEnabled = useAppStore((s) => s.setHapticsEnabled);
  const hapticsSupported = isHapticsSupported();

  const isFullscreen = useSceneStore((s) => s.isFullscreen);
  const setIsFullscreen = useSceneStore((s) => s.setIsFullscreen);

  const toggleFullscreen = async () => {
    emitGameEvent('uiClick', { kind: 'toggle' });
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
        setIsFullscreen(true);
      } else {
        await document.exitFullscreen();
        setIsFullscreen(false);
      }
    } catch {
      // Blocked by browser policy
    }
  };

  return (
    <div className="menu-panel settings-panel-wide" role="dialog" aria-label="Settings">
      <h2 className="menu-heading">SETTINGS</h2>

      <div className="settings-list">
        <div className="settings-row">
          <span className="settings-label">Graphics</span>
          <div className="settings-seg">
            {(['low', 'medium', 'high'] as GraphicsQuality[]).map((q) => (
              <button
                key={q}
                type="button"
                className={`seg-btn${graphicsQuality === q ? ' is-active' : ''}`}
                onClick={() => {
                  emitGameEvent('uiClick', { kind: 'toggle' });
                  setGraphicsQuality(q);
                }}
              >
                {q === 'low' ? 'Low' : q === 'medium' ? 'Med' : 'High'}
              </button>
            ))}
          </div>
        </div>

        <div className="settings-row">
          <span className="settings-label">Haptic Feedback</span>
          <button
            type="button"
            className={`seg-btn${hapticsEnabled && hapticsSupported ? ' is-active' : ''}`}
            disabled={!hapticsSupported}
            onClick={() => {
              emitGameEvent('uiClick', { kind: 'toggle' });
              setHapticsEnabled(!hapticsEnabled);
            }}
          >
            {!hapticsSupported ? 'Unsupported' : hapticsEnabled ? 'On' : 'Off'}
          </button>
        </div>

        <div className="settings-row">
          <span className="settings-label">Fullscreen</span>
          <button type="button" className="seg-btn" onClick={() => void toggleFullscreen()}>
            {isFullscreen ? 'Exit' : 'Enable'}
          </button>
        </div>

        <div className="settings-row">
          <span className="settings-label">Reduced Motion</span>
          <button
            type="button"
            className={`seg-btn${reducedMotion ? ' is-active' : ''}`}
            onClick={() => {
              emitGameEvent('uiClick', { kind: 'toggle' });
              setReducedMotion(!reducedMotion);
            }}
            aria-pressed={reducedMotion}
          >
            {reducedMotion ? 'On' : 'Off'}
          </button>
        </div>

        <div className="settings-divider" />

        <div className="settings-row">
          <span className="settings-label">Mute All Sounds</span>
          <button
            type="button"
            className={`seg-btn${muted ? ' is-active' : ''}`}
            onClick={() => {
              setMuted(!muted);
              if (muted) emitGameEvent('uiClick', { kind: 'toggle' });
            }}
            aria-pressed={muted}
          >
            {muted ? 'Muted' : 'Active'}
          </button>
        </div>

        <div className="settings-row">
          <label className="settings-label" htmlFor="vol-master">
            Master Volume ({Math.round(masterVolume * 100)}%)
          </label>
          <input
            id="vol-master"
            type="range"
            min={0}
            max={100}
            value={Math.round(masterVolume * 100)}
            disabled={muted}
            onChange={(e) => setMasterVolume(Number(e.target.value) / 100)}
            className="settings-slider"
          />
        </div>

        <div className="settings-row">
          <label className="settings-label" htmlFor="vol-ambience">
            Ambience ({Math.round(ambienceVolume * 100)}%)
          </label>
          <input
            id="vol-ambience"
            type="range"
            min={0}
            max={100}
            value={Math.round(ambienceVolume * 100)}
            disabled={muted}
            onChange={(e) => setAmbienceVolume(Number(e.target.value) / 100)}
            className="settings-slider"
          />
        </div>

        <div className="settings-row">
          <label className="settings-label" htmlFor="vol-sfx">
            Sound Effects ({Math.round(sfxVolume * 100)}%)
          </label>
          <input
            id="vol-sfx"
            type="range"
            min={0}
            max={100}
            value={Math.round(sfxVolume * 100)}
            disabled={muted}
            onChange={(e) => setSfxVolume(Number(e.target.value) / 100)}
            className="settings-slider"
          />
        </div>

        <div className="settings-row">
          <label className="settings-label" htmlFor="vol-music">
            Music ({Math.round(musicVolume * 100)}%)
          </label>
          <input
            id="vol-music"
            type="range"
            min={0}
            max={100}
            value={Math.round(musicVolume * 100)}
            disabled={muted}
            onChange={(e) => setMusicVolume(Number(e.target.value) / 100)}
            className="settings-slider"
          />
        </div>
      </div>

      <div className="menu-actions-row">
        <button
          type="button"
          className="menu-btn-secondary"
          onClick={() => {
            emitGameEvent('uiClick', { kind: 'secondary' });
            onBack();
          }}
        >
          Back
        </button>
      </div>
    </div>
  );
}

function HowToPlayPanel({ onBack }: { onBack: () => void }) {
  return (
    <div className="notebook-panel" role="dialog" aria-label="How to Play">
      <div className="notebook-margin" aria-hidden="true" />
      <div className="notebook-header">
        <h2 className="notebook-title">HOW TO PLAY</h2>
        <span className="notebook-note">Classroom Rules</span>
      </div>

      <div className="notebook-grid">
        <div className="notebook-rule">
          <h3>Starting Position</h3>
          <p>Both players start with <strong>1 finger</strong> extended on each hand.</p>
        </div>

        <div className="notebook-rule">
          <h3>Attack</h3>
          <p>Select one active hand and tap an opponent&apos;s active hand. Your hand stays unchanged; the target adds your count.</p>
        </div>

        <div className="notebook-rule">
          <h3>Rollover (Mod 5)</h3>
          <p className="rule-formula">2 + 2 = 4 · 2 + 3 = 0 · 4 + 2 = 1 · 4 + 3 = 2</p>
          <p>Reaching 5 eliminates the hand to <strong>0</strong>. Totals of 6 or 7 roll over to 1 or 2.</p>
        </div>

        <div className="notebook-rule">
          <h3>Restricted &amp; Eliminated</h3>
          <p>A <strong>4-finger hand cannot attack another 4-finger hand</strong>. Hands at <strong>0</strong> cannot attack or be attacked.</p>
        </div>

        <div className="notebook-rule">
          <h3>Equal Split Revival</h3>
          <p className="rule-formula">2 + 0 → 1 + 1 &nbsp;·&nbsp; 4 + 0 → 2 + 2</p>
          <p>You can split only when one hand is <strong>0</strong> and the other is <strong>2 or 4</strong>. Splitting is disabled when both hands are active.</p>
        </div>

        <div className="notebook-rule">
          <h3>Winning &amp; Draw</h3>
          <p>Eliminate both opponent hands to win. Repeating the exact same board position <strong>3 times</strong> ends the match in a draw.</p>
        </div>
      </div>

      <div className="notebook-footer">
        <button type="button" className="menu-btn-primary" onClick={onBack}>
          Back to Menu
        </button>
      </div>
    </div>
  );
}

export function MenuOverlay() {
  const screen = useAppStore((s) => s.screen);
  const setScreen = useAppStore((s) => s.setScreen);
  const setPaused = useAppStore((s) => s.setPaused);
  const setEnteringMatch = useAppStore((s) => s.setEnteringMatch);
  const isSceneReady = useSceneStore((s) => s.isSceneReady);

  const storedDifficulty = useGameStore((s) => s.difficulty);
  const [pickedDifficulty, setPickedDifficulty] = useState<Difficulty>(storedDifficulty);
  const hasCheckedInviteRef = useRef(false);
  const activeSequence = useCinematicStore((s) => s.activeSequence);
  const menuRevealed = useCinematicStore((s) => s.menuRevealed);
  const startOpeningIfNeeded = useCinematicStore((s) => s.startOpeningIfNeeded);
  const skipOpening = useCinematicStore((s) => s.skipOpening);
  const startMatchIntro = useCinematicStore((s) => s.startMatchIntro);

  useEffect(() => {
    // Reconnect grace is only 30s, so a returning player must not wait for the 3D scene
    if ((isSceneReady || isResumingActiveRoom()) && !hasCheckedInviteRef.current) {
      hasCheckedInviteRef.current = true;
      useMultiplayerStore.getState().initializeInviteFromUrl();
    }
  }, [isSceneReady]);

  useEffect(() => {
    if (isSceneReady && screen === 'main') {
      startOpeningIfNeeded();
    }
  }, [isSceneReady, screen, startOpeningIfNeeded]);

  useEffect(() => {
    if (activeSequence !== 'opening') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === ' ' || e.key === 'Enter') {
        skipOpening();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeSequence, skipOpening]);

  if (screen === 'playing') return null;

  const launchMatch = (mode: 'pvc' | 'local', diff: Difficulty) => {
    emitGameEvent('uiClick', { kind: 'primary' });
    const store = useGameStore.getState();
    store.setGameMode(mode);
    if (mode === 'pvc') {
      store.setDifficulty(diff);
    }
    setPaused(false);
    setEnteringMatch(true);
    setScreen('playing');

    const starter = useGameStore.getState().roundStarter;
    handAnimationCoordinator.runMatchIntroEntrance(true);
    startMatchIntro(
      {
        eyebrow: mode === 'pvc' ? `VS COMPUTER · ${diff.toUpperCase()}` : 'LOCAL TWO PLAYER',
        title: 'ROUND 1',
        subtitle: getStarterSubtitle(starter, mode),
        versus:
          mode === 'pvc'
            ? { eyebrow: 'BEST OF 3', title: 'VS COMPUTER', subtitle: diff.toUpperCase() }
            : { eyebrow: 'BEST OF 3', title: 'TWO PLAYERS', subtitle: 'PASS AND PLAY' },
      },
      () => {
        setEnteringMatch(false);
        useGameStore.getState().scheduleComputerTurnIfNeeded();
      },
      'matchIntro',
    );
  };

  return (
    <div className={`menu-backdrop${isSceneReady ? ' is-ready' : ''}${screen === 'main' ? ' is-home' : ''}`}>
      {activeSequence === 'opening' ? (
        <>
          <OpeningTitles />
          <button
            type="button"
            className="cinematic-skip-btn"
            onClick={skipOpening}
          >
            Skip Intro
          </button>
        </>
      ) : (
        <div className="menu-scrim" aria-hidden="true" />
      )}

      {screen === 'main' && activeSequence !== 'opening' && (
        <HomeScreen
          isRevealed={menuRevealed}
          onLocalMatch={() => launchMatch('local', pickedDifficulty)}
        />
      )}

      {screen === 'difficulty' && (
        <main className="menu-panel" aria-label="Difficulty selection">
          <h2 className="menu-heading">DIFFICULTY</h2>
          <p className="bo3-subtitle">
            <strong>BEST OF 3</strong> · Win two rounds to win the match.
          </p>
          <div className="mode-list">
            {DIFFICULTIES.map((d) => (
              <button
                key={d.id}
                type="button"
                className={`mode-item${pickedDifficulty === d.id ? ' is-selected' : ''}`}
                onClick={() => setPickedDifficulty(d.id)}
                aria-pressed={pickedDifficulty === d.id}
              >
                <span className="mode-item-title">{d.title}</span>
                <span className="mode-item-desc">
                  {d.desc}{' '}
                  <span className={d.id === 'hard' ? 'split-rule-hard' : 'split-rule-note'}>
                    {d.rule}
                  </span>
                </span>
              </button>
            ))}
          </div>
          <p className="bo3-equal-note">SPLIT rules apply equally to both players.</p>
          <div className="menu-actions-row">
            <button type="button" className="menu-btn-secondary" onClick={() => setScreen('main')}>
              Back
            </button>
            <button
              type="button"
              className="menu-btn-primary"
              onClick={() => launchMatch('pvc', pickedDifficulty)}
            >
              Start Game
            </button>
          </div>
        </main>
      )}

      {screen === 'onlineNickname' && <OnlineNicknamePanel />}
      {screen === 'onlineMenu' && <OnlineMenuPanel />}
      {screen === 'onlineCreate' && <OnlineCreatePanel />}
      {screen === 'onlineJoin' && <OnlineJoinPanel />}
      {screen === 'onlineLobby' && <OnlineLobbyPanel />}
      {screen === 'onlineQuickMatch' && <OnlineQuickMatchPanel />}

      {screen === 'howToPlay' && <HowToPlayPanel onBack={() => setScreen('main')} />}

      {screen === 'settings' && <SettingsPanel onBack={() => setScreen('main')} />}
    </div>
  );
}
