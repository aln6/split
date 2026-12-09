import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import { DESK_DIMENSIONS } from '../../game/types';
import { createDeskWoodTextures, createRulerTexture } from '../../materials/proceduralTextures';

function createRoundedDeskTopGeometry(
  width: number,
  depth: number,
  thickness: number,
): THREE.BufferGeometry {
  const hw = width / 2;
  const hd = depth / 2;
  const r = 0.028;
  const bevel = 0.007;
  const coreThickness = thickness - bevel * 2;

  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hd);
  shape.lineTo(hw - r, -hd);
  shape.quadraticCurveTo(hw, -hd, hw, -hd + r);
  shape.lineTo(hw, hd - r);
  shape.quadraticCurveTo(hw, hd, hw - r, hd);
  shape.lineTo(-hw + r, hd);
  shape.quadraticCurveTo(-hw, hd, -hw, hd - r);
  shape.lineTo(-hw, -hd + r);
  shape.quadraticCurveTo(-hw, -hd, -hw + r, -hd);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: coreThickness,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 4,
    curveSegments: 10,
  });

  geo.rotateX(-Math.PI / 2);
  geo.computeBoundingBox();
  if (geo.boundingBox) {
    geo.translate(0, -geo.boundingBox.max.y, 0);
  }

  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  if (pos && uv) {
    const totalW = width + bevel * 2;
    const totalD = depth + bevel * 2;
    for (let i = 0; i < pos.count; i++) {
      uv.setXY(i, (pos.getX(i) + totalW / 2) / totalW, 1 - (pos.getZ(i) + totalD / 2) / totalD);
    }
    uv.needsUpdate = true;
  }

  geo.computeVertexNormals();
  return geo;
}

export function SchoolDesk() {
  const { gl } = useThree();
  const anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());

  const textures = useMemo(() => createDeskWoodTextures(anisotropy, 42197, '#8c5a3c'), [anisotropy]);
  const rulerTexture = useMemo(() => createRulerTexture(anisotropy), [anisotropy]);
  const topGeometry = useMemo(
    () => createRoundedDeskTopGeometry(DESK_DIMENSIONS.width, DESK_DIMENSIONS.depth, DESK_DIMENSIONS.thickness),
    [],
  );

  useEffect(() => {
    return () => {
      textures.dispose();
      rulerTexture.dispose();
      topGeometry.dispose();
    };
  }, [textures, rulerTexture, topGeometry]);

  const topY = DESK_DIMENSIONS.topY;
  const legHeight = topY - DESK_DIMENSIONS.thickness;
  const legX = DESK_DIMENSIONS.width / 2 - 0.1;
  const legZ = DESK_DIMENSIONS.depth / 2 - 0.09;

  return (
    <group name="hero-school-desk">
      {/* Main beveled wooden tabletop (top surface at DESK_DIMENSIONS.topY = 0.74) */}
      <mesh geometry={topGeometry} position={[0, topY, 0]} castShadow receiveShadow>
        <meshStandardMaterial
          map={textures.map}
          roughnessMap={textures.roughnessMap}
          bumpMap={textures.bumpMap}
          bumpScale={0.0024}
          roughness={0.78}
          metalness={0.02}
          envMapIntensity={0.65}
        />
      </mesh>

      {/* Under-desk wooden apron frame */}
      <mesh position={[0, topY - DESK_DIMENSIONS.thickness - 0.045, -legZ + 0.015]} castShadow receiveShadow>
        <boxGeometry args={[DESK_DIMENSIONS.width - 0.22, 0.09, 0.026]} />
        <meshStandardMaterial color="#6a432b" roughness={0.72} />
      </mesh>
      <mesh position={[-legX + 0.01, topY - DESK_DIMENSIONS.thickness - 0.045, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.026, 0.09, DESK_DIMENSIONS.depth - 0.2]} />
        <meshStandardMaterial color="#6a432b" roughness={0.72} />
      </mesh>
      <mesh position={[legX - 0.01, topY - DESK_DIMENSIONS.thickness - 0.045, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.026, 0.09, DESK_DIMENSIONS.depth - 0.2]} />
        <meshStandardMaterial color="#6a432b" roughness={0.72} />
      </mesh>

      {/* Wooden under-desk book shelf */}
      <mesh position={[0, topY - 0.18, -0.02]} castShadow receiveShadow>
        <boxGeometry args={[DESK_DIMENSIONS.width - 0.24, 0.02, DESK_DIMENSIONS.depth - 0.24]} />
        <meshStandardMaterial color="#5e3b25" roughness={0.78} />
      </mesh>

      {/* Four solid wooden legs (traditional Kerala school desk construction) */}
      {[
        [-legX, -legZ],
        [legX, -legZ],
        [-legX, legZ],
        [legX, legZ],
      ].map(([x, z], idx) => (
        <mesh key={idx} position={[x, legHeight / 2, z]} castShadow receiveShadow>
          <boxGeometry args={[0.048, legHeight, 0.048]} />
          <meshStandardMaterial color="#664029" roughness={0.76} />
        </mesh>
      ))}

      {/* Wooden side & rear stretcher crossbars */}
      {[-legX, legX].map((x, idx) => (
        <mesh key={idx} position={[x, 0.18, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.032, 0.04, legZ * 2]} />
          <meshStandardMaterial color="#5c3924" roughness={0.78} />
        </mesh>
      ))}
      <mesh position={[0, 0.18, -legZ]} castShadow receiveShadow>
        <boxGeometry args={[legX * 2, 0.04, 0.032]} />
        <meshStandardMaterial color="#5c3924" roughness={0.78} />
      </mesh>

      {/* Far-left lived-in student props (well clear of the 4-hand central zone) */}
      <group position={[-0.62, topY, 0]}>
        {/* Graduated wooden ruler */}
        <mesh position={[-0.02, 0.003, -0.1]} rotation={[0, 0.09, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.038, 0.006, 0.32]} />
          <meshStandardMaterial map={rulerTexture} roughness={0.5} />
        </mesh>

        {/* Old ruled school notebook */}
        <group position={[0.01, 0.008, 0.16]} rotation={[0, -0.14, 0]}>
          <mesh castShadow receiveShadow>
            <boxGeometry args={[0.16, 0.012, 0.21]} />
            <meshStandardMaterial color="#3c5266" roughness={0.86} />
          </mesh>
          <mesh position={[0.004, 0, 0]}>
            <boxGeometry args={[0.15, 0.009, 0.2]} />
            <meshStandardMaterial color="#ebe5d5" roughness={0.9} />
          </mesh>
        </group>

        {/* Blue ballpoint pen */}
        <mesh position={[0.09, 0.0045, 0.06]} rotation={[Math.PI / 2, 0, 0.28]} castShadow>
          <cylinderGeometry args={[0.0045, 0.004, 0.14, 8]} />
          <meshStandardMaterial color="#274c77" roughness={0.42} />
        </mesh>

        {/* Small rubber eraser */}
        <mesh position={[0.06, 0.005, -0.22]} rotation={[0, 0.2, 0]} castShadow>
          <boxGeometry args={[0.032, 0.01, 0.02]} />
          <meshStandardMaterial color="#e5ded0" roughness={0.88} />
        </mesh>
      </group>
    </group>
  );
}
