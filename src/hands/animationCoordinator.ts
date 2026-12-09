import gsap from 'gsap';
import { FUTURE_HAND_ANCHORS } from '../game/types';
import type { HandId } from '../game/rules';

export const ANIMATION_TIMING = {
  attackPrepare: 0.12,
  attackApproach: 0.25,
  attackContactHold: 0.06,
  attackTargetReact: 0.24,
  attackReturn: 0.34,
  splitPrepare: 0.12,
  splitApproach: 0.28,
  splitContactHold: 0.26,
  splitReturn: 0.34,
} as const;

export interface HandMotionChannel {
  dx: number;
  dy: number;
  dz: number;
  pitch: number;
  yaw: number;
  roll: number;
  isAnimating: boolean;
}

function createEmptyChannel(): HandMotionChannel {
  return { dx: 0, dy: 0, dz: 0, pitch: 0, yaw: 0, roll: 0, isAnimating: false };
}

const HAND_ANCHOR_BY_ID: Record<HandId, (typeof FUTURE_HAND_ANCHORS)[number]> = {
  'player-left': FUTURE_HAND_ANCHORS[0],
  'player-right': FUTURE_HAND_ANCHORS[1],
  'opponent-left': FUTURE_HAND_ANCHORS[2],
  'opponent-right': FUTURE_HAND_ANCHORS[3],
};

class HandAnimationCoordinator {
  private channels: Record<HandId, HandMotionChannel> = {
    'player-left': createEmptyChannel(),
    'player-right': createEmptyChannel(),
    'opponent-left': createEmptyChannel(),
    'opponent-right': createEmptyChannel(),
  };

  private activeTimeline: gsap.core.Timeline | null = null;
  private generation = 0;

  getChannel(handId: HandId): HandMotionChannel {
    return this.channels[handId];
  }

  getGeneration(): number {
    return this.generation;
  }

  cancelAll(): void {
    this.generation += 1;
    if (this.activeTimeline) {
      this.activeTimeline.kill();
      this.activeTimeline = null;
    }
    for (const id of Object.keys(this.channels) as HandId[]) {
      const ch = this.channels[id];
      gsap.killTweensOf(ch);
      ch.dx = 0;
      ch.dy = 0;
      ch.dz = 0;
      ch.pitch = 0;
      ch.yaw = 0;
      ch.roll = 0;
      ch.isAnimating = false;
    }
  }

  runAttackSequence(params: {
    attackerId: HandId;
    targetId: HandId;
    timeScale?: number;
    onContact: () => void;
    onDeskContact?: () => void;
    onComplete: () => void;
  }): void {
    this.cancelAll();
    const token = this.generation;

    const attackerAnchor = HAND_ANCHOR_BY_ID[params.attackerId];
    const targetAnchor = HAND_ANCHOR_BY_ID[params.targetId];
    const attackerCh = this.channels[params.attackerId];
    const targetCh = this.channels[params.targetId];

    attackerCh.isAnimating = true;
    targetCh.isAnimating = true;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const scale = prefersReduced ? 0.15 : 1;

    // World-space positions & forward vectors
    const ax = attackerAnchor.position[0];
    const az = attackerAnchor.position[2];
    const aForwardZ = attackerAnchor.seat === 'near' ? -1 : 1;

    const tx = targetAnchor.position[0];
    const tz = targetAnchor.position[2];
    const tForwardZ = targetAnchor.seat === 'near' ? -1 : 1;

    // Contact point sits over the target's extended finger zone (~8.5cm ahead of target wrist)
    const contactX = tx;
    const contactZ = tz + tForwardZ * 0.085;

    // Natural yaw angle toward target (clamped so wrist/forearm stays anatomically natural)
    const rawDeltaX = contactX - ax;
    const rawDeltaZ = contactZ - az;
    const desiredYaw =
      attackerAnchor.seat === 'near'
        ? Math.atan2(-rawDeltaX, -rawDeltaZ)
        : Math.atan2(rawDeltaX, rawDeltaZ);
    const clampedYaw = Math.max(-0.48, Math.min(0.48, desiredYaw));

    // Align attacker's extended fingertips (~13.5cm ahead of wrist) with contact point
    const worldYaw = attackerAnchor.rotationY + clampedYaw;
    const rotatedFwdX = -Math.sin(worldYaw);
    const rotatedFwdZ = -Math.cos(worldYaw);

    const destWristX = contactX - rotatedFwdX * 0.135;
    const destWristZ = contactZ - rotatedFwdZ * 0.135;

    const travelDx = destWristX - ax;
    const travelDz = destWristZ - az;

    // Recoil direction for target (away from attacker)
    const recoilLen = Math.hypot(rawDeltaX, rawDeltaZ) || 1;
    const recoilDx = (rawDeltaX / recoilLen) * 0.012;
    const recoilDz = (rawDeltaZ / recoilLen) * 0.012;

    const tl = gsap.timeline({
      onComplete: () => {
        if (this.generation !== token) return;
        attackerCh.isAnimating = false;
        targetCh.isAnimating = false;
        this.activeTimeline = null;
        params.onDeskContact?.();
        params.onComplete();
      },
    });
    if (params.timeScale && params.timeScale !== 1) {
      tl.timeScale(params.timeScale);
    }
    this.activeTimeline = tl;

    // 1. Prepare: slight anticipation lift & pull-back
    tl.to(attackerCh, {
      dy: 0.048,
      dz: -aForwardZ * 0.022,
      pitch: -0.1,
      duration: ANIMATION_TIMING.attackPrepare * scale,
      ease: 'power2.out',
    });

    // 2. Approach: arc smoothly toward target contact point
    tl.to(attackerCh, {
      dx: travelDx,
      dz: travelDz,
      dy: 0.068,
      yaw: clampedYaw,
      pitch: -0.06,
      duration: ANIMATION_TIMING.attackApproach * 0.72 * scale,
      ease: 'power2.inOut',
    });

    // Tap down onto target fingers (with clean desk/hand clearance)
    tl.to(attackerCh, {
      dy: 0.032,
      pitch: 0.06,
      duration: ANIMATION_TIMING.attackApproach * 0.28 * scale,
      ease: 'power2.in',
    });

    // 3. Contact: commit authoritative game state exactly at contact
    tl.call(() => {
      if (this.generation !== token) return;
      params.onContact();
    });

    // Target recoil reaction (overlaps slightly with attacker lift-off)
    tl.to(
      targetCh,
      {
        dx: recoilDx,
        dz: recoilDz,
        dy: -0.004,
        pitch: 0.06,
        duration: ANIMATION_TIMING.attackTargetReact * 0.4 * scale,
        ease: 'power2.out',
      },
      '>',
    );
    tl.to(targetCh, {
      dx: 0,
      dz: 0,
      dy: 0,
      pitch: 0,
      duration: ANIMATION_TIMING.attackTargetReact * 0.6 * scale,
      ease: 'power2.out',
    });

    // 4. Attacker lift-off & smooth return to resting anchor
    tl.to(
      attackerCh,
      {
        dy: 0.048,
        pitch: -0.04,
        duration: ANIMATION_TIMING.attackContactHold * scale,
        ease: 'power1.out',
      },
      `<+0.02`,
    );
    tl.to(attackerCh, {
      dx: 0,
      dy: 0,
      dz: 0,
      pitch: 0,
      yaw: 0,
      roll: 0,
      duration: ANIMATION_TIMING.attackReturn * scale,
      ease: 'power2.inOut',
    });
  }

  runSplitSequence(params: {
    leftId: HandId;
    rightId: HandId;
    seat: 'near' | 'far';
    timeScale?: number;
    onRedistribute: () => void;
    onDeskContact?: () => void;
    onComplete: () => void;
  }): void {
    this.cancelAll();
    const token = this.generation;

    const leftCh = this.channels[params.leftId];
    const rightCh = this.channels[params.rightId];
    leftCh.isAnimating = true;
    rightCh.isAnimating = true;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const scale = prefersReduced ? 0.15 : 1;

    const leftAnchor = HAND_ANCHOR_BY_ID[params.leftId];
    const rightAnchor = HAND_ANCHOR_BY_ID[params.rightId];

    // Compute world-space inward travel so both palms meet cleanly at x = 0
    // Wrist separation ~0.044m (0.022m each side) + 16° outward forearm yaw keeps cuffs separated
    const contactHalfGap = 0.022;
    const leftDestX = Math.sign(leftAnchor.position[0]) * contactHalfGap;
    const rightDestX = Math.sign(rightAnchor.position[0]) * contactHalfGap;
    const leftDx = leftDestX - leftAnchor.position[0];
    const rightDx = rightDestX - rightAnchor.position[0];

    // In local hand space: Left turns inward with (+roll, -yaw); Right turns inward with (-roll, +yaw)
    const inwardRoll = 1.38;
    const inwardYaw = 0.28;

    const tl = gsap.timeline({
      onComplete: () => {
        if (this.generation !== token) return;
        leftCh.isAnimating = false;
        rightCh.isAnimating = false;
        this.activeTimeline = null;
        params.onDeskContact?.();
        params.onComplete();
      },
    });
    if (params.timeScale && params.timeScale !== 1) {
      tl.timeScale(params.timeScale);
    }
    this.activeTimeline = tl;

    // Stage 1 — Preparation: subtle lift and wrist extension while preserving current poses
    tl.to(
      [leftCh, rightCh],
      {
        dy: 0.036,
        pitch: -0.08,
        duration: ANIMATION_TIMING.splitPrepare * scale,
        ease: 'power2.out',
      },
      0,
    );

    // Stage 2 — Hands approach: converge toward center and rotate wrists/palms inward
    tl.to(
      leftCh,
      {
        dx: leftDx,
        dy: 0.095,
        yaw: -inwardYaw,
        roll: inwardRoll,
        pitch: -0.04,
        duration: ANIMATION_TIMING.splitApproach * scale,
        ease: 'power2.inOut',
      },
      '>',
    );
    tl.to(
      rightCh,
      {
        dx: rightDx,
        dy: 0.095,
        yaw: inwardYaw,
        roll: -inwardRoll,
        pitch: -0.04,
        duration: ANIMATION_TIMING.splitApproach * scale,
        ease: 'power2.inOut',
      },
      '<',
    );

    // Stage 3 & 4 — Physical contact & finger redistribution
    tl.call(() => {
      if (this.generation !== token) return;
      params.onRedistribute();
    });

    // Brief contact hold while fingers articulate into equal counts
    tl.to(
      [leftCh, rightCh],
      {
        dy: 0.09,
        pitch: 0.03,
        duration: ANIMATION_TIMING.splitContactHold * scale,
        ease: 'power1.inOut',
      },
      '>',
    );

    // Stage 5 — Return to exact resting positions and orientations
    tl.to([leftCh, rightCh], {
      dx: 0,
      dy: 0,
      dz: 0,
      pitch: 0,
      yaw: 0,
      roll: 0,
      duration: ANIMATION_TIMING.splitReturn * scale,
      ease: 'power2.inOut',
    });
  }

  /**
   * Smoothly slides all 4 hands onto their resting desk positions during Match Intro.
   */
  runMatchIntroEntrance(onComplete?: () => void): void {
    this.cancelAll();
    const token = this.generation;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const allIds: HandId[] = ['player-left', 'player-right', 'opponent-left', 'opponent-right'];
    if (prefersReduced) {
      onComplete?.();
      return;
    }

    for (const id of allIds) {
      const ch = this.channels[id];
      const anchor = HAND_ANCHOR_BY_ID[id];
      const pullSign = anchor.seat === 'near' ? 1 : -1;
      ch.dz = pullSign * 0.14;
      ch.dy = 0.035;
      ch.pitch = -0.06;
      ch.isAnimating = true;
    }

    const tl = gsap.timeline({
      onComplete: () => {
        if (this.generation !== token) return;
        for (const id of allIds) {
          this.channels[id].isAnimating = false;
        }
        this.activeTimeline = null;
        onComplete?.();
      },
    });
    this.activeTimeline = tl;

    tl.to(
      allIds.map((id) => this.channels[id]),
      {
        dx: 0,
        dy: 0,
        dz: 0,
        pitch: 0,
        yaw: 0,
        roll: 0,
        duration: 1.15,
        stagger: 0.06,
        ease: 'power3.out',
      },
      0.35,
    );
  }

  /**
   * Subtle celebratory wrist lift & settle on the winning player's hands without altering finger counts.
   */
  runVictoryGesture(winner: 'player1' | 'player2'): void {
    const token = this.generation;
    const leftId: HandId = winner === 'player1' ? 'player-left' : 'opponent-left';
    const rightId: HandId = winner === 'player1' ? 'player-right' : 'opponent-right';
    const leftCh = this.channels[leftId];
    const rightCh = this.channels[rightId];

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    leftCh.isAnimating = true;
    rightCh.isAnimating = true;

    const tl = gsap.timeline({
      onComplete: () => {
        if (this.generation !== token) return;
        leftCh.isAnimating = false;
        rightCh.isAnimating = false;
      },
    });

    tl.to([leftCh, rightCh], {
      dy: 0.055,
      pitch: -0.15,
      duration: 0.55,
      ease: 'power2.out',
    });
    tl.to(leftCh, { roll: 0.12, duration: 0.35, ease: 'power1.inOut' }, '<+0.1');
    tl.to(rightCh, { roll: -0.12, duration: 0.35, ease: 'power1.inOut' }, '<');
    tl.to([leftCh, rightCh], {
      dy: 0.015,
      pitch: -0.04,
      roll: 0,
      duration: 0.65,
      ease: 'power2.inOut',
    });
  }
}

export const handAnimationCoordinator = new HandAnimationCoordinator();
