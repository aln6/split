import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import { onGameEvent } from '../../audio/gameEvents';
import { useAppStore } from '../../state/useAppStore';
import { DESK_DIMENSIONS } from '../../game/types';
import { markScenery, SCENERY_LAYER, shareTextures } from '../performance/scenery';

const SIGNATURE = 'designed by aln';

/** Bold chalk signature. Drawn once with a fallback, then again when the web font arrives. */
function drawSignature(ctx: CanvasRenderingContext2D) {
  const { width: w, height: h } = ctx.canvas;
  ctx.clearRect(0, 0, w, h);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '600 176px "Caveat", "Segoe Script", cursive';
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Rubbed chalk dust around the letters lifts them off the grain
  ctx.shadowColor = 'rgba(255, 246, 224, 0.75)';
  ctx.shadowBlur = 26;
  ctx.fillStyle = '#fffaf0';
  ctx.strokeStyle = '#fffaf0';
  ctx.lineWidth = 6;
  ctx.fillText(SIGNATURE, w / 2, h * 0.42);
  ctx.shadowBlur = 0;
  ctx.strokeText(SIGNATURE, w / 2, h * 0.42);

  ctx.lineWidth = 11;
  ctx.beginPath();
  ctx.moveTo(w * 0.13, h * 0.84);
  ctx.quadraticCurveTo(w * 0.5, h * 0.72, w * 0.88, h * 0.8);
  ctx.stroke();

  // Chalk skips over the wood grain
  const image = ctx.getImageData(0, 0, w, h);
  const px = image.data;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] === 0) continue;
    const x = (i / 4) % w;
    const y = Math.floor(i / 4 / w);
    px[i + 3] *= 0.9 + 0.1 * Math.sin(x * 0.9 + y * 1.3);
  }
  ctx.putImageData(image, 0, 0);
}

function createSignatureTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 288;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    drawSignature(ctx);
    void document.fonts.load('600 176px "Caveat"', SIGNATURE).then(() => {
      drawSignature(ctx);
      tex.needsUpdate = true;
    });
  }
  return tex;
}

export function SchoolDesk() {
  const { scene } = useGLTF('/models/classroom/hero_desk_v2.glb');
  const signatureTex = useMemo(() => createSignatureTexture(), []);

  useEffect(() => {
    shareTextures(scene);
    markScenery(scene);
    scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        const mat = obj.material;
        if (mat instanceof THREE.MeshStandardMaterial) {
          mat.envMapIntensity = mat.name.includes('Teak_Hero') ? 1 : 0.6;
          // Keep grain and carvings crisp at low cutscene angles
          for (const tex of [mat.map, mat.normalMap, mat.roughnessMap]) {
            if (tex) tex.anisotropy = 8;
          }
          mat.needsUpdate = true;
        }
      }
    });
  }, [scene]);

  useEffect(() => () => signatureTex.dispose(), [signatureTex]);

  // Pen and eraser rattle when a hand is knocked out
  const props = useMemo(() => {
    const found: THREE.Object3D[] = [];
    scene.traverse((obj) => {
      if (/^HeroDesk_(Pen|Eraser)/.test(obj.name)) found.push(obj);
    });
    return found;
  }, [scene]);
  const rattle = useRef(1);
  useEffect(
    () =>
      onGameEvent('handEliminated', () => {
        if (!useAppStore.getState().reducedMotion) rattle.current = 0;
      }),
    [],
  );
  useFrame((_, delta) => {
    if (rattle.current >= 1) return;
    rattle.current = Math.min(1, rattle.current + Math.min(delta, 0.05) / 0.45);
    const t = rattle.current;
    const hop = Math.abs(Math.sin(t * Math.PI * 3)) * (1 - t) ** 2 * 0.009;
    for (const obj of props) obj.position.y = hop;
  });

  return (
    <group name="hero-school-desk">
      <primitive object={scene} />
      <mesh
        // Between your hands: the one spot always in frame, on phones too
        position={[0, DESK_DIMENSIONS.topY + 0.0008, 0.2]}
        rotation={[-Math.PI / 2, 0, 0.03]}
        layers={SCENERY_LAYER}
        receiveShadow
      >
        <planeGeometry args={[0.3, 0.0844]} />
        <meshStandardMaterial
          map={signatureTex}
          // Stays readable when a window shadow crosses it
          emissive="#fff3da"
          emissiveMap={signatureTex}
          emissiveIntensity={0.4}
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
