import { useEffect } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import { useSceneStore } from '../../state/useSceneStore';
import { forEachTexture, SCENERY_LAYER } from './scenery';

/** Background tabs get no animation frames, so do not depend on them alone. */
const nextFrame = () =>
  new Promise<void>((resolve) => {
    requestAnimationFrame(() => resolve());
    setTimeout(resolve, 100);
  });

/**
 * Does all the slow graphics work behind the loading screen, in small pieces, so the page keeps
 * moving and nothing is left to stutter over once the intro starts. Drawing begins after it.
 */
export function SceneWarmup({ onReady }: { onReady: () => void }) {
  const get = useThree((s) => s.get);

  useEffect(() => {
    let isCancelled = false;
    const { setLoadingProgress, setSceneReady } = useSceneStore.getState();

    const run = async () => {
      const { gl, scene, camera } = get();
      camera.layers.enable(SCENERY_LAYER);
      // Let the components' own effects finish setting up materials
      await nextFrame();

      // The graphics driver builds the shaders on its own threads where it can
      await Promise.race([
        gl.compileAsync(scene, camera),
        new Promise((resolve) => setTimeout(resolve, 6000)),
      ]);
      if (isCancelled) return;
      setLoadingProgress(0.75);

      const textures = new Set<THREE.Texture>();
      const sources = new Set<THREE.Texture['source']>();
      forEachTexture(scene, (texture) => {
        if (texture.image && !sources.has(texture.source)) {
          sources.add(texture.source);
          textures.add(texture);
        }
      });
      let done = 0;
      for (const texture of textures) {
        gl.initTexture(texture);
        done += 1;
        setLoadingProgress(0.75 + 0.2 * (done / textures.size));
        await nextFrame();
        if (isCancelled) return;
      }

      // Draw everything once, hidden or off screen included, so no cut meets anything new
      const restore: (() => void)[] = [];
      scene.traverse((obj) => {
        const { visible, frustumCulled } = obj;
        if (visible && !frustumCulled) return;
        restore.push(() => {
          obj.visible = visible;
          obj.frustumCulled = frustumCulled;
        });
        obj.visible = true;
        obj.frustumCulled = false;
      });
      gl.shadowMap.needsUpdate = true;
      gl.render(scene, camera);
      restore.forEach((undo) => undo());
      gl.shadowMap.needsUpdate = true;
      setLoadingProgress(1);

      onReady();
      // A few real frames under the loading screen before it lifts
      for (let i = 0; i < 6; i++) await nextFrame();
      if (!isCancelled) setSceneReady(true);
    };

    void run().catch((error) => {
      console.warn('Scene warm-up failed; starting without it.', error);
      if (isCancelled) return;
      onReady();
      setSceneReady(true);
    });
    return () => {
      isCancelled = true;
    };
  }, [get, onReady]);

  return null;
}
