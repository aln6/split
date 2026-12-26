import { useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { ContactShadows, Environment } from '@react-three/drei';
import { DESK_DIMENSIONS } from '../../game/types';
import { useAppStore } from '../../state/useAppStore';
import { useCinematicStore } from '../../cinematics/cinematicStore';

interface ClassroomLightingProps {
  isMobile: boolean;
}

export function ClassroomLighting({ isMobile }: ClassroomLightingProps) {
  const graphicsQuality = useAppStore((s) => s.graphicsQuality);
  const hemiRef = useRef<THREE.HemisphereLight>(null);
  const sunRef = useRef<THREE.DirectionalLight>(null);
  const fillRef = useRef<THREE.DirectionalLight>(null);

  useFrame((_, delta) => {
    const seq = useCinematicStore.getState().activeSequence;
    const defeatMood = useCinematicStore.getState().defeatMoodActive;
    const isMenu = useAppStore.getState().screen !== 'playing';
    const targetHemi = isMenu
      ? 0.95
      : defeatMood || seq === 'defeat'
        ? 0.18
        : seq === 'finalAttack' || seq === 'split'
          ? 0.22
          : 0.3;
    const targetSun =
      defeatMood || seq === 'defeat'
        ? 5.0
        : seq === 'finalAttack' || seq === 'split' || seq === 'victory'
          ? 7.4
          : 6.8;

    const k = 1 - Math.exp(-4.5 * Math.min(delta, 0.05));
    if (hemiRef.current) {
      hemiRef.current.intensity = THREE.MathUtils.lerp(hemiRef.current.intensity, targetHemi, k);
    }
    if (fillRef.current) {
      // Sunlight bouncing back off the far wall, so the window side of the room glows on the home screen
      fillRef.current.intensity = THREE.MathUtils.lerp(fillRef.current.intensity, isMenu ? 1.5 : 0.3, k);
    }
    if (sunRef.current) {
      sunRef.current.intensity = THREE.MathUtils.lerp(sunRef.current.intensity, targetSun, k);
    }
  });

  const shadowMapSize =
    graphicsQuality === 'low' ? 1024 : graphicsQuality === 'high' && !isMobile ? 4096 : 2048;

  return (
    <>
      <hemisphereLight ref={hemiRef} args={['#dce8f5', '#8f7254', 0.3]} />

      <directionalLight
        ref={sunRef}
        // Low afternoon sun: throws the window bars across the hero desk
        position={[-9.2, 3.9, 2.2]}
        intensity={6.8}
        color="#ffcd96"
        castShadow
        shadow-mapSize-width={shadowMapSize}
        shadow-mapSize-height={shadowMapSize}
        shadow-camera-near={1}
        shadow-camera-far={24}
        // Covers the whole room, otherwise the shadow edge shows as a seam on the front wall
        shadow-camera-left={-5.7}
        shadow-camera-right={5.7}
        shadow-camera-top={5}
        shadow-camera-bottom={-2.1}
        shadow-bias={-0.0002}
        shadow-normalBias={0.025}
        shadow-radius={2}
      />

      <directionalLight ref={fillRef} position={[3.2, 2.4, 2.2]} intensity={0.3} color="#ffdcae" />

      {graphicsQuality !== 'low' && (
        <ContactShadows
          position={[0, DESK_DIMENSIONS.topY + 0.001, 0]}
          opacity={0.38}
          scale={2.2}
          blur={1.8}
          far={0.55}
          resolution={graphicsQuality === 'high' && !isMobile ? 512 : 256}
          color="#24160b"
        />
      )}

      <Environment files="/models/classroom/kerala_afternoon_1k.hdr" environmentIntensity={0.36} />
    </>
  );
}
