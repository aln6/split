import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useGLTF } from '@react-three/drei';
import { DESK_DIMENSIONS } from '../../game/types';

function createEngravingTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 512, 128);
    ctx.font = 'italic 62px "Caveat", "Segoe Script", cursive';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(242, 235, 221, 0.88)';
    ctx.fillText('designed by aln', 256, 64);

    // Subtle chalk porosity / rough surface grain
    const imgData = ctx.getImageData(0, 0, 512, 128);
    const data = imgData.data;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] > 0) {
        const px = (i / 4) % 512;
        const py = Math.floor(i / 4 / 512);
        const grain = 0.78 + 0.22 * Math.sin(px * 0.9 + py * 1.3);
        data[i + 3] = Math.round(data[i + 3] * grain);
      }
    }
    ctx.putImageData(imgData, 0, 0);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function SchoolDesk() {
  const { scene } = useGLTF('/models/classroom/hero_desk_v2.glb');
  const engravingTex = useMemo(() => createEngravingTexture(), []);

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

  useEffect(() => () => engravingTex.dispose(), [engravingTex]);

  return (
    <group name="hero-school-desk">
      <primitive object={scene} />
      <mesh
        position={[0.52, DESK_DIMENSIONS.topY + 0.0008, 0.34]}
        rotation={[-Math.PI / 2, 0, -0.05]}
        receiveShadow
      >
        <planeGeometry args={[0.24, 0.06]} />
        <meshStandardMaterial
          map={engravingTex}
          transparent
          roughness={0.92}
          metalness={0}
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-1}
        />
      </mesh>
    </group>
  );
}

useGLTF.preload('/models/classroom/hero_desk_v2.glb');
