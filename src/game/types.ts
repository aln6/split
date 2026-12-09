/**
 * Phase 01 spatial anchors & future gameplay boundary types.
 * Keeps 3D rendering decoupled from future Chopsticks turn/hand logic.
 */

export type PlayerSeat = 'near' | 'far';
export type HandSide = 'left' | 'right';

export interface HandAnchor {
  seat: PlayerSeat;
  side: HandSide;
  /** World-space resting position on the desk surface */
  position: readonly [number, number, number];
  /** Y-axis rotation in radians so fingers face the opponent */
  rotationY: number;
}

export const DESK_DIMENSIONS = {
  width: 1.56,
  depth: 0.88,
  thickness: 0.036,
  topY: 0.74,
} as const;

/**
 * Reserved surface coordinates for Phase 02's four interactive hand models.
 * Near player sits at +Z looking toward -Z; far player sits at -Z looking toward +Z.
 */
export const FUTURE_HAND_ANCHORS: readonly HandAnchor[] = [
  { seat: 'near', side: 'left', position: [-0.24, DESK_DIMENSIONS.topY, 0.21], rotationY: 0 },
  { seat: 'near', side: 'right', position: [0.24, DESK_DIMENSIONS.topY, 0.21], rotationY: 0 },
  { seat: 'far', side: 'left', position: [0.24, DESK_DIMENSIONS.topY, -0.21], rotationY: Math.PI },
  { seat: 'far', side: 'right', position: [-0.24, DESK_DIMENSIONS.topY, -0.21], rotationY: Math.PI },
] as const;
