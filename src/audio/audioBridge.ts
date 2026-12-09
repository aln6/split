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
import { useCinematicStore } from '../cinematics/cinematicStore';
import { AUDIO_PATHS } from './audioConfig';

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

  if (useCinematicStore.getState().activeSequence !== 'none') {
    audioManager.setAudioSceneState('cinematic');
    backgroundMusic.setMode(app.screen === 'playing' ? 'gameplay' : 'menu');
  } else if (app.screen !== 'playing') {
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
 * background suspension/recovery, and animation-synchronized event listeners.
 */
export function initAudioBridge(): () => void {
  if (initialized || typeof window === 'undefined') {
    return () => {};
  }
  initialized = true;
  let alive = true;
  let preloaded = false;
  let pageHidden = document.hidden;
  let recovering = false;

  const startBackgroundAudio = () => {
    if (!alive || pageHidden || document.hidden || !audioManager.getIsUnlocked()) return;
    recovering = false;
    syncAudioMixAndSceneState();
    classroomAmbience.start();
    backgroundMusic.start(useAppStore.getState().screen === 'playing' ? 'gameplay' : 'menu');
  };

  const attemptPlayback = () => {
    if (!alive || pageHidden || document.hidden || !audioManager.getIsSupported()) return;
    audioManager.setTabHidden(false);
    // Must stay before any await, fetch, promise continuation or React effect.
    const attempt = audioManager.unlock();
    // Decoding may run while autoplay is blocked; neither the UI nor cinematic waits.
    if (!preloaded && audioManager.getContext()) {
      preloaded = true;
      for (const url of Object.values(AUDIO_PATHS).flatMap(Object.values)) {
        void audioManager.loadAudioBuffer(url);
      }
    }
    startBackgroundAudio();
    void attempt.then((ok) => {
      if (ok) startBackgroundAudio();
    });
  };

  const handleUserGesture = (event: Event) => {
    if (!event.isTrusted || audioManager.getIsUnlocked()) return;
    if (event.type === 'pointerdown' && (event as PointerEvent).pointerType !== 'mouse') return;
    attemptPlayback();
  };

  const pauseAudio = () => {
    // Stop handles remember loop offsets; transient sounds are discarded.
    classroomAmbience.stop(true);
    backgroundMusic.stop(true);
    audioManager.setTabHidden(true);
  };
  const hideAudio = () => {
    pageHidden = true;
    pauseAudio();
  };
  const handleVisibility = () => {
    if (document.hidden) hideAudio();
    else {
      pageHidden = false;
      attemptPlayback();
    }
  };
  const handleFocus = () => {
    if (!pageHidden && !document.hidden) attemptPlayback();
  };
  const unsubscribeAudioState = audioManager.subscribeState(() => {
    if (!alive) return;
    const context = audioManager.getContext();
    if (pageHidden || document.hidden) {
      // A resume requested before pagehide may settle after the page is hidden.
      if (context?.state === 'running') audioManager.setTabHidden(true);
      return;
    }
    if (audioManager.getIsUnlocked()) startBackgroundAudio();
    else if (!recovering && context && context.state !== 'closed') {
      recovering = true;
      pauseAudio();
      attemptPlayback();
    }
  });

  const gestures = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'] as const;
  for (const event of gestures) {
    window.addEventListener(event, handleUserGesture, { capture: true, passive: true });
  }
  document.addEventListener('visibilitychange', handleVisibility);
  window.addEventListener('pagehide', hideAudio);
  window.addEventListener('pageshow', handleVisibility);
  window.addEventListener('focus', handleFocus);
  syncAudioMixAndSceneState();
  // Autoplay failure stays silent; existing controls supply the next trusted gesture.
  handleVisibility();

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
    unsubscribeAudioState,
    useCinematicStore.subscribe((state, previous) => {
      if (state.activeSequence !== previous.activeSequence) syncAudioMixAndSceneState();
    }),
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
    alive = false;
    for (const event of gestures) window.removeEventListener(event, handleUserGesture, true);
    document.removeEventListener('visibilitychange', handleVisibility);
    window.removeEventListener('pagehide', hideAudio);
    window.removeEventListener('pageshow', handleVisibility);
    window.removeEventListener('focus', handleFocus);
    for (const u of unsubscribers) u();
    unsubscribers = [];
    classroomAmbience.stop(true);
    backgroundMusic.stop(true);
    audioManager.dispose();
    initialized = false;
  };
}
