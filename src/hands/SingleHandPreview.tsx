import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ContactShadows, Environment, Lightformer } from '@react-three/drei';
import { createSkinMaterialBundle } from '../materials/skinMaterial';
import { HandModel } from './HandModel';
import { DESK_DIMENSIONS } from '../game/types';
import { FingerCount, useHandStore } from '../state/useHandStore';

type PreviewAngle = 'threeQuarter' | 'top' | 'palm' | 'side' | 'front';

const ANGLE_POSES: Record<PreviewAngle, { pos: [number, number, number]; target: [number, number, number] }> = {
  threeQuarter: { pos: [0.24, DESK_DIMENSIONS.topY + 0.22, 0.28], target: [0, DESK_DIMENSIONS.topY + 0.03, -0.02] },
  top: { pos: [0, DESK_DIMENSIONS.topY + 0.36, 0.02], target: [0, DESK_DIMENSIONS.topY + 0.02, -0.02] },
  palm: { pos: [0.02, DESK_DIMENSIONS.topY - 0.28, -0.04], target: [0, DESK_DIMENSIONS.topY + 0.03, -0.02] },
  side: { pos: [0.38, DESK_DIMENSIONS.topY + 0.07, -0.02], target: [0, DESK_DIMENSIONS.topY + 0.03, -0.02] },
  front: { pos: [0, DESK_DIMENSIONS.topY + 0.09, -0.34], target: [0, DESK_DIMENSIONS.topY + 0.03, 0] },
};

function PreviewCamera({ angle }: { angle: PreviewAngle }) {
  const { camera } = useThree();
  const targetRef = useRef(new THREE.Vector3(...ANGLE_POSES[angle].target));

  useFrame((_, delta) => {
    const cfg = ANGLE_POSES[angle];
    const smooth = 1 - Math.exp(-8 * Math.min(delta, 0.05));
    camera.position.lerp(new THREE.Vector3(...cfg.pos), smooth);
    targetRef.current.lerp(new THREE.Vector3(...cfg.target), smooth);
    camera.lookAt(targetRef.current);
  });

  return null;
}

function PreviewScene({ angle, side }: { angle: PreviewAngle; side: 'left' | 'right' }) {
  const { gl } = useThree();
  const materials = useMemo(
    () => createSkinMaterialBundle(Math.min(8, gl.capabilities.getMaxAnisotropy())),
    [gl],
  );

  useEffect(() => () => materials.dispose(), [materials]);

  return (
    <>
      <color attach="background" args={['#24211d']} />
      <hemisphereLight args={['#dce8f4', '#a87d56', 0.85]} />
      <directionalLight position={[-1.8, 2.2, 1.4]} intensity={2.1} color="#ffe2ba" castShadow />
      <directionalLight position={[1.5, 1.2, -1.2]} intensity={0.62} color="#d6e4f2" />
      <directionalLight position={[0.1, -1.6, 0.25]} intensity={0.65} color="#dba06e" />
      <Environment resolution={256}>
        <Lightformer form="rect" intensity={2} color="#fff1d6" scale={[4, 2, 1]} position={[-3, 2, 0]} rotation={[0, Math.PI / 2, 0]} />
        <Lightformer form="rect" intensity={0.8} color="#dce8f5" scale={[5, 5, 1]} position={[0, 4, 0]} rotation={[Math.PI / 2, 0, 0]} />
      </Environment>

      {/* Reference desk surface (hidden in Palm view so underside is unobstructed) */}
      {angle !== 'palm' && (
        <>
          <mesh position={[0, DESK_DIMENSIONS.topY - 0.015, 0]} receiveShadow>
            <boxGeometry args={[0.9, 0.03, 0.9]} />
            <meshStandardMaterial color="#a66c3a" roughness={0.75} />
          </mesh>
          <ContactShadows
            position={[0, DESK_DIMENSIONS.topY + 0.001, 0]}
            opacity={0.72}
            scale={0.7}
            blur={0.9}
            far={0.08}
            color="#1c0d03"
          />
        </>
      )}

      <HandModel
        handId={side === 'right' ? 'player-right' : 'player-left'}
        side={side}
        position={[0, DESK_DIMENSIONS.topY, 0.04]}
        rotationY={0}
        materials={materials}
        phaseOffset={0}
        mode="preview"
      />

      <PreviewCamera angle={angle} />
    </>
  );
}

export function SingleHandPreview() {
  const [angle, setAngle] = useState<PreviewAngle>('threeQuarter');
  const [side, setSide] = useState<'left' | 'right'>('right');
  const handId = side === 'right' ? 'player-right' : 'player-left';
  const fingerCount = useHandStore((s) => s.hands[handId].fingerCount);
  const setHandFingerCount = useHandStore((s) => s.setHandFingerCount);
  const showSkeleton = useHandStore((s) => s.showSkeleton);
  const toggleSkeleton = useHandStore((s) => s.toggleSkeleton);

  const counts: FingerCount[] = [0, 1, 2, 3, 4, 5];
  const angles: { id: PreviewAngle; label: string }[] = [
    { id: 'threeQuarter', label: '3/4' },
    { id: 'top', label: 'Top' },
    { id: 'side', label: 'Side' },
    { id: 'front', label: 'Front' },
    { id: 'palm', label: 'Palm' },
  ];

  return (
    <div className="scene-viewport">
      <Canvas shadows dpr={[1, 2]} camera={{ fov: 40, near: 0.02, far: 10 }}>
        <PreviewScene angle={angle} side={side} />
      </Canvas>

      <aside className="dev-panel" aria-label="Single hand quality preview">
        <div className="dev-panel-header">
          <span className="dev-panel-title">HAND INSPECTOR ({side.toUpperCase()})</span>
          <button
            type="button"
            className="dev-mini-btn"
            onClick={() => {
              const nextSide = side === 'right' ? 'left' : 'right';
              const nextHandId = nextSide === 'right' ? 'player-right' : 'player-left';
              setHandFingerCount(nextHandId, fingerCount);
              setSide(nextSide);
            }}
          >
            Flip L/R
          </button>
        </div>

        <div className="dev-section">
          <span className="dev-label">Camera Angle</span>
          <div className="dev-actions-row">
            {angles.map((a) => (
              <button
                key={a.id}
                type="button"
                className={`dev-mini-btn${angle === a.id ? ' is-active' : ''}`}
                onClick={() => setAngle(a.id)}
              >
                {a.label}
              </button>
            ))}
          </div>
        </div>

        <div className="dev-section">
          <span className="dev-label">Pose State (0–5)</span>
          <div className="dev-pose-row">
            {counts.map((c) => (
              <button
                key={c}
                type="button"
                className={`dev-pose-btn${fingerCount === c ? ' is-active' : ''}`}
                onClick={() => setHandFingerCount(handId, c)}
              >
                {c}
              </button>
            ))}
          </div>
        </div>

        <div className="dev-actions-row">
          <button
            type="button"
            className={`dev-mini-btn${showSkeleton ? ' is-active' : ''}`}
            onClick={toggleSkeleton}
          >
            Skeleton
          </button>
        </div>
      </aside>
    </div>
  );
}
