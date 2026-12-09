import * as THREE from 'three';

export interface HandGeometryBasis {
  wristBoneIndex: number;
  palmNormal: THREE.Vector3;
  side: 'left' | 'right';
}

interface SkinInfluence {
  index: number;
  weight: number;
}

function blendSkinWeights(
  idxAttr: THREE.BufferAttribute,
  wgtAttr: THREE.BufferAttribute,
  verts: number[],
  weights: number[],
): { indices: [number, number, number, number]; weights: [number, number, number, number] } {
  const map = new Map<number, number>();
  for (let i = 0; i < verts.length; i++) {
    const v = verts[i];
    const wFactor = weights[i];
    if (wFactor <= 0) continue;
    for (let k = 0; k < 4; k++) {
      const bi = idxAttr.getComponent(v, k);
      const bw = wgtAttr.getComponent(v, k) * wFactor;
      if (bw > 1e-6) {
        map.set(bi, (map.get(bi) ?? 0) + bw);
      }
    }
  }

  const sorted: SkinInfluence[] = Array.from(map.entries())
    .map(([index, weight]) => ({ index, weight }))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 4);

  let sum = 0;
  for (const s of sorted) sum += s.weight;
  if (sum <= 1e-6) {
    return { indices: [0, 0, 0, 0], weights: [1, 0, 0, 0] };
  }

  const outIdx: [number, number, number, number] = [0, 0, 0, 0];
  const outWgt: [number, number, number, number] = [0, 0, 0, 0];
  for (let k = 0; k < sorted.length; k++) {
    outIdx[k] = sorted[k].index;
    outWgt[k] = sorted[k].weight / sum;
  }
  return { indices: outIdx, weights: outWgt };
}

/**
 * Performs 1 pass of crack-free Loop subdivision on a skinned BufferGeometry.
 * Uses welded 3D position keys for topological adjacency so UV seams stay watertight
 * while UVs interpolate cleanly per-triangle.
 */
function loopSubdivideSkinnedGeometry(
  sourceGeo: THREE.BufferGeometry,
  strippedIndices: number[],
): THREE.BufferGeometry {
  const posAttr = sourceGeo.getAttribute('position') as THREE.BufferAttribute;
  const uvAttr = sourceGeo.getAttribute('uv') as THREE.BufferAttribute;
  const skinIdxAttr = sourceGeo.getAttribute('skinIndex') as THREE.BufferAttribute;
  const skinWgtAttr = sourceGeo.getAttribute('skinWeight') as THREE.BufferAttribute;

  const vertCount = posAttr.count;
  const posKey = (vi: number) =>
    `${posAttr.getX(vi).toFixed(4)}_${posAttr.getY(vi).toFixed(4)}_${posAttr.getZ(vi).toFixed(4)}`;

  // Map welded 3D key -> canonical representative vertex index + neighbor keys
  const keyToRep = new Map<string, number>();
  const vertToKey: string[] = new Array(vertCount);
  const keyNeighbors = new Map<string, Set<string>>();

  for (let i = 0; i < vertCount; i++) {
    const k = posKey(i);
    vertToKey[i] = k;
    if (!keyToRep.has(k)) {
      keyToRep.set(k, i);
      keyNeighbors.set(k, new Set<string>());
    }
  }

  // Track triangles sharing each welded 3D edge so we find opposite vertices across UV seams too
  interface WeldedEdgeTri {
    oppKey: string;
  }
  const weldedEdgeTris = new Map<string, WeldedEdgeTri[]>();
  const makeWeldedEdgeKey = (ka: string, kb: string) => (ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`);

  for (let t = 0; t < strippedIndices.length; t += 3) {
    const a = strippedIndices[t];
    const b = strippedIndices[t + 1];
    const c = strippedIndices[t + 2];
    const ka = vertToKey[a];
    const kb = vertToKey[b];
    const kc = vertToKey[c];

    keyNeighbors.get(ka)!.add(kb);
    keyNeighbors.get(ka)!.add(kc);
    keyNeighbors.get(kb)!.add(ka);
    keyNeighbors.get(kb)!.add(kc);
    keyNeighbors.get(kc)!.add(ka);
    keyNeighbors.get(kc)!.add(kb);

    const edges: [string, string, string][] = [
      [ka, kb, kc],
      [kb, kc, ka],
      [kc, ka, kb],
    ];
    for (const [e0, e1, opp] of edges) {
      const ek = makeWeldedEdgeKey(e0, e1);
      if (!weldedEdgeTris.has(ek)) weldedEdgeTris.set(ek, []);
      weldedEdgeTris.get(ek)!.push({ oppKey: opp });
    }
  }

  // Identify boundary keys (edges with count === 1) so wrist loop stays exact
  const boundaryKeys = new Set<string>();
  for (const [ek, tris] of weldedEdgeTris.entries()) {
    if (tris.length === 1) {
      const [k0, k1] = ek.split('|');
      boundaryKeys.add(k0);
      boundaryKeys.add(k1);
    }
  }

  const getPos = (vi: number) =>
    new THREE.Vector3(posAttr.getX(vi), posAttr.getY(vi), posAttr.getZ(vi));

  // 1. Compute smoothed positions for all original vertices (even vertices)
  const newPositions: number[] = [];
  const newUvs: number[] = [];
  const newSkinIndices: number[] = [];
  const newSkinWeights: number[] = [];

  for (let i = 0; i < vertCount; i++) {
    const k = vertToKey[i];
    const p = getPos(i);

    if (boundaryKeys.has(k)) {
      // Keep wrist boundary exact for seamless sleeve extrusion
      newPositions.push(p.x, p.y, p.z);
    } else {
      const neighbors = Array.from(keyNeighbors.get(k)!);
      const n = neighbors.length;
      if (n >= 3) {
        const beta = n === 3 ? 3 / 16 : 3 / (8 * n);
        const sum = new THREE.Vector3();
        for (const nk of neighbors) {
          sum.add(getPos(keyToRep.get(nk)!));
        }
        p.multiplyScalar(1 - n * beta).addScaledVector(sum, beta);
      }
      newPositions.push(p.x, p.y, p.z);
    }

    newUvs.push(uvAttr.getX(i), uvAttr.getY(i));
    for (let c = 0; c < 4; c++) {
      newSkinIndices.push(skinIdxAttr.getComponent(i, c));
      newSkinWeights.push(skinWgtAttr.getComponent(i, c));
    }
  }

  // 2. Create odd edge-midpoint vertices per directed/UV-matched vertex pair
  const oddVertCache = new Map<string, number>();

  const getOrCreateOddVertex = (va: number, vb: number): number => {
    const edgeCacheKey = va < vb ? `${va}_${vb}` : `${vb}_${va}`;
    const cached = oddVertCache.get(edgeCacheKey);
    if (cached !== undefined) return cached;

    const ka = vertToKey[va];
    const kb = vertToKey[vb];
    const ek = makeWeldedEdgeKey(ka, kb);
    const tris = weldedEdgeTris.get(ek) ?? [];

    const pa = getPos(va);
    const pb = getPos(vb);
    const pos = new THREE.Vector3();

    let blendVerts: number[];
    let blendWts: number[];

    if (tris.length === 2) {
      const opp0 = keyToRep.get(tris[0].oppKey)!;
      const opp1 = keyToRep.get(tris[1].oppKey)!;
      const pc = getPos(opp0);
      const pd = getPos(opp1);
      pos
        .copy(pa)
        .add(pb)
        .multiplyScalar(3 / 8)
        .addScaledVector(pc, 1 / 8)
        .addScaledVector(pd, 1 / 8);
      blendVerts = [va, vb, opp0, opp1];
      blendWts = [3 / 8, 3 / 8, 1 / 8, 1 / 8];
    } else {
      pos.copy(pa).add(pb).multiplyScalar(0.5);
      blendVerts = [va, vb];
      blendWts = [0.5, 0.5];
    }

    const idx = newPositions.length / 3;
    newPositions.push(pos.x, pos.y, pos.z);
    newUvs.push(
      (uvAttr.getX(va) + uvAttr.getX(vb)) * 0.5,
      (uvAttr.getY(va) + uvAttr.getY(vb)) * 0.5,
    );

    const blendedSkin = blendSkinWeights(skinIdxAttr, skinWgtAttr, blendVerts, blendWts);
    newSkinIndices.push(...blendedSkin.indices);
    newSkinWeights.push(...blendedSkin.weights);

    oddVertCache.set(edgeCacheKey, idx);
    return idx;
  };

  const outIndices: number[] = [];
  for (let t = 0; t < strippedIndices.length; t += 3) {
    const v0 = strippedIndices[t];
    const v1 = strippedIndices[t + 1];
    const v2 = strippedIndices[t + 2];

    const e01 = getOrCreateOddVertex(v0, v1);
    const e12 = getOrCreateOddVertex(v1, v2);
    const e20 = getOrCreateOddVertex(v2, v0);

    outIndices.push(v0, e01, e20);
    outIndices.push(e01, v1, e12);
    outIndices.push(e20, e12, v2);
    outIndices.push(e01, e12, e20);
  }

  const subGeo = new THREE.BufferGeometry();
  subGeo.setAttribute('position', new THREE.Float32BufferAttribute(newPositions, 3));
  subGeo.setAttribute('uv', new THREE.Float32BufferAttribute(newUvs, 2));
  subGeo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(newSkinIndices, 4));
  subGeo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(newSkinWeights, 4));
  subGeo.setIndex(outIndices);
  subGeo.computeVertexNormals();
  return subGeo;
}

/**
 * Finds the open wrist boundary loop of a WebXR generic-hand BufferGeometry,
 * applies 1 pass of Loop subdivision for smooth organic silhouettes, sculpts
 * subtle anatomical shading (knuckles, dorsal tendons, palm creases), and
 * extrudes a continuous wrist, folded uniform cuff, and draped sleeve.
 */
export function buildContinuousHandGeometry(
  sourceGeo: THREE.BufferGeometry,
  basis: HandGeometryBasis,
): THREE.BufferGeometry {
  const { wristBoneIndex, palmNormal, side } = basis;
  const rawPosAttr = sourceGeo.getAttribute('position') as THREE.BufferAttribute;
  const rawNormAttr = sourceGeo.getAttribute('normal') as THREE.BufferAttribute;
  const rawIndexAttr = sourceGeo.getIndex();

  if (!rawIndexAttr) {
    return sourceGeo.clone();
  }

  // Strip all wrist-cap triangles (upward-facing +Y cap at y > 0.065) cleanly
  const rawIndices = Array.from(rawIndexAttr.array);
  const strippedIndices: number[] = [];
  for (let t = 0; t < rawIndices.length; t += 3) {
    const a = rawIndices[t];
    const b = rawIndices[t + 1];
    const c = rawIndices[t + 2];
    const avgY = (rawPosAttr.getY(a) + rawPosAttr.getY(b) + rawPosAttr.getY(c)) / 3;
    const avgNy = (rawNormAttr.getY(a) + rawNormAttr.getY(b) + rawNormAttr.getY(c)) / 3;
    if (avgY > 0.065 && avgNy > 0.45) {
      continue;
    }
    strippedIndices.push(a, b, c);
  }

  // Subdivide the base hand mesh (2,314 -> ~9,256 triangles) for smooth organic curves
  const geo = loopSubdivideSkinnedGeometry(sourceGeo, strippedIndices);

  const posAttr = geo.getAttribute('position') as THREE.BufferAttribute;
  const normAttr = geo.getAttribute('normal') as THREE.BufferAttribute;
  const uvAttr = geo.getAttribute('uv') as THREE.BufferAttribute;
  const skinIdxAttr = geo.getAttribute('skinIndex') as THREE.BufferAttribute;
  const skinWgtAttr = geo.getAttribute('skinWeight') as THREE.BufferAttribute;
  const indexAttr = geo.getIndex()!;
  const indices = Array.from(indexAttr.array);

  // 1. Identify wrist boundary edges on the subdivided mesh
  const posKey = (vi: number) =>
    `${posAttr.getX(vi).toFixed(4)}_${posAttr.getY(vi).toFixed(4)}_${posAttr.getZ(vi).toFixed(4)}`;

  interface EdgeInfo {
    a: number;
    b: number;
    ka: string;
    kb: string;
    count: number;
  }

  const edgeMap = new Map<string, EdgeInfo>();
  for (let t = 0; t < indices.length; t += 3) {
    const tri = [indices[t], indices[t + 1], indices[t + 2]];
    for (let e = 0; e < 3; e++) {
      const a = tri[e];
      const b = tri[(e + 1) % 3];
      const ka = posKey(a);
      const kb = posKey(b);
      const canonical = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      const existing = edgeMap.get(canonical);
      if (existing) {
        existing.count += 1;
      } else {
        edgeMap.set(canonical, { a, b, ka, kb, count: 1 });
      }
    }
  }

  const boundaryEdges: EdgeInfo[] = [];
  for (const info of edgeMap.values()) {
    if (info.count === 1) {
      const ya = posAttr.getY(info.a);
      const yb = posAttr.getY(info.b);
      if (ya > 0.05 && yb > 0.05) {
        boundaryEdges.push(info);
      }
    }
  }

  if (boundaryEdges.length < 6) {
    return geo;
  }

  const directedNext = new Map<string, { nextKey: string; vertIdx: number }>();
  for (const e of boundaryEdges) {
    directedNext.set(e.kb, { nextKey: e.ka, vertIdx: e.b });
  }

  const loopVerts: number[] = [];
  const startKey = boundaryEdges[0].kb;
  let currKey = startKey;
  const visited = new Set<string>();

  for (let step = 0; step < boundaryEdges.length + 2; step++) {
    const entry = directedNext.get(currKey);
    if (!entry || visited.has(currKey)) break;
    visited.add(currKey);
    loopVerts.push(entry.vertIdx);
    currKey = entry.nextKey;
    if (currKey === startKey) break;
  }

  if (loopVerts.length < 6) {
    return geo;
  }

  const centroid = new THREE.Vector3();
  for (const vi of loopVerts) {
    centroid.x += posAttr.getX(vi);
    centroid.y += posAttr.getY(vi);
    centroid.z += posAttr.getZ(vi);
  }
  centroid.divideScalar(loopVerts.length);

  const positions = Array.from(posAttr.array);
  const normals = Array.from(normAttr.array);
  const uvs = Array.from(uvAttr.array);
  const skinIndices = Array.from(skinIdxAttr.array);
  const skinWeights = Array.from(skinWgtAttr.array);

  const origVertexCount = posAttr.count;
  const ringCount = loopVerts.length;

  // 2. Sculpt subtle anatomical detail & vertex-color shading across the subdivided hand
  const colors = new Array<number>(origVertexCount * 3).fill(1);
  const vNorm = new THREE.Vector3();

  for (let i = 0; i < origVertexCount; i++) {
    const vx = posAttr.getX(i);
    const vy = posAttr.getY(i);
    const vz = posAttr.getZ(i);
    vNorm.set(normAttr.getX(i), normAttr.getY(i), normAttr.getZ(i));

    const palmDot = vNorm.dot(palmNormal); // > 0 = palm side, < 0 = dorsal side
    const isDorsal = palmDot < -0.15;
    const isPalm = palmDot > 0.15;

    // Warm rose/terracotta blood-flow tint at knuckles (MCP y~-0.025, PIP y~-0.068) & fingertips (y<-0.10)
    const mcpBand = Math.exp(-Math.pow((vy + 0.024) / 0.015, 2));
    const pipBand = Math.exp(-Math.pow((vy + 0.068) / 0.012, 2));
    const tipBand = Math.exp(-Math.pow((vy + 0.115) / 0.024, 2));
    const warmth = Math.min(1, mcpBand * 0.65 + pipBand * 0.35 + tipBand * 0.55);

    // Subtle dorsal extensor tendon relief + subtle wrist veins on back of hand
    let tendonShade = 1.0;
    if (isDorsal && vy > -0.028 && vy < 0.055) {
      const tendonWave = Math.sin(vz * 145 + vx * 40);
      const tendonEnv = Math.exp(-Math.pow((vy - 0.012) / 0.035, 2));
      // Micro-ridge displacement on dorsum
      const disp = tendonWave * 0.00045 * tendonEnv * Math.min(1, Math.abs(palmDot));
      positions[i * 3] += vNorm.x * disp;
      positions[i * 3 + 1] += vNorm.y * disp;
      positions[i * 3 + 2] += vNorm.z * disp;
      tendonShade = 1.0 - Math.max(0, -tendonWave) * 0.03 * tendonEnv;
    }

    // Subtle dorsal vein tint near back of hand & wrist
    const veinMask =
      isDorsal && vy > -0.005 && vy < 0.062
        ? Math.max(0, Math.sin(vz * 95 + vy * 38) * Math.cos(vx * 70 - vy * 24)) * 0.45
        : 0;

    // Palmar creases & palm hollow AO
    let palmCreaseShade = 1.0;
    if (isPalm && vy > -0.032 && vy < 0.038) {
      // Distal & proximal transverse palmar creases + thenar curve
      const crease1 = Math.exp(-Math.pow((vy + 0.016 - vz * 0.15) / 0.0024, 2));
      const crease2 = Math.exp(-Math.pow((vy + 0.001 + vz * 0.12) / 0.0024, 2));
      const crease3 = Math.exp(-Math.pow((vz * 0.8 + vy * 0.5 - 0.012) / 0.003, 2));
      const creaseStrength = Math.min(1, (crease1 + crease2 * 0.85 + crease3 * 0.65) * palmDot);
      palmCreaseShade = 1.0 - creaseStrength * 0.13;

      // Slight inward crease indent on palm
      const indent = -creaseStrength * 0.0005;
      positions[i * 3] += vNorm.x * indent;
      positions[i * 3 + 1] += vNorm.y * indent;
      positions[i * 3 + 2] += vNorm.z * indent;
    }

    // Interdigital & base palm AO
    const baseAO = vy < 0.035 && vy > -0.04 ? 0.94 + Math.min(0.06, Math.abs(vx) * 1.1) : 1.0;

    const r = (1.0 + warmth * 0.055 - veinMask * 0.06) * baseAO * tendonShade * palmCreaseShade;
    const g = (1.0 - warmth * 0.055 + veinMask * 0.01) * baseAO * tendonShade * palmCreaseShade;
    const b = (1.0 - warmth * 0.08 + veinMask * 0.045) * baseAO * tendonShade * palmCreaseShade;

    colors[i * 3] = Math.min(1, Math.max(0.5, r));
    colors[i * 3 + 1] = Math.min(1, Math.max(0.5, g));
    colors[i * 3 + 2] = Math.min(1, Math.max(0.5, b));
  }

  // Helper to append an extruded ring with optional forearm curve toward palm/desk
  const sideSign = side === 'right' ? 1 : -1;
  const addRing = (
    yOffset: number,
    scaleX: number,
    scaleZ: number,
    foldAmp = 0,
    foldFreq = 5,
    colorShade = 1,
    uvV = 0.95,
    curvePalm = 0,
    curveSide = 0,
  ): number[] => {
    const ringIndices: number[] = [];
    for (let i = 0; i < ringCount; i++) {
      const src = loopVerts[i];
      const dx = posAttr.getX(src) - centroid.x;
      const dz = posAttr.getZ(src) - centroid.z;
      const angle = Math.atan2(dz, dx);

      // Asymmetric organic fabric pleat (2 harmonics so cuff/sleeve looks tailored, not geared)
      const fold =
        foldAmp !== 0
          ? 1 +
            (Math.sin(angle * foldFreq + yOffset * 16) * 0.65 +
              Math.cos(angle * (foldFreq - 2) - yOffset * 11 + 0.9) * 0.35) *
              foldAmp
          : 1;

      const nx = centroid.x + dx * scaleX * fold + palmNormal.x * curvePalm + sideSign * curveSide;
      const ny = posAttr.getY(src) + yOffset + palmNormal.y * curvePalm;
      const nz = centroid.z + dz * scaleZ * fold + palmNormal.z * curvePalm;

      const idx = positions.length / 3;
      positions.push(nx, ny, nz);

      const outN = new THREE.Vector3(dx, 0, dz).normalize();
      normals.push(outN.x, 0.08, outN.z);
      uvs.push((i / ringCount) * 2, uvV);

      skinIndices.push(wristBoneIndex, 0, 0, 0);
      skinWeights.push(1, 0, 0, 0);

      // Subtle fold shading in fabric valleys
      const foldShadow = foldAmp !== 0 ? 1 - Math.max(0, 1 - fold) * 1.4 : 1;
      const shade = colorShade * foldShadow;
      colors.push(shade, shade * 0.99, shade * 0.98);
      ringIndices.push(idx);
    }
    return ringIndices;
  };

  const connectRings = (r0: number[], r1: number[], targetIndices: number[]) => {
    for (let i = 0; i < ringCount; i++) {
      const next = (i + 1) % ringCount;
      const a = r0[i];
      const b = r0[next];
      const c = r1[next];
      const d = r1[i];
      targetIndices.push(a, b, c, a, c, d);
    }
  };

  // 3. Continuous skin wrist -> tucked under cuff (with crisp AO shadow under cuff edge)
  const skinEndIndices = [...indices];
  const wristRings: number[][] = [
    loopVerts,
    addRing(0.016, 0.97, 0.99, 0, 0, 0.99, 0.95),
    addRing(0.04, 1.0, 1.01, 0, 0, 0.96, 0.97),
    addRing(0.062, 1.01, 1.01, 0, 0, 0.66, 0.98), // dark skin AO tucked inside cuff opening
  ];
  for (let r = 0; r < wristRings.length - 1; r++) {
    connectRings(wristRings[r], wristRings[r + 1], skinEndIndices);
  }
  const skinTriCount = skinEndIndices.length;

  // 4. Tailored navy school shirt cuff (folded edge + seam + flared sleeve + natural arm drape)
  const sleeveIndices: number[] = [];
  const cuffBase = wristRings[wristRings.length - 1];
  const sleeveRings: number[][] = [
    // Inner cuff lip tucking around wrist
    addRing(0.056, 1.15, 1.11, 0.014, 5, 0.78, 0.02),
    // Crisp outer folded cuff edge
    addRing(0.06, 1.19, 1.14, 0.018, 5, 1.0, 0.08),
    // Mid cuff
    addRing(0.09, 1.2, 1.15, 0.016, 5, 1.0, 0.2),
    // Cuff top seam crease (slight inward pinch where sleeve gathers into cuff)
    addRing(0.118, 1.18, 1.13, 0.022, 6, 0.86, 0.3),
    // Sleeve gather puff above cuff
    addRing(0.135, 1.27, 1.2, 0.036, 5, 1.02, 0.38, 0.002, 0.002),
    addRing(0.19, 1.3, 1.22, 0.028, 4, 1.0, 0.54, 0.006, 0.006),
    addRing(0.275, 1.33, 1.24, 0.02, 4, 0.98, 0.72, 0.014, 0.014),
    addRing(0.38, 1.36, 1.26, 0.014, 4, 0.94, 0.88, 0.024, 0.024),
    addRing(0.49, 1.38, 1.28, 0.008, 4, 0.88, 0.99, 0.035, 0.035),
  ];

  connectRings(cuffBase, sleeveRings[0], sleeveIndices);
  for (let r = 0; r < sleeveRings.length - 1; r++) {
    connectRings(sleeveRings[r], sleeveRings[r + 1], sleeveIndices);
  }

  // Watertight cap at far end of sleeve
  const lastRing = sleeveRings[sleeveRings.length - 1];
  const capCenterIdx = positions.length / 3;
  positions.push(
    centroid.x + palmNormal.x * 0.038 + sideSign * 0.038,
    0.57 + palmNormal.y * 0.038,
    centroid.z + palmNormal.z * 0.038,
  );
  normals.push(0, 1, 0);
  uvs.push(0.5, 1);
  skinIndices.push(wristBoneIndex, 0, 0, 0);
  skinWeights.push(1, 0, 0, 0);
  colors.push(0.82, 0.82, 0.82);
  for (let i = 0; i < ringCount; i++) {
    const next = (i + 1) % ringCount;
    sleeveIndices.push(lastRing[i], lastRing[next], capCenterIdx);
  }

  const combinedIndices = [...skinEndIndices, ...sleeveIndices];

  const outGeo = new THREE.BufferGeometry();
  outGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  outGeo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  outGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  outGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  outGeo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  outGeo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
  outGeo.setIndex(combinedIndices);

  outGeo.clearGroups();
  outGeo.addGroup(0, skinTriCount, 0);
  outGeo.addGroup(skinTriCount, sleeveIndices.length, 1);

  outGeo.computeVertexNormals();

  // Record exact dorsal-center cuff vertex position & normal for flush button placement
  const cuffRing = sleeveRings[2];
  const outNormAttr = outGeo.getAttribute('normal') as THREE.BufferAttribute;
  let bestVi = cuffRing[0];
  let bestDorsalDot = -Infinity;
  for (const vi of cuffRing) {
    const nx = outNormAttr.getX(vi);
    const ny = outNormAttr.getY(vi);
    const nz = outNormAttr.getZ(vi);
    const dorsalDot = -(nx * palmNormal.x + ny * palmNormal.y + nz * palmNormal.z);
    if (dorsalDot > bestDorsalDot) {
      bestDorsalDot = dorsalDot;
      bestVi = vi;
    }
  }
  outGeo.userData.cuffButtonPos = new THREE.Vector3(
    positions[bestVi * 3],
    positions[bestVi * 3 + 1],
    positions[bestVi * 3 + 2],
  );
  outGeo.userData.cuffButtonNormal = new THREE.Vector3(
    outNormAttr.getX(bestVi),
    outNormAttr.getY(bestVi),
    outNormAttr.getZ(bestVi),
  ).normalize();

  return outGeo;
}
