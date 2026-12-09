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

  if (name.includes('HandNails')) {
    // Replace with clean warm keratin MeshStandardMaterial to eliminate purple-blue tint
    return new THREE.MeshStandardMaterial({
      name: 'HandNails_Warm',
      color: new THREE.Color('#d69c84'),
      roughness: 0.46,
      metalness: 0.0,
      envMapIntensity: 0.28,
      side: THREE.DoubleSide,
    });
  }

  const cloned = mat.clone();
  if (name.includes('HandSkin')) {
    cloned.envMapIntensity = 0.42;
    if (cloned instanceof THREE.MeshPhysicalMaterial) {
      cloned.sheen = 0.16;
      cloned.sheenRoughness = 0.82;
      cloned.sheenColor.set('#eab89c');
    }
    cloned.needsUpdate = true;
    return cloned;
  }

  if (name.includes('UniformSleeve')) {
    cloned.envMapIntensity = 0.45;
    cloned.roughness = 0.88;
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
  _skinMaterial: THREE.Material,
  _sleeveMaterial: THREE.Material,
  _nailMaterial: THREE.Material,
  _buttonMaterial: THREE.Material,
  side: 'left' | 'right',
): HandRigInstance {
  const root = SkeletonUtils.clone(sourceScene);
  root.updateMatrixWorld(true);

  let primarySkinnedMesh: THREE.SkinnedMesh | null = null;
  const boneMap = new Map<string, THREE.Bone>();
  const clonedMaterials = new Set<THREE.Material>();

  root.traverse((obj) => {
    if (obj instanceof THREE.SkinnedMesh) {
      if (!primarySkinnedMesh) {
        primarySkinnedMesh = obj;
      }
      obj.castShadow = true;
      obj.receiveShadow = true;
      obj.frustumCulled = false;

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
) {
  entry.currentCurl = THREE.MathUtils.lerp(entry.currentCurl, targetCurl, smooth);
  entry.currentSplay = THREE.MathUtils.lerp(entry.currentSplay, targetSplay, smooth);

  _qCurl.setFromAxisAngle(entry.curlAxis, entry.currentCurl);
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
) {
  const smooth = 1 - Math.exp(-10 * Math.min(dt, 0.05));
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
    const phaseMicro = Math.sin(idlePhase * 1.1 + i * 0.45) * 0.015 * idleAmount;

    updateBoneEntry(
      chain.proximal,
      target.proximal + (fname === 'thumb' ? 0 : fingerIdle * 0.5 + phaseMicro),
      target.splay * splaySign,
      smooth,
    );
    if (fname === 'pinky' && rig.pinkyMetacarpal) {
      updateBoneEntry(
        rig.pinkyMetacarpal,
        0,
        Math.max(0, target.splay) * 0.25 * splaySign,
        smooth,
      );
    }
    updateBoneEntry(chain.intermediate, target.intermediate + phaseMicro, 0, smooth);
    updateBoneEntry(chain.distal, target.distal + phaseMicro * 0.5, 0, smooth);
  }
}
