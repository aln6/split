import { create } from 'zustand';
import gsap from 'gsap';
import { CINEMATIC_TIMING, OPENING_SEEN_STORAGE_KEY } from './cinematicConfig';
import { useAppStore } from '../state/useAppStore';
import { handAnimationCoordinator } from '../hands/animationCoordinator';
import { emitGameEvent } from '../audio/gameEvents';

import type { HandId } from '../game/rules';

export type CinematicSequence =
  | 'none'
  | 'opening'
  | 'matchIntro'
  | 'roundIntro'
  | 'split'
  | 'finalAttack'
  | 'victory'
  | 'defeat'
  | 'draw';

export type CinematicTone = 'win' | 'loss' | 'neutral';

export type CinematicVariant =
  | 'split'
  | 'round'
  | 'finalRound'
  | 'roundResult'
  | 'matchResult';

export interface IntroBanner {
  eyebrow: string;
  title: string;
  subtitle: string;
  isFinalRound?: boolean;
  tone?: CinematicTone;
  /** Shown over the classroom before the round title, in the full match intro */
  versus?: { eyebrow: string; title: string; subtitle: string };
}

export interface FinalAttackFocus {
  attackerId: HandId;
  targetId: HandId;
  impactShake: number;
}

export interface LiveResultText {
  title: string;
  subtitle: string;
  tone: CinematicTone;
  variant: 'split' | 'roundResult' | 'matchResult';
  holdDurationMs: number;
}

/** The four beats of the opening film */
export type OpeningBeat = 'classroom' | 'bench' | 'hands' | 'logo';

interface CinematicState {
  activeSequence: CinematicSequence;
  openingBeat: OpeningBeat | null;
  openingFadeOpacity: number;
  menuRevealed: boolean;
  introBanner: IntroBanner | null;
  isFinalRoundIntro: boolean;
  resultOverlayVisible: boolean;
  splitFocusPlayer: 'player1' | 'player2' | null;
  defeatMoodActive: boolean;
  letterboxActive: boolean;
  finalAttackFocus: FinalAttackFocus | null;
  liveResultText: LiveResultText | null;
  /** Ends the scene early; null when the current one cannot be skipped */
  skipScene: (() => void) | null;

  startOpeningIfNeeded: () => void;
  skipOpening: () => void;
  startMatchIntro: (
    banner: IntroBanner,
    onComplete: () => void,
    kind?: 'matchIntro' | 'roundIntro',
    canSkip?: boolean,
  ) => void;
  triggerSplitFocus: (player: 'player1' | 'player2', durationSec?: number) => void;
  startFinalAttackCinematic: (attackerId: HandId, targetId: HandId) => void;
  startSplitCinematic: (player: 'player1' | 'player2') => void;
  endSplitCinematic: () => void;
  triggerImpactShake: () => void;
  showLiveResult: (
    title: string,
    subtitle: string,
    options?: {
      tone?: CinematicTone;
      variant?: 'split' | 'roundResult' | 'matchResult';
      holdDurationMs?: number;
    },
  ) => void;
  endFinalAttackCinematic: () => void;
  transitionToRoundOutcome: (kind: 'victory' | 'defeat' | 'draw') => void;
  startMatchFinishCinematic: (
    kind: 'victory' | 'defeat',
    onDone: () => void,
  ) => void;
  fadeFromBlackAfterReturn: () => void;
  startResultCinematic: (kind: 'victory' | 'defeat' | 'draw', immediateOverlay?: boolean) => void;
  cancelAllCinematics: (preserveBlackFade?: boolean) => void;
}

let activeTimeline: gsap.core.Timeline | null = null;
let fadeTimeline: gsap.core.Timeline | null = null;
let sequenceToken = 0;

function killActiveTimeline() {
  sequenceToken += 1;
  if (activeTimeline) {
    activeTimeline.kill();
    activeTimeline = null;
  }
}

function killFadeTimeline() {
  if (fadeTimeline) {
    fadeTimeline.kill();
    fadeTimeline = null;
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
  openingBeat: null,
  openingFadeOpacity: 0,
  menuRevealed: true,
  introBanner: null,
  isFinalRoundIntro: false,
  resultOverlayVisible: false,
  splitFocusPlayer: null,
  defeatMoodActive: false,
  letterboxActive: false,
  finalAttackFocus: null,
  liveResultText: null,
  skipScene: null,

  startOpeningIfNeeded: () => {
    const { reducedMotion, screen } = useAppStore.getState();
    if (screen !== 'main' || reducedMotion || hasSeenOpening()) {
      markOpeningSeen();
      set((state) => ({
        activeSequence: 'none',
        openingFadeOpacity: fadeTimeline ? state.openingFadeOpacity : 0,
        menuRevealed: true,
      }));
      return;
    }

    killFadeTimeline();
    killActiveTimeline();
    const token = sequenceToken;
    markOpeningSeen();

    set({
      activeSequence: 'opening',
      openingBeat: 'classroom',
      openingFadeOpacity: 1,
      menuRevealed: false,
      introBanner: null,
      isFinalRoundIntro: false,
      resultOverlayVisible: false,
      defeatMoodActive: false,
      letterboxActive: false,
      finalAttackFocus: null,
      liveResultText: null,
    });

    const fadeState = { opacity: 1 };
    const tl = gsap.timeline({
      onComplete: () => {
        if (sequenceToken !== token) return;
        activeTimeline = null;
        handAnimationCoordinator.cancelAll();
        set({ activeSequence: 'none', openingBeat: null });
        // The home screen comes up out of the dark
        get().fadeFromBlackAfterReturn();
      },
    });
    activeTimeline = tl;
    const T = CINEMATIC_TIMING.opening;
    const beat = (sec: number, openingBeat: OpeningBeat, run?: () => void) =>
      tl.call(
        () => {
          if (sequenceToken !== token) return;
          set({ openingBeat });
          run?.();
        },
        [],
        sec,
      );
    handAnimationCoordinator.hideHands();
    beat(T.benchAt, 'bench');
    beat(T.handsAt, 'hands', () => handAnimationCoordinator.runMatchIntroEntrance());
    tl.call(
      () => {
        if (sequenceToken !== token) return;
        handAnimationCoordinator.runAttackSequence({
          attackerId: 'player-right',
          targetId: 'opponent-left',
          timeScale: 0.8,
          onContact: () => {
            if (sequenceToken !== token) return;
            set({ openingBeat: 'logo' });
            emitGameEvent('physicalContact', {
              attackerId: 'player-right',
              targetId: 'opponent-left',
              nextTargetCount: 0,
            });
          },
          onComplete: () => {},
        });
      },
      [],
      T.strikeAt,
    );

    tl.to(fadeState, {
      opacity: 0,
      duration: T.fadeFromBlackSec,
      ease: 'power2.out',
      onUpdate: () => {
        if (sequenceToken === token) {
          set({ openingFadeOpacity: fadeState.opacity });
        }
      },
    }, 0);
    tl.to(
      fadeState,
      {
        opacity: 1,
        duration: 0.45,
        ease: 'power2.inOut',
        onUpdate: () => {
          if (sequenceToken === token) set({ openingFadeOpacity: fadeState.opacity });
        },
      },
      T.blackoutAt,
    );
    tl.to({}, { duration: T.totalSec }, 0);
  },

  skipOpening: () => {
    if (get().activeSequence !== 'opening') return;
    killActiveTimeline();
    markOpeningSeen();
    handAnimationCoordinator.cancelAll();
    set({ activeSequence: 'none', openingBeat: null });
    get().fadeFromBlackAfterReturn();
  },

  startMatchIntro: (banner, onComplete, kind = 'matchIntro', canSkip = true) => {
    killActiveTimeline();
    const token = sequenceToken;
    const reduced = useAppStore.getState().reducedMotion;

    if (reduced) {
      set({
        activeSequence: 'none',
        introBanner: banner,
        isFinalRoundIntro: Boolean(banner.isFinalRound),
        resultOverlayVisible: false,
        defeatMoodActive: false,
        splitFocusPlayer: null,
        letterboxActive: false,
        finalAttackFocus: null,
        liveResultText: null,
      });
      const tl = gsap.timeline({
        onComplete: () => {
          if (sequenceToken !== token) return;
          activeTimeline = null;
          set({ introBanner: null, isFinalRoundIntro: false });
          onComplete();
        },
      });
      activeTimeline = tl;
      tl.to({}, { duration: 0.45 });
      return;
    }

    const T = CINEMATIC_TIMING.matchIntro;
    const isFull = kind === 'matchIntro';
    const totalSec = isFull ? T.fullTotalSec : banner.isFinalRound ? T.finalRoundTotalSec : T.totalSec;
    const bannerAt = isFull ? T.fullHandsSec : 0;
    const bannerSec = banner.isFinalRound ? T.finalRoundBannerSec : T.bannerDurationSec;

    const finish = () => {
      if (sequenceToken !== token) return;
      killActiveTimeline();
      set({
        activeSequence: 'none',
        introBanner: null,
        isFinalRoundIntro: false,
        letterboxActive: false,
        skipScene: null,
      });
      onComplete();
    };

    set({
      activeSequence: kind,
      introBanner: isFull ? (banner.versus ?? null) : banner,
      isFinalRoundIntro: Boolean(banner.isFinalRound),
      resultOverlayVisible: false,
      defeatMoodActive: false,
      splitFocusPlayer: null,
      // The match opens full frame; bars are for the big moments
      letterboxActive: !isFull,
      finalAttackFocus: null,
      liveResultText: null,
      skipScene: canSkip
        ? () => {
            handAnimationCoordinator.cancelAll();
            finish();
          }
        : null,
    });

    const at = (sec: number, next: IntroBanner | null) =>
      tl.call(
        () => {
          if (sequenceToken === token) set({ introBanner: next });
        },
        [],
        sec,
      );
    const tl = gsap.timeline({ onComplete: finish });
    activeTimeline = tl;
    if (isFull) {
      at(bannerSec, null);
      at(bannerAt, banner);
    }
    at(bannerAt + bannerSec, null);
    tl.to({}, { duration: totalSec }, 0);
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

  startFinalAttackCinematic: (attackerId, targetId) => {
    killActiveTimeline();
    set({
      activeSequence: 'finalAttack',
      letterboxActive: true,
      finalAttackFocus: { attackerId, targetId, impactShake: 0 },
      liveResultText: null,
      resultOverlayVisible: false,
      splitFocusPlayer: null,
      introBanner: null,
      isFinalRoundIntro: false,
    });
  },

  startSplitCinematic: (player) => {
    killActiveTimeline();
    set({
      activeSequence: 'split',
      splitFocusPlayer: player,
      letterboxActive: true,
      finalAttackFocus: null,
      liveResultText: null,
      resultOverlayVisible: false,
      introBanner: null,
      isFinalRoundIntro: false,
    });
  },

  endSplitCinematic: () => {
    set({
      activeSequence: 'none',
      splitFocusPlayer: null,
      finalAttackFocus: null,
      letterboxActive: false,
      liveResultText: null,
    });
  },

  triggerImpactShake: () => {
    const { activeSequence, finalAttackFocus } = get();
    if (useAppStore.getState().reducedMotion) return;
    if (activeSequence !== 'finalAttack' && activeSequence !== 'split') return;
    const token = sequenceToken;
    const shakeObj = { val: 1 };
    gsap.to(shakeObj, {
      val: 0,
      duration: 0.3,
      ease: 'power2.out',
      onUpdate: () => {
        if (sequenceToken !== token) return;
        const cur = get();
        if (cur.finalAttackFocus) {
          set({ finalAttackFocus: { ...cur.finalAttackFocus, impactShake: shakeObj.val } });
        } else if (cur.activeSequence === 'split') {
          set({
            finalAttackFocus: {
              attackerId: finalAttackFocus?.attackerId ?? 'player-left',
              targetId: finalAttackFocus?.targetId ?? 'player-right',
              impactShake: shakeObj.val,
            },
          });
        }
      },
    });
  },

  showLiveResult: (title, subtitle, options) => {
    set({
      liveResultText: {
        title,
        subtitle,
        tone: options?.tone ?? 'neutral',
        variant: options?.variant ?? 'roundResult',
        holdDurationMs: options?.holdDurationMs ?? 3200,
      },
    });
  },

  endFinalAttackCinematic: () => {
    set({
      activeSequence: 'none',
      letterboxActive: false,
      finalAttackFocus: null,
      liveResultText: null,
      defeatMoodActive: false,
    });
  },

  transitionToRoundOutcome: (kind) => {
    set({
      activeSequence: kind,
      letterboxActive: true,
      defeatMoodActive: kind === 'defeat',
      splitFocusPlayer: null,
      resultOverlayVisible: false,
    });
  },

  startMatchFinishCinematic: (kind, onDone) => {
    killActiveTimeline();
    killFadeTimeline();
    const token = sequenceToken;
    const T = CINEMATIC_TIMING.matchEnd;
    const holdSec = useAppStore.getState().reducedMotion
      ? 0.55
      : kind === 'victory'
        ? T.victoryHoldSec
        : T.defeatHoldSec;

    const finish = () => {
      if (sequenceToken !== token) return;
      killActiveTimeline();
      // The camera stays on its last shot behind the results card
      set({ letterboxActive: false, liveResultText: null, skipScene: null });
      onDone();
    };

    set({
      activeSequence: kind,
      letterboxActive: true,
      defeatMoodActive: kind === 'defeat',
      splitFocusPlayer: null,
      resultOverlayVisible: false,
      skipScene: finish,
    });

    const tl = gsap.timeline({ onComplete: finish });
    activeTimeline = tl;
    tl.to({}, { duration: holdSec });
  },

  fadeFromBlackAfterReturn: () => {
    killFadeTimeline();
    const reduced = useAppStore.getState().reducedMotion;
    const fadeState = { opacity: 1 };
    set({ openingFadeOpacity: 1, menuRevealed: true });

    const tl = gsap.timeline({
      onComplete: () => {
        fadeTimeline = null;
        set({ openingFadeOpacity: 0 });
      },
    });
    fadeTimeline = tl;

    tl.to(fadeState, {
      opacity: 0,
      duration: reduced ? 0.15 : CINEMATIC_TIMING.matchEnd.fadeFromBlackSec,
      ease: 'power2.out',
      onUpdate: () => {
        set({ openingFadeOpacity: fadeState.opacity });
      },
    });
  },

  startResultCinematic: (kind, immediateOverlay = false) => {
    killActiveTimeline();
    const token = sequenceToken;
    const reduced = useAppStore.getState().reducedMotion;

    if (reduced || immediateOverlay) {
      set({
        activeSequence: kind,
        resultOverlayVisible: true,
        defeatMoodActive: kind === 'defeat',
        splitFocusPlayer: null,
        letterboxActive: false,
        finalAttackFocus: null,
        liveResultText: null,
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

  cancelAllCinematics: (preserveBlackFade = false) => {
    killActiveTimeline();
    if (!preserveBlackFade) {
      killFadeTimeline();
    }
    set((state) => ({
      activeSequence: 'none',
      openingBeat: null,
      openingFadeOpacity: preserveBlackFade ? state.openingFadeOpacity : 0,
      menuRevealed: true,
      introBanner: null,
      isFinalRoundIntro: false,
      resultOverlayVisible: false,
      splitFocusPlayer: null,
      defeatMoodActive: false,
      letterboxActive: false,
      finalAttackFocus: null,
      liveResultText: null,
      skipScene: null,
    }));
  },
}));
