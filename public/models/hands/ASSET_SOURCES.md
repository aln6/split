# Hand Asset Sources & Licensing

- **Base mesh and rig:** MakeHuman / MPFB2, CC0 1.0 Universal (22-bone hand and forearm skeleton).
- **Skin, nails, sleeves and buttons:** made for SPLIT in Blender by `assets-dev/stage1/05_build_hands.py`.
- **Files:** each GLB holds one hand plus two sleeves. `SleeveNear` runs straight out of frame for the viewer's own arms; `SleeveFar` bends up for the opponent. The game keeps one and removes the other at load.
- `LICENSE.md` covers the earlier WebXR hand models, which are no longer shipped (kept in `assets-dev/hands/backup-webxr`).
