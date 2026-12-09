# SPLIT — Two Hands. One Winner. (v1.0.0)

A tactile 3D browser strategy game inspired by childhood classroom finger games ("Chopsticks"), set inside a sunlit traditional Kerala school classroom.

---

## Setup & Development

```bash
npm install
npm run dev
```

Open `http://localhost:5173/` in a modern WebGL2-capable desktop or mobile browser.

### Development-Only Preview Routes (`npm run dev` only)
- `?preview=hand` — Production hand rig & pose inspector (`0–5`)
- `?preview=hand-v2` — Standalone V2 GLB hand inspector
- `?preview=classroom-v2` — Standalone Kerala classroom V2 camera inspector

---

## Production Build & Static Deployment

```bash
npm run build
npm run preview
```

- `npm run build` outputs the static production bundle to `dist/` (automatically excluding `dev-classroom/` and `dev-hands/` development assets).
- Deploy the `dist/` directory to any static host (Vercel, Netlify, Cloudflare Pages, GitHub Pages, or Nginx/S3). No backend or database is required.

---

## Replacing Audio Files

All music, classroom ambience, and sound effects are loaded from `public/audio/` using fixed filenames. You can drop in replacement `.mp3` files (`44.1 kHz`, `192 kbps` recommended) without modifying any source code—see [public/audio/README.md](public/audio/README.md) for the complete file list.

After replacing any `.mp3` in `public/audio/`, re-run `npm run build` and redeploy `dist/`.

---

## Version 1.0.0 Changelog

- **Core Gameplay**: Authoritative Turn/Attack/Rollover (`mod 5`), `4-vs-4` prohibition, strict Equal Split revival (`[2,0] → [1,1]`, `[4,0] → [2,2]`), and 3-fold repetition draw rules.
- **Computer Opponent**: Easy, Medium (bounded tactical search), and Hard (retrograde game-state graph solver + history-aware search).
- **3D Hands & Animations**: Blender-authored CC0 MakeHuman V2 anatomical hands with 22-bone skeleton, warm keratin nails, navy-blue woven uniform sleeves, physical attack trajectories, and palm-contact SPLIT animations.
- **Kerala Classroom Environment**: Aged cream lime-plaster & grey dado walls, barred wooden windows, Malayalam chalkboard, wall clock, timetable, worn dark-teak furniture, hero desk props, exterior coconut palms, HDRI lighting, sun shafts, and dust motes.
- **Audio & Cinematics**: File-based MP3 audio system with spatial SFX, menu/gameplay crossfading, compressor-protected mix boost, and GSAP Opening, Match Intro, SPLIT, Victory, Defeat, and Draw cinematics.

---

## Known Limitations & Deferred v1.1 Improvements

- **Known Limitations**:
  - `three-core` JS chunk is `~688 kB` minified (`~178 kB` gzip) as a single Three.js bundle.
  - Automated headless browser validation cannot click individual 3D hand meshes on `<canvas>`, so live in-match 3D hand clicks require manual verification.
- **Deferred v1.1**:
  - Keyboard shortcuts for hand selection/targeting, optional depth-of-field on menu/result screens, and KTX2/Draco mesh compression.

---

## Third-Party Asset Licenses & Attribution

- **3D Hand Base Mesh & Rig**: MakeHuman / MPFB2 (`v2.0.18`) — **CC0 1.0 Universal**.
- **Classroom PBR Textures & Afternoon Sky HDRI**: Poly Haven (`dark_wood`, `painted_plaster_wall`, `concrete_floor_02`, `kloofendal_48d_partly_cloudy_puresky`) — **CC0 1.0 Universal**.
- **Runtime Libraries**: Three.js, React, React Three Fiber, Drei, GSAP, Zustand — MIT / respective open-source licenses.
