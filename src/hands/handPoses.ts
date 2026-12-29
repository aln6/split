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

/** Both elbows swing out by this much in the SPLIT clap. */
export const CLAP_ELBOW_OUT = 0.62;

/** Leans back from the palm just enough that finger pads and palm heel lie in one plane. */
const clapFinger = (splay: number): FingerJointAngles => ({
  proximal: -0.36,
  intermediate: -0.02,
  distal: -0.02,
  splay,
});

/**
 * Open hand, fingers together, for pressing palm to palm. The wrist bends back
 * against the elbow angle so the palm stays parallel to the other one.
 */
export const CLAP_POSE: HandPoseDefinition = {
  thumb: { proximal: -0.3, intermediate: -0.05, distal: 0, splay: 0.1 },
  index: clapFinger(0.3),
  middle: clapFinger(0.09),
  ring: clapFinger(-0.12),
  pinky: clapFinger(-0.3),
  wristPitch: 0.68,
  deskLift: 0.03,
};

const mixJoint = (a: FingerJointAngles, b: FingerJointAngles, t: number): FingerJointAngles => ({
  proximal: a.proximal + (b.proximal - a.proximal) * t,
  intermediate: a.intermediate + (b.intermediate - a.intermediate) * t,
  distal: a.distal + (b.distal - a.distal) * t,
  splay: a.splay + (b.splay - a.splay) * t,
});

/** Blends whatever the hand is showing (a fist, two fingers...) towards another pose. */
export function blendPose(from: HandPoseDefinition, to: HandPoseDefinition, amount: number): HandPoseDefinition {
  if (amount <= 0) return from;
  return {
    thumb: mixJoint(from.thumb, to.thumb, amount),
    index: mixJoint(from.index, to.index, amount),
    middle: mixJoint(from.middle, to.middle, amount),
    ring: mixJoint(from.ring, to.ring, amount),
    pinky: mixJoint(from.pinky, to.pinky, amount),
    wristPitch: from.wristPitch + (to.wristPitch - from.wristPitch) * amount,
    deskLift: from.deskLift + (to.deskLift - from.deskLift) * amount,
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

/** The winner's fist. The thumb springs up from it at the end of the cheer. */
export const CHEER_FIST_POSE: HandPoseDefinition = { ...FINGER_COUNT_POSES[0], wristPitch: 0, deskLift: 0.045 };

export const THUMBS_UP_POSE: HandPoseDefinition = {
  ...CHEER_FIST_POSE,
  thumb: { proximal: -0.5, intermediate: -0.12, distal: -0.16, splay: 0.05 },
};

/** The loser's hands, dropped flat on the wood with the fingers loose. */
export const FLAT_DROP_POSE: HandPoseDefinition = {
  thumb: { proximal: -0.2, intermediate: 0.05, distal: 0.05, splay: 0.4 },
  index: { proximal: 0.02, intermediate: 0.12, distal: 0.08, splay: 0.16 },
  middle: { proximal: 0.0, intermediate: 0.1, distal: 0.08, splay: 0.03 },
  ring: { proximal: 0.03, intermediate: 0.14, distal: 0.08, splay: -0.08 },
  pinky: { proximal: 0.05, intermediate: 0.16, distal: 0.1, splay: -0.2 },
  wristPitch: 0,
  deskLift: 0.004,
};
