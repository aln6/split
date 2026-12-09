import { useEffect } from 'react';
import * as THREE from 'three';
import { useGLTF } from '@react-three/drei';

export function SchoolDesk() {
  const { scene } = useGLTF('/models/classroom/hero_desk_v2.glb');

  useEffect(() => {
    scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        const mat = obj.material;
        if (mat instanceof THREE.MeshStandardMaterial) {
          mat.envMapIntensity = mat.name.includes('Teak') ? 0.55 : 0.35;
          mat.needsUpdate = true;
        }
      }
    });
  }, [scene]);

  return <primitive object={scene} name="hero-school-desk" />;
}

useGLTF.preload('/models/classroom/hero_desk_v2.glb');
