import { useEffect } from 'react';
import * as THREE from 'three';
import { useGLTF, useTexture } from '@react-three/drei';
import { useAppStore } from '../../state/useAppStore';
import { SCENERY_LAYER } from '../performance/scenery';
import { useCinematicStore } from '../../cinematics/cinematicStore';

const PROPS_URL = '/models/classroom/menu_props.glb';
const VIEW_URL = '/models/classroom/window_view.jpg';

/** Backlit coconut grove behind the palms, so the windows never open onto blank sky. */
export function WindowView() {
  const map = useTexture(VIEW_URL);
  map.colorSpace = THREE.SRGBColorSpace;
  return (
    <mesh position={[-17, 3.4, -2.5]} rotation={[0, Math.PI / 2, 0]} layers={SCENERY_LAYER} raycast={() => null}>
      <planeGeometry args={[34, 15]} />
      <meshBasicMaterial map={map} fog={false} />
    </mesh>
  );
}

/** Tiffin, chaya, manchadi seeds and umbrella: on the desk in menus, cleared away for play. */
export function MenuStillLife() {
  const { scene } = useGLTF(PROPS_URL);
  const isPlaying = useAppStore((s) => s.screen === 'playing');
  const isDuel = useCinematicStore((s) => s.openingBeat === 'hands' || s.openingBeat === 'logo');

  useEffect(() => {
    scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
  }, [scene]);

  return <primitive object={scene} visible={!isPlaying && !isDuel} />;
}

useGLTF.preload(PROPS_URL);
useTexture.preload(VIEW_URL);
