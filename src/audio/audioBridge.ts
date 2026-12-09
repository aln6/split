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
import { create } from 'zustand';

export const useAudioState = create<{
  status: 'checking' | 'ready' | 'blocked' | 'unavailable';
  startupComplete: boolean;
}>(() => ({ status: 'checking', startupComplete: false }));

let requestPlayback: () => void = () => {};

// Called directly by the start button as well as the capture-phase gesture listeners.
export function requestAudioStart() {
  requestPlayback();
}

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
 * tab-visibility ducking, and animation-synchronized event listeners.
 */
export function initAudioBridge(): () => void {
  if (initialized || typeof window === 'undefined') {
    return () => {};
  }
  initialized = true;
  let alive = true;
  let prepared: Promise<unknown> | null = null;
  useAudioState.setState({ status: 'checking' });

  const startWhenReady = () => {
    if (!useAudioState.getState().startupComplete) {
      useAudioState.setState({ status: 'checking' });
    }
    if (!prepared) {
      // All tracks share the one unlocked context; there are no HTMLAudioElement
      // instances or deferred play() calls subject to a second autoplay policy.
      prepared = Promise.all(Object.values(AUDIO_PATHS).flatMap(Object.values)
        .map((url) => audioManager.loadAudioBuffer(url)));
    }
    void prepared.then(() => {
      if (alive && !document.hidden && audioManager.getIsUnlocked()) {
        syncAudioMixAndSceneState();
        classroomAmbience.start();
        backgroundMusic.start(useAppStore.getState().screen === 'playing' ? 'gameplay' : 'menu');
        useAudioState.setState({ status: 'ready', startupComplete: true });
      }
    });
  };

  const attemptPlayback = () => {
    if (!alive || document.hidden) return;
    if (!audioManager.getIsSupported()) {
      useAudioState.setState({ status: 'unavailable', startupComplete: true });
      return;
    }
    // Must stay before any await, fetch, promise continuation or React effect.
    const attempt = audioManager.unlock();
    void attempt.then((ok) => {
      if (!alive || document.hidden) return;
      if (ok) startWhenReady();
      else if (!audioManager.getIsUnlocked()) useAudioState.setState({ status: 'blocked' });
    });
  };
  requestPlayback = attemptPlayback;

  const handleUserGesture = (event: Event) => {
    if (!event.isTrusted || audioManager.getIsUnlocked()) return;
    if (event.type === 'pointerdown' && (event as PointerEvent).pointerType !== 'mouse') return;
    attemptPlayback();
  };

  const hideAudio = () => {
    // Invalidate pending loads and stop loops/timers before suspending their clock.
    classroomAmbience.stop(true);
    backgroundMusic.stop(true);
    audioManager.setTabHidden(true);
  };
  const handleVisibility = () => {
    if (document.hidden) hideAudio();
    else {
      audioManager.setTabHidden(false);
      attemptPlayback();
    }
  };
  const unsubscribeAudioState = audioManager.subscribeState(() => {
    if (!alive || document.hidden) return;
    if (audioManager.getIsUnlocked()) startWhenReady();
    else useAudioState.setState({ status: 'blocked' });
  });

  const gestures = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'] as const;
  for (const event of gestures) {
    window.addEventListener(event, handleUserGesture, { capture: true, passive: true });
  }
  document.addEventListener('visibilitychange', handleVisibility);
  window.addEventListener('pagehide', hideAudio);
  window.addEventListener('pageshow', handleVisibility);
  window.addEventListener('focus', handleVisibility);
  syncAudioMixAndSceneState();
  // Probe actual autoplay behavior; show the gate only on failure/pending resume.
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
    requestPlayback = () => {};
    for (const event of gestures) window.removeEventListener(event, handleUserGesture, true);
    document.removeEventListener('visibilitychange', handleVisibility);
    window.removeEventListener('pagehide', hideAudio);
    window.removeEventListener('pageshow', handleVisibility);
    window.removeEventListener('focus', handleVisibility);
    for (const u of unsubscribers) u();
    unsubscribers = [];
    classroomAmbience.stop(true);
    backgroundMusic.stop(true);
    audioManager.dispose();
    initialized = false;
  };
}
