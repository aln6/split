import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, useGLTF } from '@react-three/drei';
import { FUTURE_HAND_ANCHORS } from '../game/types';
import { createSkinMaterialBundle } from '../materials/skinMaterial';
import { HandModel } from '../hands/HandModel';
import type { HandId } from '../state/useHandStore';

type ClassroomAngle =
  | 'wide'
  | 'menu'
  | 'seated'
  | 'topDown'
  | 'window'
  | 'desk'
  | 'chalkboard';

const ANGLE_PRESETS: Record<
  ClassroomAngle,
  { label: string; pos: [number, number, number]; target: [number, number, number]; fov: number }
> = {
  wide: {
    label: 'Wide Classroom',
    pos: [1.65, 1.62, 2.35],
    target: [-0.35, 1.18, -1.6],
    fov: 48,
  },
  menu: {
    label: 'Main Menu',
    pos: [0.88, 1.12, 1.08],
    target: [-0.22, 0.98, -1.75],
    fov: 46,
  },
  seated: {
    label: 'Seated Gameplay',
    pos: [0, 1.44, 1.06],
    target: [0, 0.74, -0.06],
    fov: 42,
  },
  topDown: {
    label: 'Top-Down Gameplay',
    pos: [0, 2.24, 0.05],
    target: [0, 0.74, 0],
    fov: 44,
  },
  window: {
    label: 'Window Side',
    pos: [-2.1, 1.58, 1.4],
    target: [-3.7, 1.72, -1.1],
    fov: 48,
  },
  desk: {
    label: 'Desk Close-Up',
    pos: [0.48, 1.15, 0.88],
    target: [0, 0.75, 0],
    fov: 40,
  },
  chalkboard: {
    label: 'Chalkboard',
    pos: [0.2, 1.85, -1.6],
    target: [0.2, 1.85, -4.85],
    fov: 44,
  },
};

const ANCHOR_TO_HAND_ID: Record<string, HandId> = {
  'near-left': 'player-left',
  'near-right': 'player-right',
  'far-left': 'opponent-left',
  'far-right': 'opponent-right',
};

function DustMotes() {
  const pointsRef = useRef<THREE.Points>(null);
  const { positions, phases } = useMemo(() => {
    const count = 90;
    const pos = new Float32Array(count * 3);
    const ph = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      // Deterministic pseudo-random spread inside window sunbeam volume
      const s1 = Math.sin(i * 12.9898) * 43758.5453;
      const s2 = Math.sin(i * 78.233) * 43758.5453;
      const s3 = Math.sin(i * 39.425) * 43758.5453;
      pos[i * 3] = -3.1 + (s1 - Math.floor(s1)) * 3.8;
      pos[i * 3 + 1] = 0.85 + (s2 - Math.floor(s2)) * 1.9;
      pos[i * 3 + 2] = -2.4 + (s3 - Math.floor(s3)) * 3.6;
      ph[i] = i * 0.41;
    }
    return { positions: pos, phases: ph };
  }, []);

  useFrame((state) => {
    const pts = pointsRef.current;
    if (!pts) return;
    const attr = pts.geometry.getAttribute('position') as THREE.BufferAttribute;
    const t = state.clock.elapsedTime;
    for (let i = 0; i < phases.length; i++) {
      const p = phases[i];
      attr.setY(i, positions[i * 3 + 1] + Math.sin(t * 0.45 + p) * 0.045);
      attr.setX(i, positions[i * 3] + Math.cos(t * 0.3 + p) * 0.03);
    }
    attr.needsUpdate = true;
  });

  return (
    <points ref={pointsRef}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" count={phases.length} array={positions} itemSize={3} />
      </bufferGeometry>
      <pointsMaterial color="#fff0cf" size={0.014} transparent opacity={0.42} depthWrite={false} sizeAttenuation />
    </points>
  );
}

function SunShafts() {
  const shaftTex = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 64);
      grad.addColorStop(0, 'rgba(255, 226, 173, 1)');
      grad.addColorStop(0.55, 'rgba(255, 226, 173, 0.45)');
      grad.addColorStop(1, 'rgba(255, 226, 173, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 128, 128);
    }
    const tex = new THREE.CanvasTexture(canvas);
    return tex;
  }, []);

  useEffect(() => () => shaftTex.dispose(), [shaftTex]);

  return (
    <group>
      {[-2.55, 0.35].map((zPos, i) => (
        <mesh
          key={i}
          position={[-1.95, 1.55, zPos]}
          rotation={[0, 0.18, -0.52]}
        >
          <planeGeometry args={[3.4, 1.85]} />
          <meshBasicMaterial
            map={shaftTex}
            transparent
            opacity={0.055}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
            side={THREE.DoubleSide}
          />
        </mesh>
      ))}
    </group>
  );
}

function ClassroomGlbModules() {
  const shell = useGLTF('/dev-classroom/classroom_shell.glb');
  const heroDesk = useGLTF('/dev-classroom/hero_desk_v2.glb');
  const furniture = useGLTF('/dev-classroom/classroom_furniture.glb');
  const chalkboard = useGLTF('/dev-classroom/chalkboard_wall_props.glb');
  const exterior = useGLTF('/dev-classroom/kerala_exterior.glb');

  const palmFronds = useRef<{ obj: THREE.Object3D; phase: number; baseRx: number }[]>([]);

  useEffect(() => {
    const fronds: { obj: THREE.Object3D; phase: number; baseRx: number }[] = [];

    [shell.scene, heroDesk.scene, furniture.scene, chalkboard.scene].forEach((root) => {
      root.traverse((obj) => {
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
    });

    exterior.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        const mat = obj.material;
        if (mat instanceof THREE.MeshStandardMaterial) {
          if (mat.name.includes('ShrubGreen')) {
            mat.color.set('#1c3312');
            mat.roughness = 0.94;
          }
          if (mat.alphaMap === null && mat.map) {
            mat.alphaTest = 0.4;
            mat.side = THREE.DoubleSide;
          }
          mat.needsUpdate = true;
        }
      }
      if (obj.name.includes('_Frond_')) {
        fronds.push({ obj, phase: fronds.length * 0.7, baseRx: obj.rotation.x });
      }
    });

    palmFronds.current = fronds;
  }, [shell, heroDesk, furniture, chalkboard, exterior]);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    for (const f of palmFronds.current) {
      f.obj.rotation.x = f.baseRx + Math.sin(t * 1.1 + f.phase) * 0.024;
    }
  });

  return (
    <>
      <primitive object={shell.scene} />
      <primitive object={heroDesk.scene} />
      <primitive object={furniture.scene} />
      <primitive object={chalkboard.scene} />
      <primitive object={exterior.scene} />
    </>
  );
}

function PreviewGameplayHands({ visible }: { visible: boolean }) {
  const { gl } = useThree();
  const anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
  const materials = useMemo(() => createSkinMaterialBundle(anisotropy), [anisotropy]);

  useEffect(() => () => materials.dispose(), [materials]);

  if (!visible) return null;

  return (
    <group name="classroom-v2-hands">
      {FUTURE_HAND_ANCHORS.map((anchor, idx) => {
        const handId = ANCHOR_TO_HAND_ID[`${anchor.seat}-${anchor.side}`];
        return (
          <HandModel
            key={handId}
            handId={handId}
            side={anchor.side}
            position={anchor.position}
            rotationY={anchor.rotationY}
            materials={materials}
            phaseOffset={idx * 1.37}
            mode="preview"
          />
        );
      })}
    </group>
  );
}

function ClassroomPreviewCamera({ angle }: { angle: ClassroomAngle }) {
  const { camera, size } = useThree();
  const targetRef = useRef(new THREE.Vector3(...ANGLE_PRESETS[angle].target));

  useFrame((state, delta) => {
    const cfg = ANGLE_PRESETS[angle];
    const smooth = 1 - Math.exp(-6 * Math.min(delta, 0.05));
    const aspect = size.width / Math.max(1, size.height);
    const portraitBoost = aspect < 1 ? Math.min(16, (1 - aspect) * 24) : 0;
    const targetFov = cfg.fov + portraitBoost;

    const driftX = angle === 'menu' ? Math.sin(state.clock.elapsedTime * 0.35) * 0.035 : 0;
    const driftY = angle === 'menu' ? Math.cos(state.clock.elapsedTime * 0.28) * 0.015 : 0;

    camera.position.lerp(new THREE.Vector3(cfg.pos[0] + driftX, cfg.pos[1] + driftY, cfg.pos[2]), smooth);
    targetRef.current.lerp(new THREE.Vector3(...cfg.target), smooth);
    camera.lookAt(targetRef.current);

    if (camera instanceof THREE.PerspectiveCamera && Math.abs(camera.fov - targetFov) > 0.05) {
      camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, smooth);
      camera.updateProjectionMatrix();
    }
  });

  return null;
}

export function ClassroomV2Preview() {
  const [angle, setAngle] = useState<ClassroomAngle>('wide');
  const showHands = angle === 'seated' || angle === 'topDown' || angle === 'desk';

  useEffect(() => {
    document.title = 'SPLIT — Kerala Classroom V2 Preview';
  }, []);

  return (
    <div style={{ width: '100vw', height: '100vh', position: 'relative', background: '#d7cfc0' }}>
      <Canvas
        shadows={{ type: THREE.PCFSoftShadowMap }}
        dpr={[1, 2]}
        camera={{ position: ANGLE_PRESETS.wide.pos, fov: ANGLE_PRESETS.wide.fov, near: 0.08, far: 60 }}
        gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 0.98 }}
      >
        <color attach="background" args={['#d9e5ef']} />
        <fogExp2 attach="fog" args={['#dfd4be', 0.015]} />

        <hemisphereLight args={['#dce8f5', '#8f7254', 0.65]} />
        <directionalLight
          position={[-9.2, 4.6, 2.2]}
          intensity={3.1}
          color="#ffd89e"
          castShadow
          shadow-mapSize-width={2048}
          shadow-mapSize-height={2048}
          shadow-camera-near={1}
          shadow-camera-far={24}
          shadow-camera-left={-4.8}
          shadow-camera-right={4.8}
          shadow-camera-top={4.8}
          shadow-camera-bottom={-4.8}
          shadow-bias={-0.0001}
          shadow-normalBias={0.025}
          shadow-radius={2.5}
        />
        <directionalLight position={[3.2, 2.4, 2.2]} intensity={0.38} color="#fff0d8" />

        <Environment files="/dev-classroom/kerala_afternoon_1k.hdr" environmentIntensity={0.62} />

        <Suspense fallback={null}>
          <ClassroomGlbModules />
          <SunShafts />
          <DustMotes />
          <PreviewGameplayHands visible={showHands} />
        </Suspense>
        <ClassroomPreviewCamera angle={angle} />
      </Canvas>

      <div
        style={{
          position: 'absolute',
          bottom: 18,
          left: '50%',
          transform: 'translateX(-50%)',
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'center',
          gap: 8,
          padding: '10px 14px',
          background: 'rgba(18, 15, 12, 0.88)',
          border: '1px solid rgba(255,255,255,0.14)',
          borderRadius: 10,
          color: '#f4efe6',
          fontFamily: 'system-ui, sans-serif',
          fontSize: 13,
          maxWidth: '94vw',
        }}
      >
        {(Object.keys(ANGLE_PRESETS) as ClassroomAngle[]).map((id) => (
          <button
            key={id}
            onClick={() => setAngle(id)}
            style={{
              padding: '5px 11px',
              borderRadius: 6,
              border: 'none',
              cursor: 'pointer',
              background: angle === id ? '#d95d24' : 'rgba(255,255,255,0.1)',
              color: '#fff',
              fontWeight: angle === id ? 600 : 400,
            }}
          >
            {ANGLE_PRESETS[id].label}
          </button>
        ))}
      </div>
    </div>
  );
}

useGLTF.preload('/dev-classroom/classroom_shell.glb');
useGLTF.preload('/dev-classroom/hero_desk_v2.glb');
useGLTF.preload('/dev-classroom/classroom_furniture.glb');
useGLTF.preload('/dev-classroom/chalkboard_wall_props.glb');
useGLTF.preload('/dev-classroom/kerala_exterior.glb');
