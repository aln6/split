import type { FingerCount } from '../state/useHandStore';

export type FingerName = 'thumb' | 'index' | 'middle' | 'ring' | 'pinky';

export interface FingerJointAngles {
  /** Metacarpal/proximal knuckle curl in radians (positive = curl toward palm) */
  proximal: number;
  /** Middle joint (PIP) curl in radians */
  intermediate: number;
  /** Tip joint (DIP) curl in radians */
  distal: number;
  /** Lateral splay angle in radians (positive = spread inward toward palm/center) */
  splay: number;
}

export interface HandPoseDefinition {
  thumb: FingerJointAngles;
  index: FingerJointAngles;
  middle: FingerJointAngles;
  ring: FingerJointAngles;
  pinky: FingerJointAngles;
  /** Subtle wrist pitch adjustment in radians (negative = slight dorsiflexion lifting knuckles) */
  wristPitch: number;
  /** Vertical desk clearance lift in meters so curled fingers rest ON the desk without clipping */
  deskLift: number;
}

const EXTENDED_THUMB: FingerJointAngles = {
  proximal: -0.38,
  intermediate: -0.06,
  distal: -0.04,
  splay: 0.48,
};

const TUCKED_THUMB: FingerJointAngles = {
  proximal: 0.36,
  intermediate: 0.56,
  distal: 0.44,
  splay: 0.88,
};

// In a natural closed fist, the thumb wraps across the curled index & middle fingers
const FIST_THUMB: FingerJointAngles = {
  proximal: 0.44,
  intermediate: 0.52,
  distal: 0.34,
  splay: 0.64,
};

function extendedFinger(splay = 0): FingerJointAngles {
  return {
    proximal: 0.04,
    intermediate: 0.06,
    distal: 0.04,
    splay,
  };
}

function curledFinger(splay = 0, tightness = 1): FingerJointAngles {
  return {
    proximal: 1.44 * tightness,
    intermediate: 1.6 * tightness,
    distal: 1.04 * tightness,
    splay,
  };
}

/**
 * Authoritative finger-count pose table (States 0..5) for the 22-bone MakeHuman V2 rig.
 * Note: positive splay on anatomical left hand (splaySign = +1) spreads toward +X;
 * anatomical right hand mirrors via splaySign = -1.
 */
export const FINGER_COUNT_POSES: Record<FingerCount, HandPoseDefinition> = {
  // State 0: Tight closed fist resting on desk
  0: {
    thumb: FIST_THUMB,
    index: curledFinger(-0.02, 0.98),
    middle: curledFinger(0.02, 1.0),
    ring: curledFinger(0.08, 1.02),
    pinky: curledFinger(0.16, 1.04),
    wristPitch: -0.01,
    deskLift: 0.045,
  },
  // State 1: Index extended
  1: {
    thumb: TUCKED_THUMB,
    index: extendedFinger(0.03),
    middle: curledFinger(0.03, 1.0),
    ring: curledFinger(0.09, 1.02),
    pinky: curledFinger(0.18, 1.04),
    wristPitch: -0.01,
    deskLift: 0.042,
  },
  // State 2: Index + Middle extended
  2: {
    thumb: TUCKED_THUMB,
    index: extendedFinger(0.08),
    middle: extendedFinger(-0.04),
    ring: curledFinger(0.09, 1.02),
    pinky: curledFinger(0.18, 1.04),
    wristPitch: -0.01,
    deskLift: 0.042,
  },
  // State 3: Index + Middle + Ring extended
  3: {
    thumb: TUCKED_THUMB,
    index: extendedFinger(0.09),
    middle: extendedFinger(0.01),
    ring: extendedFinger(-0.07),
    pinky: curledFinger(0.18, 1.04),
    wristPitch: -0.01,
    deskLift: 0.042,
  },
  // State 4: Index + Middle + Ring + Pinky extended, thumb folded
  4: {
    thumb: TUCKED_THUMB,
    index: extendedFinger(0.1),
    middle: extendedFinger(0.03),
    ring: extendedFinger(-0.04),
    pinky: extendedFinger(-0.1),
    wristPitch: 0.0,
    deskLift: 0.016,
  },
  // State 5: Fully extended open hand (dev validation only)
  5: {
    thumb: EXTENDED_THUMB,
    index: extendedFinger(0.12),
    middle: extendedFinger(0.03),
    ring: extendedFinger(-0.04),
    pinky: extendedFinger(-0.12),
    wristPitch: 0.0,
    deskLift: 0.005,
  },
};
