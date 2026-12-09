import { create } from 'zustand';
import gsap from 'gsap';
import { CINEMATIC_TIMING, OPENING_SEEN_STORAGE_KEY } from './cinematicConfig';
import { useAppStore } from '../state/useAppStore';

export type CinematicSequence =
  | 'none'
  | 'opening'
  | 'matchIntro'
  | 'split'
  | 'victory'
  | 'defeat'
  | 'draw';

interface CinematicState {
  activeSequence: CinematicSequence;
  openingFadeOpacity: number;
  menuRevealed: boolean;
  introBannerText: string | null;
  resultOverlayVisible: boolean;
  splitFocusPlayer: 'player1' | 'player2' | null;
  defeatMoodActive: boolean;

  startOpeningIfNeeded: () => void;
  skipOpening: () => void;
  startMatchIntro: (bannerText: string, onComplete: () => void) => void;
  triggerSplitFocus: (player: 'player1' | 'player2', durationSec?: number) => void;
  startResultCinematic: (kind: 'victory' | 'defeat' | 'draw') => void;
  cancelAllCinematics: () => void;
}

let activeTimeline: gsap.core.Timeline | null = null;
let sequenceToken = 0;

function killActiveTimeline() {
  sequenceToken += 1;
  if (activeTimeline) {
    activeTimeline.kill();
    activeTimeline = null;
  }
}

function hasSeenOpening(): boolean {
  try {
    return typeof window !== 'undefined' && sessionStorage.getItem(OPENING_SEEN_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function markOpeningSeen() {
  try {
    if (typeof window !== 'undefined') {
      sessionStorage.setItem(OPENING_SEEN_STORAGE_KEY, '1');
    }
  } catch {
    // Ignore storage errors
  }
}

export const useCinematicStore = create<CinematicState>((set, get) => ({
  activeSequence: 'none',
  openingFadeOpacity: 0,
  menuRevealed: true,
  introBannerText: null,
  resultOverlayVisible: false,
  splitFocusPlayer: null,
  defeatMoodActive: false,

  startOpeningIfNeeded: () => {
    const { reducedMotion, screen } = useAppStore.getState();
    if (screen !== 'main' || reducedMotion || hasSeenOpening()) {
      markOpeningSeen();
      set({
        activeSequence: 'none',
        openingFadeOpacity: 0,
        menuRevealed: true,
      });
      return;
    }

    killActiveTimeline();
    const token = sequenceToken;
    markOpeningSeen();

    set({
      activeSequence: 'opening',
      openingFadeOpacity: 1,
      menuRevealed: false,
      resultOverlayVisible: false,
      defeatMoodActive: false,
    });

    const fadeState = { opacity: 1 };
    const tl = gsap.timeline({
      onComplete: () => {
        if (sequenceToken !== token) return;
        activeTimeline = null;
        set({
          activeSequence: 'none',
          openingFadeOpacity: 0,
          menuRevealed: true,
        });
      },
    });
    activeTimeline = tl;

    tl.to(fadeState, {
      opacity: 0,
      duration: CINEMATIC_TIMING.opening.fadeFromBlackSec,
      ease: 'power2.out',
      onUpdate: () => {
        if (sequenceToken === token) {
          set({ openingFadeOpacity: fadeState.opacity });
        }
      },
    });
    tl.to({}, { duration: Math.max(0.5, CINEMATIC_TIMING.opening.totalSec - CINEMATIC_TIMING.opening.fadeFromBlackSec) });
  },

  skipOpening: () => {
    if (get().activeSequence !== 'opening') return;
    killActiveTimeline();
    markOpeningSeen();
    set({
      activeSequence: 'none',
      openingFadeOpacity: 0,
      menuRevealed: true,
    });
  },

  startMatchIntro: (bannerText, onComplete) => {
    killActiveTimeline();
    const token = sequenceToken;
    const reduced = useAppStore.getState().reducedMotion;

    if (reduced) {
      set({
        activeSequence: 'none',
        introBannerText: null,
        resultOverlayVisible: false,
        defeatMoodActive: false,
        splitFocusPlayer: null,
      });
      onComplete();
      return;
    }

    set({
      activeSequence: 'matchIntro',
      introBannerText: bannerText,
      resultOverlayVisible: false,
      defeatMoodActive: false,
      splitFocusPlayer: null,
    });

    const tl = gsap.timeline({
      onComplete: () => {
        if (sequenceToken !== token) return;
        activeTimeline = null;
        set({
          activeSequence: 'none',
          introBannerText: null,
        });
        onComplete();
      },
    });
    activeTimeline = tl;

    tl.call(
      () => {
        if (sequenceToken === token) {
          set({ introBannerText: null });
        }
      },
      [],
      CINEMATIC_TIMING.matchIntro.bannerDurationSec,
    );
    tl.to({}, { duration: CINEMATIC_TIMING.matchIntro.totalSec });
  },

  triggerSplitFocus: (player, durationSec = CINEMATIC_TIMING.split.focusHoldSec) => {
    const reduced = useAppStore.getState().reducedMotion;
    if (reduced || get().activeSequence === 'matchIntro') return;
    set({ activeSequence: 'split', splitFocusPlayer: player });
    const token = sequenceToken;
    gsap.delayedCall(durationSec, () => {
      if (sequenceToken === token && get().activeSequence === 'split') {
        set({ activeSequence: 'none', splitFocusPlayer: null });
      }
    });
  },

  startResultCinematic: (kind) => {
    killActiveTimeline();
    const token = sequenceToken;
    const reduced = useAppStore.getState().reducedMotion;

    if (reduced) {
      set({
        activeSequence: kind,
        resultOverlayVisible: true,
        defeatMoodActive: kind === 'defeat',
        splitFocusPlayer: null,
      });
      return;
    }

    const revealDelay =
      kind === 'victory'
        ? CINEMATIC_TIMING.victory.revealResultDelaySec
        : kind === 'defeat'
          ? CINEMATIC_TIMING.defeat.revealResultDelaySec
          : CINEMATIC_TIMING.draw.revealResultDelaySec;

    set({
      activeSequence: kind,
      resultOverlayVisible: false,
      defeatMoodActive: kind === 'defeat',
      splitFocusPlayer: null,
    });

    const tl = gsap.timeline();
    activeTimeline = tl;
    tl.call(
      () => {
        if (sequenceToken === token) {
          set({ resultOverlayVisible: true });
        }
      },
      [],
      revealDelay,
    );
  },

  cancelAllCinematics: () => {
    killActiveTimeline();
    set({
      activeSequence: 'none',
      openingFadeOpacity: 0,
      menuRevealed: true,
      introBannerText: null,
      resultOverlayVisible: false,
      splitFocusPlayer: null,
      defeatMoodActive: false,
    });
  },
}));
