export const CINEMATIC_TIMING = {
  opening: {
    fadeFromBlackSec: 1.0,
    totalSec: 5.6,
  },
  matchIntro: {
    totalSec: 2.2,
    bannerDurationSec: 1.6,
  },
  split: {
    focusHoldSec: 0.9,
  },
  victory: {
    holdFinalPoseSec: 0.45,
    revealResultDelaySec: 1.9,
    totalSec: 3.2,
  },
  defeat: {
    holdEliminatedSec: 0.65,
    revealResultDelaySec: 2.0,
    totalSec: 3.2,
  },
  draw: {
    revealResultDelaySec: 1.5,
    totalSec: 2.4,
  },
} as const;

export const OPENING_SEEN_STORAGE_KEY = 'split-opening-seen-v1';
