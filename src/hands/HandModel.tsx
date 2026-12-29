import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { ThreeEvent, useFrame, useThree } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import { FingerCount, HandId, useHandStore } from '../state/useHandStore';
import { useGameStore } from '../state/useGameStore';
import { useAppStore } from '../state/useAppStore';
import { useMultiplayerStore } from '../state/useMultiplayerStore';
import { isValidAttack } from '../game/rules';
import {
  blendPose,
  CHEER_FIST_POSE,
  CLAP_POSE,
  FINGER_COUNT_POSES,
  FLAT_DROP_POSE,
  THUMBS_UP_POSE,
} from './handPoses';
import { buildHandRigInstance, updateHandRigPose } from './handRig';
import { handAnimationCoordinator } from './animationCoordinator';

export interface HandModelProps {
  handId: HandId;
  side: 'left' | 'right';
  position: readonly [number, number, number];
  rotationY: number;
  phaseOffset: number;
  mode?: 'game' | 'preview';
  isShown?: boolean;
}

const HAND_SCALE = 1.05;

/**
 * What a tap has to land in: fingertips to the end of the visible sleeve, with room for
 * a thumb on either side. Stops short of the middle of the desk, where facing hands meet.
 */
const TAP_AREA = { width: 0.33, height: 0.08, tipZ: -0.2, sleeveZ: 0.8 };

export function HandModel({
  handId,
  side,
  position,
  rotationY,
  phaseOffset,
  mode = 'game',
  isShown = true,
}: HandModelProps) {
  const { scene: gltfScene } = useGLTF(`/models/hands/${side}.glb`);
  const { scene: threeScene } = useThree();

  // Preview mode state (isolated ?preview=hand inspector)
  const previewFingerCount = useHandStore((s) => s.hands[handId].fingerCount);
  const previewSelectedId = useHandStore((s) => s.selectedHandId);
  const previewHoveredId = useHandStore((s) => s.hoveredHandId);
  const previewSelectHand = useHandStore((s) => s.selectHand);
  const previewSetHovered = useHandStore((s) => s.setHoveredHand);

  // Live match state
  const allHands = useGameStore((s) => s.hands);
  const gameHand = allHands[handId];
  const currentPlayer = useGameStore((s) => s.currentPlayer);
  const gameSelectedId = useGameStore((s) => s.selectedHandId);
  const gameHoveredId = useGameStore((s) => s.hoveredHandId);
  const interactionMode = useGameStore((s) => s.interactionMode);
  const matchStatus = useGameStore((s) => s.status);
  const gameMode = useGameStore((s) => s.gameMode);
  const isAiThinking = useGameStore((s) => s.isAiThinking);
  const isTransitioning = useGameStore((s) => s.isTransitioning);
  const isOnlineMovePending = useGameStore((s) => s.isOnlineMovePending);
  const clickHand = useGameStore((s) => s.clickHand);
  const gameSetHovered = useGameStore((s) => s.setHoveredHand);

  const onlinePhase = useMultiplayerStore((s) => s.snapshot?.phase ?? 'waiting');
  const onlineConnected = useMultiplayerStore((s) => s.connectionStatus === 'connected');

  // Shared dev toggles
  const showSkeleton = useHandStore((s) => s.showSkeleton);
  const idleEnabled = useHandStore((s) => s.idleEnabled);

  const fingerCount = (
    mode === 'preview' ? previewFingerCount : Math.min(5, Math.max(0, gameHand.fingerCount))
  ) as FingerCount;

  const screen = useAppStore((s) => s.screen);
  const isPaused = useAppStore((s) => s.isPaused);
  const isEnteringMatch = useAppStore((s) => s.isEnteringMatch);
  const isGameplayInteractive = screen === 'playing' && !isPaused && !isEnteringMatch;

  const isOwnHand = gameHand.owner === currentPlayer;
  const isHumanTurn = gameMode === 'local' || currentPlayer === 'player1';
  const isActive = fingerCount > 0;

  const isSelected = mode === 'preview' ? previewSelectedId === handId : gameSelectedId === handId;
  const isOnlineInteractive =
    gameMode !== 'online' || (onlineConnected && onlinePhase === 'playing');
  const isValidTarget =
    mode === 'game' &&
    isGameplayInteractive &&
    isOnlineInteractive &&
    isHumanTurn &&
    !isTransitioning &&
    !isAiThinking &&
    !isOnlineMovePending &&
    interactionMode === 'targeting' &&
    gameSelectedId !== null &&
    isValidAttack(
      { status: matchStatus, hands: allHands, currentPlayer },
      gameSelectedId,
      handId,
    );

  const isSelectable =
    mode === 'preview'
      ? true
      : isGameplayInteractive &&
        isOnlineInteractive &&
        isHumanTurn &&
        matchStatus === 'playing' &&
        !isTransitioning &&
        !isAiThinking &&
        !isOnlineMovePending &&
        ((isOwnHand && isActive) || isValidTarget);

  const isHovered =
    mode === 'preview'
      ? previewHoveredId === handId
      : isSelectable && gameHoveredId === handId;

  const groupRef = useRef<THREE.Group>(null);
  const liftRef = useRef(0);
  const selectPitchRef = useRef(0);
  const deskLiftRef = useRef(FINGER_COUNT_POSES[fingerCount].deskLift);
  const idleClockRef = useRef(phaseOffset);
  const idleBlendRef = useRef(1);
  const targetRingMatRef = useRef<THREE.MeshBasicMaterial>(null);

  const seat = handId.startsWith('player') ? 'near' : 'far';
  const rig = useMemo(
    () => buildHandRigInstance(gltfScene, side, seat),
    [gltfScene, side, seat],
  );

  // Orient the MakeHuman V2 hand (exported Z-up -> Y-up) palm-down with fingers pointing toward -Z
  const baseEuler = useMemo<[number, number, number]>(() => [Math.PI / 2, 0, 0], []);

  // Optional SkeletonHelper for dev validation
  useEffect(() => {
    if (!showSkeleton) return;
    const helper = new THREE.SkeletonHelper(rig.root);
    const lineMat = new THREE.LineBasicMaterial({
      color: '#d95d24',
      depthTest: false,
      transparent: true,
      opacity: 0.9,
    });
    if (Array.isArray(helper.material)) {
      helper.material.forEach((m) => m.dispose());
    } else {
      helper.material.dispose();
    }
    helper.material = lineMat;
    helper.renderOrder = 10;
    threeScene.add(helper);
    return () => {
      threeScene.remove(helper);
      lineMat.dispose();
      helper.dispose();
    };
  }, [showSkeleton, rig, threeScene]);

  useEffect(() => {
    return () => {
      rig.dispose();
    };
  }, [rig]);

  // Cursor feedback on hover
  useEffect(() => {
    if (isHovered && isSelectable) {
      document.body.style.cursor = 'pointer';
      return () => {
        document.body.style.cursor = 'auto';
      };
    }
  }, [isHovered, isSelectable]);

  useFrame((state, delta) => {
    if (!isShown) return;
    const ch = handAnimationCoordinator.getChannel(handId);
    const isPlayingAction = mode === 'game' && ch.isAnimating;

    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const wantIdle = idleEnabled && !prefersReduced && isActive && !isPlayingAction ? 1 : 0;
    const smooth = 1 - Math.exp(-10 * Math.min(delta, 0.05));
    idleBlendRef.current = THREE.MathUtils.lerp(idleBlendRef.current, wantIdle, smooth);
    idleClockRef.current += delta * 1.45;

    const clap = mode === 'game' ? ch.clap : 0;
    let pose = blendPose(FINGER_COUNT_POSES[fingerCount], CLAP_POSE, clap);
    if (mode === 'game') {
      pose = blendPose(pose, CHEER_FIST_POSE, ch.cheer);
      pose = blendPose(pose, THUMBS_UP_POSE, ch.thumb);
      pose = blendPose(pose, FLAT_DROP_POSE, ch.flat);
    }
    updateHandRigPose(rig, pose, side, idleClockRef.current, idleBlendRef.current, delta, mode === 'game' ? ch.jolt : 0, clap);

    // Subtle lift & wrist adjustment on selection/hover + anatomical desk clearance
    const targetLift = isSelected ? 0.022 : isHovered ? 0.008 : 0;
    const targetSelectPitch = isSelected ? -0.045 : 0;
    const idleBob = Math.sin(idleClockRef.current * 0.85) * 0.002 * idleBlendRef.current;

    liftRef.current = THREE.MathUtils.lerp(liftRef.current, targetLift, smooth);
    selectPitchRef.current = THREE.MathUtils.lerp(selectPitchRef.current, targetSelectPitch, smooth);
    deskLiftRef.current = THREE.MathUtils.lerp(deskLiftRef.current, pose.deskLift, smooth);

    if (groupRef.current) {
      const dx = mode === 'game' ? ch.dx : 0;
      const dy = mode === 'game' ? ch.dy : 0;
      const dz = mode === 'game' ? ch.dz : 0;
      const pitch = mode === 'game' ? ch.pitch : 0;
      const yaw = mode === 'game' ? ch.yaw : 0;
      const roll = mode === 'game' ? ch.roll : 0;

      groupRef.current.position.set(
        position[0] + dx,
        position[1] + 0.028 + deskLiftRef.current + liftRef.current + idleBob + dy,
        position[2] + dz,
      );
      groupRef.current.rotation.order = 'YXZ';
      groupRef.current.rotation.set(
        pitch + selectPitchRef.current,
        rotationY + yaw,
        roll,
      );
    }

    // Gentle pulse on valid opponent target ring
    if (targetRingMatRef.current && isValidTarget) {
      targetRingMatRef.current.opacity = isHovered
        ? 0.82
        : 0.36 + 0.16 * Math.sin(state.clock.elapsedTime * 4.2);
    }
  });

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (mode === 'preview') {
      previewSelectHand(handId);
    } else {
      clickHand(handId);
    }
  };

  const handlePointerOver = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    if (e.pointerType === 'touch' || !isSelectable) return;
    if (mode === 'preview') {
      previewSetHovered(handId);
    } else {
      gameSetHovered(handId);
    }
  };

  const handlePointerOut = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    if (e.pointerType === 'touch') return;
    if (mode === 'preview') {
      if (previewHoveredId === handId) previewSetHovered(null);
    } else {
      if (gameHoveredId === handId) gameSetHovered(null);
    }
  };

  const showRing = (mode === 'preview' || !isTransitioning) && (isSelected || isHovered || isValidTarget);
  const ringColor = isSelected
    ? '#d95d24'
    : isValidTarget
      ? isHovered
        ? '#e8963e'
        : '#f4efe6'
      : '#f4efe6';

  return (
    <group
      ref={groupRef}
      name={`hand-${handId}`}
      position={[position[0], position[1] + 0.028, position[2]]}
      rotation={[0, rotationY, 0]}
      onClick={handleClick}
      onPointerOver={handlePointerOver}
      onPointerOut={handlePointerOut}
    >
      <group rotation={baseEuler} scale={HAND_SCALE}>
        <primitive object={rig.root} />
      </group>

      <mesh name="tap-area" position={[0, 0, (TAP_AREA.tipZ + TAP_AREA.sleeveZ) / 2]}>
        <boxGeometry args={[TAP_AREA.width, TAP_AREA.height, TAP_AREA.sleeveZ - TAP_AREA.tipZ]} />
        <meshBasicMaterial colorWrite={false} depthWrite={false} />
      </mesh>

      {showRing && (
        <mesh
          position={[0, -(0.027 + deskLiftRef.current + liftRef.current), -0.07]}
          rotation={[-Math.PI / 2, 0, 0]}
        >
          <ringGeometry args={[0.078, 0.088, 36]} />
          <meshBasicMaterial
            ref={isValidTarget ? targetRingMatRef : undefined}
            color={ringColor}
            transparent
            opacity={isSelected ? 0.78 : isHovered ? 0.45 : 0.38}
            depthWrite={false}
          />
        </mesh>
      )}
    </group>
  );
}

useGLTF.preload('/models/hands/left.glb');
useGLTF.preload('/models/hands/right.glb');
