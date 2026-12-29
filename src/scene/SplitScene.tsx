import { Component, ReactNode, Suspense, useCallback, useEffect, useState } from 'react';
import * as THREE from 'three';
import { Canvas } from '@react-three/fiber';
import { SchoolDesk } from './components/SchoolDesk';
import { ClassroomEnvironment } from './components/ClassroomEnvironment';
import { MenuStillLife, WindowView } from './components/MenuStillLife';
import { ChalkScore } from './components/ChalkScore';
import { ImpactEffects } from './components/ImpactEffects';
import { ClassroomLighting } from './lighting/ClassroomLighting';
import { CameraRig } from './camera/CameraRig';
import { AdaptiveResolution, ShadowSchedule } from './performance/FrameBudget';
import { isIntegratedGpu } from './performance/gpu';
import { SceneWarmup } from './performance/SceneWarmup';
import { installSkyLight } from './performance/skyLight';
import { HandsGroup } from '../hands/HandsGroup';
import { useSceneStore } from '../state/useSceneStore';
import { useGameStore } from '../state/useGameStore';
import { useAppStore } from '../state/useAppStore';
import { WebGLFallback } from '../ui/WebGLFallback';

interface ErrorBoundaryState {
  hasError: boolean;
}

class CanvasErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return <WebGLFallback />;
    }
    return this.props.children;
  }
}

function isWebGLAvailable(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return !!(
      window.WebGLRenderingContext &&
      (canvas.getContext('webgl2') || canvas.getContext('webgl'))
    );
  } catch {
    return false;
  }
}

/** Moves the loading bar while files arrive. Finishing the bar is SceneWarmup's job. */
function trackDownloads() {
  const { setLoadingProgress } = useSceneStore.getState();
  let furthest = 0;
  THREE.DefaultLoadingManager.onProgress = (_url, loaded, total) => {
    if (total === 0) return;
    furthest = Math.max(furthest, 0.12 + (loaded / total) * 0.5);
    setLoadingProgress(furthest);
  };
}
trackDownloads();
installSkyLight();

export function SplitScene() {
  const [webglSupported] = useState(() => isWebGLAvailable());
  const [isMobile, setIsMobile] = useState(() => window.innerWidth <= 768);
  const graphicsQuality = useAppStore((s) => s.graphicsQuality);

  // Nothing is drawn until the warm-up is done, or it would stall on the same work
  const [isWarm, setIsWarm] = useState(false);
  const handleWarm = useCallback(() => setIsWarm(true), []);

  const dprLimit =
    graphicsQuality === 'low'
      ? 1
      : graphicsQuality === 'medium'
        ? isIntegratedGpu && !isMobile
          ? 1
          : 1.5
        : isMobile
          ? 1.5
          : 2;
  const maxDpr = Math.min(window.devicePixelRatio, dprLimit);

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth <= 768);
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, []);

  if (!webglSupported) {
    return <WebGLFallback />;
  }

  return (
    <div className="scene-viewport" aria-label="3D school desk environment">
      <CanvasErrorBoundary>
        <Canvas
          frameloop={isWarm ? 'always' : 'never'}
          shadows={{ type: THREE.PCFShadowMap }}
          dpr={maxDpr}
          camera={{ fov: 48, near: 0.1, far: 45, position: [1.65, 1.62, 2.35] }}
          gl={{
            antialias: graphicsQuality !== 'low',
            powerPreference: 'high-performance',
            toneMapping: THREE.ACESFilmicToneMapping,
            toneMappingExposure: 0.98,
          }}
          onPointerMissed={() => useGameStore.getState().clearSelection()}
        >
          <color attach="background" args={['#d9e5ef']} />
          <fogExp2 attach="fog" args={['#dfd4be', 0.015]} />

          <Suspense fallback={null}>
            <ClassroomLighting isMobile={isMobile} />
            <SchoolDesk />
            <HandsGroup />
            <ImpactEffects />
            <ChalkScore />
            <ClassroomEnvironment />
            <WindowView />
            <MenuStillLife />
            <ShadowSchedule />
            <SceneWarmup onReady={handleWarm} />
          </Suspense>
          <CameraRig />
          <AdaptiveResolution maxDpr={maxDpr} />
        </Canvas>
      </CanvasErrorBoundary>
    </div>
  );
}
