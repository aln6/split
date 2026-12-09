import { create } from 'zustand';

export type HandId =
  | 'player-left'
  | 'player-right'
  | 'opponent-left'
  | 'opponent-right';

export type FingerCount = 0 | 1 | 2 | 3 | 4 | 5;

export interface HandRecord {
  id: HandId;
  label: string;
  seat: 'near' | 'far';
  side: 'left' | 'right';
  fingerCount: FingerCount;
}

export const HAND_ORDER: readonly HandId[] = [
  'player-left',
  'player-right',
  'opponent-left',
  'opponent-right',
] as const;

const INITIAL_HANDS: Record<HandId, HandRecord> = {
  'player-left': {
    id: 'player-left',
    label: 'Player Left',
    seat: 'near',
    side: 'left',
    fingerCount: 1,
  },
  'player-right': {
    id: 'player-right',
    label: 'Player Right',
    seat: 'near',
    side: 'right',
    fingerCount: 1,
  },
  'opponent-left': {
    id: 'opponent-left',
    label: 'Opponent Left',
    seat: 'far',
    side: 'left',
    fingerCount: 1,
  },
  'opponent-right': {
    id: 'opponent-right',
    label: 'Opponent Right',
    seat: 'far',
    side: 'right',
    fingerCount: 1,
  },
};

export function isValidFingerCount(value: number): value is FingerCount {
  return Number.isInteger(value) && value >= 0 && value <= 5;
}

interface HandStoreState {
  hands: Record<HandId, HandRecord>;
  selectedHandId: HandId | null;
  hoveredHandId: HandId | null;
  showSkeleton: boolean;
  idleEnabled: boolean;
  devPanelVisible: boolean;

  setHandFingerCount: (id: HandId, count: number) => void;
  resetAllHands: () => void;
  selectHand: (id: HandId | null) => void;
  setHoveredHand: (id: HandId | null) => void;
  toggleSkeleton: () => void;
  toggleIdle: () => void;
  toggleDevPanel: () => void;
}

export const useHandStore = create<HandStoreState>((set) => ({
  hands: INITIAL_HANDS,
  selectedHandId: 'player-right',
  hoveredHandId: null,
  showSkeleton: false,
  idleEnabled: true,
  devPanelVisible: false,

  setHandFingerCount: (id, count) => {
    if (!isValidFingerCount(count)) {
      console.warn(`[SPLIT] Invalid finger count "${count}" for ${id}. Expected integer 0..5.`);
      return;
    }
    set((state) => ({
      hands: {
        ...state.hands,
        [id]: {
          ...state.hands[id],
          fingerCount: count,
        },
      },
    }));
  },

  resetAllHands: () =>
    set({
      hands: INITIAL_HANDS,
      selectedHandId: null,
    }),

  selectHand: (id) =>
    set((state) => ({
      selectedHandId: state.selectedHandId === id ? null : id,
    })),

  setHoveredHand: (id) => set({ hoveredHandId: id }),

  toggleSkeleton: () => set((state) => ({ showSkeleton: !state.showSkeleton })),
  toggleIdle: () => set((state) => ({ idleEnabled: !state.idleEnabled })),
  toggleDevPanel: () => set((state) => ({ devPanelVisible: !state.devPanelVisible })),
}));
