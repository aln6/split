import { audioManager } from './audioManager';
import { classroomAmbience } from './ambience';
import { backgroundMusic } from './music';
import {
  playAttackContactSfx,
  playDeskContactSfx,
  playHandEliminatedSfx,
  playHandSelectSfx,
  playInvalidActionSfx,
  playSleeveMoveSfx,
  playSplitPalmContactSfx,
  playUiClickSfx,
} from './sfx';
import { onGameEvent } from './gameEvents';
import { useAppStore } from '../state/useAppStore';
import { useGameStore } from '../state/useGameStore';

let initialized = false;
let unsubscribers: Array<() => void> = [];
let lastMatchResultKey = '';

function syncAudioMixAndSceneState() {
  const app = useAppStore.getState();
  const game = useGameStore.getState();

  audioManager.syncSettings({
    masterVolume: app.masterVolume,
    ambienceVolume: app.ambienceVolume,
    sfxVolume: app.sfxVolume,
    musicVolume: app.musicVolume,
    muted: app.muted,
  });

  if (app.screen !== 'playing') {
    audioManager.setAudioSceneState('menu');
    backgroundMusic.setMode('menu');
  } else if (app.isPaused) {
    audioManager.setAudioSceneState('paused');
    backgroundMusic.setMode('gameplay');
  } else if (game.status !== 'playing') {
    audioManager.setAudioSceneState('result');
    backgroundMusic.setMode('gameplay');
  } else {
    audioManager.setAudioSceneState('playing');
    backgroundMusic.setMode('gameplay');
  }
}

/**
 * Initializes global audio lifecycle, autoplay unlock on first user gesture,
 * tab-visibility ducking, and animation-synchronized event listeners.
 */
export function initAudioBridge(): () => void {
  if (initialized || typeof window === 'undefined') {
    return () => {};
  }
  initialized = true;

  const handleUserGesture = () => {
    void audioManager.unlock().then((ok) => {
      if (ok) {
        classroomAmbience.start();
        backgroundMusic.start(useAppStore.getState().screen === 'playing' ? 'gameplay' : 'menu');
        syncAudioMixAndSceneState();
      }
    });
  };

  const handleVisibility = () => {
    audioManager.setTabHidden(document.hidden);
  };

  window.addEventListener('pointerdown', handleUserGesture, { passive: true });
  window.addEventListener('keydown', handleUserGesture, { passive: true });
  document.addEventListener('visibilitychange', handleVisibility);

  // Sync settings & screen state changes
  const unsubApp = useAppStore.subscribe(() => {
    syncAudioMixAndSceneState();
  });
  const unsubGame = useGameStore.subscribe((state) => {
    if (state.status === 'playing') {
      lastMatchResultKey = '';
    }
    syncAudioMixAndSceneState();
  });

  // Subscribe to animation & UI events
  unsubscribers = [
    unsubApp,
    unsubGame,
    onGameEvent('handSelected', ({ handId }) => {
      playHandSelectSfx(handId);
    }),
    onGameEvent('attackStarted', ({ attackerId }) => {
      playSleeveMoveSfx(attackerId);
    }),
    onGameEvent('physicalContact', ({ targetId }) => {
      playAttackContactSfx(targetId);
    }),
    onGameEvent('handEliminated', ({ handId }) => {
      playHandEliminatedSfx(handId);
    }),
    onGameEvent('splitStarted', ({ player }) => {
      playSleeveMoveSfx(player === 'player1' ? 'player-left' : 'opponent-left');
    }),
    onGameEvent('splitPalmContact', ({ player }) => {
      playSplitPalmContactSfx(player === 'player1' ? 'near' : 'far');
    }),
    onGameEvent('deskContact', ({ handId }) => {
      playDeskContactSfx(handId);
    }),
    onGameEvent('invalidAction', () => {
      playInvalidActionSfx();
    }),
    onGameEvent('uiClick', ({ kind }) => {
      playUiClickSfx(kind);
    }),
    onGameEvent('matchCompleted', ({ status, winner, turnNumber }) => {
      const key = `${status}-${winner}-${turnNumber}-${useGameStore.getState().matchGeneration}`;
      if (key === lastMatchResultKey) return;
      lastMatchResultKey = key;

      const gameMode = useGameStore.getState().gameMode;
      const cue =
        status === 'draw'
          ? 'draw'
          : gameMode === 'pvc'
            ? winner === 'player1'
              ? 'won'
              : 'lost'
            : 'won';
      backgroundMusic.playResultCue(cue);
    }),
  ];

  return () => {
    window.removeEventListener('pointerdown', handleUserGesture);
    window.removeEventListener('keydown', handleUserGesture);
    document.removeEventListener('visibilitychange', handleVisibility);
    for (const u of unsubscribers) u();
    unsubscribers = [];
    classroomAmbience.stop();
    backgroundMusic.stop();
    audioManager.dispose();
    initialized = false;
  };
}
