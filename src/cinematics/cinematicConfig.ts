export const CINEMATIC_TIMING = {
  opening: {
    fadeFromBlackSec: 1.1,
    totalSec: 5.8,
  },
  matchIntro: {
    totalSec: 2.15,
    finalRoundTotalSec: 2.45,
    bannerDurationSec: 1.75,
    finalRoundBannerSec: 2.05,
  },
  split: {
    focusHoldSec: 0.9,
  },
  roundHold: {
    winSec: 1.35,
    lossSec: 1.45,
    drawSec: 1.35,
  },
  matchEnd: {
    victoryHoldSec: 2.6,
    defeatHoldSec: 2.75,
    fadeToBlackSec: 0.85,
    fadeFromBlackSec: 0.65,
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
