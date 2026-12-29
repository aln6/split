import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { DESK_DIMENSIONS } from '../../game/types';
import { useAppStore } from '../../state/useAppStore';
import { useGameStore } from '../../state/useGameStore';
import { SCENERY_LAYER } from '../performance/scenery';

const WIDTH = 0.26;
const HEIGHT = 0.13;
const FONT = '700 230px "Caveat"';
/** Written once the thumbs are up */
const WRITE_DELAY_SEC = 1.5;
const WRITE_SEC = 0.7;

function drawScore(ctx: CanvasRenderingContext2D, text: string) {
  const { width: w, height: h } = ctx.canvas;
  ctx.clearRect(0, 0, w, h);
  ctx.font = `${FONT}, "Segoe Script", cursive`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.fillStyle = ctx.strokeStyle = '#fffaf0';
  ctx.shadowColor = 'rgba(255, 246, 224, 0.7)';
  ctx.shadowBlur = 18;
  ctx.lineWidth = 7;
  ctx.fillText(text, w / 2, h * 0.46);
  ctx.shadowBlur = 0;
  ctx.strokeText(text, w / 2, h * 0.46);
  // Two quick underlines
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.moveTo(w * 0.14, h * 0.86);
  ctx.quadraticCurveTo(w * 0.5, h * 0.79, w * 0.86, h * 0.83);
  ctx.moveTo(w * 0.24, h * 0.94);
  ctx.quadraticCurveTo(w * 0.5, h * 0.89, w * 0.78, h * 0.92);
  ctx.stroke();
}

/** The final score, chalked onto the desk between the players when a match ends. */
export function ChalkScore() {
  const matchWinner = useGameStore((s) => s.matchWinner);
  const scores = useGameStore((s) => s.scores);
  const meshRef = useRef<THREE.Mesh>(null);
  const elapsed = useRef(0);

  const tex = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 256;
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }, []);
  useEffect(() => () => tex.dispose(), [tex]);

  useEffect(() => {
    elapsed.current = 0;
    if (!matchWinner) return;
    const ctx = (tex.image as HTMLCanvasElement).getContext('2d');
    if (!ctx) return;
    const text = `${scores.player1} – ${scores.player2}`;
    let isCurrent = true;
    const draw = () => {
      if (!isCurrent) return;
      drawScore(ctx, text);
      tex.needsUpdate = true;
    };
    draw();
    void document.fonts.load(FONT, text).then(draw);
    return () => {
      isCurrent = false;
    };
  }, [matchWinner, scores.player1, scores.player2, tex]);

  useFrame((_, delta) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    if (!matchWinner) {
      mesh.visible = false;
      return;
    }
    elapsed.current += Math.min(delta, 0.05);
    const written = useAppStore.getState().reducedMotion
      ? 1
      : THREE.MathUtils.clamp((elapsed.current - WRITE_DELAY_SEC) / WRITE_SEC, 0, 1);
    mesh.visible = written > 0;
    if (!mesh.visible) return;
    // Uncover from the left, as if being written
    mesh.scale.x = written;
    mesh.position.x = (WIDTH * (written - 1)) / 2;
    tex.repeat.x = written;
  });

  return (
    <mesh
      ref={meshRef}
      visible={false}
      position={[0, DESK_DIMENSIONS.topY + 0.001, 0.045]}
      rotation={[-Math.PI / 2, 0, 0]}
      layers={SCENERY_LAYER}
      raycast={() => null}
    >
      <planeGeometry args={[WIDTH, HEIGHT]} />
      <meshStandardMaterial
        map={tex}
        emissive="#fff3da"
        emissiveMap={tex}
        emissiveIntensity={0.45}
        transparent
        roughness={0.92}
        metalness={0}
        depthWrite={false}
        polygonOffset
        polygonOffsetFactor={-2}
      />
    </mesh>
  );
}
