import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import gsap from 'gsap';
import { CameraAnchorId, CameraMode, useSceneStore } from '../../state/useSceneStore';
import { useAppStore } from '../../state/useAppStore';
import { useGameStore } from '../../state/useGameStore';
import { useCinematicStore, CinematicSequence, FinalAttackFocus } from '../../cinematics/cinematicStore';
import { CINEMATIC_TIMING } from '../../cinematics/cinematicConfig';
import { DESK_DIMENSIONS, FUTURE_HAND_ANCHORS } from '../../game/types';
import { audioManager } from '../../audio/audioManager';

const ANCHOR_POS_MAP = {
  'player-left': FUTURE_HAND_ANCHORS[0].position,
  'player-right': FUTURE_HAND_ANCHORS[1].position,
  'opponent-left': FUTURE_HAND_ANCHORS[2].position,
  'opponent-right': FUTURE_HAND_ANCHORS[3].position,
} as const;

export interface CameraPose {
  position: [number, number, number];
  target: [number, number, number];
  up: [number, number, number];
  fov: number;
}

/**
 * Reusable cinematic camera anchors prepared for menus, gameplay, and Phase 07 cutscenes.
 */
export const CAMERA_ANCHORS: Record<CameraAnchorId, CameraPose> = {
  corridor: {
    position: [3.35, 1.55, -6.2],
    target: [2.9, 1.35, -3.5],
    up: [0, 1, 0],
    fov: 48,
  },
  entrance: {
    position: [3.2, 1.58, -4.4],
    target: [-0.35, 1.35, -0.5],
    up: [0, 1, 0],
    fov: 50,
  },
  wideClassroom: {
    position: [0.88, 1.12, 1.08],
    target: [-0.22, 0.98, -1.75],
    up: [0, 1, 0],
    fov: 46,
  },
  blackboard: {
    position: [-0.35, 1.85, -1.6],
    target: [-0.35, 1.85, -4.85],
    up: [0, 1, 0],
    fov: 44,
  },
  ceilingFan: {
    position: [0.8, 2.2, 0.9],
    target: [-0.6, 3.2, -2.1],
    up: [0, 1, 0],
    fov: 50,
  },
  windowSide: {
    position: [-2.4, 1.65, 1.2],
    target: [-3.8, 1.75, -1.0],
    up: [0, 1, 0],
    fov: 48,
  },
  deskCloseup: {
    position: [0.45, 1.18, 0.85],
    target: [0, DESK_DIMENSIONS.topY + 0.02, 0],
    up: [0, 1, 0],
    fov: 40,
  },
  seated: {
    position: [0, 1.44, 1.06],
    target: [0, DESK_DIMENSIONS.topY, -0.06],
    up: [0, 1, 0],
    fov: 42,
  },
  opponent: {
    position: [0, 1.46, -1.32],
    target: [0, DESK_DIMENSIONS.topY - 0.02, 0.08],
    up: [0, 1, 0],
    fov: 44,
  },
  topDown: {
    position: [0, DESK_DIMENSIONS.topY + 1.52, 0.06],
    target: [0, DESK_DIMENSIONS.topY, 0],
    up: [0, 1, 0],
    fov: 44,
  },
};

function getPoseForState(
  isMenu: boolean,
  activeSequence: CinematicSequence,
  splitFocusPlayer: 'player1' | 'player2' | null,
  finalAttackFocus: FinalAttackFocus | null,
  isFinalRoundIntro: boolean,
  winner: 'player1' | 'player2' | null,
  mode: CameraMode,
  aspect: number,
): CameraPose {
  const isPortrait = aspect < 1;

  if (activeSequence === 'finalAttack' && finalAttackFocus) {
    const aPos = ANCHOR_POS_MAP[finalAttackFocus.attackerId];
    const tPos = ANCHOR_POS_MAP[finalAttackFocus.targetId];
    const mx = (aPos[0] + tPos[0]) * 0.5;
    const mz = (aPos[2] + tPos[2]) * 0.5;
    const sideSign = mx >= 0 ? 1 : -1;
    return {
      position: [mx + sideSign * 0.34, DESK_DIMENSIONS.topY + 0.31, mz + (isPortrait ? 0.52 : 0.41)],
      target: [mx, DESK_DIMENSIONS.topY + 0.04, mz],
      up: [0, 1, 0],
      fov: isPortrait ? 44 : 34,
    };
  }

  if (activeSequence === 'matchIntro' || activeSequence === 'roundIntro') {
    return {
      position: isPortrait
        ? [-0.14, DESK_DIMENSIONS.topY + (isFinalRoundIntro ? 0.38 : 0.44), 1.12]
        : [-0.18, DESK_DIMENSIONS.topY + (isFinalRoundIntro ? 0.31 : 0.36), 0.68],
      target: [0, DESK_DIMENSIONS.topY + 0.04, -0.02],
      up: [0, 1, 0],
      fov: isPortrait ? (isFinalRoundIntro ? 54 : 58) : (isFinalRoundIntro ? 36 : 41),
    };
  }

  if (activeSequence === 'split' && splitFocusPlayer) {
    const zSign = splitFocusPlayer === 'player1' ? 1 : -1;
    return {
      position: [0.34 * zSign, DESK_DIMENSIONS.topY + 0.33, (isPortrait ? 0.72 : 0.54) * zSign],
      target: [0, DESK_DIMENSIONS.topY + 0.055, 0.21 * zSign],
      up: [0, 1, 0],
      fov: isPortrait ? 46 : 36,
    };
  }

  if (activeSequence === 'victory') {
    const zSign = winner === 'player2' ? -1 : 1;
    return {
      position: [0.24 * zSign, 1.06, (isPortrait ? 0.94 : 0.72) * zSign],
      target: [0, DESK_DIMENSIONS.topY + 0.04, 0.14 * zSign],
      up: [0, 1, 0],
      fov: isPortrait ? 48 : 38,
    };
  }

  if (activeSequence === 'defeat') {
    return {
      position: [0.34, 1.46, isPortrait ? 1.62 : 1.44],
      target: [0, DESK_DIMENSIONS.topY + 0.02, -0.16],
      up: [0, 1, 0],
      fov: isPortrait ? 56 : 48,
    };
  }

  if (activeSequence === 'draw') {
    return {
      position: [0.42, 1.34, isPortrait ? 1.4 : 1.16],
      target: [0, DESK_DIMENSIONS.topY + 0.02, 0],
      up: [0, 1, 0],
      fov: isPortrait ? 54 : 46,
    };
  }

  if (isMenu) {
    if (isPortrait) {
      return {
        position: [0.95, 1.18, 1.38],
        target: [-0.18, 0.96, -1.65],
        up: [0, 1, 0],
        fov: 58,
      };
    }
    return CAMERA_ANCHORS.wideClassroom;
  }

  if (mode === 'topDown') {
    if (isPortrait) {
      const widthScale = Math.max(1, 0.46 / Math.max(0.36, aspect));
      return {
        position: [0.06, DESK_DIMENSIONS.topY + 2.42 * widthScale, 0],
        target: [0, DESK_DIMENSIONS.topY, 0],
        up: [-1, 0, 0],
        fov: 50,
      };
    }
    const distScale = aspect < 1.35 ? 1.35 / Math.max(0.8, aspect) : 1;
    return {
      position: [0, DESK_DIMENSIONS.topY + 1.52 * distScale, 0.06],
      target: [0, DESK_DIMENSIONS.topY, 0],
      up: [0, 1, 0],
      fov: 44,
    };
  }

  if (isPortrait) {
    const pullBack = Math.min(1.45, 0.5 / Math.max(0.36, aspect));
    return {
      position: [0, 1.62, 1.38 * pullBack],
      target: [0, DESK_DIMENSIONS.topY, -0.04],
      up: [0, 1, 0],
      fov: 56,
    };
  }

  return CAMERA_ANCHORS.seated;
}

export function CameraRig() {
  const { camera, size } = useThree();
  const cameraMode = useSceneStore((s) => s.cameraMode);
  const screen = useAppStore((s) => s.screen);
  const winner = useGameStore((s) => s.winner);
  const activeSequence = useCinematicStore((s) => s.activeSequence);
  const splitFocusPlayer = useCinematicStore((s) => s.splitFocusPlayer);
  const finalAttackFocus = useCinematicStore((s) => s.finalAttackFocus);
  const isFinalRoundIntro = useCinematicStore((s) => s.isFinalRoundIntro);
  const reducedMotion = useAppStore((s) => s.reducedMotion);

  const isMenu = screen !== 'playing';
  const aspect = size.width / Math.max(1, size.height);

  const initialPose = getPoseForState(
    isMenu,
    activeSequence,
    splitFocusPlayer,
    finalAttackFocus,
    isFinalRoundIntro,
    winner,
    cameraMode,
    aspect,
  );
  const rigState = useRef({
    px: initialPose.position[0],
    py: initialPose.position[1],
    pz: initialPose.position[2],
    tx: initialPose.target[0],
    ty: initialPose.target[1],
    tz: initialPose.target[2],
    ux: initialPose.up[0],
    uy: initialPose.up[1],
    uz: initialPose.up[2],
    fov: initialPose.fov,
  });

  const pointerOffset = useRef({ x: 0, y: 0 });
  const lookTarget = useRef(new THREE.Vector3(...initialPose.target));
  const upVector = useRef(new THREE.Vector3(...initialPose.up));
  const fwdVector = useRef(new THREE.Vector3());
  const hasMounted = useRef(false);

  useEffect(() => {
    if (reducedMotion) return;
    const handlePointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const nx = (e.clientX / window.innerWidth) * 2 - 1;
      const ny = (e.clientY / window.innerHeight) * 2 - 1;
      pointerOffset.current.x = THREE.MathUtils.clamp(nx, -1, 1);
      pointerOffset.current.y = THREE.MathUtils.clamp(ny, -1, 1);
    };
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    return () => window.removeEventListener('pointermove', handlePointerMove);
  }, [reducedMotion]);

  useEffect(() => {
    gsap.killTweensOf(rigState.current);

    if (activeSequence === 'opening' && !reducedMotion) {
      const menuPose = getPoseForState(true, 'none', null, null, false, null, cameraMode, aspect);
      const isPortrait = aspect < 1;
      // Wide Kerala window-lit classroom establishing shot
      rigState.current.px = -1.85;
      rigState.current.py = 1.56;
      rigState.current.pz = 1.25;
      rigState.current.tx = 0.75;
      rigState.current.ty = 1.48;
      rigState.current.tz = -2.2;
      rigState.current.ux = 0;
      rigState.current.uy = 1;
      rigState.current.uz = 0;
      rigState.current.fov = isPortrait ? 58 : 50;

      const tl = gsap.timeline();
      tl.to(rigState.current, {
        px: 1.85,
        py: 1.46,
        pz: 0.25,
        tx: -0.35,
        ty: 1.62,
        tz: -3.8,
        fov: isPortrait ? 56 : 46,
        duration: CINEMATIC_TIMING.opening.totalSec * 0.42,
        ease: 'sine.inOut',
      });
      tl.to(rigState.current, {
        px: 0.82,
        py: 1.18,
        pz: 1.22,
        tx: -0.05,
        ty: 0.94,
        tz: -0.15,
        fov: isPortrait ? 56 : 43,
        duration: CINEMATIC_TIMING.opening.totalSec * 0.30,
        ease: 'power1.inOut',
      });
      tl.to(rigState.current, {
        px: menuPose.position[0],
        py: menuPose.position[1],
        pz: menuPose.position[2],
        tx: menuPose.target[0],
        ty: menuPose.target[1],
        tz: menuPose.target[2],
        fov: menuPose.fov,
        duration: CINEMATIC_TIMING.opening.totalSec * 0.28,
        ease: 'power2.out',
      });
      return () => {
        tl.kill();
      };
    }

    const targetPose = getPoseForState(
      isMenu,
      activeSequence,
      splitFocusPlayer,
      finalAttackFocus,
      isFinalRoundIntro,
      winner,
      cameraMode,
      aspect,
    );

    if (!hasMounted.current) {
      hasMounted.current = true;
      rigState.current = {
        px: targetPose.position[0],
        py: targetPose.position[1],
        pz: targetPose.position[2],
        tx: targetPose.target[0],
        ty: targetPose.target[1],
        tz: targetPose.target[2],
        ux: targetPose.up[0],
        uy: targetPose.up[1],
        uz: targetPose.up[2],
        fov: targetPose.fov,
      };
      return;
    }

    if ((activeSequence === 'matchIntro' || activeSequence === 'roundIntro') && !reducedMotion) {
      const isPortrait = aspect < 1;
      const startX = isPortrait ? 0.38 : 0.56;
      const startY = DESK_DIMENSIONS.topY + (isFinalRoundIntro ? 0.34 : 0.38);
      const startZ = isPortrait ? 1.18 : 0.46;
      const tl = gsap.timeline();
      tl.to(rigState.current, {
        px: startX,
        py: startY,
        pz: startZ,
        tx: 0,
        ty: DESK_DIMENSIONS.topY + 0.04,
        tz: -0.02,
        ux: 0,
        uy: 1,
        uz: 0,
        fov: isPortrait ? 56 : isFinalRoundIntro ? 35 : 39,
        duration: 0.45,
        ease: 'power2.out',
      });
      tl.to(rigState.current, {
        px: targetPose.position[0],
        py: targetPose.position[1],
        pz: targetPose.position[2],
        tx: targetPose.target[0],
        ty: targetPose.target[1],
        tz: targetPose.target[2],
        fov: targetPose.fov,
        duration: isFinalRoundIntro ? 1.85 : 1.55,
        ease: 'sine.inOut',
      });
      return () => {
        tl.kill();
      };
    }

    if (activeSequence === 'split' && splitFocusPlayer && !reducedMotion) {
      const zSign = splitFocusPlayer === 'player1' ? 1 : -1;
      const isPortrait = aspect < 1;
      const tl = gsap.timeline();
      tl.to(rigState.current, {
        px: targetPose.position[0],
        py: targetPose.position[1],
        pz: targetPose.position[2],
        tx: targetPose.target[0],
        ty: targetPose.target[1],
        tz: targetPose.target[2],
        ux: 0,
        uy: 1,
        uz: 0,
        fov: targetPose.fov,
        duration: 0.42,
        ease: 'power3.out',
      });
      tl.to(rigState.current, {
        px: 0.20 * zSign,
        py: DESK_DIMENSIONS.topY + 0.32,
        pz: (isPortrait ? 0.66 : 0.48) * zSign,
        fov: isPortrait ? 44 : 34,
        duration: 1.55,
        ease: 'sine.inOut',
      });
      return () => {
        tl.kill();
      };
    }

    if (activeSequence === 'finalAttack' && finalAttackFocus && !reducedMotion) {
      const aPos = ANCHOR_POS_MAP[finalAttackFocus.attackerId];
      const tPos = ANCHOR_POS_MAP[finalAttackFocus.targetId];
      const mx = (aPos[0] + tPos[0]) * 0.5;
      const mz = (aPos[2] + tPos[2]) * 0.5;
      const sideSign = mx >= 0 ? 1 : -1;
      const isPortrait = aspect < 1;
      const tl = gsap.timeline();
      tl.to(rigState.current, {
        px: targetPose.position[0],
        py: targetPose.position[1],
        pz: targetPose.position[2],
        tx: targetPose.target[0],
        ty: targetPose.target[1],
        tz: targetPose.target[2],
        ux: 0,
        uy: 1,
        uz: 0,
        fov: targetPose.fov,
        duration: 0.72,
        ease: 'power3.out',
      });
      tl.to(rigState.current, {
        px: mx + sideSign * 0.27,
        py: DESK_DIMENSIONS.topY + 0.26,
        pz: mz + (isPortrait ? 0.42 : 0.33),
        fov: isPortrait ? 41 : 31,
        duration: 2.8,
        ease: 'sine.out',
      });
      return () => {
        tl.kill();
      };
    }

    if ((activeSequence === 'victory' || activeSequence === 'defeat' || activeSequence === 'draw') && !reducedMotion) {
      const zSign = winner === 'player2' ? -1 : 1;
      const isPortrait = aspect < 1;
      const tl = gsap.timeline();
      tl.to(rigState.current, {
        px: targetPose.position[0],
        py: targetPose.position[1],
        pz: targetPose.position[2],
        tx: targetPose.target[0],
        ty: targetPose.target[1],
        tz: targetPose.target[2],
        ux: targetPose.up[0],
        uy: targetPose.up[1],
        uz: targetPose.up[2],
        fov: targetPose.fov,
        duration: 0.95,
        ease: 'power2.out',
      });
      if (activeSequence === 'victory') {
        tl.to(rigState.current, {
          px: -0.18 * zSign,
          py: 1.18,
          pz: (isPortrait ? 1.02 : 0.82) * zSign,
          fov: isPortrait ? 50 : 40,
          duration: 2.4,
          ease: 'sine.inOut',
        });
      } else if (activeSequence === 'defeat') {
        tl.to(rigState.current, {
          px: 0.42,
          py: 1.54,
          pz: isPortrait ? 1.82 : 1.64,
          tx: 0,
          ty: DESK_DIMENSIONS.topY + 0.01,
          tz: -0.22,
          fov: isPortrait ? 58 : 50,
          duration: 2.5,
          ease: 'sine.out',
        });
      } else {
        tl.to(rigState.current, {
          px: -0.34,
          py: 1.38,
          pz: isPortrait ? 1.44 : 1.18,
          duration: 1.6,
          ease: 'sine.inOut',
        });
      }
      return () => {
        tl.kill();
      };
    }

    const duration = reducedMotion ? 0.01 : 0.85;

    gsap.to(rigState.current, {
      px: targetPose.position[0],
      py: targetPose.position[1],
      pz: targetPose.position[2],
      tx: targetPose.target[0],
      ty: targetPose.target[1],
      tz: targetPose.target[2],
      ux: targetPose.up[0],
      uy: targetPose.up[1],
      uz: targetPose.up[2],
      fov: targetPose.fov,
      duration,
      ease: 'power3.inOut',
    });
  }, [isMenu, activeSequence, splitFocusPlayer, finalAttackFocus?.attackerId, finalAttackFocus?.targetId, isFinalRoundIntro, winner, cameraMode, aspect, reducedMotion]);

  useFrame((state, delta) => {
    const s = rigState.current;
    const driftX = isMenu && !reducedMotion ? Math.sin(state.clock.elapsedTime * 0.25) * 0.09 : 0;
    const driftY = isMenu && !reducedMotion ? Math.cos(state.clock.elapsedTime * 0.2) * 0.03 : 0;
    const shakeAmt = finalAttackFocus?.impactShake ?? 0;
    const shakeX = shakeAmt > 0 ? Math.sin(state.clock.elapsedTime * 58) * 0.008 * shakeAmt : 0;
    const shakeY = shakeAmt > 0 ? Math.cos(state.clock.elapsedTime * 64) * 0.006 * shakeAmt : 0;

    const parallaxScale = !isMenu && cameraMode === 'seated' && !reducedMotion && activeSequence === 'none' ? 0.03 : 0;
    const targetPx = THREE.MathUtils.clamp(
      s.px + driftX + shakeX + pointerOffset.current.x * parallaxScale,
      -3.1,
      3.8,
    );
    const targetPy = THREE.MathUtils.clamp(
      s.py + driftY + shakeY - pointerOffset.current.y * parallaxScale * 0.5,
      0.95,
      3.45,
    );
    const targetPz = THREE.MathUtils.clamp(s.pz, -4.5, 4.2);

    const smooth = 1 - Math.exp(-8 * Math.min(delta, 0.05));
    camera.position.x = THREE.MathUtils.lerp(camera.position.x, targetPx, smooth);
    camera.position.y = THREE.MathUtils.lerp(camera.position.y, targetPy, smooth);
    camera.position.z = THREE.MathUtils.lerp(camera.position.z, targetPz, smooth);

    if (camera instanceof THREE.PerspectiveCamera && Math.abs(camera.fov - s.fov) > 0.02) {
      camera.fov = s.fov;
      camera.updateProjectionMatrix();
    }

    upVector.current.set(s.ux, s.uy, s.uz).normalize();
    camera.up.copy(upVector.current);

    lookTarget.current.set(s.tx, s.ty, s.tz);
    camera.lookAt(lookTarget.current);

    if (audioManager.getIsUnlocked()) {
      camera.getWorldDirection(fwdVector.current);
      audioManager.updateListener(
        [camera.position.x, camera.position.y, camera.position.z],
        [fwdVector.current.x, fwdVector.current.y, fwdVector.current.z],
        [upVector.current.x, upVector.current.y, upVector.current.z],
      );
    }
  });

  return null;
}
