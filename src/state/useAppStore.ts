import { create } from 'zustand';
import type { CameraMode } from './useSceneStore';

export type MenuScreen =
  | 'main'
  | 'mode'
  | 'difficulty'
  | 'howToPlay'
  | 'settings'
  | 'playing';

export type GraphicsQuality = 'low' | 'medium' | 'high';

interface PersistedSettings {
  defaultCamera: CameraMode;
  graphicsQuality: GraphicsQuality;
  reducedMotion: boolean;
  masterVolume: number;
  ambienceVolume: number;
  sfxVolume: number;
  musicVolume: number;
  muted: boolean;
  hapticsEnabled: boolean;
}

const SETTINGS_KEY = 'split-settings-v1';

function clamp01(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v)
    ? Math.max(0, Math.min(1, v))
    : fallback;
}

function loadSettings(): PersistedSettings {
  const systemReduced =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const fallback: PersistedSettings = {
    defaultCamera: 'seated',
    graphicsQuality: 'medium',
    reducedMotion: systemReduced,
    masterVolume: 0.85,
    ambienceVolume: 0.72,
    sfxVolume: 0.9,
    musicVolume: 0.55,
    muted: false,
    hapticsEnabled: true,
  };

  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedSettings>;
    return {
      defaultCamera:
        parsed.defaultCamera === 'topDown' ? 'topDown' : 'seated',
      graphicsQuality:
        parsed.graphicsQuality === 'low' || parsed.graphicsQuality === 'high'
          ? parsed.graphicsQuality
          : 'medium',
      reducedMotion:
        typeof parsed.reducedMotion === 'boolean'
          ? parsed.reducedMotion
          : systemReduced,
      masterVolume: clamp01(parsed.masterVolume, fallback.masterVolume),
      ambienceVolume: clamp01(parsed.ambienceVolume, fallback.ambienceVolume),
      sfxVolume: clamp01(parsed.sfxVolume, fallback.sfxVolume),
      musicVolume: clamp01(parsed.musicVolume, fallback.musicVolume),
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : false,
      hapticsEnabled:
        typeof parsed.hapticsEnabled === 'boolean' ? parsed.hapticsEnabled : true,
    };
  } catch {
    return fallback;
  }
}

function saveSettings(settings: PersistedSettings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

interface AppState extends PersistedSettings {
  screen: MenuScreen;
  settingsReturnTo: 'main' | 'paused';
  isPaused: boolean;
  isEnteringMatch: boolean;

  setScreen: (screen: MenuScreen) => void;
  openSettings: (returnTo: 'main' | 'paused') => void;
  closeSettings: () => void;
  setPaused: (paused: boolean) => void;
  setEnteringMatch: (entering: boolean) => void;
  setDefaultCamera: (camera: CameraMode) => void;
  setGraphicsQuality: (quality: GraphicsQuality) => void;
  setReducedMotion: (reduced: boolean) => void;
  setMasterVolume: (volume: number) => void;
  setAmbienceVolume: (volume: number) => void;
  setSfxVolume: (volume: number) => void;
  setMusicVolume: (volume: number) => void;
  setMuted: (muted: boolean) => void;
  setHapticsEnabled: (enabled: boolean) => void;
}

const initialSettings = loadSettings();

function persistFromState(s: AppState) {
  saveSettings({
    defaultCamera: s.defaultCamera,
    graphicsQuality: s.graphicsQuality,
    reducedMotion: s.reducedMotion,
    masterVolume: s.masterVolume,
    ambienceVolume: s.ambienceVolume,
    sfxVolume: s.sfxVolume,
    musicVolume: s.musicVolume,
    muted: s.muted,
    hapticsEnabled: s.hapticsEnabled,
  });
}

export const useAppStore = create<AppState>((set, get) => ({
  ...initialSettings,
  screen: 'main',
  settingsReturnTo: 'main',
  isPaused: false,
  isEnteringMatch: false,

  setScreen: (screen) => set({ screen }),

  openSettings: (returnTo) =>
    set({
      settingsReturnTo: returnTo,
      screen: returnTo === 'main' ? 'settings' : get().screen,
    }),

  closeSettings: () => {
    const { settingsReturnTo } = get();
    if (settingsReturnTo === 'main') {
      set({ screen: 'main' });
    }
  },

  setPaused: (isPaused) => set({ isPaused }),
  setEnteringMatch: (isEnteringMatch) => set({ isEnteringMatch }),

  setDefaultCamera: (defaultCamera) => {
    set({ defaultCamera });
    persistFromState(get());
  },

  setGraphicsQuality: (graphicsQuality) => {
    set({ graphicsQuality });
    persistFromState(get());
  },

  setReducedMotion: (reducedMotion) => {
    set({ reducedMotion });
    persistFromState(get());
  },

  setMasterVolume: (masterVolume) => {
    set({ masterVolume: clamp01(masterVolume, 0.8) });
    persistFromState(get());
  },

  setAmbienceVolume: (ambienceVolume) => {
    set({ ambienceVolume: clamp01(ambienceVolume, 0.65) });
    persistFromState(get());
  },

  setSfxVolume: (sfxVolume) => {
    set({ sfxVolume: clamp01(sfxVolume, 0.85) });
    persistFromState(get());
  },

  setMusicVolume: (musicVolume) => {
    set({ musicVolume: clamp01(musicVolume, 0.4) });
    persistFromState(get());
  },

  setMuted: (muted) => {
    set({ muted });
    persistFromState(get());
  },

  setHapticsEnabled: (hapticsEnabled) => {
    set({ hapticsEnabled });
    persistFromState(get());
  },
}));
