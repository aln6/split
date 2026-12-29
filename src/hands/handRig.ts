import * as THREE from 'three';
import { SkeletonUtils } from 'three-stdlib';
import type { FingerName, HandPoseDefinition } from './handPoses';

export interface BoneRigEntry {
  bone: THREE.Bone;
  restQuat: THREE.Quaternion;
  curlAxis: THREE.Vector3;
  splayAxis: THREE.Vector3;
  currentCurl: number;
  currentSplay: number;
}

export interface HandRigInstance {
  root: THREE.Object3D;
  skinnedMesh: THREE.SkinnedMesh;
  skeleton: THREE.Skeleton;
  wrist: BoneRigEntry;
  pinkyMetacarpal?: BoneRigEntry;
  fingers: Record<
    FingerName,
    {
      proximal: BoneRigEntry;
      intermediate: BoneRigEntry;
      distal: BoneRigEntry;
    }
  >;
  dispose: () => void;
}

// Reusable scratch objects to prevent per-frame GC allocations
const _qCurl = new THREE.Quaternion();
const _qSplay = new THREE.Quaternion();
const _qTarget = new THREE.Quaternion();
const _localCurlAxis = new THREE.Vector3(1, 0, 0);
const _localSplayAxis = new THREE.Vector3(0, 0, 1);

function tuneV2Material(mat: THREE.Material): THREE.Material {
  if (!(mat instanceof THREE.MeshStandardMaterial)) return mat;
  const name = mat.name || '';

  const cloned = mat.clone();
  if (name.includes('HandSkin')) {
    cloned.envMapIntensity = 0.8;
    if (cloned instanceof THREE.MeshPhysicalMaterial) {
      cloned.sheen = 0.16;
      cloned.sheenRoughness = 0.82;
      cloned.sheenColor.set('#eab89c');
    }
    cloned.needsUpdate = true;
    return cloned;
  }

  if (name.includes('UniformSleeve')) {
    cloned.envMapIntensity = 0.7;
    // Vertex alpha fades the upper arm out where no body is modelled
    cloned.transparent = true;
    cloned.depthWrite = true;
    cloned.side = THREE.FrontSide;
    if (cloned instanceof THREE.MeshPhysicalMaterial) {
      cloned.sheen = 0.22;
      cloned.sheenRoughness = 0.88;
    }
    cloned.needsUpdate = true;
  }
  return cloned;
}

/**
 * Clones a loaded MakeHuman V2 GLB scene, tunes its baked PBR materials for
 * Three.js classroom lighting, and binds the 22-bone anatomical skeleton.
 */
export function buildHandRigInstance(
  sourceScene: THREE.Object3D,
  side: 'left' | 'right',
  seat: 'near' | 'far' = 'near',
): HandRigInstance {
  const root = SkeletonUtils.clone(sourceScene);
  root.updateMatrixWorld(true);

  let primarySkinnedMesh: THREE.SkinnedMesh | null = null;
  const boneMap = new Map<string, THREE.Bone>();
  const clonedMaterials = new Set<THREE.Material>();

  // Near arms run straight out of frame; far arms bend up towards the opponent's shoulders
  const unusedSleeve = seat === 'near' ? 'SleeveFar' : 'SleeveNear';
  const unused: THREE.Object3D[] = [];

  root.traverse((obj) => {
    if (obj.name.startsWith(unusedSleeve)) {
      unused.push(obj);
      return;
    }
    if (obj instanceof THREE.SkinnedMesh) {
      if (!primarySkinnedMesh) {
        primarySkinnedMesh = obj;
      }
      obj.castShadow = true;
      obj.receiveShadow = true;
      obj.frustumCulled = false;
      // Taps go to the hand's own tap area: this outline is thin, and slow to test
      obj.raycast = () => {};

      if (Array.isArray(obj.material)) {
        obj.material = obj.material.map((m) => {
          const tuned = tuneV2Material(m);
          clonedMaterials.add(tuned);
          return tuned;
        });
      } else if (obj.material) {
        const tuned = tuneV2Material(obj.material);
        clonedMaterials.add(tuned);
        obj.material = tuned;
      }

      for (const bone of obj.skeleton.bones) {
        const norm = bone.name.replace(/[^a-zA-Z0-9]/g, '').replace(/[LR]$/, '');
        if (!boneMap.has(norm)) {
          boneMap.set(norm, bone);
        }
      }
    }
  });

  // Removed, not hidden: invisible meshes still catch pointer raycasts
  unused.forEach((obj) => obj.removeFromParent());

  if (!primarySkinnedMesh) {
    throw new Error(`No SkinnedMesh found in ${side} hand GLTF`);
  }

  const mesh = primarySkinnedMesh as THREE.SkinnedMesh;
  const skeleton = mesh.skeleton;

  const makeEntry = (normName: string): BoneRigEntry => {
    const bone = boneMap.get(normName);
    if (!bone) {
      throw new Error(`Missing bone "${normName}" in ${side} V2 hand GLTF`);
    }
    return {
      bone,
      restQuat: bone.quaternion.clone(),
      curlAxis: _localCurlAxis.clone(),
      splayAxis: _localSplayAxis.clone(),
      currentCurl: 0,
      currentSplay: 0,
    };
  };

  const pinkyMetacarpal = boneMap.has('metacarpal4') ? makeEntry('metacarpal4') : undefined;

  return {
    root,
    skinnedMesh: mesh,
    skeleton,
    wrist: makeEntry('wrist'),
    pinkyMetacarpal,
    fingers: {
      thumb: {
        proximal: makeEntry('finger11'),
        intermediate: makeEntry('finger12'),
        distal: makeEntry('finger13'),
      },
      index: {
        proximal: makeEntry('finger21'),
        intermediate: makeEntry('finger22'),
        distal: makeEntry('finger23'),
      },
      middle: {
        proximal: makeEntry('finger31'),
        intermediate: makeEntry('finger32'),
        distal: makeEntry('finger33'),
      },
      ring: {
        proximal: makeEntry('finger41'),
        intermediate: makeEntry('finger42'),
        distal: makeEntry('finger43'),
      },
      pinky: {
        proximal: makeEntry('finger51'),
        intermediate: makeEntry('finger52'),
        distal: makeEntry('finger53'),
      },
    },
    dispose: () => {
      clonedMaterials.forEach((m) => m.dispose());
      skeleton.dispose();
    },
  };
}

function updateBoneEntry(
  entry: BoneRigEntry,
  targetCurl: number,
  targetSplay: number,
  smooth: number,
  /** Applied on top without smoothing, so impacts stay sharp */
  impulse = 0,
) {
  entry.currentCurl = THREE.MathUtils.lerp(entry.currentCurl, targetCurl, smooth);
  entry.currentSplay = THREE.MathUtils.lerp(entry.currentSplay, targetSplay, smooth);

  _qCurl.setFromAxisAngle(entry.curlAxis, entry.currentCurl + impulse);
  _qSplay.setFromAxisAngle(entry.splayAxis, entry.currentSplay);
  _qTarget.copy(entry.restQuat).multiply(_qSplay).multiply(_qCurl);
  entry.bone.quaternion.copy(_qTarget);
}

/**
 * Smoothly interpolates all finger joints and wrist pitch toward the target pose.
 */
export function updateHandRigPose(
  rig: HandRigInstance,
  pose: HandPoseDefinition,
  side: 'left' | 'right',
  idlePhase: number,
  idleAmount: number,
  dt: number,
  jolt = 0,
  clap = 0,
) {
  // The clap already eases on its own timeline: follow it closely so the palms arrive flat
  const smooth = 1 - Math.exp(-(10 + 30 * clap) * Math.min(dt, 0.05));
  // Left hand (from right_hand_v2.glb) splays outward with +Z; Right hand mirrors with -Z
  const splaySign = side === 'left' ? 1 : -1;

  // Subtle organic breathing on wrist and fingers when idle is enabled
  const wristIdle = Math.sin(idlePhase) * 0.014 * idleAmount;
  const fingerIdle = Math.sin(idlePhase * 1.15 + 0.6) * 0.022 * idleAmount;

  updateBoneEntry(rig.wrist, pose.wristPitch + wristIdle, 0, smooth);

  const fingerNames: FingerName[] = ['thumb', 'index', 'middle', 'ring', 'pinky'];
  for (let i = 0; i < fingerNames.length; i++) {
    const fname = fingerNames[i];
    const target = pose[fname];
    const chain = rig.fingers[fname];
    // Outer fingers give a little more than the index
    const flex = jolt * (fname === 'thumb' ? 0.12 : 0.26 + i * 0.05);
    const phaseMicro = Math.sin(idlePhase * 1.1 + i * 0.45) * 0.015 * idleAmount;

    updateBoneEntry(
      chain.proximal,
      target.proximal + (fname === 'thumb' ? 0 : fingerIdle * 0.5 + phaseMicro),
      target.splay * splaySign,
      smooth,
      flex,
    );
    if (fname === 'pinky' && rig.pinkyMetacarpal) {
      updateBoneEntry(
        rig.pinkyMetacarpal,
        0,
        Math.max(0, target.splay) * 0.25 * splaySign,
        smooth,
      );
    }
    updateBoneEntry(chain.intermediate, target.intermediate + phaseMicro, 0, smooth, flex * 0.7);
    updateBoneEntry(chain.distal, target.distal + phaseMicro * 0.5, 0, smooth, flex * 0.4);
  }
}
