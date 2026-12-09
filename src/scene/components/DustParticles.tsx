import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { useAppStore } from '../../state/useAppStore';

export function DustParticles() {
  const graphicsQuality = useAppStore((s) => s.graphicsQuality);
  const reducedMotion = useAppStore((s) => s.reducedMotion);
  const pointsRef = useRef<THREE.Points>(null);

  const count = graphicsQuality === 'high' ? 60 : graphicsQuality === 'medium' ? 30 : 0;

  const { positions, speeds } = useMemo(() => {
    const pos = new Float32Array(60 * 3);
    const spd = new Float32Array(60);
    let seed = 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    for (let i = 0; i < 60; i++) {
      pos[i * 3] = -2.8 + rand() * 5.2;
      pos[i * 3 + 1] = 0.5 + rand() * 2.4;
      pos[i * 3 + 2] = -3.4 + rand() * 5.4;
      spd[i] = 0.25 + rand() * 0.55;
    }
    return { positions: pos, speeds: spd };
  }, []);

  useFrame(({ clock }, delta) => {
    if (!pointsRef.current || count === 0 || reducedMotion) return;
    const attr = pointsRef.current.geometry.getAttribute('position') as THREE.BufferAttribute;
    const t = clock.elapsedTime;
    for (let i = 0; i < count; i++) {
      let y = attr.getY(i) + Math.sin(t * speeds[i] + i) * delta * 0.025;
      const x = attr.getX(i) + Math.cos(t * 0.3 + i) * delta * 0.012;
      if (y > 2.95) y = 0.55;
      attr.setXY(i, x, y);
    }
    attr.needsUpdate = true;
  });

  if (count === 0) return null;

  return (
    <points ref={pointsRef}>
      <bufferGeometry>
        <bufferAttribute
          attach="attributes-position"
          count={count}
          array={positions}
          itemSize={3}
        />
      </bufferGeometry>
      <pointsMaterial
        size={0.018}
        color="#f5ecd8"
        transparent
        opacity={0.32}
        depthWrite={false}
        sizeAttenuation
      />
    </points>
  );
}
