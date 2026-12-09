import { create } from 'zustand';

export type CameraMode = 'seated' | 'topDown';

export type CameraAnchorId =
  | 'corridor'
  | 'entrance'
  | 'wideClassroom'
  | 'blackboard'
  | 'ceilingFan'
  | 'windowSide'
  | 'deskCloseup'
  | 'seated'
  | 'opponent'
  | 'topDown';

interface SceneState {
  cameraMode: CameraMode;
  isSceneReady: boolean;
  loadingProgress: number;
  isFullscreen: boolean;
  setCameraMode: (mode: CameraMode) => void;
  toggleCameraMode: () => void;
  setSceneReady: (ready: boolean) => void;
  setLoadingProgress: (progress: number) => void;
  setIsFullscreen: (fullscreen: boolean) => void;
}

export const useSceneStore = create<SceneState>((set) => ({
  cameraMode: 'seated',
  isSceneReady: false,
  loadingProgress: 0.18,
  isFullscreen: false,
  setCameraMode: (mode) => set({ cameraMode: mode }),
  toggleCameraMode: () =>
    set((state) => ({
      cameraMode: state.cameraMode === 'seated' ? 'topDown' : 'seated',
    })),
  setSceneReady: (ready) =>
    set({
      isSceneReady: ready,
      loadingProgress: ready ? 1 : 0.18,
    }),
  setLoadingProgress: (progress) => set({ loadingProgress: progress }),
  setIsFullscreen: (fullscreen) => set({ isFullscreen: fullscreen }),
}));
