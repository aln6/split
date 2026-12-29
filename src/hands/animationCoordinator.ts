import gsap from 'gsap';
import { FUTURE_HAND_ANCHORS } from '../game/types';
import type { HandId } from '../game/rules';
import { emitGameEvent } from '../audio/gameEvents';
import { CLAP_ELBOW_OUT } from './handPoses';

const CLAP_PALM_DEPTH = 0.0335;

export const ANIMATION_TIMING = {
  attackPrepare: 0.13,
  attackSwing: 0.16,
  attackStrike: 0.06,
  attackContactHold: 0.05,
  attackLift: 0.07,
  attackReturn: 0.35,
  attackRecoil: 0.07,
  attackRecover: 0.38,
  /** Real seconds, not slowed with the rest of the finishing blow */
  finisherFreeze: 0.2,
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
  /** Finger flex from an impact: positive buckles, negative presses back */
  jolt: number;
  /** 0 = showing its count, 1 = open flat for the SPLIT clap */
  clap: number;
  /** 0..1 towards the winner's fist, then the raised thumb, or the loser's flat hand */
  cheer: number;
  thumb: number;
  flat: number;
  isAnimating: boolean;
}

function createEmptyChannel(): HandMotionChannel {
  return { dx: 0, dy: 0, dz: 0, pitch: 0, yaw: 0, roll: 0, jolt: 0, clap: 0, cheer: 0, thumb: 0, flat: 0, isAnimating: false };
}

const HAND_ANCHOR_BY_ID: Record<HandId, (typeof FUTURE_HAND_ANCHORS)[number]> = {
  'player-left': FUTURE_HAND_ANCHORS[0],
  'player-right': FUTURE_HAND_ANCHORS[1],
  'opponent-left': FUTURE_HAND_ANCHORS[2],
  'opponent-right': FUTURE_HAND_ANCHORS[3],
};

/** Where an attack lands: over the target's extended fingers, ~8.5cm ahead of its wrist. */
export function getContactPoint(targetId: HandId): [number, number, number] {
  const { position, seat } = HAND_ANCHOR_BY_ID[targetId];
  return [position[0], position[1], position[2] + (seat === 'near' ? -0.085 : 0.085)];
}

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
      ch.jolt = 0;
      ch.clap = 0;
      ch.cheer = 0;
      ch.thumb = 0;
      ch.flat = 0;
      ch.isAnimating = false;
    }
  }

  runAttackSequence(params: {
    attackerId: HandId;
    targetId: HandId;
    timeScale?: number;
    /** The hit eliminates the target hand */
    isKnockout?: boolean;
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

    const tForwardZ = targetAnchor.seat === 'near' ? -1 : 1;

    const [contactX, , contactZ] = getContactPoint(params.targetId);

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
    const recoilDx = (rawDeltaX / recoilLen) * 0.02;
    const recoilDz = (rawDeltaZ / recoilLen) * 0.02;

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

    // Total stays under the online server's 1.05s attack window (ATTACK_CINEMATIC_MS)
    const T = ANIMATION_TIMING;
    const recoil = params.isKnockout ? 1.9 : 1;
    const isFinisher = params.isKnockout === true && (params.timeScale ?? 1) < 1;
    const twist = Math.sign(contactX - ax || targetAnchor.position[0]) * tForwardZ;

    // 1. Wind-up: lift, draw back and cock the wrist
    tl.to(attackerCh, {
      dy: 0.082,
      dz: -aForwardZ * 0.04,
      pitch: -0.24,
      duration: T.attackPrepare * scale,
      ease: 'power2.out',
    });

    // 2. Swing over the target
    tl.to(attackerCh, {
      dx: travelDx,
      dz: travelDz,
      dy: 0.088,
      yaw: clampedYaw,
      pitch: -0.2,
      duration: T.attackSwing * scale,
      ease: 'power2.inOut',
    });

    // 3. Snap down onto the target's fingers
    tl.to(attackerCh, {
      dy: 0.03,
      pitch: 0.12,
      duration: T.attackStrike * scale,
      ease: 'power3.in',
    });

    // 4. Contact: commit authoritative game state exactly at contact
    tl.call(() => {
      if (this.generation !== token) return;
      params.onContact();
      if (isFinisher) {
        // Freeze on the winning blow, then let it play out
        tl.timeScale(0.02);
        gsap.delayedCall(T.finisherFreeze, () => {
          if (this.generation === token) tl.timeScale(params.timeScale ?? 1);
        });
      }
    });
    tl.addLabel('hit');

    // Struck hand is knocked back, fingers buckle, then it springs home
    tl.to(
      targetCh,
      {
        dx: recoilDx * recoil,
        dz: recoilDz * recoil,
        dy: -0.006,
        pitch: 0.09 * recoil,
        roll: twist * 0.07 * recoil,
        jolt: 1,
        duration: T.attackRecoil * scale,
        ease: 'power3.out',
      },
      'hit',
    );
    if (isFinisher) {
      // Lifted by the blow, then the closed fist drops and bounces on the wood
      tl.to(targetCh, { dy: 0.05, duration: 0.1, ease: 'power2.out' }, `hit+=${T.attackRecoil}`);
      tl.to(
        targetCh,
        { dx: 0, dz: 0, dy: -0.012, pitch: 0, roll: twist * 0.22, duration: 0.3, ease: 'bounce.out' },
        `hit+=${T.attackRecoil + 0.1}`,
      );
    } else {
      tl.to(
        targetCh,
        { dx: 0, dz: 0, dy: 0, pitch: 0, roll: 0, duration: T.attackRecover * scale, ease: 'back.out(2.2)' },
        `hit+=${T.attackRecoil * scale}`,
      );
    }
    tl.to(
      targetCh,
      { jolt: 0, duration: T.attackRecover * scale, ease: 'elastic.out(1, 0.45)' },
      `hit+=${T.attackRecoil * scale}`,
    );

    // Attacker's fingers give on impact, hold for a beat, then lift away
    tl.to(attackerCh, { jolt: -0.5, duration: T.attackContactHold * 0.5 * scale, ease: 'power2.out' }, 'hit');
    tl.to(
      attackerCh,
      { dy: 0.066, pitch: -0.12, jolt: 0, duration: T.attackLift * scale, ease: 'power2.out' },
      `hit+=${T.attackContactHold * scale}`,
    );
    // Overlaps the target's spring-back instead of waiting for it
    tl.to(
      attackerCh,
      {
        dx: 0,
        dy: 0,
        dz: 0,
        pitch: 0,
        yaw: 0,
        roll: 0,
        duration: T.attackReturn * scale,
        ease: 'power2.inOut',
      },
      `hit+=${(T.attackContactHold + T.attackLift) * scale}`,
    );

    // A knockout thumps the desk: the resting hands hop
    if (params.isKnockout) {
      for (const id of Object.keys(this.channels) as HandId[]) {
        if (id === params.attackerId || id === params.targetId) continue;
        const ch = this.channels[id];
        tl.to(ch, { dy: 0.007, duration: 0.05 * scale, ease: 'power2.out' }, 'hit');
        tl.to(ch, { dy: 0, duration: 0.16 * scale, ease: 'bounce.out' }, `hit+=${0.05 * scale}`);
      }
    }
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

    // Wrist centre to palm surface, measured on the clap pose, so the palms meet at x = 0
    const contactHalfGap = CLAP_PALM_DEPTH;
    const leftDestX = Math.sign(leftAnchor.position[0]) * contactHalfGap;
    const rightDestX = Math.sign(rightAnchor.position[0]) * contactHalfGap;
    const leftDx = leftDestX - leftAnchor.position[0];
    const rightDx = rightDestX - rightAnchor.position[0];

    // In local hand space: Left turns inward with (+roll, -yaw); Right turns inward with (-roll, +yaw)
    const inwardRoll = Math.PI / 2;
    const inwardYaw = CLAP_ELBOW_OUT;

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

    // Stage 2 — Open and turn the palms to face each other first, then bring them together
    const approach = ANIMATION_TIMING.splitApproach * scale;
    const turns = [
      { ch: leftCh, dx: leftDx, yaw: -inwardYaw, roll: inwardRoll },
      { ch: rightCh, dx: rightDx, yaw: inwardYaw, roll: -inwardRoll },
    ];
    tl.addLabel('approach');
    for (const { ch, dx, yaw, roll } of turns) {
      tl.to(
        ch,
        { yaw, roll, clap: 1, dy: 0.095, pitch: 0, duration: approach * 0.72, ease: 'power2.out' },
        'approach',
      );
      tl.to(ch, { dx, duration: approach, ease: 'power3.in' }, 'approach');
    }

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
        pitch: 0,
        duration: ANIMATION_TIMING.splitContactHold * scale,
        ease: 'power1.inOut',
      },
      '>',
    );

    // Stage 5 — Part first, then turn back over and fold into the new counts
    const back = ANIMATION_TIMING.splitReturn * scale;
    tl.addLabel('return');
    tl.to([leftCh, rightCh], { dx: 0, duration: back, ease: 'power2.out' }, 'return');
    tl.to(
      [leftCh, rightCh],
      { clap: 0, dy: 0, dz: 0, pitch: 0, yaw: 0, roll: 0, duration: back * 0.85, ease: 'power2.inOut' },
      `return+=${back * 0.15}`,
    );
  }

  /** Parks every hand out of sight below the floor, until an entrance brings them back. */
  hideHands(): void {
    this.cancelAll();
    for (const ch of Object.values(this.channels)) {
      ch.dy = -4;
      ch.isAnimating = true;
    }
  }

  /**
   * Smoothly slides all 4 hands onto their resting desk positions during Match Intro.
   */
  runMatchIntroEntrance(isFullIntro = false): void {
    this.cancelAll();
    const token = this.generation;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const allIds: HandId[] = ['player-left', 'player-right', 'opponent-left', 'opponent-right'];
    if (prefersReduced) return;

    for (const id of allIds) {
      const ch = this.channels[id];
      const anchor = HAND_ANCHOR_BY_ID[id];
      const pullSign = anchor.seat === 'near' ? 1 : -1;
      // The full intro opens on an empty desk
      ch.dz = pullSign * (isFullIntro ? 0.6 : 0.3);
      // Out of sight below the floor until the cut to the hands
      ch.dy = isFullIntro ? -4 : 0.035;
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
      },
    });
    this.activeTimeline = tl;
    if (isFullIntro) tl.set(allIds.map((id) => this.channels[id]), { dy: 0.035 }, 2.2);

    tl.to(
      allIds.map((id) => this.channels[id]),
      {
        dx: 0,
        dy: 0,
        dz: 0,
        pitch: 0,
        yaw: 0,
        roll: 0,
        duration: isFullIntro ? 0.85 : 0.8,
        stagger: 0.07,
        ease: 'back.out(1.15)',
      },
      isFullIntro ? 2.28 : 0.2,
    );
  }

  /** Match over: the winner pumps both fists into a thumbs up, the loser's hands flop onto the desk. */
  runMatchEndGesture(winner: 'player1' | 'player2'): void {
    this.cancelAll();
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const near: HandId[] = ['player-left', 'player-right'];
    const far: HandId[] = ['opponent-left', 'opponent-right'];
    const [winners, losers] = winner === 'player1' ? [near, far] : [far, near];
    const token = this.generation;
    const tl = gsap.timeline();
    this.activeTimeline = tl;

    for (const id of winners) {
      const ch = this.channels[id];
      const anchor = HAND_ANCHOR_BY_ID[id];
      ch.isAnimating = true;
      // Anatomical left rolls one way, right the other, so both thumbs end on top
      const turn = anchor.side === 'left' ? 1 : -1;
      const inward = -Math.sign(anchor.position[0]) * 0.035;
      const isFar = anchor.seat === 'far';
      // Seen from above, a half turn shows a thumb best: straight up it reads as a raised finger
      const upright = isFar ? 1.0 : 0.62;
      const forward = isFar ? 0.13 : 0.02;
      tl.to(ch, { cheer: 1, dy: 0.1, dx: inward, dz: forward, roll: turn * upright * 0.85, duration: 0.32, ease: 'back.out(1.5)' }, 0.1);
      for (let i = 0; i < 2; i++) {
        tl.to(ch, { dy: 0.03, duration: 0.13, ease: 'power2.in' }, 0.44 + i * 0.36);
        tl.to(ch, { dy: 0.11, duration: 0.22, ease: 'back.out(2)' }, 0.57 + i * 0.36);
      }
      tl.to(ch, { thumb: 1, duration: 0.2, ease: 'back.out(2.4)' }, 1.16);
      tl.to(ch, { roll: turn * upright, dy: 0.05, duration: 0.45, ease: 'back.out(1.4)' }, 1.16);
      // Keeps breathing behind the results card
      tl.to(ch, { dy: 0.058, duration: 1.3, ease: 'sine.inOut', repeat: -1, yoyo: true }, 1.7);
    }
    tl.call(
      () => {
        if (this.generation === token) emitGameEvent('thumbsUp', { player: winner });
      },
      [],
      1.2,
    );

    losers.forEach((id, i) => {
      const ch = this.channels[id];
      ch.isAnimating = true;
      const at = 0.25 + i * 0.09;
      const anchor = HAND_ANCHOR_BY_ID[id];
      // Drawn back and apart, clear of the winner's hands
      const back = anchor.seat === 'near' ? 0.05 : -0.09;
      tl.to(ch, { dx: Math.sign(anchor.position[0]) * 0.012, dz: back, dy: 0.075, pitch: 0.16, flat: 1, duration: 0.34, ease: 'power2.out' }, at);
      tl.to(ch, { dy: 0, pitch: 0, duration: 0.42, ease: 'bounce.out' }, at + 0.4);
    });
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
