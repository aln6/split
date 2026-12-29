import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { onGameEvent } from '../../audio/gameEvents';
import { useCinematicStore } from '../../cinematics/cinematicStore';
import { DESK_DIMENSIONS } from '../../game/types';
import { getContactPoint } from '../../hands/animationCoordinator';
import { useAppStore } from '../../state/useAppStore';

const MAX_PARTICLES = 160;
const RING_LIFE_SEC = 0.42;

const vertexShader = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  varying float vAlpha;
  uniform float uScale;
  void main() {
    vAlpha = aAlpha;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uScale / -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;

const fragmentShader = /* glsl */ `
  varying float vAlpha;
  uniform vec3 uColor;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float a = vAlpha * smoothstep(1.0, 0.1, d);
    if (a < 0.004) discard;
    gl_FragColor = vec4(uColor, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

interface Particle {
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  size: number;
  alpha: number;
}

/** Chalk dust and a faint shock ring where hands meet. One pooled draw call each. */
export function ImpactEffects() {
  const pointsRef = useRef<THREE.Points>(null);
  const ringRef = useRef<THREE.Mesh>(null);
  const ring = useRef({ age: RING_LIFE_SEC, radius: 0.1 });
  const cursor = useRef(0);
  const alive = useRef(false);

  const particles = useMemo<Particle[]>(
    () =>
      Array.from({ length: MAX_PARTICLES }, () => ({
        vx: 0, vy: 0, vz: 0, age: 1, life: 0, size: 0, alpha: 0,
      })),
    [],
  );

  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_PARTICLES * 3), 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(MAX_PARTICLES), 1));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(MAX_PARTICLES), 1));
    return g;
  }, []);

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader,
        fragmentShader,
        uniforms: { uColor: { value: new THREE.Color('#e6d3b0') }, uScale: { value: 800 } },
        transparent: true,
        depthWrite: false,
      }),
    [],
  );

  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  useEffect(() => {
    const burst = (x: number, y: number, z: number, count: number, force: number) => {
      const { reducedMotion, graphicsQuality } = useAppStore.getState();
      if (reducedMotion) return;
      const n = graphicsQuality === 'low' ? Math.ceil(count / 2) : count;
      const pos = geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < n; i++) {
        const idx = cursor.current;
        cursor.current = (cursor.current + 1) % MAX_PARTICLES;
        const p = particles[idx];
        const angle = Math.random() * Math.PI * 2;
        const speed = (0.16 + Math.random() * 0.5) * force;
        // Mostly fine haze, with a few brighter chalk grains
        const grain = Math.random() < 0.3;
        p.vx = Math.cos(angle) * speed;
        p.vz = Math.sin(angle) * speed;
        p.vy = (0.08 + Math.random() * 0.34) * force;
        p.age = 0;
        p.life = grain ? 0.35 + Math.random() * 0.3 : 0.6 + Math.random() * 0.6;
        p.size = grain ? 0.003 + Math.random() * 0.004 : 0.03 + Math.random() * 0.04;
        p.alpha = grain ? 0.85 : 0.13;
        const start = 0.01 + Math.random() * 0.035 * force;
        pos.setXYZ(idx, x + Math.cos(angle) * start, y, z + Math.sin(angle) * start);
      }
      alive.current = true;
    };

    const unsubs = [
      onGameEvent('physicalContact', ({ targetId, nextTargetCount }) => {
        const [x, , z] = getContactPoint(targetId);
        const knockout = nextTargetCount === 0;
        burst(x, DESK_DIMENSIONS.topY + 0.06, z, knockout ? 80 : 36, knockout ? 1.25 : 0.8);
        if (!useAppStore.getState().reducedMotion) {
          ring.current = { age: 0, radius: knockout ? 0.17 : 0.105 };
          ringRef.current?.position.set(x, DESK_DIMENSIONS.topY + 0.0025, z);
        }
      }),
      onGameEvent('splitPalmContact', ({ player }) => {
        burst(0, DESK_DIMENSIONS.topY + 0.15, player === 'player1' ? 0.1 : -0.1, 48, 0.9);
      }),
      onGameEvent('thumbsUp', ({ player }) => {
        const z = player === 'player1' ? 0.14 : -0.14;
        for (const x of [-0.17, 0.17]) burst(x, DESK_DIMENSIONS.topY + 0.13, z, 60, 1.35);
      }),
    ];
    return () => unsubs.forEach((u) => u());
  }, [geometry, particles]);

  useFrame((state, delta) => {
    const seq = useCinematicStore.getState().activeSequence;
    // Dust hangs in the air while the hands are in slow motion
    const dt = Math.min(delta, 0.05) * (seq === 'finalAttack' ? 0.4 : seq === 'split' ? 0.65 : 1);

    const mesh = ringRef.current;
    if (mesh) {
      const r = ring.current;
      mesh.visible = r.age < RING_LIFE_SEC;
      if (mesh.visible) {
        r.age += dt;
        const t = Math.min(1, r.age / RING_LIFE_SEC);
        mesh.scale.setScalar(r.radius * (0.25 + 0.75 * (1 - (1 - t) ** 3)));
        (mesh.material as THREE.MeshBasicMaterial).opacity = 0.32 * (1 - t) ** 1.5;
      }
    }

    if (pointsRef.current) pointsRef.current.visible = alive.current;
    if (!alive.current) return;

    const cam = state.camera as THREE.PerspectiveCamera;
    material.uniforms.uScale.value =
      (state.size.height * state.viewport.dpr) / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2));

    const pos = geometry.getAttribute('position') as THREE.BufferAttribute;
    const size = geometry.getAttribute('aSize') as THREE.BufferAttribute;
    const alpha = geometry.getAttribute('aAlpha') as THREE.BufferAttribute;
    const drag = Math.exp(-4.2 * dt);
    let any = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = particles[i];
      if (p.age >= p.life) {
        alpha.setX(i, 0);
        continue;
      }
      any = true;
      p.age += dt;
      p.vx *= drag;
      p.vz *= drag;
      p.vy = p.vy * drag - 0.16 * dt;
      const y = Math.max(DESK_DIMENSIONS.topY + 0.004, pos.getY(i) + p.vy * dt);
      pos.setXYZ(i, pos.getX(i) + p.vx * dt, y, pos.getZ(i) + p.vz * dt);
      const t = Math.min(1, p.age / p.life);
      size.setX(i, p.size * (1 + t * 1.6));
      alpha.setX(i, p.alpha * Math.min(1, p.age / 0.04) * (1 - t) ** 1.4);
    }
    alive.current = any;
    pos.needsUpdate = size.needsUpdate = alpha.needsUpdate = true;
  });

  return (
    <group name="impact-effects">
      <points ref={pointsRef} geometry={geometry} material={material} frustumCulled={false} raycast={() => null} />
      <mesh ref={ringRef} rotation={[-Math.PI / 2, 0, 0]} visible={false} raycast={() => null}>
        <ringGeometry args={[0.94, 1, 56]} />
        <meshBasicMaterial color="#f7ead0" transparent depthWrite={false} />
      </mesh>
    </group>
  );
}
