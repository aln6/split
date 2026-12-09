import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import {
  createBlackboardTexture,
  createCementFloorTextures,
  createDeskWoodTextures,
  createWallChartTexture,
} from '../../materials/proceduralTextures';
import { useAppStore } from '../../state/useAppStore';
import { ExteriorEnvironment } from './ExteriorEnvironment';
import { DustParticles } from './DustParticles';

function CeilingFan({ position }: { position: [number, number, number] }) {
  const rotorRef = useRef<THREE.Group>(null);
  const graphicsQuality = useAppStore((s) => s.graphicsQuality);
  const reducedMotion = useAppStore((s) => s.reducedMotion);

  useFrame((_, delta) => {
    if (!rotorRef.current || reducedMotion || graphicsQuality === 'low') return;
    rotorRef.current.rotation.y += delta * 1.15;
  });

  return (
    <group position={position}>
      {/* Downrod */}
      <mesh position={[0, -0.22, 0]}>
        <cylinderGeometry args={[0.016, 0.016, 0.44, 8]} />
        <meshStandardMaterial color="#cfc9bc" roughness={0.6} metalness={0.25} />
      </mesh>
      <group ref={rotorRef} position={[0, -0.44, 0]}>
        {/* Motor hub */}
        <mesh>
          <cylinderGeometry args={[0.11, 0.11, 0.06, 16]} />
          <meshStandardMaterial color="#d6cfc2" roughness={0.55} metalness={0.2} />
        </mesh>
        {/* 3 fan blades */}
        {[0, 1, 2].map((i) => {
          const angle = (i * Math.PI * 2) / 3;
          return (
            <group key={i} rotation={[0, angle, 0]}>
              <mesh position={[0.36, 0, 0]} rotation={[0.08, 0, 0]}>
                <boxGeometry args={[0.56, 0.01, 0.11]} />
                <meshStandardMaterial color="#dcd6c9" roughness={0.58} metalness={0.18} />
              </mesh>
            </group>
          );
        })}
      </group>
    </group>
  );
}

interface ClassroomBenchSetProps {
  position: [number, number, number];
  rotationY?: number;
  woodMap: THREE.Texture;
  hasBag?: boolean;
  bagColor?: string;
}

function ClassroomBenchSet({
  position,
  rotationY = 0,
  woodMap,
  hasBag = false,
  bagColor = '#34495e',
}: ClassroomBenchSetProps) {
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      {/* Long traditional wooden desk */}
      <mesh position={[0, 0.72, 0]} castShadow receiveShadow>
        <boxGeometry args={[1.52, 0.032, 0.5]} />
        <meshStandardMaterial map={woodMap} roughness={0.8} />
      </mesh>
      {/* Under-desk shelf */}
      <mesh position={[0, 0.56, 0]} castShadow receiveShadow>
        <boxGeometry args={[1.38, 0.018, 0.36]} />
        <meshStandardMaterial color="#5e3b25" roughness={0.82} />
      </mesh>
      {[
        [-0.68, -0.19],
        [0.68, -0.19],
        [-0.68, 0.19],
        [0.68, 0.19],
      ].map(([lx, lz], i) => (
        <mesh key={i} position={[lx, 0.35, lz]} castShadow receiveShadow>
          <boxGeometry args={[0.044, 0.7, 0.044]} />
          <meshStandardMaterial color="#5f3b25" roughness={0.78} />
        </mesh>
      ))}

      {/* Separate shared wooden bench behind the desk */}
      <group position={[0, 0, 0.46]}>
        <mesh position={[0, 0.43, 0]} castShadow receiveShadow>
          <boxGeometry args={[1.48, 0.028, 0.3]} />
          <meshStandardMaterial map={woodMap} roughness={0.82} />
        </mesh>
        <mesh position={[0, 0.72, 0.14]} rotation={[-0.08, 0, 0]} castShadow receiveShadow>
          <boxGeometry args={[1.48, 0.16, 0.026]} />
          <meshStandardMaterial map={woodMap} roughness={0.82} />
        </mesh>
        {[
          [-0.64, -0.11],
          [0.64, -0.11],
          [-0.64, 0.11],
          [0.64, 0.11],
        ].map(([bx, bz], i) => (
          <mesh key={i} position={[bx, 0.21, bz]} castShadow receiveShadow>
            <boxGeometry args={[0.04, 0.42, 0.04]} />
            <meshStandardMaterial color="#5f3b25" roughness={0.78} />
          </mesh>
        ))}
      </group>

      {/* Optional school bag resting near bench */}
      {hasBag && (
        <mesh position={[0.82, 0.19, 0.38]} rotation={[0, 0.22, 0.06]} castShadow>
          <boxGeometry args={[0.22, 0.36, 0.14]} />
          <meshStandardMaterial color={bagColor} roughness={0.9} />
        </mesh>
      )}
    </group>
  );
}

export function ClassroomEnvironment() {
  const { gl } = useThree();
  const anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());

  const floorTextures = useMemo(() => createCementFloorTextures(anisotropy), [anisotropy]);
  const altWoodTextures = useMemo(
    () => createDeskWoodTextures(anisotropy, 91823, '#7a4e35'),
    [anisotropy],
  );
  const blackboardTex = useMemo(() => createBlackboardTexture(anisotropy), [anisotropy]);
  const chartTex = useMemo(() => createWallChartTexture(anisotropy), [anisotropy]);

  useEffect(() => {
    return () => {
      floorTextures.dispose();
      altWoodTextures.dispose();
      blackboardTex.dispose();
      chartTex.dispose();
    };
  }, [floorTextures, altWoodTextures, blackboardTex, chartTex]);

  return (
    <group name="kerala-classroom-environment">
      {/* Grey cement classroom floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow>
        <planeGeometry args={[20, 20]} />
        <meshStandardMaterial
          map={floorTextures.map}
          roughnessMap={floorTextures.roughnessMap}
          roughness={0.88}
          metalness={0.02}
          envMapIntensity={0.35}
        />
      </mesh>

      {/* Exposed concrete ceiling & concrete beams */}
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 3.6, -1]}>
        <planeGeometry args={[12, 14]} />
        <meshStandardMaterial color="#cbc5b8" roughness={0.94} />
      </mesh>
      {[-3.4, -1.2, 1.0].map((bz, idx) => (
        <mesh key={idx} position={[0.3, 3.46, bz]} castShadow>
          <boxGeometry args={[9.2, 0.28, 0.26]} />
          <meshStandardMaterial color="#b4aea2" roughness={0.92} />
        </mesh>
      ))}

      {/* Traditional ceiling fans */}
      <CeilingFan position={[-0.6, 3.6, -2.1]} />
      <CeilingFan position={[1.4, 3.6, 0.2]} />

      {/* Fluorescent tube lights mounted on ceiling beams */}
      {[-1.2, 1.0].map((lz, idx) => (
        <group key={idx} position={[0.4, 3.3, lz]}>
          <mesh>
            <boxGeometry args={[1.35, 0.04, 0.08]} />
            <meshStandardMaterial color="#dedad0" roughness={0.6} />
          </mesh>
          <mesh position={[0, -0.025, 0]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.016, 0.016, 1.25, 10]} />
            <meshStandardMaterial color="#f5f6f2" roughness={0.35} emissive="#f4f2e8" emissiveIntensity={0.18} />
          </mesh>
        </group>
      ))}

      {/* Front wall (z = -4.9) with raised teaching platform, Malayalam blackboard, clock & entrance */}
      <group position={[0, 0, -4.9]}>
        {/* Upper cream / faded pale-yellow plaster wall */}
        <mesh position={[0.4, 2.4, 0]} receiveShadow>
          <planeGeometry args={[12, 2.5]} />
          <meshStandardMaterial color="#d9cca8" roughness={0.92} />
        </mesh>
        {/* Lower muted grey-beige wall */}
        <mesh position={[0.4, 0.58, 0.003]} receiveShadow>
          <planeGeometry args={[12, 1.16]} />
          <meshStandardMaterial color="#9e998d" roughness={0.88} />
        </mesh>
        <mesh position={[0.4, 1.16, 0.02]} receiveShadow>
          <boxGeometry args={[12, 0.045, 0.035]} />
          <meshStandardMaterial color="#68432b" roughness={0.72} />
        </mesh>

        {/* Slightly raised cement teaching platform */}
        <mesh position={[-0.3, 0.06, 0.55]} receiveShadow castShadow>
          <boxGeometry args={[5.4, 0.12, 1.1]} />
          <meshStandardMaterial color="#8f8e88" roughness={0.88} />
        </mesh>

        {/* Large dark-green blackboard with Malayalam chalk writing */}
        <group position={[-0.35, 1.88, 0.05]}>
          <mesh receiveShadow>
            <planeGeometry args={[3.9, 1.55]} />
            <meshStandardMaterial map={blackboardTex} roughness={0.92} />
          </mesh>
          {/* Wooden frame */}
          <mesh position={[0, 0.8, 0.02]}>
            <boxGeometry args={[4.04, 0.06, 0.05]} />
            <meshStandardMaterial color="#674129" roughness={0.7} />
          </mesh>
          <mesh position={[-1.99, 0, 0.02]}>
            <boxGeometry args={[0.06, 1.66, 0.05]} />
            <meshStandardMaterial color="#674129" roughness={0.7} />
          </mesh>
          <mesh position={[1.99, 0, 0.02]}>
            <boxGeometry args={[0.06, 1.66, 0.05]} />
            <meshStandardMaterial color="#674129" roughness={0.7} />
          </mesh>
          {/* Chalk tray */}
          <mesh position={[0, -0.8, 0.045]} castShadow>
            <boxGeometry args={[4.04, 0.055, 0.11]} />
            <meshStandardMaterial color="#674129" roughness={0.7} />
          </mesh>
          {/* White chalk pieces & wooden duster */}
          <mesh position={[-0.85, -0.755, 0.065]} rotation={[0, 0.12, Math.PI / 2]}>
            <cylinderGeometry args={[0.008, 0.008, 0.065, 8]} />
            <meshStandardMaterial color="#f2efe6" roughness={0.95} />
          </mesh>
          <mesh position={[-0.72, -0.755, 0.07]} rotation={[0, -0.25, Math.PI / 2]}>
            <cylinderGeometry args={[0.008, 0.008, 0.05, 8]} />
            <meshStandardMaterial color="#f2efe6" roughness={0.95} />
          </mesh>
          <mesh position={[0.45, -0.745, 0.065]} castShadow>
            <boxGeometry args={[0.14, 0.035, 0.055]} />
            <meshStandardMaterial color="#7b5034" roughness={0.82} />
          </mesh>
        </group>

        {/* Wall-mounted analogue clock above blackboard */}
        <group position={[-0.35, 2.98, 0.04]}>
          <mesh>
            <cylinderGeometry args={[0.17, 0.17, 0.035, 24]} />
            <meshStandardMaterial color="#3c2b20" roughness={0.65} />
          </mesh>
          <mesh position={[0, 0, 0.02]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.145, 0.145, 0.01, 24]} />
            <meshStandardMaterial color="#f0eadc" roughness={0.8} />
          </mesh>
          <mesh position={[0, 0.035, 0.028]}>
            <boxGeometry args={[0.01, 0.075, 0.006]} />
            <meshStandardMaterial color="#252823" />
          </mesh>
          <mesh position={[0.03, 0, 0.028]} rotation={[0, 0, -Math.PI / 2]}>
            <boxGeometry args={[0.008, 0.06, 0.006]} />
            <meshStandardMaterial color="#252823" />
          </mesh>
        </group>

        {/* Timetable chart to the left of blackboard */}
        <mesh position={[-2.9, 1.95, 0.02]}>
          <planeGeometry args={[0.62, 0.78]} />
          <meshStandardMaterial map={chartTex} roughness={0.88} />
        </mesh>

        {/* Teacher's wooden table & chair on the right side of the platform */}
        <group position={[1.75, 0.12, 0.62]} rotation={[0, -0.18, 0]}>
          <mesh position={[0, 0.72, 0]} castShadow receiveShadow>
            <boxGeometry args={[1.05, 0.035, 0.62]} />
            <meshStandardMaterial map={altWoodTextures.map} roughness={0.78} />
          </mesh>
          {[
            [-0.46, -0.25],
            [0.46, -0.25],
            [-0.46, 0.25],
            [0.46, 0.25],
          ].map(([lx, lz], i) => (
            <mesh key={i} position={[lx, 0.35, lz]} castShadow>
              <boxGeometry args={[0.045, 0.7, 0.045]} />
              <meshStandardMaterial color="#5e3a24" roughness={0.78} />
            </mesh>
          ))}
          {/* Teacher chair */}
          <mesh position={[0, 0.44, -0.42]} castShadow>
            <boxGeometry args={[0.42, 0.025, 0.4]} />
            <meshStandardMaterial color="#6d452b" roughness={0.78} />
          </mesh>
          <mesh position={[0, 0.74, -0.6]} castShadow>
            <boxGeometry args={[0.42, 0.36, 0.025]} />
            <meshStandardMaterial color="#6d452b" roughness={0.78} />
          </mesh>
        </group>

        {/* Wooden entrance door & corridor opening on front-right (x = 3.5) */}
        <group position={[3.35, 0, 0.02]}>
          {/* Door frame */}
          <mesh position={[0, 1.15, 0.02]}>
            <boxGeometry args={[1.08, 2.3, 0.08]} />
            <meshStandardMaterial color="#5c3822" roughness={0.75} />
          </mesh>
          {/* Slightly ajar wooden door leaf */}
          <mesh position={[-0.05, 1.12, 0.34]} rotation={[0, -0.62, 0]} castShadow>
            <boxGeometry args={[0.92, 2.18, 0.045]} />
            <meshStandardMaterial color="#73482d" roughness={0.72} />
          </mesh>
        </group>
      </group>

      {/* Left classroom wall (x = -3.6) with large traditional wooden windows & iron bars */}
      <group position={[-3.6, 0, 0]} rotation={[0, Math.PI / 2, 0]}>
        <mesh position={[0, 0.52, 0]} receiveShadow>
          <boxGeometry args={[14, 1.04, 0.16]} />
          <meshStandardMaterial color="#9e998d" roughness={0.88} />
        </mesh>
        <mesh position={[0, 1.06, 0.04]} castShadow receiveShadow>
          <boxGeometry args={[14, 0.06, 0.24]} />
          <meshStandardMaterial color="#674129" roughness={0.7} />
        </mesh>
        <mesh position={[0, 3.16, 0]} receiveShadow>
          <boxGeometry args={[14, 0.88, 0.16]} />
          <meshStandardMaterial color="#d9cca8" roughness={0.92} />
        </mesh>

        {/* Wooden window frames */}
        {[-3.9, -2.1, -0.3, 1.5, 3.3].map((wx, idx) => (
          <mesh key={idx} position={[wx, 1.9, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.14, 1.7, 0.18]} />
            <meshStandardMaterial color="#674129" roughness={0.72} />
          </mesh>
        ))}
        {/* Horizontal wooden transom */}
        <mesh position={[0, 2.02, 0]} castShadow>
          <boxGeometry args={[14, 0.07, 0.14]} />
          <meshStandardMaterial color="#674129" roughness={0.72} />
        </mesh>

        {/* Traditional dark iron window bars */}
        {Array.from({ length: 18 }).map((_, bi) => {
          const bx = -4.2 + bi * 0.48;
          return (
            <mesh key={bi} position={[bx, 1.88, 0]} castShadow>
              <cylinderGeometry args={[0.011, 0.011, 1.62, 6]} />
              <meshStandardMaterial color="#2a2d2b" roughness={0.55} metalness={0.6} />
            </mesh>
          );
        })}
      </group>

      {/* Right classroom wall (x = +4.4) with electrical switchboard */}
      <group position={[4.4, 0, 0]} rotation={[0, -Math.PI / 2, 0]}>
        <mesh position={[0, 2.4, 0]} receiveShadow>
          <planeGeometry args={[14, 2.5]} />
          <meshStandardMaterial color="#d6c9a7" roughness={0.92} />
        </mesh>
        <mesh position={[0, 0.58, 0.002]} receiveShadow>
          <planeGeometry args={[14, 1.16]} />
          <meshStandardMaterial color="#9e998d" roughness={0.88} />
        </mesh>
        <mesh position={[0, 1.16, 0.02]} receiveShadow>
          <boxGeometry args={[14, 0.045, 0.035]} />
          <meshStandardMaterial color="#68432b" roughness={0.72} />
        </mesh>
        {/* Traditional electrical switchboard */}
        <mesh position={[-2.2, 1.42, 0.02]}>
          <boxGeometry args={[0.24, 0.16, 0.03]} />
          <meshStandardMaterial color="#ebe6da" roughness={0.55} />
        </mesh>
      </group>

      {/* Background rows of long wooden desks & benches */}
      <ClassroomBenchSet
        position={[-1.95, 0, -2.35]}
        rotationY={0.02}
        woodMap={altWoodTextures.map}
        hasBag
        bagColor="#2f4858"
      />
      <ClassroomBenchSet
        position={[0.05, 0, -2.5]}
        rotationY={-0.015}
        woodMap={altWoodTextures.map}
      />
      <ClassroomBenchSet
        position={[2.05, 0, -2.32]}
        rotationY={0.03}
        woodMap={altWoodTextures.map}
        hasBag
        bagColor="#5b3a2e"
      />
      <ClassroomBenchSet
        position={[2.85, 0, -0.55]}
        rotationY={-0.02}
        woodMap={altWoodTextures.map}
      />

      {/* Exterior Kerala coconut palms & greenery */}
      <ExteriorEnvironment />

      {/* Restrained sunlit dust motes */}
      <DustParticles />
    </group>
  );
}
