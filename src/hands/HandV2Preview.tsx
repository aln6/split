import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ContactShadows, Environment, Lightformer, useGLTF } from '@react-three/drei';
import { SkeletonUtils } from 'three-stdlib';
import { DESK_DIMENSIONS } from '../game/types';

type PreviewAngle = 'threeQuarter' | 'top' | 'palm' | 'side' | 'front' | 'palmContact' | 'seated' | 'topdown';
type PoseIndex = 0 | 1 | 2 | 3 | 4 | 5;

const ANGLE_POSES: Record<PreviewAngle, { pos: [number, number, number]; target: [number, number, number] }> = {
  threeQuarter: { pos: [0.16, DESK_DIMENSIONS.topY + 0.24, -0.24], target: [0, DESK_DIMENSIONS.topY + 0.02, -0.04] },
  top: { pos: [0, DESK_DIMENSIONS.topY + 0.36, -0.04], target: [0, DESK_DIMENSIONS.topY + 0.01, -0.04] },
  palm: { pos: [0.02, DESK_DIMENSIONS.topY - 0.30, -0.04], target: [0, DESK_DIMENSIONS.topY + 0.02, -0.04] },
  side: { pos: [0.28, DESK_DIMENSIONS.topY + 0.08, -0.04], target: [0, DESK_DIMENSIONS.topY + 0.02, -0.04] },
  front: { pos: [0, DESK_DIMENSIONS.topY + 0.10, -0.34], target: [0, DESK_DIMENSIONS.topY + 0.02, -0.02] },
  palmContact: { pos: [0, DESK_DIMENSIONS.topY + 0.24, -0.32], target: [0, DESK_DIMENSIONS.topY + 0.14, -0.04] },
  seated: { pos: [0, DESK_DIMENSIONS.topY + 0.36, 0.34], target: [0, DESK_DIMENSIONS.topY + 0.02, -0.04] },
  topdown: { pos: [0, DESK_DIMENSIONS.topY + 0.56, 0.01], target: [0, DESK_DIMENSIONS.topY + 0.01, -0.03] },
};

type FingerSpec = [number, number, number, number]; // curl1, curl2, curl3, splay1
interface PoseSpec {
  fingers: Record<'finger1' | 'finger2' | 'finger3' | 'finger4' | 'finger5', FingerSpec>;
  deskLift: number;
}

const TUCKED_THUMB: FingerSpec = [0.36, 0.56, 0.44, 0.88];
const FIST_THUMB: FingerSpec = [0.44, 0.52, 0.34, 0.64];
const EXT_THUMB: FingerSpec = [-0.38, -0.06, -0.04, 0.48];

const ext = (splay = 0): FingerSpec => [0.04, 0.06, 0.04, splay];
const curl = (splay = 0, tight = 1): FingerSpec => [1.44 * tight, 1.60 * tight, 1.04 * tight, splay];

const V2_POSES: Record<PoseIndex, PoseSpec> = {
  0: {
    fingers: {
      finger1: FIST_THUMB,
      finger2: curl(-0.02, 0.98),
      finger3: curl(0.02, 1.0),
      finger4: curl(0.08, 1.02),
      finger5: curl(0.16, 1.04),
    },
    deskLift: 0.045,
  },
  1: {
    fingers: {
      finger1: TUCKED_THUMB,
      finger2: ext(0.03),
      finger3: curl(0.03, 1.0),
      finger4: curl(0.09, 1.02),
      finger5: curl(0.18, 1.04),
    },
    deskLift: 0.042,
  },
  2: {
    fingers: {
      finger1: TUCKED_THUMB,
      finger2: ext(0.08),
      finger3: ext(-0.04),
      finger4: curl(0.09, 1.02),
      finger5: curl(0.18, 1.04),
    },
    deskLift: 0.042,
  },
  3: {
    fingers: {
      finger1: TUCKED_THUMB,
      finger2: ext(0.09),
      finger3: ext(0.01),
      finger4: ext(-0.07),
      finger5: curl(0.18, 1.04),
    },
    deskLift: 0.042,
  },
  4: {
    fingers: {
      finger1: TUCKED_THUMB,
      finger2: ext(0.1),
      finger3: ext(0.03),
      finger4: ext(-0.04),
      finger5: ext(-0.1),
    },
    deskLift: 0.016,
  },
  5: {
    fingers: {
      finger1: EXT_THUMB,
      finger2: ext(0.12),
      finger3: ext(0.03),
      finger4: ext(-0.04),
      finger5: ext(-0.12),
    },
    deskLift: 0.005,
  },
};

function useDeskWoodTexture() {
  return useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#6f4322';
      ctx.fillRect(0, 0, 512, 512);
      for (let y = 0; y < 512; y++) {
        const wave = Math.sin(y * 0.09) * 10 + Math.sin(y * 0.027) * 14;
        const lum = Math.max(0, Math.min(255, 108 + wave + ((y * 37) % 11) - 5));
        ctx.fillStyle = `rgb(${Math.round(lum)}, ${Math.round(lum * 0.62)}, ${Math.round(lum * 0.34)})`;
        ctx.fillRect(0, y, 512, 1);
      }
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2, 2);
    return tex;
  }, []);
}

const _qCurl = new THREE.Quaternion();
const _qSplay = new THREE.Quaternion();
const _qTarget = new THREE.Quaternion();
const _xAxis = new THREE.Vector3(1, 0, 0);
const _zAxis = new THREE.Vector3(0, 0, 1);

interface V2HandMeshProps {
  side: 'left' | 'right';
  pose: PoseIndex;
  positionOffset?: [number, number, number];
  rotationOffset?: [number, number, number];
}

function V2HandMesh({ side, pose, positionOffset = [0, 0, 0], rotationOffset = [0, 0, 0] }: V2HandMeshProps) {
  const { scene } = useGLTF(`/dev-hands/${side}_hand_v2.glb`);
  const suffix = side === 'right' ? 'R' : 'L';
  const splaySign = side === 'right' ? 1 : -1;

  const { clonedRoot, boneMap, restQuats } = useMemo(() => {
    const root = SkeletonUtils.clone(scene);
    const bMap = new Map<string, THREE.Bone>();
    const rQuats = new Map<string, THREE.Quaternion>();

    root.traverse((obj) => {
      if (obj instanceof THREE.SkinnedMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        obj.frustumCulled = false;
        for (const bone of obj.skeleton.bones) {
          const norm = bone.name.replace(/[^a-zA-Z0-9]/g, '');
          bMap.set(norm, bone);
          rQuats.set(norm, bone.quaternion.clone());
        }
      }
    });
    return { clonedRoot: root, boneMap: bMap, restQuats: rQuats };
  }, [scene]);

  const groupRef = useRef<THREE.Group>(null);
  const liftRef = useRef(V2_POSES[pose].deskLift);

  useFrame((_, delta) => {
    const smooth = 1 - Math.exp(-10 * Math.min(delta, 0.05));
    const spec = V2_POSES[pose];
    liftRef.current = THREE.MathUtils.lerp(liftRef.current, spec.deskLift, smooth);

    if (groupRef.current) {
      groupRef.current.position.set(
        positionOffset[0],
        DESK_DIMENSIONS.topY + 0.028 + liftRef.current + positionOffset[1],
        positionOffset[2],
      );
      groupRef.current.rotation.set(rotationOffset[0], rotationOffset[1], rotationOffset[2]);
    }

    (Object.entries(spec.fingers) as Array<[keyof PoseSpec['fingers'], FingerSpec]>).forEach(
      ([fkey, [c1, c2, c3, spl]]) => {
        const angles = [c1, c2, c3];
        for (let i = 0; i < 3; i++) {
          const bname = `${fkey}${i + 1}${suffix}`;
          const bone = boneMap.get(bname);
          const rest = restQuats.get(bname);
          if (!bone || !rest) continue;

          _qCurl.setFromAxisAngle(_xAxis, angles[i]);
          if (i === 0 && spl !== 0) {
            _qSplay.setFromAxisAngle(_zAxis, spl * splaySign);
            _qTarget.copy(rest).multiply(_qSplay).multiply(_qCurl);
          } else {
            _qTarget.copy(rest).multiply(_qCurl);
          }
          bone.quaternion.slerp(_qTarget, smooth);
        }
      },
    );
  });

  return (
    <group ref={groupRef} position={[positionOffset[0], DESK_DIMENSIONS.topY + 0.028 + positionOffset[1], positionOffset[2]]} rotation={rotationOffset}>
      <group rotation={[Math.PI / 2, 0, 0]}>
        <primitive object={clonedRoot} />
      </group>
    </group>
  );
}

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

export function HandV2Preview() {
  const [angle, setAngle] = useState<PreviewAngle>('threeQuarter');
  const [side, setSide] = useState<'left' | 'right'>('right');
  const [pose, setPose] = useState<PoseIndex>(5);

  useEffect(() => {
    document.title = 'SPLIT — Hand V2 GLB Preview';
  }, []);

  const deskWoodTex = useDeskWoodTexture();
  const counts: PoseIndex[] = [0, 1, 2, 3, 4, 5];
  const angles: { id: PreviewAngle; label: string }[] = [
    { id: 'threeQuarter', label: '3/4' },
    { id: 'top', label: 'Top' },
    { id: 'palm', label: 'Palm' },
    { id: 'side', label: 'Side' },
    { id: 'front', label: 'Front' },
    { id: 'palmContact', label: 'Palm Contact' },
    { id: 'seated', label: 'Seated' },
    { id: 'topdown', label: 'Top-Down' },
  ];

  return (
    <div style={{ width: '100vw', height: '100vh', position: 'relative', background: '#1e1b18' }}>
      <Canvas
        shadows
        dpr={[1, 2]}
        camera={{ position: ANGLE_POSES.threeQuarter.pos, fov: 38, near: 0.05, far: 20 }}
        gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.05 }}
      >
        <color attach="background" args={['#1e1b18']} />
        <hemisphereLight args={['#fff1de', '#a87d56', 0.88]} />
        <directionalLight position={[-1.8, 2.2, 1.4]} intensity={2.2} color="#ffe2ba" castShadow />
        <directionalLight position={[1.5, 1.2, -1.2]} intensity={0.6} color="#ffebd2" />
        <directionalLight position={[0.1, -1.5, 0.2]} intensity={0.6} color="#dba06e" />
        <Environment resolution={256}>
          <Lightformer form="rect" intensity={2} color="#fff1d6" scale={[4, 2, 1]} position={[-3, 2, 0]} rotation={[0, Math.PI / 2, 0]} />
          <Lightformer form="rect" intensity={0.75} color="#fff5e6" scale={[5, 5, 1]} position={[0, 4, 0]} rotation={[Math.PI / 2, 0, 0]} />
        </Environment>

        {angle !== 'palm' && (
          <>
            <mesh position={[0, DESK_DIMENSIONS.topY - 0.015, 0]} receiveShadow>
              <boxGeometry args={[1.2, 0.03, 0.9]} />
              <meshStandardMaterial map={deskWoodTex} roughness={0.68} />
            </mesh>
            <ContactShadows
              position={[0, DESK_DIMENSIONS.topY + 0.001, 0]}
              opacity={0.68}
              scale={0.95}
              blur={1.1}
              far={0.18}
              color="#1c0d03"
            />
          </>
        )}

        {angle === 'palmContact' ? (
          <>
            <V2HandMesh
              side="left"
              pose={5}
              positionOffset={[-0.018, 0.12, 0]}
              rotationOffset={[0, -0.22, Math.PI / 2]}
            />
            <V2HandMesh
              side="right"
              pose={5}
              positionOffset={[0.018, 0.12, 0]}
              rotationOffset={[0, 0.22, -Math.PI / 2]}
            />
          </>
        ) : angle === 'seated' || angle === 'topdown' ? (
          <>
            <V2HandMesh side="right" pose={pose} positionOffset={[-0.14, 0, 0.02]} />
            <V2HandMesh side="left" pose={pose} positionOffset={[0.14, 0, 0.02]} />
          </>
        ) : (
          <V2HandMesh side={side} pose={pose} />
        )}
        <PreviewCamera angle={angle} />
      </Canvas>

      <div
        style={{
          position: 'absolute',
          bottom: 20,
          left: '50%',
          transform: 'translateX(-50%)',
          display: 'flex',
          gap: 12,
          padding: '10px 14px',
          background: 'rgba(20, 17, 14, 0.88)',
          border: '1px solid rgba(255,255,255,0.12)',
          borderRadius: 10,
          color: '#f4efe6',
          fontFamily: 'system-ui, sans-serif',
          fontSize: 13,
          alignItems: 'center',
        }}
      >
        <span style={{ opacity: 0.7 }}>Pose:</span>
        {counts.map((c) => (
          <button
            key={c}
            onClick={() => setPose(c)}
            style={{
              padding: '4px 10px',
              borderRadius: 6,
              border: 'none',
              cursor: 'pointer',
              background: pose === c ? '#d95d24' : 'rgba(255,255,255,0.1)',
              color: '#fff',
              fontWeight: 600,
            }}
          >
            {c}
          </button>
        ))}

        <span style={{ opacity: 0.4 }}>|</span>
        {angles.map((a) => (
          <button
            key={a.id}
            onClick={() => setAngle(a.id)}
            style={{
              padding: '4px 10px',
              borderRadius: 6,
              border: 'none',
              cursor: 'pointer',
              background: angle === a.id ? '#3a6ea5' : 'rgba(255,255,255,0.1)',
              color: '#fff',
            }}
          >
            {a.label}
          </button>
        ))}

        <span style={{ opacity: 0.4 }}>|</span>
        <button
          onClick={() => setSide((s) => (s === 'right' ? 'left' : 'right'))}
          style={{
            padding: '4px 10px',
            borderRadius: 6,
            border: 'none',
            cursor: 'pointer',
            background: 'rgba(255,255,255,0.14)',
            color: '#fff',
          }}
        >
          {side === 'right' ? 'Right Hand' : 'Left Hand'}
        </button>
      </div>
    </div>
  );
}

useGLTF.preload('/dev-hands/right_hand_v2.glb');
useGLTF.preload('/dev-hands/left_hand_v2.glb');
