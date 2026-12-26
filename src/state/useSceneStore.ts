import { create } from 'zustand';

export type CameraAnchorId =
  | 'corridor'
  | 'entrance'
  | 'wideClassroom'
  | 'blackboard'
  | 'ceilingFan'
  | 'windowSide'
  | 'deskCloseup'
  | 'opponent';

interface SceneState {
  isSceneReady: boolean;
  loadingProgress: number;
  isFullscreen: boolean;
  setSceneReady: (ready: boolean) => void;
  setLoadingProgress: (progress: number) => void;
  setIsFullscreen: (fullscreen: boolean) => void;
}

export const useSceneStore = create<SceneState>((set) => ({
  isSceneReady: false,
  loadingProgress: 0.18,
  isFullscreen: false,
  setSceneReady: (ready) =>
    set({
      isSceneReady: ready,
      loadingProgress: ready ? 1 : 0.18,
    }),
  setLoadingProgress: (progress) => set({ loadingProgress: progress }),
  setIsFullscreen: (fullscreen) => set({ isFullscreen: fullscreen }),
}));
