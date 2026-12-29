import { DESK_DIMENSIONS, FUTURE_HAND_ANCHORS } from '../game/types';
import type { HandId, PlayerId } from '../game/rules';
import { CINEMATIC_TIMING } from './cinematicConfig';
import type { CinematicSequence, FinalAttackFocus } from './cinematicStore';

type Vec3 = [number, number, number];

export interface Framing {
  position: Vec3;
  target: Vec3;
  fov: number;
}

/** One camera setup. Shots hard-cut from one to the next and drift from `from` to `to`. */
export interface Shot {
  from: Framing;
  to: Framing;
  duration: number;
  ease?: string;
  /** Phones held upright get their own angle: you at the bottom of the screen, your rival at the top */
  tall?: { from: Framing; to: Framing };
  /** Carries on from the previous shot's last position instead of cutting */
  continues?: boolean;
}

const TOP = DESK_DIMENSIONS.topY;

const ANCHORS: Record<HandId, readonly [number, number, number]> = {
  'player-left': FUTURE_HAND_ANCHORS[0].position,
  'player-right': FUTURE_HAND_ANCHORS[1].position,
  'opponent-left': FUTURE_HAND_ANCHORS[2].position,
  'opponent-right': FUTURE_HAND_ANCHORS[3].position,
};

const frame = (position: Vec3, target: Vec3, fov: number): Framing => ({ position, target, fov });

/** Both teams in profile, sliding in from either side of the screen. */
const FACE_OFF: Shot = {
  from: frame([0.98, TOP + 0.24, 0.05], [0, TOP + 0.06, 0], 38),
  to: frame([0.82, TOP + 0.21, 0.0], [0, TOP + 0.06, 0], 38),
  duration: 2.0,
  ease: 'power2.out',
  tall: {
    from: frame([0.16, TOP + 1.5, 1.12], [0, TOP, 0.0], 48),
    to: frame([0.0, TOP + 1.32, 0.98], [0, TOP, 0.0], 47),
  },
};

/** Beat 1: the last period of the day. Beat 2: our bench. Beat 3: two players, one strike. */
const OPENING: Shot[] = [
  {
    from: frame([1.95, 1.02, 1.55], [-2.9, 1.24, -0.75], 40),
    to: frame([1.4, 1.16, 1.3], [-2.9, 1.14, -0.75], 38),
    duration: CINEMATIC_TIMING.opening.benchAt,
    ease: 'sine.inOut',
    tall: {
      from: frame([2.1, 1.0, 1.3], [-2.9, 1.3, -0.9], 58),
      to: frame([1.35, 1.08, 1.0], [-2.9, 1.42, -0.9], 56),
    },
  },
  {
    from: frame([-0.42, TOP + 0.2, 0.12], [-0.1, TOP, -0.32], 34),
    to: frame([0.2, TOP + 0.17, 0.08], [0.06, TOP, -0.33], 32),
    duration: CINEMATIC_TIMING.opening.handsAt - CINEMATIC_TIMING.opening.benchAt,
    ease: 'sine.inOut',
    tall: {
      from: frame([-0.12, TOP + 0.86, 0.36], [0.02, TOP, -0.22], 42),
      to: frame([0.1, TOP + 0.76, 0.32], [0.035, TOP, -0.24], 41),
    },
  },
  {
    from: frame([1.02, TOP + 0.2, 0.1], [0, TOP + 0.05, -0.02], 38),
    to: frame([0.8, TOP + 0.15, 0.0], [0.05, TOP + 0.05, -0.04], 36),
    duration: CINEMATIC_TIMING.opening.totalSec - CINEMATIC_TIMING.opening.handsAt,
    ease: 'power2.out',
    tall: {
      from: frame([0.62, TOP + 0.98, 0.86], [0.12, TOP, -0.04], 48),
      to: frame([0.5, TOP + 0.76, 0.66], [0.16, TOP, -0.06], 46),
    },
  },
];

/** Beat 1: the classroom. Beat 2: the carving on our desk. Beat 3: the hands arrive. */
const MATCH_INTRO: Shot[] = [
  {
    from: frame([1.75, 1.42, 1.15], [-2.6, 1.55, -1.1], 46),
    to: frame([1.45, 1.36, 0.85], [-2.6, 1.5, -1.0], 44),
    duration: 1.2,
    ease: 'none',
    tall: {
      from: frame([1.75, 1.42, 1.15], [-2.6, 1.2, -1.1], 62),
      to: frame([1.45, 1.36, 0.85], [-2.6, 1.15, -1.0], 60),
    },
  },
  {
    from: frame([-0.3, TOP + 0.25, 0.66], [-0.12, TOP, 0.34], 34),
    to: frame([0.06, TOP + 0.21, 0.63], [0.05, TOP, 0.33], 32),
    duration: 1.0,
    ease: 'none',
    tall: {
      from: frame([-0.1, TOP + 0.86, 0.86], [-0.03, TOP, 0.27], 40),
      to: frame([0.05, TOP + 0.76, 0.8], [0.02, TOP, 0.27], 39),
    },
  },
  FACE_OFF,
];

/** Low angles only face the windows: the other walls are dark, and show where the sleeves end. */
const ROUND_INTROS: Shot[] = [
  {
    from: frame([0.74, TOP + 0.34, 0.5], [-0.06, TOP + 0.03, -0.05], 42),
    to: frame([0.62, TOP + 0.29, 0.4], [-0.05, TOP + 0.03, -0.04], 40),
    duration: 2.15,
    ease: 'sine.out',
    tall: {
      from: frame([0.22, TOP + 1.62, 1.12], [0, TOP, 0.0], 48),
      to: frame([0.1, TOP + 1.4, 1.0], [0, TOP, 0.0], 47),
    },
  },
  {
    from: frame([-0.42, TOP + 0.98, 0.86], [0, TOP + 0.02, 0.0], 44),
    to: frame([-0.18, TOP + 0.84, 0.74], [0, TOP + 0.02, 0.0], 42),
    duration: 2.15,
    ease: 'sine.out',
    tall: {
      from: frame([-0.22, TOP + 1.62, 1.12], [0, TOP, 0.0], 48),
      to: frame([-0.1, TOP + 1.4, 1.0], [0, TOP, 0.0], 47),
    },
  },
];

/** Side-on from the target's open side of the desk, so no sleeve can cross the lens. */
function finalAttackShots({ attackerId, targetId }: FinalAttackFocus): Shot[] {
  const seat = Math.sign(ANCHORS[attackerId][2]);
  const [tx, , tz] = ANCHORS[targetId];
  const side = Math.sign(tx);
  const contactZ = tz + seat * 0.085;
  const at = (closeness: number): Framing =>
    frame(
      [tx + side * 0.5 * closeness, TOP + 0.05 + 0.25 * closeness, contactZ + seat * 0.14 * closeness],
      [tx - side * 0.02, TOP + 0.05, contactZ],
      38,
    );
  // Upright: always from your end of the desk, so the blow travels up or down the screen
  const tall = (height: number, back: number, fov: number): Framing =>
    frame([tx * 0.72 - side * 0.06, TOP + height, contactZ + back], [tx * 0.94, TOP + 0.02, contactZ + seat * 0.02], fov);
  // On the left of the desk the side view would face the dark wall, so look down from your end
  const wideOrTall = (wide: Framing, upright: Framing) => (side < 0 ? upright : wide);
  return [
    // Contact lands at 1.4s, plus the freeze
    {
      from: wideOrTall(at(1), tall(0.82, 0.6, 46)),
      to: wideOrTall(at(0.8), tall(0.62, 0.46, 44)),
      duration: 1.62,
      ease: 'sine.out',
      tall: { from: tall(0.82, 0.6, 46), to: tall(0.62, 0.46, 44) },
    },
    // Then in tight on the fist going down
    {
      from: wideOrTall(
        frame([tx + side * 0.36, TOP + 0.17, tz + seat * 0.2], [tx, TOP + 0.06, tz + seat * 0.03], 36),
        tall(0.46, 0.36, 44),
      ),
      to: wideOrTall(
        frame([tx + side * 0.32, TOP + 0.13, tz + seat * 0.16], [tx, TOP + 0.05, tz + seat * 0.02], 34),
        tall(0.4, 0.32, 42),
      ),
      duration: 2.2,
      ease: 'sine.out',
      tall: { from: tall(0.46, 0.36, 44), to: tall(0.4, 0.32, 42) },
    },
  ];
}

/** A round ends: over the desk from your end, the surviving pair in the middle of the frame. */
function survivorShot(winner: PlayerId): Shot {
  const seat = winner === 'player1' ? 1 : -1;
  return {
    from: frame([0.06, TOP + 0.98, 0.1 * seat + 0.7], [0, TOP + 0.01, 0.08 * seat], 42),
    to: frame([0.0, TOP + 0.88, 0.1 * seat + 0.62], [0, TOP + 0.01, 0.08 * seat], 42),
    duration: 1.8,
    ease: 'sine.out',
    tall: {
      from: frame([0.1, TOP + 1.64, 0.16 * seat + 0.98], [0, TOP + 0.02, 0.13 * seat], 47),
      to: frame([0.0, TOP + 1.46, 0.16 * seat + 0.88], [0, TOP + 0.02, 0.13 * seat], 47),
    },
  };
}

/**
 * The match ends: one move, close over the desk from your end, so arms always run off
 * the edge of the frame and the wood fills the background. It then drifts aside to
 * leave room for the results card (left on wide screens, below on phones).
 */
function matchEndShots(winner: PlayerId): Shot[] {
  // Your thumbs up fills the frame. A lost match looks steeper down, to hold both pairs of hands
  const isYours = winner === 'player1';
  const z = isYours ? 0.1 : 0.05;
  const up = isYours ? 0.6 : 0.96;
  const back = isYours ? 0.6 : 0.5;
  const at = (x: number, height: number, distance: number, targetX: number, fov: number): Framing =>
    frame([x, TOP + up * height, z + back * distance], [targetX, TOP + 0.05, z], fov);
  const near = at(0, 1, 1, 0, 40);
  const tallAt = (x: number, height: number, distance: number, aimLower: number, fov: number): Framing =>
    frame([x, TOP + height, z + distance], [0, TOP + 0.04, z + aimLower], fov);
  const tallNear = isYours ? tallAt(0, 0.92, 0.72, 0, 47) : tallAt(0, 1.38, 0.66, 0, 47);
  return [
    {
      from: at(0.14, 1.35, 1.3, 0, 42),
      to: near,
      duration: 1.7,
      ease: 'power2.out',
      tall: { from: isYours ? tallAt(0.1, 1.2, 0.95, 0, 47) : tallAt(0.1, 1.6, 0.8, 0, 47), to: tallNear },
    },
    {
      from: near,
      to: at(-0.14, 1.06, 1.04, -0.18, 42),
      duration: 2.4,
      ease: 'sine.inOut',
      continues: true,
      tall: {
        from: tallNear,
        to: isYours ? tallAt(0, 0.95, 0.98, 0.25, 53) : tallAt(0, 1.42, 0.95, 0.27, 54),
      },
    },
  ];
}

export interface ShotContext {
  sequence: CinematicSequence;
  finalAttackFocus: FinalAttackFocus | null;
  splitPlayer: PlayerId | null;
  isFinalRound: boolean;
  isMatchOver: boolean;
  winner: PlayerId | null;
  roundNumber: number;
}

export function getShots(ctx: ShotContext): Shot[] | null {
  switch (ctx.sequence) {
    case 'opening':
      return OPENING;
    case 'matchIntro':
      return MATCH_INTRO;
    case 'roundIntro':
      return ctx.isFinalRound
        ? [{ ...FACE_OFF, duration: 2.45 }]
        : [ROUND_INTROS[ctx.roundNumber % ROUND_INTROS.length]];
    case 'finalAttack':
      return ctx.finalAttackFocus ? finalAttackShots(ctx.finalAttackFocus) : null;
    case 'split': {
      const seat = ctx.splitPlayer === 'player2' ? -1 : 1;
      // From your end of the desk: push in as the palms close, then ease back as they part.
      // Wide screens stay close, so the sleeves always run off the edge
      const z = seat > 0 ? 0.08 : -0.2;
      const start = frame([0.06, TOP + 0.8, z + 0.52], [0, TOP + 0.04, z], 40);
      const clap = frame([0.1, TOP + 0.52, z + 0.46], [0.02, TOP + 0.13, z - 0.02], 38);
      const parted = frame([0.05, TOP + 0.6, z + 0.44], [0, TOP + 0.06, z], 40);
      const tallStart = frame([0.08, TOP + 1.4, 0.13 * seat + 1.0], [0, TOP + 0.04, 0.09 * seat], 47);
      const tallClap = frame([0.16, TOP + 0.6, 0.1 * seat + 0.56], [0, TOP + 0.09, 0.08 * seat], 44);
      return [
        { from: start, to: clap, duration: 1.0, ease: 'power2.inOut', tall: { from: tallStart, to: tallClap } },
        {
          from: clap,
          to: parted,
          duration: 1.3,
          ease: 'power3.inOut',
          continues: true,
          tall: { from: tallClap, to: tallStart },
        },
      ];
    }
    case 'victory':
    case 'defeat': {
      const winner = ctx.winner ?? (ctx.sequence === 'defeat' ? 'player2' : 'player1');
      return ctx.isMatchOver ? matchEndShots(winner) : [survivorShot(winner)];
    }
    case 'draw':
      return [{ ...FACE_OFF, duration: 3 }];
    default:
      return null;
  }
}

/** Screens slimmer than this step further back, so nothing drops off the sides. */
const TALL_REFERENCE_ASPECT = 0.462;

export function fitFraming(shot: Shot, end: 'from' | 'to', aspect: number): Framing {
  if (aspect >= 1 || !shot.tall) return shot[end];
  const { position, target, fov } = shot.tall[end];
  const back = Math.max(1, TALL_REFERENCE_ASPECT / aspect);
  const step = (i: 0 | 1 | 2) => target[i] + (position[i] - target[i]) * back;
  return { position: [step(0), step(1), step(2)], target, fov };
}
