import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import gsap from 'gsap';
import type { CameraAnchorId } from '../../state/useSceneStore';
import { useAppStore } from '../../state/useAppStore';
import { useGameStore } from '../../state/useGameStore';
import { useCinematicStore } from '../../cinematics/cinematicStore';
import { fitFraming, getShots, type Framing, type Shot } from '../../cinematics/shots';
import { CINEMATIC_TIMING } from '../../cinematics/cinematicConfig';
import { DESK_DIMENSIONS } from '../../game/types';
import { audioManager } from '../../audio/audioManager';
import { onGameEvent } from '../../audio/gameEvents';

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
    // Across the desk to the sunlit windows; the left half sits under the menu
    position: [1.58, 1.15, 0.12],
    target: [-1.2, 1.03, 0.02],
    up: [0, 1, 0],
    fov: 47,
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
  opponent: {
    position: [0, 1.46, -1.32],
    target: [0, DESK_DIMENSIONS.topY - 0.02, 0.08],
    up: [0, 1, 0],
    fov: 44,
  },
};

function getRestPose(isMenu: boolean, aspect: number): CameraPose {
  const isPortrait = aspect < 1;

  if (isMenu) {
    if (isPortrait) {
      return {
        // The home cards fill the lower half, so aim low to lift the windows clear of them
        position: [1.6, 1.2, 0.3],
        target: [-1.2, 0.42, -0.55],
        up: [0, 1, 0],
        fov: 62,
      };
    }
    return CAMERA_ANCHORS.wideClassroom;
  }

  // Play is always straight down, your hands at the bottom of the screen. Pull back
  // on narrow screens until all four hands fit side by side.
  const fov = 44;
  const visibleWidth = 0.78;
  const fitWidth = visibleWidth / (2 * Math.tan(THREE.MathUtils.degToRad(fov / 2)) * aspect);
  return {
    position: [0, DESK_DIMENSIONS.topY + Math.max(1.34, fitWidth), 0.06],
    target: [0, DESK_DIMENSIONS.topY, 0],
    up: [0, 1, 0],
    fov,
  };
}

export function CameraRig() {
  const { camera, size } = useThree();
  const screen = useAppStore((s) => s.screen);
  const activeSequence = useCinematicStore((s) => s.activeSequence);
  const reducedMotion = useAppStore((s) => s.reducedMotion);

  const isMenu = screen !== 'playing';
  const aspect = size.width / Math.max(1, size.height);

  const initialPose = getRestPose(isMenu, aspect);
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

  const lookTarget = useRef(new THREE.Vector3(...initialPose.target));
  const upVector = useRef(new THREE.Vector3(...initialPose.up));
  const fwdVector = useRef(new THREE.Vector3());
  const hasMounted = useRef(false);
  const basePos = useRef<THREE.Vector3 | null>(null);
  const shake = useRef(0);
  const cutPending = useRef(false);

  useEffect(() => {
    return onGameEvent('physicalContact', ({ nextTargetCount }) => {
      shake.current = nextTargetCount === 0 ? 1 : 0.45;
    });
  }, []);

  useEffect(() => {
    gsap.killTweensOf(rigState.current);

    if (activeSequence === 'opening' && !reducedMotion) {
      const menuPose = getRestPose(true, aspect);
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

    const targetPose = getRestPose(isMenu, aspect);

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

    const cinematic = useCinematicStore.getState();
    const game = useGameStore.getState();
    const shots = getShots({
      sequence: activeSequence,
      finalAttackFocus: cinematic.finalAttackFocus,
      splitPlayer: cinematic.splitFocusPlayer,
      isFinalRound: cinematic.isFinalRoundIntro,
      isMatchOver: game.matchWinner !== null,
      winner: game.winner,
      roundNumber: game.roundNumber,
    });
    if (shots) {
      const flat = (shot: Shot, raw: Framing) => {
        const { position: [px, py, pz], target: [tx, ty, tz], fov } = fitFraming(raw, shot, aspect < 1);
        return { px, py, pz, tx, ty, tz, ux: 0, uy: 1, uz: 0, fov };
      };
      const cutTo = (shot: Shot) => {
        Object.assign(rigState.current, flat(shot, shot.from));
        cutPending.current = true;
      };
      if (reducedMotion) {
        // One still frame, no camera movement
        cutTo(shots[shots.length - 1]);
        return;
      }
      const tl = gsap.timeline();
      for (const shot of shots) {
        tl.call(() => cutTo(shot));
        tl.to(rigState.current, {
          ...flat(shot, shot.to),
          duration: shot.duration,
          ease: shot.ease ?? 'sine.inOut',
          // The start values come from the cut above, not from when the timeline was built
          immediateRender: false,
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
  }, [isMenu, activeSequence, aspect, reducedMotion]);

  useFrame((state, delta) => {
    const s = rigState.current;
    const driftX = isMenu && !reducedMotion ? Math.sin(state.clock.elapsedTime * 0.25) * 0.09 : 0;
    const driftY = isMenu && !reducedMotion ? Math.cos(state.clock.elapsedTime * 0.2) * 0.03 : 0;
    const dt = Math.min(delta, 0.05);
    // The SPLIT clap drives its own shake through the cinematic store
    const shakeAmt = reducedMotion ? 0 : Math.max(shake.current ** 2, activeSequence === 'split' ? useCinematicStore.getState().finalAttackFocus?.impactShake ?? 0 : 0);
    shake.current = Math.max(0, shake.current - dt * 3.4);
    const shakeX = Math.sin(state.clock.elapsedTime * 58) * 0.0065 * shakeAmt;
    const shakeY = Math.cos(state.clock.elapsedTime * 71) * 0.0065 * shakeAmt;

    const targetPx = THREE.MathUtils.clamp(
      s.px + driftX,
      -3.1,
      3.8,
    );
    const targetPy = THREE.MathUtils.clamp(
      s.py + driftY,
      0.8,
      3.45,
    );
    const targetPz = THREE.MathUtils.clamp(s.pz, -4.5, 4.2);

    const smooth = 1 - Math.exp(-8 * dt);
    const base = (basePos.current ??= camera.position.clone());
    if (cutPending.current) {
      cutPending.current = false;
      base.set(targetPx, targetPy, targetPz);
    }
    base.x = THREE.MathUtils.lerp(base.x, targetPx, smooth);
    base.y = THREE.MathUtils.lerp(base.y, targetPy, smooth);
    base.z = THREE.MathUtils.lerp(base.z, targetPz, smooth);
    // Added after smoothing so the jolt stays sharp and never accumulates
    camera.position.set(base.x + shakeX, base.y + shakeY, base.z);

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
