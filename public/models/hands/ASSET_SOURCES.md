# Hand Asset Sources & Licensing

## Source
- **Package**: `@webxr-input-profiles/assets@1.0.20`
- **Profile**: `generic-hand` (`dist/profiles/generic-hand/left.glb` and `right.glb`)
- **License**: MIT License (Copyright (c) 2019 Amazon) — see [LICENSE.md](./LICENSE.md)

## Asset Specifications
- **Geometry**: 1,360 vertices / 2,314 triangles per hand (`SkinnedMesh` with `TEXCOORD_0` UVs).
- **Skeleton**: 25 anatomical WebXR hand joints (`wrist`, `thumb-*`, `index-finger-*`, `middle-finger-*`, `ring-finger-*`, `pinky-finger-*`).
- **Runtime Modifications**:
  - Flat WebXR sibling joint nodes are re-parented at load time into anatomical parent-child bone chains (`wrist -> metacarpal -> proximal -> intermediate -> distal -> tip`) while preserving bind-pose `boneInverses`.
  - Procedural `CanvasTexture` skin albedo, roughness, and micro-bump maps are applied.
  - A tapered partial forearm and subtle dorsal fingernail plates are attached to the `wrist` and `*-phalanx-distal` bones respectively.
