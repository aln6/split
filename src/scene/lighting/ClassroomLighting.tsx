import { ContactShadows, Environment } from '@react-three/drei';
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
      : graphicsQuality === 'medium' || isMobile
        ? 1024
        : 2048;

  return (
    <>
      <hemisphereLight args={['#dce8f5', '#8f7254', 0.65]} />

      <directionalLight
        position={[-9.2, 4.6, 2.2]}
        intensity={3.1}
        color="#ffd89e"
        castShadow
        shadow-mapSize-width={shadowMapSize}
        shadow-mapSize-height={shadowMapSize}
        shadow-camera-near={1}
        shadow-camera-far={24}
        shadow-camera-left={-4.8}
        shadow-camera-right={4.8}
        shadow-camera-top={4.8}
        shadow-camera-bottom={-4.8}
        shadow-bias={-0.0001}
        shadow-normalBias={0.025}
        shadow-radius={2.5}
      />

      <directionalLight position={[3.2, 2.4, 2.2]} intensity={0.38} color="#fff0d8" />

      {graphicsQuality !== 'low' && (
        <ContactShadows
          position={[0, DESK_DIMENSIONS.topY + 0.001, 0]}
          opacity={0.38}
          scale={2.2}
          blur={1.8}
          far={0.55}
          resolution={graphicsQuality === 'high' && !isMobile ? 512 : 256}
          color="#24160b"
        />
      )}

      <Environment files="/models/classroom/kerala_afternoon_1k.hdr" environmentIntensity={0.62} />
    </>
  );
}
