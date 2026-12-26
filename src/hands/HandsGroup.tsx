import { FUTURE_HAND_ANCHORS } from '../game/types';
import { HandModel } from './HandModel';
import { useAppStore } from '../state/useAppStore';
import { useCinematicStore } from '../cinematics/cinematicStore';
import type { HandId } from '../state/useHandStore';

const ANCHOR_TO_HAND_ID: Record<string, HandId> = {
  'near-left': 'player-left',
  'near-right': 'player-right',
  'far-left': 'opponent-left',
  'far-right': 'opponent-right',
};

export function HandsGroup() {
  const screen = useAppStore((s) => s.screen);
  const isOpening = useCinematicStore((s) => s.activeSequence === 'opening');

  // Keep wide/menu views clear of disconnected gameplay hands
  if (screen !== 'playing' && !isOpening) return null;

  return (
    <group name="hands-group">
      {FUTURE_HAND_ANCHORS.map((anchor, index) => {
        const handId = ANCHOR_TO_HAND_ID[`${anchor.seat}-${anchor.side}`];
        return (
          <HandModel
            key={handId}
            handId={handId}
            side={anchor.side}
            position={anchor.position}
            rotationY={anchor.rotationY}
            phaseOffset={index * 1.37}
          />
        );
      })}
    </group>
  );
}
