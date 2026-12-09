import { lazy, Suspense, useEffect } from 'react';
import { SplitScene } from './scene/SplitScene';
import { GameHud } from './ui/GameHud';
import { MenuOverlay } from './ui/MenuOverlay';
import { LoadingScreen } from './ui/LoadingScreen';
import { useAppStore } from './state/useAppStore';
import { useGameStore } from './state/useGameStore';
import { useCinematicStore } from './cinematics/cinematicStore';
import { initAudioBridge } from './audio/audioBridge';
import { initHapticBridge } from './haptics/hapticBridge';

const SingleHandPreview = lazy(() =>
  import('./hands/SingleHandPreview').then((m) => ({ default: m.SingleHandPreview })),
);
const HandV2Preview = lazy(() =>
  import('./hands/HandV2Preview').then((m) => ({ default: m.HandV2Preview })),
);
const ClassroomV2Preview = lazy(() =>
  import('./scene/ClassroomV2Preview').then((m) => ({ default: m.ClassroomV2Preview })),
);
const HandDevPanel = lazy(() =>
  import('./ui/HandDevPanel').then((m) => ({ default: m.HandDevPanel })),
);

export function App() {
  const screen = useAppStore((s) => s.screen);
  const isEnteringMatch = useAppStore((s) => s.isEnteringMatch);
  const isRoundTransitioning = useGameStore((s) => s.isRoundTransitioning);
  const activeSequence = useCinematicStore((s) => s.activeSequence);
  const openingFadeOpacity = useCinematicStore((s) => s.openingFadeOpacity);
  const showDevPanel =
    import.meta.env.DEV &&
    screen === 'playing' &&
    activeSequence === 'none' &&
    !isEnteringMatch &&
    !isRoundTransitioning;
  const previewParam =
    import.meta.env.DEV && typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('preview')
      : null;
  const isHandPreview = import.meta.env.DEV && previewParam === 'hand';
  const isHandV2Preview = import.meta.env.DEV && previewParam === 'hand-v2';
  const isClassroomV2Preview = import.meta.env.DEV && previewParam === 'classroom-v2';

  useEffect(() => {
    if (isHandPreview || isHandV2Preview || isClassroomV2Preview) return;
    const unsubAudio = initAudioBridge();
    const unsubHaptics = initHapticBridge();
    return () => {
      unsubAudio();
      unsubHaptics();
    };
  }, [isHandPreview, isHandV2Preview, isClassroomV2Preview]);

  if (isClassroomV2Preview) {
    return (
      <Suspense fallback={null}>
        <ClassroomV2Preview />
      </Suspense>
    );
  }

  if (isHandV2Preview) {
    return (
      <Suspense fallback={null}>
        <HandV2Preview />
      </Suspense>
    );
  }

  if (isHandPreview) {
    return (
      <Suspense fallback={null}>
        <SingleHandPreview />
      </Suspense>
    );
  }

  return (
    <>
      <SplitScene />
      <MenuOverlay />
      <GameHud />
      {showDevPanel && (
        <Suspense fallback={null}>
          <HandDevPanel />
        </Suspense>
      )}
      {openingFadeOpacity > 0.005 && (
        <div
          className="cinematic-black-fade"
          style={{ opacity: openingFadeOpacity }}
          aria-hidden="true"
        />
      )}
      <LoadingScreen />
    </>
  );
}

export default App;
