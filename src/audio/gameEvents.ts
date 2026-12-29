import type { HandId, PlayerId } from '../game/rules';

export type GameAnimationEventMap = {
  handSelected: { handId: HandId; player: PlayerId };
  attackStarted: { attackerId: HandId; targetId: HandId; player: PlayerId };
  physicalContact: { attackerId: HandId; targetId: HandId; nextTargetCount: number };
  fingerTransition: { handId: HandId; fromCount: number; toCount: number };
  handEliminated: { handId: HandId; owner: PlayerId };
  splitStarted: { player: PlayerId; left: number; right: number };
  splitPalmContact: { player: PlayerId; left: number; right: number };
  splitCompleted: { player: PlayerId; left: number; right: number };
  handRevived: { handId: HandId; owner: PlayerId; toCount: number };
  /** The winner's thumbs spring up at the end of a match */
  thumbsUp: { player: PlayerId };
  deskContact: { handId: HandId };
  invalidAction: { reason: string };
  uiClick: { kind: 'primary' | 'secondary' | 'toggle' };
  turnCompleted: { nextPlayer: PlayerId; turnNumber: number };
  matchCompleted: { status: 'won' | 'draw'; winner: PlayerId | null; turnNumber: number };
};

type EventKey = keyof GameAnimationEventMap;
type Listener<K extends EventKey> = (payload: GameAnimationEventMap[K]) => void;

const listeners: { [K in EventKey]?: Set<Listener<K>> } = {};

export function onGameEvent<K extends EventKey>(event: K, listener: Listener<K>): () => void {
  if (!listeners[event]) {
    listeners[event] = new Set() as never;
  }
  const set = listeners[event] as Set<Listener<K>>;
  set.add(listener);
  return () => {
    set.delete(listener);
  };
}

export function emitGameEvent<K extends EventKey>(event: K, payload: GameAnimationEventMap[K]): void {
  const set = listeners[event] as Set<Listener<K>> | undefined;
  if (!set) return;
  for (const fn of set) {
    fn(payload);
  }
}
