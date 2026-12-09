import { onGameEvent } from '../audio/gameEvents';
import { useAppStore } from '../state/useAppStore';
import { useGameStore } from '../state/useGameStore';
import { cancelHaptics, setHapticsActive, triggerHaptic } from './haptics';

let initialized = false;

export function initHapticBridge(): () => void {
  if (initialized || typeof window === 'undefined') {
    return () => {};
  }
  initialized = true;

  setHapticsActive(useAppStore.getState().hapticsEnabled);

  const unsubApp = useAppStore.subscribe((state) => {
    setHapticsActive(state.hapticsEnabled);
  });

  let prevMatchGen = useGameStore.getState().matchGeneration;
  const unsubGame = useGameStore.subscribe((state) => {
    if (state.matchGeneration !== prevMatchGen) {
      prevMatchGen = state.matchGeneration;
      cancelHaptics();
    }
  });

  const onVisibility = () => {
    if (document.hidden) {
      cancelHaptics();
    }
  };
  document.addEventListener('visibilitychange', onVisibility);

  const unsubs = [
    unsubApp,
    unsubGame,
    onGameEvent('uiClick', () => triggerHaptic('uiClick')),
    onGameEvent('handSelected', () => triggerHaptic('handSelect')),
    onGameEvent('physicalContact', () => triggerHaptic('attackContact')),
    onGameEvent('splitPalmContact', () => triggerHaptic('splitContact')),
    onGameEvent('handEliminated', () => triggerHaptic('handEliminated')),
    onGameEvent('invalidAction', () => triggerHaptic('invalidMove')),
    onGameEvent('matchCompleted', ({ status, winner }) => {
      if (status === 'draw') {
        triggerHaptic('draw');
        return;
      }
      const gameMode = useGameStore.getState().gameMode;
      const isDefeat = gameMode === 'pvc' && winner !== 'player1';
      triggerHaptic(isDefeat ? 'defeat' : 'victory');
    }),
  ];

  return () => {
    document.removeEventListener('visibilitychange', onVisibility);
    for (const u of unsubs) u();
    cancelHaptics();
    initialized = false;
  };
}
