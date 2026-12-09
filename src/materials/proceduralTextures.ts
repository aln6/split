import * as THREE from 'three';

export interface ProceduralTextureSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  dispose: () => void;
}

export interface FloorTextureSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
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

function createCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to acquire 2D context for procedural texture');
  }
  return [canvas, ctx];
}

function configureTexture(
  canvas: HTMLCanvasElement,
  colorSpace: THREE.ColorSpace,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = colorSpace;
  texture.anisotropy = anisotropy;
  if (repeatX !== 1 || repeatY !== 1) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(repeatX, repeatY);
  } else {
    texture.wrapS = THREE.ClampToEdgeWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
  }
  texture.needsUpdate = true;
  return texture;
}

/**
 * Generates an independent albedo, roughness, and bump map set for the hero wooden school desk.
 * Aged Kerala school teak/jackfruit wood with plank seams, grain, compass arcs, and palm wear.
 */
export function createDeskWoodTextures(
  anisotropy = 4,
  seed = 42197,
  baseHex = '#8c5a3c',
): ProceduralTextureSet {
  const size = 1024;
  const rand = createRng(seed);

  const [albedoCanvas, aCtx] = createCanvas(size, size);
  const [roughCanvas, rCtx] = createCanvas(size, size);
  const [bumpCanvas, bCtx] = createCanvas(size, size);

  // Base fills
  aCtx.fillStyle = baseHex;
  aCtx.fillRect(0, 0, size, size);

  rCtx.fillStyle = 'rgb(142, 142, 142)'; // ~0.56 worn satin wood varnish
  rCtx.fillRect(0, 0, size, size);

  bCtx.fillStyle = 'rgb(128, 128, 128)';
  bCtx.fillRect(0, 0, size, size);

  // 3 horizontal planks across the desk depth
  const plankCount = 3;
  const plankHeight = size / plankCount;
  const plankBaseColors =
    seed === 42197
      ? ['#8e5d40', '#7e4f34', '#946244']
      : ['#7d5036', '#72472f', '#84563b'];

  for (let p = 0; p < plankCount; p++) {
    const y0 = p * plankHeight;
    aCtx.fillStyle = plankBaseColors[p];
    aCtx.fillRect(0, y0, size, plankHeight);

    // Subtle tonal wash per plank
    const grad = aCtx.createLinearGradient(0, y0, size, y0 + plankHeight);
    grad.addColorStop(0, 'rgba(255, 224, 185, 0.06)');
    grad.addColorStop(0.5, 'rgba(60, 28, 10, 0.05)');
    grad.addColorStop(1, 'rgba(240, 195, 145, 0.04)');
    aCtx.fillStyle = grad;
    aCtx.fillRect(0, y0, size, plankHeight);

    // Wood grain fibers (horizontal with gentle organic wave)
    const fiberCount = 240;
    for (let i = 0; i < fiberCount; i++) {
      const baseY = y0 + (i / fiberCount) * plankHeight + (rand() - 0.5) * 4;
      const freq = 0.005 + rand() * 0.012;
      const amp = 1.5 + rand() * 5.5;
      const phase = rand() * Math.PI * 2;
      const isDark = rand() > 0.35;
      const alpha = 0.04 + rand() * 0.11;

      aCtx.strokeStyle = isDark
        ? `rgba(68, 35, 14, ${alpha})`
        : `rgba(228, 178, 122, ${alpha * 0.7})`;
      aCtx.lineWidth = 0.7 + rand() * 1.8;

      rCtx.strokeStyle = isDark ? 'rgba(145, 145, 145, 0.16)' : 'rgba(90, 90, 90, 0.12)';
      rCtx.lineWidth = aCtx.lineWidth;

      bCtx.strokeStyle = isDark ? 'rgba(98, 98, 98, 0.18)' : 'rgba(150, 150, 150, 0.12)';
      bCtx.lineWidth = aCtx.lineWidth;

      aCtx.beginPath();
      rCtx.beginPath();
      bCtx.beginPath();

      for (let x = 0; x <= size; x += 24) {
        const y = baseY + Math.sin(x * freq + phase) * amp;
        if (x === 0) {
          aCtx.moveTo(x, y);
          rCtx.moveTo(x, y);
          bCtx.moveTo(x, y);
        } else {
          aCtx.lineTo(x, y);
          rCtx.lineTo(x, y);
          bCtx.lineTo(x, y);
        }
      }
      aCtx.stroke();
      rCtx.stroke();
      bCtx.stroke();
    }

    // Occasional subtle wood knot
    if (rand() > 0.25) {
      const kx = 120 + rand() * (size - 240);
      const ky = y0 + 50 + rand() * (plankHeight - 100);
      const krx = 18 + rand() * 22;
      const kry = 7 + rand() * 9;
      for (let ring = 4; ring >= 1; ring--) {
        aCtx.strokeStyle = `rgba(62, 30, 12, ${0.08 + (4 - ring) * 0.04})`;
        aCtx.lineWidth = 1.4;
        aCtx.beginPath();
        aCtx.ellipse(kx, ky, (krx * ring) / 4, (kry * ring) / 4, (rand() - 0.5) * 0.15, 0, Math.PI * 2);
        aCtx.stroke();
      }
    }
  }

  // Plank seam grooves
  for (let p = 1; p < plankCount; p++) {
    const sy = p * plankHeight;
    aCtx.fillStyle = 'rgba(42, 20, 8, 0.55)';
    aCtx.fillRect(0, sy - 1.5, size, 3);
    rCtx.fillStyle = 'rgb(215, 215, 215)';
    rCtx.fillRect(0, sy - 2, size, 4);
    bCtx.fillStyle = 'rgb(45, 45, 45)';
    bCtx.fillRect(0, sy - 2, size, 4);
  }

  // Subtle central arena dividing line (worn pencil/groove cue, very understated)
  aCtx.strokeStyle = 'rgba(54, 28, 12, 0.16)';
  aCtx.lineWidth = 1.5;
  aCtx.setLineDash([10, 8]);
  aCtx.beginPath();
  aCtx.moveTo(90, size * 0.5);
  aCtx.lineTo(size - 90, size * 0.5);
  aCtx.stroke();
  aCtx.setLineDash([]);

  // Palm/forearm wear zones (slightly warmer & smoother varnish where players rest hands)
  const wearZones = [
    [size * 0.34, size * 0.78],
    [size * 0.66, size * 0.78],
    [size * 0.34, size * 0.22],
    [size * 0.66, size * 0.22],
  ];
  for (const [wx, wy] of wearZones) {
    const wGrad = aCtx.createRadialGradient(wx, wy, 10, wx, wy, 120);
    wGrad.addColorStop(0, 'rgba(232, 185, 130, 0.10)');
    wGrad.addColorStop(1, 'rgba(232, 185, 130, 0)');
    aCtx.fillStyle = wGrad;
    aCtx.fillRect(wx - 130, wy - 130, 260, 260);

    const rGrad = rCtx.createRadialGradient(wx, wy, 10, wx, wy, 130);
    rGrad.addColorStop(0, 'rgba(65, 65, 65, 0.42)'); // smoother polish
    rGrad.addColorStop(1, 'rgba(65, 65, 65, 0)');
    rCtx.fillStyle = rGrad;
    rCtx.fillRect(wx - 135, wy - 135, 270, 270);
  }

  // Nostalgic school-desk imperfections: faint compass arcs, light scratches, corner tic-tac-toe
  // 1. Compass arc near right-rear corner
  aCtx.strokeStyle = 'rgba(56, 30, 14, 0.22)';
  aCtx.lineWidth = 1.2;
  aCtx.beginPath();
  aCtx.arc(size * 0.82, size * 0.26, 68, 0.2, 2.5);
  aCtx.stroke();
  bCtx.strokeStyle = 'rgba(72, 72, 72, 0.45)';
  bCtx.lineWidth = 1.2;
  bCtx.beginPath();
  bCtx.arc(size * 0.82, size * 0.26, 68, 0.2, 2.5);
  bCtx.stroke();

  // 2. Faint tic-tac-toe scratch near left-front corner
  const tx = size * 0.14;
  const ty = size * 0.78;
  aCtx.strokeStyle = 'rgba(52, 32, 18, 0.22)';
  aCtx.lineWidth = 1.3;
  aCtx.beginPath();
  aCtx.moveTo(tx - 18, ty - 6);
  aCtx.lineTo(tx + 18, ty - 6);
  aCtx.moveTo(tx - 18, ty + 6);
  aCtx.lineTo(tx + 18, ty + 6);
  aCtx.moveTo(tx - 6, ty - 18);
  aCtx.lineTo(tx - 6, ty + 18);
  aCtx.moveTo(tx + 6, ty - 18);
  aCtx.lineTo(tx + 6, ty + 18);
  aCtx.stroke();

  // 3. Random fine surface scratches (micro-imperfections)
  for (let s = 0; s < 55; s++) {
    const sx = 40 + rand() * (size - 80);
    const sy = 40 + rand() * (size - 80);
    const len = 14 + rand() * 55;
    const angle = (rand() - 0.5) * Math.PI;
    const ex = sx + Math.cos(angle) * len;
    const ey = sy + Math.sin(angle) * len;

    aCtx.strokeStyle = rand() > 0.4 ? 'rgba(226, 186, 140, 0.16)' : 'rgba(50, 26, 10, 0.15)';
    aCtx.lineWidth = 0.8 + rand() * 0.7;
    aCtx.beginPath();
    aCtx.moveTo(sx, sy);
    aCtx.lineTo(ex, ey);
    aCtx.stroke();

    rCtx.strokeStyle = 'rgba(188, 188, 188, 0.35)';
    rCtx.lineWidth = 1.1;
    rCtx.beginPath();
    rCtx.moveTo(sx, sy);
    rCtx.lineTo(ex, ey);
    rCtx.stroke();

    bCtx.strokeStyle = 'rgba(75, 75, 75, 0.38)';
    bCtx.lineWidth = 1.1;
    bCtx.beginPath();
    bCtx.moveTo(sx, sy);
    bCtx.lineTo(ex, ey);
    bCtx.stroke();
  }

  // Subtle edge darkening / bevel vignette
  const edgeGrad = aCtx.createRadialGradient(
    size * 0.5,
    size * 0.5,
    size * 0.32,
    size * 0.5,
    size * 0.5,
    size * 0.72,
  );
  edgeGrad.addColorStop(0, 'rgba(0,0,0,0)');
  edgeGrad.addColorStop(1, 'rgba(32, 16, 6, 0.22)');
  aCtx.fillStyle = edgeGrad;
  aCtx.fillRect(0, 0, size, size);

  const map = configureTexture(albedoCanvas, THREE.SRGBColorSpace, anisotropy);
  const roughnessMap = configureTexture(roughCanvas, THREE.NoColorSpace, anisotropy);
  const bumpMap = configureTexture(bumpCanvas, THREE.NoColorSpace, anisotropy);

  return {
    map,
    roughnessMap,
    bumpMap,
    dispose: () => {
      map.dispose();
      roughnessMap.dispose();
      bumpMap.dispose();
    },
  };
}

/**
 * Generates a speckled classroom terrazzo floor texture set.
 */
export function createTerrazzoFloorTextures(anisotropy = 4): FloorTextureSet {
  const size = 512;
  const rand = createRng(90311);

  const [albedoCanvas, aCtx] = createCanvas(size, size);
  const [roughCanvas, rCtx] = createCanvas(size, size);

  aCtx.fillStyle = '#cfcac0';
  aCtx.fillRect(0, 0, size, size);

  rCtx.fillStyle = 'rgb(165, 165, 165)'; // ~0.65 matte-satin stone
  rCtx.fillRect(0, 0, size, size);

  const chipPalette = ['#9e998e', '#7c7870', '#b7a994', '#5c5a55', '#dedad2', '#9d6b4b'];

  for (let i = 0; i < 1600; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 1 + rand() * 3.5;
    aCtx.fillStyle = chipPalette[Math.floor(rand() * chipPalette.length)];
    aCtx.globalAlpha = 0.55 + rand() * 0.35;
    aCtx.beginPath();
    aCtx.ellipse(x, y, r, r * (0.6 + rand() * 0.6), rand() * Math.PI, 0, Math.PI * 2);
    aCtx.fill();

    rCtx.fillStyle = rand() > 0.5 ? 'rgb(120, 120, 120)' : 'rgb(180, 180, 180)';
    rCtx.globalAlpha = 0.45;
    rCtx.beginPath();
    rCtx.arc(x, y, r, 0, Math.PI * 2);
    rCtx.fill();
  }

  aCtx.globalAlpha = 1;
  rCtx.globalAlpha = 1;

  // Subtle tile grid lines (2x2 tiles per repeat)
  aCtx.strokeStyle = 'rgba(92, 88, 82, 0.22)';
  aCtx.lineWidth = 2;
  rCtx.strokeStyle = 'rgb(220, 220, 220)';
  rCtx.lineWidth = 2;
  for (const pos of [0, size / 2]) {
    aCtx.beginPath();
    aCtx.moveTo(pos, 0);
    aCtx.lineTo(pos, size);
    aCtx.moveTo(0, pos);
    aCtx.lineTo(size, pos);
    aCtx.stroke();

    rCtx.beginPath();
    rCtx.moveTo(pos, 0);
    rCtx.lineTo(pos, size);
    rCtx.moveTo(0, pos);
    rCtx.lineTo(size, pos);
    rCtx.stroke();
  }

  const map = configureTexture(albedoCanvas, THREE.SRGBColorSpace, anisotropy, 10, 10);
  const roughnessMap = configureTexture(roughCanvas, THREE.NoColorSpace, anisotropy, 10, 10);

  return {
    map,
    roughnessMap,
    dispose: () => {
      map.dispose();
      roughnessMap.dispose();
    },
  };
}

/**
 * Generates a graduated wooden school ruler texture with millimeter/centimeter ticks.
 */
export function createRulerTexture(anisotropy = 4): THREE.CanvasTexture {
  const w = 128;
  const h = 512;
  const [canvas, ctx] = createCanvas(w, h);

  ctx.fillStyle = '#d6b078';
  ctx.fillRect(0, 0, w, h);

  // Subtle wood streaks along length
  for (let x = 6; x < w; x += 9) {
    ctx.strokeStyle = 'rgba(130, 82, 36, 0.12)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 2, h);
    ctx.stroke();
  }

  // Ruler graduation ticks along right edge
  ctx.strokeStyle = 'rgba(42, 26, 14, 0.78)';
  ctx.fillStyle = 'rgba(42, 26, 14, 0.8)';
  ctx.font = 'bold 12px sans-serif';
  const totalTicks = 150;
  for (let i = 0; i <= totalTicks; i++) {
    const y = 18 + (i / totalTicks) * (h - 36);
    const isCm = i % 10 === 0;
    const isHalfCm = i % 5 === 0;
    const len = isCm ? 26 : isHalfCm ? 17 : 10;
    ctx.lineWidth = isCm ? 1.8 : 1;
    ctx.beginPath();
    ctx.moveTo(w, y);
    ctx.lineTo(w - len, y);
    ctx.stroke();

    if (isCm) {
      ctx.fillText(String(i / 10), w - 44, y + 4);
    }
  }

  return configureTexture(canvas, THREE.SRGBColorSpace, anisotropy);
}

/**
 * Generates slightly worn grey cement flooring typical of 2000s-2010s Kerala classrooms.
 */
export function createCementFloorTextures(anisotropy = 4): FloorTextureSet {
  const size = 512;
  const rand = createRng(55109);

  const [albedoCanvas, aCtx] = createCanvas(size, size);
  const [roughCanvas, rCtx] = createCanvas(size, size);

  aCtx.fillStyle = '#9b9a94';
  aCtx.fillRect(0, 0, size, size);

  rCtx.fillStyle = 'rgb(208, 208, 208)'; // ~0.82 matte-satin cement
  rCtx.fillRect(0, 0, size, size);

  // Subtle trowel / cement mottling
  for (let i = 0; i < 320; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 14 + rand() * 44;
    const lighter = rand() > 0.48;
    const grad = aCtx.createRadialGradient(x, y, 2, x, y, r);
    grad.addColorStop(0, lighter ? 'rgba(195, 194, 186, 0.08)' : 'rgba(98, 97, 92, 0.08)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    aCtx.fillStyle = grad;
    aCtx.fillRect(x - r, y - r, r * 2, r * 2);

    rCtx.fillStyle = lighter ? 'rgba(182, 182, 182, 0.16)' : 'rgba(226, 226, 226, 0.16)';
    rCtx.beginPath();
    rCtx.arc(x, y, r * 0.65, 0, Math.PI * 2);
    rCtx.fill();
  }

  // Fine mineral grain
  for (let i = 0; i < 2000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    aCtx.fillStyle = rand() > 0.5 ? 'rgba(78, 77, 73, 0.14)' : 'rgba(210, 208, 202, 0.12)';
    aCtx.fillRect(x, y, 1.5, 1.5);
  }

  // Subtle cement slab expansion joints
  aCtx.strokeStyle = 'rgba(66, 65, 60, 0.24)';
  aCtx.lineWidth = 2;
  rCtx.strokeStyle = 'rgb(235, 235, 235)';
  rCtx.lineWidth = 2;
  for (const pos of [0, size / 2]) {
    aCtx.beginPath();
    aCtx.moveTo(pos, 0);
    aCtx.lineTo(pos, size);
    aCtx.moveTo(0, pos);
    aCtx.lineTo(size, pos);
    aCtx.stroke();

    rCtx.beginPath();
    rCtx.moveTo(pos, 0);
    rCtx.lineTo(pos, size);
    rCtx.moveTo(0, pos);
    rCtx.lineTo(size, pos);
    rCtx.stroke();
  }

  const map = configureTexture(albedoCanvas, THREE.SRGBColorSpace, anisotropy, 8, 8);
  const roughnessMap = configureTexture(roughCanvas, THREE.NoColorSpace, anisotropy, 8, 8);

  return {
    map,
    roughnessMap,
    dispose: () => {
      map.dispose();
      roughnessMap.dispose();
    },
  };
}

/**
 * Generates a dark-green Kerala school blackboard texture with chalk dust, erased streaks,
 * and natural Malayalam chalk handwriting + geometry notes.
 */
export function createBlackboardTexture(anisotropy = 4): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const rand = createRng(88421);
  const [canvas, ctx] = createCanvas(w, h);

  ctx.fillStyle = '#23392e';
  ctx.fillRect(0, 0, w, h);

  // Subtle chalk dust & erased duster streaks
  for (let i = 0; i < 45; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const rw = 60 + rand() * 160;
    const rh = 18 + rand() * 44;
    const grad = ctx.createRadialGradient(x, y, 4, x, y, rw * 0.6);
    grad.addColorStop(0, 'rgba(232, 236, 228, 0.055)');
    grad.addColorStop(1, 'rgba(232, 236, 228, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(x - rw * 0.5, y - rh * 0.5, rw, rh);
  }

  // Chalk dust accumulation along bottom edge
  const bottomDust = ctx.createLinearGradient(0, h - 75, 0, h);
  bottomDust.addColorStop(0, 'rgba(235, 236, 228, 0)');
  bottomDust.addColorStop(1, 'rgba(235, 236, 228, 0.14)');
  ctx.fillStyle = bottomDust;
  ctx.fillRect(0, h - 75, w, 75);

  const drawChalkText = (
    text: string,
    x: number,
    y: number,
    font: string,
    tilt = 0,
    alpha = 0.84,
  ) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(tilt);
    ctx.font = font;
    ctx.fillStyle = `rgba(242, 239, 228, ${alpha})`;
    ctx.shadowColor = 'rgba(242, 239, 228, 0.22)';
    ctx.shadowBlur = 2;
    ctx.fillText(text, 0, 0);
    ctx.restore();
  };

  // Authentic Malayalam chalk handwriting (left & center)
  drawChalkText(
    'മലയാളം',
    76,
    92,
    '600 42px "Noto Sans Malayalam", sans-serif',
    -0.012,
    0.88,
  );
  drawChalkText(
    'പാഠം 4',
    82,
    158,
    '500 32px "Noto Sans Malayalam", sans-serif',
    0.008,
    0.82,
  );
  drawChalkText(
    'വിദ്യയാണ് ഏറ്റവും വലിയ സമ്പത്ത്.',
    78,
    248,
    '500 30px "Noto Sans Malayalam", sans-serif',
    -0.006,
    0.84,
  );
  drawChalkText(
    'തീയതി :',
    720,
    84,
    '500 24px "Noto Sans Malayalam", sans-serif',
    0.005,
    0.76,
  );

  // Subtle chalk underline under heading
  ctx.strokeStyle = 'rgba(242, 239, 228, 0.55)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(74, 106);
  ctx.quadraticCurveTo(165, 110, 260, 104);
  ctx.stroke();

  // Subtle geometric triangle & equation on right side
  ctx.strokeStyle = 'rgba(242, 239, 228, 0.58)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(740, 380);
  ctx.lineTo(890, 380);
  ctx.lineTo(740, 270);
  ctx.closePath();
  ctx.stroke();

  drawChalkText('a² + b² = c²', 735, 425, '500 24px "Caveat", cursive', -0.015, 0.72);

  return configureTexture(canvas, THREE.SRGBColorSpace, anisotropy);
}

/**
 * Generates a classroom timetable / educational wall chart texture.
 */
export function createWallChartTexture(anisotropy = 4): THREE.CanvasTexture {
  const w = 256;
  const h = 320;
  const [canvas, ctx] = createCanvas(w, h);

  ctx.fillStyle = '#ebe2cc';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = '#5c4d3c';
  ctx.lineWidth = 3;
  ctx.strokeRect(10, 10, w - 20, h - 20);

  ctx.fillStyle = '#2c3d34';
  ctx.font = 'bold 20px "Barlow Condensed", sans-serif';
  ctx.fillText('CLASS TIME TABLE', 46, 44);

  ctx.strokeStyle = 'rgba(60, 52, 42, 0.45)';
  ctx.lineWidth = 1.5;
  for (let r = 0; r < 6; r++) {
    const y = 66 + r * 40;
    ctx.beginPath();
    ctx.moveTo(22, y);
    ctx.lineTo(w - 22, y);
    ctx.stroke();
  }
  for (let c = 1; c < 4; c++) {
    const x = 22 + c * 53;
    ctx.beginPath();
    ctx.moveTo(x, 66);
    ctx.lineTo(x, 266);
    ctx.stroke();
  }

  return configureTexture(canvas, THREE.SRGBColorSpace, anisotropy);
}
