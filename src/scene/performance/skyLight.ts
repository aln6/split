import * as THREE from 'three';

/**
 * kerala_afternoon as second-order spherical harmonics, already convolved for diffuse light.
 * Recompute if that HDR changes. Order: 1, y, z, x, xy, yz, 3z²-1, xz, x²-y².
 */
const SKY_SH = [
  [2.27872, 2.45989, 2.87997],
  [1.33227, 1.37819, 1.41351],
  [0.71167, 0.74632, 0.76537],
  [1.05575, 1.11762, 1.17156],
  [0.54468, 0.55609, 0.5335],
  [0.37096, 0.37687, 0.3577],
  [-0.20889, -0.21204, -0.20156],
  [0.31179, 0.32167, 0.32121],
  [-0.1481, -0.14059, -0.11544],
];

const BASIS = [
  '0.282095',
  '0.488603 * d.y',
  '0.488603 * d.z',
  '0.488603 * d.x',
  '1.092548 * d.x * d.y',
  '1.092548 * d.y * d.z',
  '0.315392 * (3.0 * d.z * d.z - 1.0)',
  '1.092548 * d.x * d.z',
  '0.546274 * (d.x * d.x - d.y * d.y)',
];

const skyLightGlsl = /* glsl */ `
vec3 skyLight(const in vec3 d) {
  return max(vec3(0.0), ${SKY_SH.map((c, i) => `vec3(${c.map((v) => v.toFixed(5)).join(', ')}) * (${BASIS[i]})`).join(' + ')});
}
`;

function replaceOnce(source: string, search: string, replacement: string): string {
  if (!source.includes(search)) {
    console.warn('[skyLight] three.js shader changed; falling back to the full environment lookup.');
    return source;
  }
  return source.replace(search, replacement);
}

let isInstalled = false;

/**
 * Reading soft light from the environment texture is the most expensive thing a pixel does on
 * laptop graphics. This swaps it for the few sums above, on every material. Surfaces marked
 * with `makeMatte` use them for their dull reflections too, and skip sun glints.
 */
export function installSkyLight(): void {
  if (isInstalled) return;
  isInstalled = true;
  const chunk = THREE.ShaderChunk;

  let env = chunk.envmap_physical_pars_fragment;
  env = replaceOnce(env, '#ifdef USE_ENVMAP', `#ifdef USE_ENVMAP\n${skyLightGlsl}`);
  env = replaceOnce(
    env,
    'vec4 envMapColor = textureCubeUV( envMap, envMapRotation * worldNormal, 1.0 );',
    'vec4 envMapColor = vec4( skyLight( worldNormal ), 1.0 );',
  );
  env = replaceOnce(
    env,
    'vec4 envMapColor = textureCubeUV( envMap, envMapRotation * reflectVec, roughness );',
    `#ifdef MATTE_SURFACE
        vec4 envMapColor = vec4( skyLight( reflectVec ), 1.0 );
      #else
        // One blur level instead of a blend of two: half the texture reads
        float envMip = clamp( roughnessToMip( roughness ), cubeUV_m0, CUBEUV_MAX_MIP );
        vec4 envMapColor = vec4( bilinearCubeUV( envMap, envMapRotation * reflectVec, floor( envMip + 0.5 ) ), 1.0 );
      #endif`,
  );
  chunk.envmap_physical_pars_fragment = env;

  const glint = 'reflectedLight.directSpecular += irradiance * BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, material );';
  chunk.lights_physical_pars_fragment = replaceOnce(
    chunk.lights_physical_pars_fragment,
    glint,
    `#ifndef MATTE_SURFACE\n    ${glint}\n  #endif`,
  );
}

/** For walls, floor, benches: rough enough that real reflections would not be seen. */
export function makeMatte(material: THREE.Material): void {
  if (material.defines?.MATTE_SURFACE !== undefined) return;
  material.defines = { ...material.defines, MATTE_SURFACE: '' };
  material.needsUpdate = true;
}
