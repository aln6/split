export const CINEMATIC_TIMING = {
  opening: {
    fadeFromBlackSec: 1.1,
    /** Cut to the carving on our bench */
    benchAt: 2.3,
    /** Cut to the empty desk; the hands slide in */
    handsAt: 4.3,
    /** The strike starts here and lands about a third of a second later */
    strikeAt: 5.75,
    /** Everything but the logo goes dark */
    blackoutAt: 7.3,
    totalSec: 8.5,
  },
  matchIntro: {
    totalSec: 2.15,
    finalRoundTotalSec: 2.45,
    bannerDurationSec: 1.75,
    finalRoundBannerSec: 2.05,
    /** Classroom, desk, hands. Must stay under the server's MATCH_INTRO_MS */
    fullTotalSec: 4.2,
    /** When the hands slide in and the round title lands */
    fullHandsSec: 2.2,
  },
  split: {
    focusHoldSec: 0.9,
  },
  roundHold: {
    winSec: 1.7,
    lossSec: 1.7,
    drawSec: 1.35,
  },
  matchEnd: {
    victoryHoldSec: 3.4,
    defeatHoldSec: 3.6,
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
