import { ContactShadows, Environment, Lightformer } from '@react-three/drei';
import { DESK_DIMENSIONS } from '../../game/types';
import { useAppStore } from '../../state/useAppStore';

interface ClassroomLightingProps {
  isMobile: boolean;
}

export function ClassroomLighting({ isMobile }: ClassroomLightingProps) {
  const graphicsQuality = useAppStore((s) => s.graphicsQuality);

  const shadowMapSize =
    graphicsQuality === 'low'
      ? 512
      : graphicsQuality === 'medium'
        ? 1024
        : isMobile
          ? 1024
          : 2048;

  return (
    <>
      {/* Balanced afternoon sky & cement-floor bounce fill */}
      <hemisphereLight args={['#dce8f2', '#827664', 0.72]} />

      {/* Restrained ambient fill */}
      <ambientLight intensity={0.22} color="#f7f2e8" />

      {/* Natural late-afternoon sunlight streaming through left barred windows */}
      <directionalLight
        position={[-5.6, 4.3, 1.9]}
        intensity={2.05}
        color="#ffebd0"
        castShadow
        shadow-mapSize-width={shadowMapSize}
        shadow-mapSize-height={shadowMapSize}
        shadow-camera-near={1}
        shadow-camera-far={18}
        shadow-camera-left={-4.2}
        shadow-camera-right={4.2}
        shadow-camera-top={3.6}
        shadow-camera-bottom={-3.6}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
      />

      {/* Cool-neutral interior bounce fill */}
      <directionalLight position={[4.5, 3.0, -2.5]} intensity={0.44} color="#d6e2ee" />

      {/* Grounded contact shadows on the hero desk surface */}
      {graphicsQuality !== 'low' && (
        <ContactShadows
          position={[0, DESK_DIMENSIONS.topY + 0.001, 0]}
          opacity={0.34}
          scale={2.4}
          blur={2.1}
          far={0.65}
          resolution={graphicsQuality === 'high' && !isMobile ? 512 : 256}
          color="#24160b"
        />
      )}

      {/* Procedural classroom environment reflections */}
      <Environment resolution={graphicsQuality === 'high' ? 256 : 128}>
        <Lightformer
          form="rect"
          intensity={2.0}
          color="#f7ebd6"
          scale={[6, 3, 1]}
          position={[-5, 2.5, 0]}
          rotation={[0, Math.PI / 2, 0]}
        />
        <Lightformer
          form="rect"
          intensity={0.85}
          color="#dce8f4"
          scale={[8, 8, 1]}
          position={[0, 6, 0]}
          rotation={[Math.PI / 2, 0, 0]}
        />
        <Lightformer
          form="rect"
          intensity={0.55}
          color="#c8d6e6"
          scale={[5, 3, 1]}
          position={[5, 2, -2]}
          rotation={[0, -Math.PI / 2, 0]}
        />
      </Environment>
    </>
  );
}
