import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import { useAppStore } from '../../state/useAppStore';
import { markScenery, SCENERY_LAYER, shareTextures } from '../performance/scenery';
import { makeMatte } from '../performance/skyLight';

function DustMotes() {
  const pointsRef = useRef<THREE.Points>(null);
  const { positions, phases } = useMemo(() => {
    const count = 85;
    const pos = new Float32Array(count * 3);
    const ph = new Float32Array(count);
    for (let i = 0; i < count; i++) {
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

  // Without a sprite, points render as hard squares
  const softDot = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 32;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const grad = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
      grad.addColorStop(0, 'rgba(255,255,255,1)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 32, 32);
    }
    return new THREE.CanvasTexture(canvas);
  }, []);
  useEffect(() => () => softDot.dispose(), [softDot]);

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
    <points ref={pointsRef} layers={SCENERY_LAYER}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" count={phases.length} array={positions} itemSize={3} />
      </bufferGeometry>
      <pointsMaterial map={softDot} color="#fff0cf" size={0.014} transparent opacity={0.4} depthWrite={false} sizeAttenuation />
    </points>
  );
}

function SunShafts() {
  const isMenu = useAppStore((s) => s.screen !== 'playing');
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
    return new THREE.CanvasTexture(canvas);
  }, []);

  useEffect(() => () => shaftTex.dispose(), [shaftTex]);

  return (
    <group>
      {[-2.55, 0.35].map((zPos, i) => (
        <mesh key={i} position={[-1.95, 1.55, zPos]} rotation={[0, 0.18, -0.52]} layers={SCENERY_LAYER}>
          <planeGeometry args={[3.4, 1.85]} />
          <meshBasicMaterial
            map={shaftTex}
            transparent
            opacity={isMenu ? 0.13 : 0.055}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
            side={THREE.DoubleSide}
          />
        </mesh>
      ))}
    </group>
  );
}

export function ClassroomEnvironment() {
  const shell = useGLTF('/models/classroom/classroom_shell.glb');
  const furniture = useGLTF('/models/classroom/classroom_furniture.glb');
  const chalkboard = useGLTF('/models/classroom/chalkboard_wall_props.glb');
  const exterior = useGLTF('/models/classroom/kerala_exterior.glb');

  const reducedMotion = useAppStore((s) => s.reducedMotion);
  const graphicsQuality = useAppStore((s) => s.graphicsQuality);

  const fanPivotRef = useRef<THREE.Group | null>(null);
  const palmFronds = useRef<{ obj: THREE.Object3D; phase: number; baseRx: number }[]>([]);

  useEffect(() => {
    const blades: THREE.Object3D[] = [];
    let fanMotor: THREE.Object3D | null = null;
    const fronds: { obj: THREE.Object3D; phase: number; baseRx: number }[] = [];

    [shell.scene, furniture.scene, chalkboard.scene, exterior.scene].forEach((root) => {
      shareTextures(root);
      markScenery(root);
    });

    [shell.scene, furniture.scene, chalkboard.scene].forEach((root) => {
      root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.castShadow = true;
          obj.receiveShadow = true;
          const mat = obj.material;
          if (mat instanceof THREE.MeshStandardMaterial) {
            mat.envMapIntensity = mat.name.includes('Teak') ? 0.55 : 0.35;
            makeMatte(mat);
            mat.needsUpdate = true;
          }
        }
        if (obj.name.startsWith('FanBlade_')) {
          blades.push(obj);
        } else if (obj.name === 'FanMotor') {
          fanMotor = obj;
        }
      });
    });

    if (fanMotor && blades.length > 0 && !fanPivotRef.current) {
      const pivot = new THREE.Group();
      pivot.name = 'CeilingFanPivot';
      const motorObj = fanMotor as THREE.Object3D;
      motorObj.updateWorldMatrix(true, false);
      motorObj.getWorldPosition(pivot.position);
      shell.scene.add(pivot);
      for (const b of blades) {
        pivot.attach(b);
      }
      fanPivotRef.current = pivot;
    }

    exterior.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        // Palms and shrubs sit between the sun and the window: casting would black out the desk
        obj.castShadow = false;
        obj.receiveShadow = false;
        const mat = obj.material;
        if (mat instanceof THREE.MeshStandardMaterial) {
          // The painted grove behind the palms replaces these faceted bushes
          if (mat.name.includes('ShrubGreen')) obj.visible = false;
          if (mat.alphaMap === null && mat.map) {
            mat.alphaTest = 0.4;
            mat.side = THREE.DoubleSide;
          }
          makeMatte(mat);
          mat.needsUpdate = true;
        }
      }
      if (obj.name.includes('_Frond_')) {
        fronds.push({ obj, phase: fronds.length * 0.7, baseRx: obj.rotation.x });
      }
    });

    palmFronds.current = fronds;
    return () => {
      if (fanPivotRef.current && fanPivotRef.current.parent) {
        fanPivotRef.current.parent.remove(fanPivotRef.current);
      }
      fanPivotRef.current = null;
    };
  }, [shell, furniture, chalkboard, exterior]);

  useFrame((state, delta) => {
    if (reducedMotion) return;
    const t = state.clock.elapsedTime;
    if (fanPivotRef.current) {
      fanPivotRef.current.rotation.y += Math.min(delta, 0.05) * 1.45;
    }
    for (const f of palmFronds.current) {
      f.obj.rotation.x = f.baseRx + Math.sin(t * 1.1 + f.phase) * 0.022;
    }
  });

  return (
    <group name="kerala-classroom-v2">
      <primitive object={shell.scene} />
      <primitive object={furniture.scene} />
      <primitive object={chalkboard.scene} />
      <primitive object={exterior.scene} />
      {graphicsQuality !== 'low' && (
        <>
          <SunShafts />
          {!reducedMotion && <DustMotes />}
        </>
      )}
    </group>
  );
}

useGLTF.preload('/models/classroom/classroom_shell.glb');
useGLTF.preload('/models/classroom/classroom_furniture.glb');
useGLTF.preload('/models/classroom/chalkboard_wall_props.glb');
useGLTF.preload('/models/classroom/kerala_exterior.glb');
