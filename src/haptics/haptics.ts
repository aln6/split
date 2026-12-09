export const HAPTIC_PATTERNS = {
  uiClick: 10,
  handSelect: 15,
  attackContact: 40,
  splitContact: [25, 40, 25],
  handEliminated: 70,
  invalidMove: [20, 50, 20],
  victory: [40, 60, 40, 60, 100],
  defeat: 100,
  draw: [30, 60, 30],
} as const;

export type HapticPatternKey = keyof typeof HAPTIC_PATTERNS;

let hapticsEnabled = true;
let lastTriggerMs = 0;

export function isHapticsSupported(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
}

export function setHapticsActive(enabled: boolean): void {
  hapticsEnabled = enabled;
  if (!enabled) {
    cancelHaptics();
  }
}

export function cancelHaptics(): void {
  if (!isHapticsSupported()) return;
  try {
    navigator.vibrate(0);
  } catch {
    // Ignore browser restrictions
  }
}

export function triggerHaptic(key: HapticPatternKey): void {
  if (!hapticsEnabled || !isHapticsSupported()) return;
  if (typeof document !== 'undefined' && document.hidden) return;

  const now = performance.now();
  const isResult = key === 'victory' || key === 'defeat' || key === 'draw';
  if (!isResult && now - lastTriggerMs < 55) return;
  lastTriggerMs = now;

  try {
    navigator.vibrate(HAPTIC_PATTERNS[key] as number | number[]);
  } catch {
    // Ignore autoplay/gesture restrictions
  }
}
