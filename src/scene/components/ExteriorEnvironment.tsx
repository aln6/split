import { useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { useAppStore } from '../../state/useAppStore';

interface CoconutTreeProps {
  position: [number, number, number];
  height?: number;
  lean?: [number, number];
  phase?: number;
}

function CoconutTree({ position, height = 5.4, lean = [0.18, 0.08], phase = 0 }: CoconutTreeProps) {
  const crownRef = useRef<THREE.Group>(null);
  const graphicsQuality = useAppStore((s) => s.graphicsQuality);
  const reducedMotion = useAppStore((s) => s.reducedMotion);

  useFrame(({ clock }) => {
    if (!crownRef.current) return;
    if (reducedMotion || graphicsQuality === 'low') {
      crownRef.current.rotation.z = 0;
      crownRef.current.rotation.x = 0;
      return;
    }
    const t = clock.elapsedTime * 0.75 + phase;
    crownRef.current.rotation.z = Math.sin(t) * 0.035;
    crownRef.current.rotation.x = Math.cos(t * 0.8) * 0.025;
  });

  const segments = 5;
  const segH = height / segments;

  return (
    <group position={position}>
      {/* Segmented slightly curved coconut trunk */}
      {Array.from({ length: segments }).map((_, i) => {
        const t = i / segments;
        const rBot = 0.14 - t * 0.04;
        const rTop = 0.13 - t * 0.04;
        return (
          <mesh
            key={i}
            position={[lean[0] * t * t * 1.4, segH * (i + 0.5), lean[1] * t * t * 1.4]}
            rotation={[lean[1] * 0.14 * t, 0, -lean[0] * 0.14 * t]}
            castShadow
          >
            <cylinderGeometry args={[rTop, rBot, segH + 0.04, 8]} />
            <meshStandardMaterial color="#6d5848" roughness={0.92} />
          </mesh>
        );
      })}

      {/* Swaying palm crown */}
      <group ref={crownRef} position={[lean[0] * 1.4, height, lean[1] * 1.4]}>
        {Array.from({ length: 9 }).map((_, idx) => {
          const angle = (idx / 9) * Math.PI * 2 + phase * 0.4;
          const droop = 0.35 + (idx % 3) * 0.16;
          return (
            <group key={idx} rotation={[0, angle, 0]}>
              <mesh position={[0.72, 0.08 - droop * 0.25, 0]} rotation={[0, 0, -droop]}>
                <boxGeometry args={[1.55, 0.025, 0.28]} />
                <meshStandardMaterial color={idx % 2 === 0 ? '#4d6f3b' : '#587b42'} roughness={0.86} />
              </mesh>
              <mesh position={[1.55, -droop * 0.65, 0]} rotation={[0, 0, -droop - 0.38]}>
                <boxGeometry args={[0.95, 0.02, 0.2]} />
                <meshStandardMaterial color="#466735" roughness={0.88} />
              </mesh>
            </group>
          );
        })}
      </group>
    </group>
  );
}

export function ExteriorEnvironment() {
  return (
    <group name="kerala-exterior">
      {/* Exterior sunlit ground / courtyard */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[-9.5, -0.04, 0]}>
        <planeGeometry args={[14, 24]} />
        <meshStandardMaterial color="#6a7752" roughness={0.95} />
      </mesh>

      {/* Soft sunlit tropical sky plane */}
      <mesh position={[-15, 4.5, -1]} rotation={[0, Math.PI / 2, 0]}>
        <planeGeometry args={[28, 14]} />
        <meshBasicMaterial color="#e5edf0" />
      </mesh>

      {/* Layered coconut palm trees positioned so crowns are clearly framed through the classroom windows */}
      <CoconutTree position={[-5.6, -0.05, -2.5]} height={2.45} lean={[0.2, 0.08]} phase={0.2} />
      <CoconutTree position={[-6.8, -0.05, 0.1]} height={2.75} lean={[-0.14, 0.1]} phase={1.7} />
      <CoconutTree position={[-5.9, -0.05, 2.4]} height={2.35} lean={[0.18, -0.08]} phase={3.1} />
      <CoconutTree position={[-9.5, -0.05, -4.2]} height={3.5} lean={[0.12, 0.15]} phase={4.4} />

      {/* Lush tropical foliage bushes outside window sill */}
      {[
        [-4.9, 0.85, -2.9, 0.72],
        [-5.1, 0.92, -1.0, 0.85],
        [-4.8, 0.82, 1.2, 0.68],
        [-5.0, 0.9, 3.0, 0.82],
      ].map(([x, y, z, r], i) => (
        <mesh key={i} position={[x, y, z]}>
          <dodecahedronGeometry args={[r, 1]} />
          <meshStandardMaterial color={i % 2 === 0 ? '#4d6c3a' : '#5b7a45'} roughness={0.92} />
        </mesh>
      ))}
    </group>
  );
}
