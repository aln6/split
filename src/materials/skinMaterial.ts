import * as THREE from 'three';

export interface SkinMaterialBundle {
  skinMaterial: THREE.MeshPhysicalMaterial;
  sleeveMaterial: THREE.MeshPhysicalMaterial;
  nailMaterial: THREE.MeshPhysicalMaterial;
  buttonMaterial: THREE.MeshStandardMaterial;
  dispose: () => void;
}

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Creates realistic PBR materials for South Asian warm-tan skin,
 * anatomical fingernails with lunula/free-edge, and woven navy school uniform sleeves.
 */
export function createSkinMaterialBundle(anisotropy = 4): SkinMaterialBundle {
  const size = 1024;
  const rand = createRng(77123);

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const aCtx = albedoCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  // Warm medium-tan South Asian skin base
  aCtx.fillStyle = '#c88b68';
  aCtx.fillRect(0, 0, size, size);

  // Matte-satin skin roughness (~0.66 base)
  rCtx.fillStyle = 'rgb(168, 168, 168)';
  rCtx.fillRect(0, 0, size, size);

  bCtx.fillStyle = 'rgb(128, 128, 128)';
  bCtx.fillRect(0, 0, size, size);

  // Multi-scale organic skin mottling (warm hemoglobin + melanin micro-variation)
  for (let i = 0; i < 820; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 14 + rand() * 44;
    const warm = rand() > 0.44;
    const grad = aCtx.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, warm ? 'rgba(182, 108, 82, 0.055)' : 'rgba(218, 168, 136, 0.045)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    aCtx.fillStyle = grad;
    aCtx.fillRect(x - r, y - r, r * 2, r * 2);

    rCtx.fillStyle = warm ? 'rgba(150, 150, 150, 0.14)' : 'rgba(188, 188, 188, 0.14)';
    rCtx.beginPath();
    rCtx.arc(x, y, r * 0.55, 0, Math.PI * 2);
    rCtx.fill();
  }

  // Fine skin micro-creases (dermatoglyphic cross-hatching)
  bCtx.lineWidth = 0.9;
  for (let i = 0; i < 650; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 8 + rand() * 20;
    const ang = rand() * Math.PI;
    bCtx.strokeStyle = rand() > 0.5 ? 'rgba(104, 104, 104, 0.22)' : 'rgba(148, 148, 148, 0.16)';
    bCtx.beginPath();
    bCtx.moveTo(x, y);
    bCtx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    bCtx.stroke();
  }

  // Fine skin pores
  for (let i = 0; i < 7200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const pr = 0.7 + rand() * 1.1;
    bCtx.fillStyle = rand() > 0.45 ? 'rgba(102, 102, 102, 0.3)' : 'rgba(148, 148, 148, 0.2)';
    bCtx.beginPath();
    bCtx.arc(x, y, pr, 0, Math.PI * 2);
    bCtx.fill();
  }

  // Anatomical fingernail texture (U = across width, V = 0 cuticle -> 1 free edge)
  const nailCanvas = document.createElement('canvas');
  nailCanvas.width = 256;
  nailCanvas.height = 256;
  const nCtx = nailCanvas.getContext('2d')!;
  const nailGrad = nCtx.createLinearGradient(0, 256, 0, 0);
  nailGrad.addColorStop(0.0, '#a86f5b'); // subtle cuticle shadow
  nailGrad.addColorStop(0.09, '#dfbeb2'); // lunula pale crescent zone
  nailGrad.addColorStop(0.28, '#d49a89'); // healthy pinkish nailbed
  nailGrad.addColorStop(0.82, '#d8a393');
  nailGrad.addColorStop(0.92, '#e6d3c6'); // pale free edge
  nailGrad.addColorStop(1.0, '#ecddd3');
  nCtx.fillStyle = nailGrad;
  nCtx.fillRect(0, 0, 256, 256);

  // Subtle pale lunula arc at base
  nCtx.fillStyle = 'rgba(244, 228, 218, 0.45)';
  nCtx.beginPath();
  nCtx.ellipse(128, 232, 86, 36, 0, Math.PI, Math.PI * 2);
  nCtx.fill();

  // Subtle longitudinal nail striations
  for (let x = 8; x < 248; x += 5) {
    nCtx.fillStyle = x % 10 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(120,70,60,0.03)';
    nCtx.fillRect(x, 0, 2, 256);
  }

  // Woven navy cotton school-uniform fabric (albedo + weave bump)
  const fabricSize = 512;
  const fabricCanvas = document.createElement('canvas');
  fabricCanvas.width = fabricSize;
  fabricCanvas.height = fabricSize;
  const fCtx = fabricCanvas.getContext('2d')!;
  fCtx.fillStyle = '#253142';
  fCtx.fillRect(0, 0, fabricSize, fabricSize);

  const fabricBumpCanvas = document.createElement('canvas');
  fabricBumpCanvas.width = fabricSize;
  fabricBumpCanvas.height = fabricSize;
  const fbCtx = fabricBumpCanvas.getContext('2d')!;
  fbCtx.fillStyle = 'rgb(128, 128, 128)';
  fbCtx.fillRect(0, 0, fabricSize, fabricSize);

  for (let y = 0; y < fabricSize; y += 3) {
    const even = y % 6 === 0;
    fCtx.fillStyle = even ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.075)';
    fCtx.fillRect(0, y, fabricSize, 1);
    fbCtx.fillStyle = even ? 'rgb(144,144,144)' : 'rgb(112,112,112)';
    fbCtx.fillRect(0, y, fabricSize, 1);
  }
  for (let x = 0; x < fabricSize; x += 3) {
    const even = x % 6 === 0;
    fCtx.fillStyle = even ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.06)';
    fCtx.fillRect(x, 0, 1, fabricSize);
    fbCtx.fillStyle = even ? 'rgba(148,148,148,0.5)' : 'rgba(108,108,108,0.5)';
    fbCtx.fillRect(x, 0, 1, fabricSize);
  }

  // Subtle stitched cuff seam lines near bottom of UV V (cuff region)
  fCtx.strokeStyle = 'rgba(18, 24, 34, 0.55)';
  fCtx.lineWidth = 2;
  fCtx.setLineDash([5, 4]);
  fCtx.beginPath();
  fCtx.moveTo(0, 44);
  fCtx.lineTo(fabricSize, 44);
  fCtx.moveTo(0, 146);
  fCtx.lineTo(fabricSize, 146);
  fCtx.stroke();

  const map = new THREE.CanvasTexture(albedoCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = anisotropy;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.anisotropy = anisotropy;
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.colorSpace = THREE.NoColorSpace;
  bumpMap.anisotropy = anisotropy;
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;

  const nailMap = new THREE.CanvasTexture(nailCanvas);
  nailMap.colorSpace = THREE.SRGBColorSpace;
  nailMap.anisotropy = anisotropy;

  const fabricMap = new THREE.CanvasTexture(fabricCanvas);
  fabricMap.colorSpace = THREE.SRGBColorSpace;
  fabricMap.anisotropy = anisotropy;
  fabricMap.wrapS = THREE.RepeatWrapping;
  fabricMap.wrapT = THREE.ClampToEdgeWrapping;

  const fabricBumpMap = new THREE.CanvasTexture(fabricBumpCanvas);
  fabricBumpMap.colorSpace = THREE.NoColorSpace;
  fabricBumpMap.anisotropy = anisotropy;
  fabricBumpMap.wrapS = THREE.RepeatWrapping;
  fabricBumpMap.wrapT = THREE.ClampToEdgeWrapping;

  const skinMaterial = new THREE.MeshPhysicalMaterial({
    map,
    roughnessMap,
    bumpMap,
    bumpScale: 0.0022,
    roughness: 0.92,
    metalness: 0.0,
    clearcoat: 0.07,
    clearcoatRoughness: 0.58,
    sheen: 0.22,
    sheenRoughness: 0.82,
    sheenColor: new THREE.Color('#f0b696'),
    envMapIntensity: 0.42,
    vertexColors: true,
  });

  const sleeveMaterial = new THREE.MeshPhysicalMaterial({
    map: fabricMap,
    bumpMap: fabricBumpMap,
    bumpScale: 0.0024,
    roughness: 0.9,
    metalness: 0.0,
    sheen: 0.28,
    sheenRoughness: 0.85,
    sheenColor: new THREE.Color('#6a7c94'),
    envMapIntensity: 0.28,
    vertexColors: true,
  });

  const nailMaterial = new THREE.MeshPhysicalMaterial({
    map: nailMap,
    roughness: 0.24,
    metalness: 0.0,
    clearcoat: 0.62,
    clearcoatRoughness: 0.16,
    envMapIntensity: 0.55,
  });

  const buttonMaterial = new THREE.MeshStandardMaterial({
    color: '#1b222e',
    roughness: 0.42,
    metalness: 0.08,
  });

  return {
    skinMaterial,
    sleeveMaterial,
    nailMaterial,
    buttonMaterial,
    dispose: () => {
      map.dispose();
      roughnessMap.dispose();
      bumpMap.dispose();
      nailMap.dispose();
      fabricMap.dispose();
      fabricBumpMap.dispose();
      skinMaterial.dispose();
      sleeveMaterial.dispose();
      nailMaterial.dispose();
      buttonMaterial.dispose();
    },
  };
}
