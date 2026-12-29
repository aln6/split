import * as THREE from 'three';

/** The room and desk. Kept off the default layer so hand shadows and taps never have to visit them. */
export const SCENERY_LAYER = 2;

export function markScenery(root: THREE.Object3D): void {
  root.traverse((obj) => {
    // Lights and groups pass through; only things that are drawn matter
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Points) obj.layers.set(SCENERY_LAYER);
  });
}

const TEXTURE_SLOTS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap'] as const;

export function forEachTexture(root: THREE.Object3D, visit: (texture: THREE.Texture) => void): void {
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    for (const material of Array.isArray(obj.material) ? obj.material : [obj.material]) {
      for (const slot of TEXTURE_SLOTS) {
        const texture = (material as unknown as Record<string, THREE.Texture | null | undefined>)[slot];
        if (texture) visit(texture);
      }
    }
  });
}

const sharedSources = new Map<string, THREE.Texture['source']>();

/** The same wood and plaster pictures are packed into several models: upload each only once. */
export function shareTextures(root: THREE.Object3D): void {
  forEachTexture(root, (texture) => {
    const image = texture.image as { width?: number; height?: number } | undefined;
    if (!texture.name || !image?.width) return;
    const key = `${texture.name}:${image.width}x${image.height}`;
    const shared = sharedSources.get(key);
    if (shared) texture.source = shared;
    else sharedSources.set(key, texture.source);
  });
}
