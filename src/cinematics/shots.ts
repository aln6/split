import { DESK_DIMENSIONS, FUTURE_HAND_ANCHORS } from '../game/types';
import type { HandId, PlayerId } from '../game/rules';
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
  /** Tall screens: step back by this factor, and aim lower to lift the subject up the frame */
  portrait?: { pullBack?: number; aimLower?: number };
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
};

/** Beat 1: the classroom. Beat 2: the carving on our desk. Beat 3: the hands arrive. */
const MATCH_INTRO: Shot[] = [
  {
    from: frame([1.75, 1.42, 1.15], [-2.6, 1.55, -1.1], 46),
    to: frame([1.45, 1.36, 0.85], [-2.6, 1.5, -1.0], 44),
    duration: 1.2,
    ease: 'none',
  },
  {
    from: frame([-0.3, TOP + 0.25, 0.66], [-0.12, TOP, 0.34], 34),
    to: frame([0.06, TOP + 0.21, 0.63], [0.05, TOP, 0.33], 32),
    duration: 1.0,
    ease: 'none',
  },
  FACE_OFF,
];

/** Every angle looks towards the windows; the far wall is dark. */
const ROUND_INTROS: Shot[] = [
  {
    from: frame([0.74, TOP + 0.34, 0.5], [-0.06, TOP + 0.03, -0.05], 42),
    to: frame([0.62, TOP + 0.29, 0.4], [-0.05, TOP + 0.03, -0.04], 40),
    duration: 2.15,
    ease: 'sine.out',
  },
  {
    from: frame([0.7, TOP + 0.3, -0.5], [-0.05, TOP + 0.04, 0.04], 40),
    to: frame([0.56, TOP + 0.25, -0.44], [-0.04, TOP + 0.04, 0.03], 38),
    duration: 2.15,
    ease: 'sine.out',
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
  return [
    // Contact lands at 1.4s, plus the freeze
    { from: at(1), to: at(0.8), duration: 1.62, ease: 'sine.out' },
    // Then in tight on the fist going down
    {
      from: frame([tx + side * 0.36, TOP + 0.17, tz + seat * 0.2], [tx, TOP + 0.06, tz + seat * 0.03], 36),
      to: frame([tx + side * 0.32, TOP + 0.13, tz + seat * 0.16], [tx, TOP + 0.05, tz + seat * 0.02], 34),
      duration: 2.2,
      ease: 'sine.out',
    },
  ];
}

/** Facing the hands that are still standing, high enough that the desk fills the frame. */
function survivorShot(winner: PlayerId, isCelebrating: boolean): Shot {
  const seat = winner === 'player1' ? 1 : -1;
  if (isCelebrating && winner === 'player1') {
    // Your own win is seen over your raised hands. From the front, the open ends of
    // your sleeves (always off screen in play) would show.
    return {
      from: frame([0.08, TOP + 0.6, 0.82], [0, TOP + 0.1, 0.02], 46),
      to: frame([0.0, TOP + 0.54, 0.74], [0, TOP + 0.11, 0.02], 44),
      duration: 1.5,
      ease: 'sine.out',
      portrait: { pullBack: 1.25 },
    };
  }
  // Celebrating hands rise 15cm: stand back and aim higher
  return isCelebrating
    ? {
        from: frame([0.18 * seat, TOP + 0.66, -0.44 * seat], [0, TOP + 0.13, 0.14 * seat], 46),
        to: frame([0.05 * seat, TOP + 0.6, -0.38 * seat], [0, TOP + 0.14, 0.14 * seat], 44),
        duration: 1.5,
        ease: 'sine.out',
        portrait: { pullBack: 1.55 },
      }
    : {
        from: frame([0.16 * seat, TOP + 0.56, -0.2 * seat], [0, TOP + 0.04, 0.17 * seat], 46),
        to: frame([0.04 * seat, TOP + 0.5, -0.17 * seat], [0, TOP + 0.05, 0.17 * seat], 44),
        duration: 1.8,
        ease: 'sine.out',
        portrait: { pullBack: 1.75 },
      };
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
      return [
        {
          // Three-quarter view from the front: both palms visible as they press together
          from: frame([0.36 * seat, TOP + 0.44, -0.36 * seat], [0, TOP + 0.13, 0.13 * seat], 38),
          to: frame([0.24 * seat, TOP + 0.37, -0.28 * seat], [0, TOP + 0.13, 0.12 * seat], 35),
          duration: 2.3,
          ease: 'sine.inOut',
        },
      ];
    }
    case 'victory': {
      const winner = ctx.winner ?? 'player1';
      if (!ctx.isMatchOver) return [survivorShot(winner, false)];
      const seat = winner === 'player1' ? 1 : -1;
      return [
        survivorShot(winner, true),
        {
          // Raised hands against the sunlit windows
          from: frame([0.86, TOP + 0.3, 0.5 * seat], [-0.35, TOP + 0.24, 0.06 * seat], 46),
          to: frame([1.02, TOP + 0.36, 0.46 * seat], [-0.35, TOP + 0.27, 0.04 * seat], 48),
          duration: 6,
          ease: 'sine.out',
          // Clear of the results card
          portrait: { aimLower: 0.52 },
        },
      ];
    }
    case 'defeat':
      if (!ctx.isMatchOver) return [survivorShot('player2', false)];
      return [
        survivorShot('player2', true),
        {
          // Your side of the desk empties as the camera backs away
          from: frame([0.1, TOP + 0.62, 0.78], [0, TOP, 0.02], 46),
          to: frame([0.16, TOP + 0.95, 1.2], [0, TOP, -0.02], 48),
          duration: 6,
          ease: 'sine.out',
        },
      ];
    case 'draw':
      return [{ ...FACE_OFF, duration: 3 }];
    default:
      return null;
  }
}

/** Tall screens lose the sides of the frame, so open the lens up and step back if asked. */
export function fitFraming(framing: Framing, shot: Shot, isPortrait: boolean): Framing {
  if (!isPortrait) return framing;
  const { pullBack = 1, aimLower = 0 } = shot.portrait ?? {};
  const [tx, ty, tz] = framing.target;
  const [px, py, pz] = framing.position;
  return {
    position: [tx + (px - tx) * pullBack, ty + (py - ty) * pullBack, tz + (pz - tz) * pullBack],
    target: [tx, ty - aimLower, tz],
    fov: Math.min(74, framing.fov * 1.5),
  };
}
