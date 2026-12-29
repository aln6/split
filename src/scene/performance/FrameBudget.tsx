import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useCinematicStore } from '../../cinematics/cinematicStore';
import { handAnimationCoordinator } from '../../hands/animationCoordinator';
import type { HandId } from '../../game/rules';
import { useAppStore } from '../../state/useAppStore';

const HAND_IDS: HandId[] = ['player-left', 'player-right', 'opponent-left', 'opponent-right'];

/**
 * Redraws the sun's shadows only when something moved. Mount after ContactShadows: its own
 * draw would otherwise use up the update, and it cannot see the room.
 */
export function ShadowSchedule() {
  const gl = useThree((s) => s.gl);
  const frame = useRef(0);
  const isStale = useRef(true);

  useEffect(() => {
    gl.shadowMap.autoUpdate = false;
    return () => {
      gl.shadowMap.autoUpdate = true;
    };
  }, [gl]);

  // The first frame after a cut or a new screen must never show old shadows
  const screen = useAppStore((s) => s.screen);
  const sequence = useCinematicStore((s) => s.activeSequence);
  const beat = useCinematicStore((s) => s.openingBeat);
  useEffect(() => {
    isStale.current = true;
  }, [screen, sequence, beat]);

  useFrame(() => {
    frame.current += 1;
    const areHandsMoving = HAND_IDS.some((id) => handAnimationCoordinator.getChannel(id).isAnimating);
    // Otherwise only the ceiling fan and slow breathing change
    if (isStale.current || areHandsMoving || frame.current % 4 === 0) {
      gl.shadowMap.needsUpdate = true;
      isStale.current = false;
    }
  });

  return null;
}

const SAMPLE_SEC = 0.75;
/** Under about 48 frames a second: draw fewer pixels */
const SLOW_FRAME_SEC = 1 / 48;
/** At a steady 57 or better: try for a sharper picture again */
const GOOD_FRAME_SEC = 1 / 57;
const GOOD_SAMPLES_TO_SHARPEN = 4;
const STEP = 0.88;
const MIN_SHARE = 0.68;

/** Trades sharpness for smoothness when the graphics cannot keep up, and back when they can. */
export function AdaptiveResolution({ maxDpr }: { maxDpr: number }) {
  const setDpr = useThree((s) => s.setDpr);
  const get = useThree((s) => s.get);
  const state = useRef({ time: 0, frames: 0, share: 1, ceiling: 1, goodSamples: 0, justSharpened: false });

  useEffect(() => {
    state.current = { time: 0, frames: 0, share: 1, ceiling: 1, goodSamples: 0, justSharpened: false };
    setDpr(maxDpr);
  }, [maxDpr, setDpr]);

  useFrame((_, delta) => {
    // Ignore one-off stalls, such as coming back to the tab
    if (delta > 0.25) return;
    const s = state.current;
    s.time += delta;
    s.frames += 1;
    if (s.time < SAMPLE_SEC) return;
    const average = s.time / s.frames;
    s.time = 0;
    s.frames = 0;

    const target = maxDpr * s.share;
    if (Math.abs(get().viewport.dpr - target) > 0.01) {
      // Resizing the window puts the full resolution back
      setDpr(target);
      return;
    }

    if (average > SLOW_FRAME_SEC) {
      s.goodSamples = 0;
      // It was smooth until the last step up, so never go that high again
      if (s.justSharpened) s.ceiling = s.share * STEP;
      s.justSharpened = false;
      if (s.share <= MIN_SHARE) return;
      const steps = average > SLOW_FRAME_SEC * 1.5 ? STEP * STEP : STEP;
      s.share = Math.max(MIN_SHARE, s.share * steps);
      setDpr(maxDpr * s.share);
      return;
    }

    s.goodSamples = average < GOOD_FRAME_SEC ? s.goodSamples + 1 : 0;
    if (s.goodSamples < GOOD_SAMPLES_TO_SHARPEN) return;
    s.goodSamples = 0;
    s.justSharpened = false;
    if (s.share >= s.ceiling - 0.001) return;
    s.share = Math.min(s.ceiling, s.share / STEP);
    s.justSharpened = true;
    setDpr(maxDpr * s.share);
  });

  return null;
}
