# SPLIT V2.0 — The Realism Update: Phase 00 Architecture Audit & Phased Roadmap

> **Branch:** `v2-realism` (branched cleanly from `main` at commit `8d65550`; V1.1 baseline preserved untouched)  
> **Scope of This Document:** Phase 00 architecture audit, Blender/toolchain verification, character integration strategy, reusable asset inventory, risk analysis, performance budgets, and phased V2.0 implementation roadmap.

---

## 1. Phase 00 Architecture & Asset Audit

### 1.1 Environment & 3D Toolchain
- **Blender:** `D:\Game\Blender\blender.exe` — **Blender 5.3.1** (Release build, Windows x64), bundled **Python 3.13.13**.
- **Verified Add-ons in Blender 5.3.1:**
  - `io_scene_gltf2` (enabled, verified glTF 2.0 / GLB import and export)
  - `bl_ext.user_default.mpfb` (**MPFB — MakeHuman Plugin For Blender** built from source, verified `HumanService` & `MaterialService` operational)
  - `rigify`, `cycles`, `io_scene_fbx`, `io_anim_bvh`, `pose_library`
- **Frontend Stack (`package.json`):** React `18.3.1`, Three.js `0.170.0`, `@react-three/fiber` `8.17.10`, `@react-three/drei` `9.117.3`, GSAP `3.12.5`, Zustand `5.0.2`, TypeScript `5.6.3`, Vite `8.4.2`.
- **Vite Build Split (`vite.config.ts`):** Manual chunks `three-core`, `r3f-drei`, `motion-state` (`gsap` + `zustand`), `react-vendor`. Post-build cleanup strips `dist/dev-classroom` and `dist/dev-hands`.

### 1.2 Production 3D Asset Audit (`public/models/`)
Inspected directly via Blender `io_scene_gltf2` import and filesystem checks:

| Asset Path | File Size | Polygons | Armature / Bones | Embedded Images |
| --- | --- | --- | --- | --- |
| `public/models/hands/left.glb` | `826 KB` | `16,500` | `Armature_R` (`22` bones) | `final_alb_R` (1024), `final_nrm_R` (1024), `skin_roughness` (1024), `sleeve_albedo` (1024), `sleeve_normal` (1024), `nail_albedo` (256) |
| `public/models/hands/right.glb` | `826 KB` | `16,500` | `Armature_L` (`22` bones) | `final_alb_L` (1024), `final_nrm_L` (1024), `skin_roughness` (1024), `sleeve_albedo` (1024), `sleeve_normal` (1024), `nail_albedo` (256) |
| `public/models/classroom/hero_desk_v2.glb` | `547 KB` | `716` | — | `teak_hero_albedo` (1024), `teak_dark_albedo` (1024), `teak_normal` (1024), `teak_roughness` (1024), `notebook_cover_albedo` (512), `ruler_albedo` (256×512) |
| `public/models/classroom/classroom_shell.glb` | `818 KB` | `2,432` | — | `wall_cream_albedo` (512), `wall_grey_dado_albedo` (512), `wall_plaster_*` (512), `cement_floor_*` (512), shared teak maps (1024) |
| `public/models/classroom/classroom_furniture.glb` | `787 KB` | `4,716` | — | Shared teak maps (1024) |
| `public/models/classroom/chalkboard_wall_props.glb` | `978 KB` | `704` | — | `chalkboard_albedo` (2048×1024), `chalkboard_roughness` (1024×512), `clock_dial` (512), `timetable_albedo` (512×640), shared teak maps (1024) |
| `public/models/classroom/kerala_exterior.glb` | `272 KB` | `1,848` | — | `palm_frond_albedo` (512), exterior plaster maps (512) |
| `public/models/classroom/kerala_afternoon_1k.hdr` | `1,401 KB` | — | — | 1K equirectangular HDR environment map |

**Totals (V1.1 Runtime Scene):**
- **Classroom environment + HDRI:** `~4.69 MB` disk payload, `10,416` polygons across 5 modular GLBs.
- **Hands (4 active instances on desk):** `1.61 MB` GLBs, `66,000` polygons total during active gameplay (`16,500 × 4`).

### 1.3 Source Blender Workspace (`assets-dev/`)
- `assets-dev/hands/hand_rigged_v2.blend` (`1,167 KB`) & `build_hand_assets.py` (1,084 lines): Uses MPFB2 `HumanService.create_human(scale=0.1)` + `"default"` rig, baked South Asian medium-brown skin textures (`skin_albedo.png` 2048×2048 baked down to 1024×1024 `skin_final_*`), woven navy sleeve geometry (`Sleeve_L`/`R`, `1,226` polys), and canonical orientation aligned to Three.js hand anchors.
- `assets-dev/classroom/classroom_v2.blend` (`248 KB`) & `build_classroom_assets.py` (505 lines): Modular architectural shell (`ClassroomShell`), hero desk with props (`HeroDesk`), background desks/benches + teacher podium (`ClassroomFurniture`), Malayalam chalkboard/clock/timetable (`ChalkboardWallProps`), and palms/courtyard (`KeralaExterior`).
- `references/classroom/master-reference.png` & `references/hands/hand-model-reference.png`: Approved visual targets.

### 1.4 Current Gameplay, Hand Animation, Camera & Rendering Pipeline
- **Gameplay & AI (`src/game/rules.ts`, `ai.ts`, `solver.ts`, `useGameStore.ts`):** Fully decoupled Best-of-3 engine, strict equal-split rules (`[2, 0] → [1, 1]`, `[4, 0] → [2, 2]`), rollover math, difficulty-specific split turn logic, and deterministic game-state solver. Zero coupling to mesh topology.
- **Hand Rig & Pose Solver (`src/hands/handRig.ts`, `handPoses.ts`, `HandModel.tsx`):**
  - `buildHandRigInstance` extracts 22 MakeHuman bones (`wrist`, `metacarpal4`, `finger1-1..3` through `finger5-1..3`) normalized across left/right sides.
  - Note: `HandNails` material is replaced at runtime with `HandNails_Warm` (`#d69c84`) in `tuneV2Material()`, while `HandSkin` and `UniformSleeve` use tuned GLB textures (`MeshPhysicalMaterial` / `MeshStandardMaterial`).
  - **Identified Optimization Gap:** `HandsGroup.tsx` currently instantiates `createSkinMaterialBundle()` (generating 1024×1024 procedural canvas textures), which `buildHandRigInstance` receives as `_skinMaterial`, `_sleeveMaterial`, `_nailMaterial`, `_buttonMaterial` and **ignores** — causing wasted startup CPU/VRAM allocation.
  - `updateHandRigPose` drives quaternion curl (`X`) and splay (`Z`) per finger for States `0–4` (`5` dev-only) plus subtle sinusoidal idle breathing (`idlePhase`) and `deskLift` vertical clearance.
- **Motion Coordination (`src/hands/animationCoordinator.ts`):** GSAP timelines animate per-hand `HandMotionChannel` offsets (`dx, dy, dz, pitch, yaw, roll`) from `FUTURE_HAND_ANCHORS` (`[±0.24, 0.74, ±0.21]`). Synchronizes exact `onContact`, `onRedistribute`, `onDeskContact`, and `onComplete` callbacks with `audioBridge` and `hapticBridge`.
- **Camera & Cinematics (`src/scene/camera/CameraRig.tsx`, `src/cinematics/cinematicStore.ts`):**
  - 9 `CinematicSequence` states: `opening`, `matchIntro`, `roundIntro`, `split`, `finalAttack`, `victory`, `defeat`, `draw`, `none`.
  - Smooth GSAP rig state interpolation (`px, py, pz, tx, ty, tz, ux, uy, uz, fov`) feeding exponential frame smoothing (`1 - Math.exp(-8 * dt)`) and spatial audio listener updates.
  - **Identified V2 Requirement:** In `HandsGroup.tsx` (line 29), floating hands unmount (`if (screen !== 'playing') return null`) during Main Menu / Opening views. In V2, full-body students should remain seated in the scene during menu/opening shots while keeping clean sightlines in `seated` and `topDown` cameras.
- **Rendering & Lighting (`src/scene/SplitScene.tsx`, `ClassroomLighting.tsx`):**
  - `THREE.ACESFilmicToneMapping` (exposure `0.98`), `PCFSoftShadowMap`, `fogExp2` (`#dfd4be`, `0.015`), DPR capped by `graphicsQuality` & `isMobile` (`[1, 1]` low, `[1, 1.5]` medium/mobile, `[1, 2]` high desktop).
  - Lighting: `hemisphereLight` + shadow-casting sun `directionalLight` (512–2048 shadow map) + soft fill directional light + `ContactShadows` (disabled on `low`) + `Environment` (`kerala_afternoon_1k.hdr`), modulated per cinematic state.

---

## 2. Full-Body Character Integration Architecture

### 2.1 Why Detached Forearms Must Evolve to Skeleton-Driven Upper Body + Analytic IK
In V1.1, `HandModel.tsx` translates each detached hand root (`groupRef.current.position = anchor + ch.{dx,dy,dz}`). On a full-body student character, translating only the root or disconnected wrist would detach the wrist from the forearm mesh.

**Recommended V2 Architecture — Preserving V1.1 Poses & Timings Unchanged:**
1. **Unified MPFB2 Skeleton:** Author both student characters in Blender 5.3.1 using MPFB2 (`HumanService`) with the MakeHuman **Game Engine / Default armature** extended with facial/jaw/eye bones (or lightweight expressive blendshapes/eyelid bones) + full `wrist` and `finger1..5` chains matching `handRig.ts`.
2. **Reuse `handPoses.ts` & `handRig.ts` Untouched:** Keep `FINGER_COUNT_POSES` (`0..5`) and `updateHandRigPose()` driving `wrist`, `metacarpal4`, and all 15 phalanges (`finger1-1..3` .. `finger5-1..3`) using quaternion offsets over the animated/IK rest pose.
3. **Lightweight 2-Bone Analytical Arm IK in Runtime (`useFrame`):**
   - For each player's Left and Right arm (`upperarm` → `lowerarm` → `wrist`), compute the target wrist world position directly from `FUTURE_HAND_ANCHORS[handId]` + `handAnimationCoordinator.getChannel(handId)` (`dx, dy, dz`) and apply wrist `pitch, yaw, roll`.
   - Solve analytical shoulder + elbow hinge angles (with an outward-downward pole vector keeping elbows naturally clear of the desk apron) in `< 0.05 ms` per frame.
   - Blend subtle **upper spine / shoulder anticipation (`spine02/03`, `clavicle.L/R`)** proportional to forward reach distance (`dz`), so deep attacks and `SPLIT` palm contact engage the student's shoulders and torso naturally.
4. **Skeletal Animation Blending Stack (Layered Priority):**
   - **Base Layer (AnimationMixer):** Seated idle breathing, subtle weight shifts, blinking, subtle head look-at tracking toward active hand/opponent, and victory/defeat seated reactions.
   - **Upper-Body Pose/Look Layer:** Additive/weighted chest lean & head turn during `thinking` (`isAiThinking`), `finalAttack`, `victory`, and `defeat`.
   - **Arm IK Layer:** Overrides `clavicle` nudge + `upperarm` + `lowerarm` rotations smoothly toward gameplay wrist coordinates during `playing`.
   - **Finger Articulation Layer:** `updateHandRigPose()` maintains authoritative `0–5` finger counts with `0` ambiguity for gameplay readability.

### 2.2 Seating Alignment, Desk Clearance & Camera Visibility
From inspecting `build_classroom_assets.py` and `types.ts`:
- `HeroDesk` top surface sits at `Y = 0.74m` (`X ∈ [-0.78, +0.78]`, `Z ∈ [-0.44, +0.44]`).
- Under-desk apron drops to `Y = 0.614m`, and the under-desk shelf sits at `Y = 0.56m`.
- **No benches exist around `HeroDesk` yet** (`StudentDesk_0..5` benches begin at `X = ±1.68` or `Z = 2.55`).
- **Required V2 Seating Spec:**
  - Add two hero wooden student benches (`Z ≈ +0.58m` near player, `Z ≈ -0.58m` far player, seat height `Y = 0.44m`) matching `HeroDesk` teak PBR materials.
  - Lower or recess `HeroDesk_Shelf` slightly (or verify knee/thigh bounding box height `≤ 0.54m`) so character knees never intersect the shelf or apron.
  - Calibrate torso height / shoulder reach so elbows rest cleanly just outside/above the `Y = 0.74m` beveled tabletop edge without elbow-to-wood clipping.
- **Top-Down & Seated Camera Occlusion Rule:**
  - In `seated` camera (`[0, 1.44, 1.06]`), the camera looks over the near student's shoulders/between their arms: verify near-player's head/shoulders sit behind/below camera frustum OR shift `seated` camera subtly (`Y ≈ 1.48, Z ≈ 0.86` shoulder-overlook or smooth near-character upper-torso lean-back) so the near character's back of head never blocks the desk!
  - In `topDown` camera (`[0, 2.26, 0.06]`), smoothly hide or fade near-player head/upper-torso meshes (`visible = false` or smooth lean-out) above shoulder height ONLY when `cameraMode === 'topDown'`, keeping both hands & forearms 100% visible with unobstructed top-down finger readability.

---

## 3. Reusable V1.1 Assets & Components

| Category | Reusable as-is or with Minor Tuning | Notes for V2.0 |
| --- | --- | --- |
| **Game Logic & AI** | `src/game/rules.ts`, `ai.ts`, `solver.ts`, `types.ts`, `src/state/useGameStore.ts` | Keep 100% intact; `FUTURE_HAND_ANCHORS` & `DESK_DIMENSIONS` remain single source of truth |
| **Audio & Haptics** | `src/audio/*`, `src/haptics/*` | Preserve MP3 folder structure, `gameEvents.ts` emitters, and contact sync |
| **Hand Pose & Motion** | `src/hands/handPoses.ts`, `animationCoordinator.ts`, `src/state/useHandStore.ts` | Preserve `0–5` pose angles and GSAP attack/split timing contracts |
| **Environment** | `classroom_shell.glb`, `classroom_furniture.glb`, `chalkboard_wall_props.glb`, `kerala_exterior.glb`, `kerala_afternoon_1k.hdr` | Add hero benches, refine material normal/roughness fidelity, and dedupe shared textures |
| **Hero Desk & Props** | `hero_desk_v2.glb`, `SchoolDesk.tsx` (`"designed by aln"` chalk signature) | Keep top dimensions (`1.56 × 0.88`, `topY = 0.74`); adjust shelf clearance if needed for knees |
| **Camera & Cinematics** | `CameraRig.tsx`, `cinematicStore.ts`, `cinematicConfig.ts` | Extend anchors cleanly to frame faces/expressions during intros, wins, and losses |
| **UI & Branding** | `LoadingScreen.tsx`, `MenuOverlay.tsx`, `GameHud.tsx`, `src/styles/global.css`, `src/logo.png` | Preserve layout, settings store, and accessibility shortcuts (`1`/`2`/`S`/`V`/`F`) |

---

## 4. Phased V2.0 Implementation Roadmap

### Phase 01 — Character Concept, Uniform Design & Blender Authoring (`MPFB2`)
- **Scope:** Author two distinct realistic Kerala school student characters in Blender 5.3.1 using MPFB2 (`assets-dev/characters/`): Student A (player / near side) & Student B (computer or P2 / far side), natural medium-brown South Asian skin, distinct hair/faces, crisp navy-blue & cream/white Kerala school uniform shirt/trousers/skirt with realistic fabric folds, collar, pocket, and cuffs.
- **Asset Requirements:**
  - Single unified skinned mesh + clothing + hair per character (minimal material slots: Skin, Eyes/Lashes, Hair, UniformShirt, UniformLower, Nails).
  - Polygon target: `≤ 18,000–22,000` triangles per character (`≤ 44,000` combined for both students vs V1.1's `66,000` floating hand polys!).
  - Joint constraints: Compatible `wrist` and `finger1..5` local axes matching `handRig.ts`, max `4` bone weights per vertex (`export_all_influences=False`), embedded `1024×1024` albedo/normal/roughness maps (`512×512` for eyes/nails).
- **Acceptance Criteria:** Visually inspected multi-angle Blender Cycles/EEVEE renders showing zero clothing skin poke-through, natural seated posture, and clean finger topology on poses `0–4`.

### Phase 02 — Hero Seating Furniture & Classroom Visual Polish
- **Scope:** Add two teak hero student benches at `HeroDesk` (`Z ≈ ±0.58m`, `Y = 0.44m`), ensure under-desk knee clearance, remove redundant `createSkinMaterialBundle()` dead allocations, deduplicate shared PBR textures across classroom GLBs where practical, and enhance subtle surface/shadow grounding around the hero area.
- **Asset & Rendering Requirements:** Preserve `DESK_DIMENSIONS` (`1.56 × 0.88`, `topY = 0.74`) and `"designed by aln"` chalk signature alignment.
- **Performance Target:** Total classroom + furniture GLB payload stays `≤ 4.0 MB` (excl. HDRI).
- **Acceptance Criteria:** Both characters sit cleanly on hero benches with feet grounded, thighs/knees clear of desk shelf, and forearm cuffs resting naturally at desk height without clipping.

### Phase 03 — Skeletal Arm IK, Finger Blending & Gameplay Integration
- **Scope:** Implement `StudentCharacter.tsx` + lightweight 2-bone analytical shoulder→elbow→wrist IK solver (`armIk.ts`) coupled directly to `HandAnimationCoordinator` channels while reusing `handRig.ts` / `handPoses.ts` for exact finger counts `0–4`, selection rings, hover highlights, and click raycasting (`userData.handId` / hand collider meshes or bone-attached hit proxies so clicking a student's forearm doesn't trigger the wrong hand).
- **Technical Requirements:** Exact preservation of `onContact`, `onRedistribute`, `onDeskContact`, `onComplete` timestamps, Best-of-3 round resets, and `1`/`2`/`S` keyboard controls.
- **Acceptance Criteria:** All attacks, rollovers (`5→0, 6→1, 7→2`), prohibited `4v4` feedback, `SPLIT` palm contacts (`[2, 0]`, `[4, 0]`), and `0`-finger closed fists work identically to V1.1 with natural shoulder/elbow follow-through and zero wrist detachment.

### Phase 04 — Expressive Idle, Look-At, Breathing & Match Reaction Animations
- **Scope:** Add idle breathing, subtle blinking, natural gaze tracking (glancing toward selected/attacking hand, opponent hands, or desk), subtle head tilt/nods when computer AI thinks (`isAiThinking`), wince/recoil on losing a hand (`handEliminated`), relieved shrug/micro-smile on surviving or splitting, and distinct seated victory/defeat body language.
- **Acceptance Criteria:** Characters feel alive and attentive throughout menus and gameplay without distracting from finger readability (`60 FPS` stable animation loop on desktop, no GSAP/Three.js allocation churn).

### Phase 05 — V2 Lighting, Material Tuning, Camera Framing & Top-Down Occlusion
- **Scope:** Tune PBR skin sheen/roughness, fabric sheen, eye cornea specular highlights, and warm Kerala afternoon key/fill lighting (`ClassroomLighting.tsx`); refine `CameraRig.tsx` anchors for Opening, Main Menu (showing both students seated casually at the back-row/hero desk), Round Intro (over-the-shoulder/dramatic framing), `SPLIT`, `FinalAttack`, Victory, and Defeat; implement clean `topDown` occlusion handling for near-student head/shoulders.
- **Acceptance Criteria:** Opening/Menu frames both students atmospherically; `Seated` shows crisp opponent expressions + unobstructed desk play; `Top View` stays 100% clear on Desktop & Mobile portrait (`390×844`).

### Phase 06 — Mobile Performance Profiling, Asset Compression & V2.0 Release Validation
- **Scope:** Run `meshoptimizer`/texture sizing optimization on character & environment GLBs (`≤ 1024px` JPEG/PNG or WebP where crisp, shared material dedup), audit draw calls (`≤ 80–110` draw calls), WebGL heap / GPU memory on `low`/`medium`/`high` graphics presets, verify complete `2–0` / `2–1` / draw / `SPLIT` matches across desktop & mobile, and audit build output.
- **Performance Targets:**
  - Desktop (`1280×800`, Medium/High): **55–60 FPS** sustained.
  - Mobile (`390×844` / mid-tier Android & iOS): **30–60 FPS** sustained, zero WebGL context loss, total GLB + HDRI download `≤ 8–10 MB`.
  - Total triangles rendered in gameplay: `≤ 55,000` (down from V1.1's `76,416` despite adding full bodies!).

---

## 5. Key Technical Risks & Mitigations

| Risk | Severity | Impact | Mitigation Strategy |
| --- | --- | --- | --- |
| **Wrist/Forearm Detachment or Unnatural Elbow Flip** | High | Arms twist or break away during cross-desk diagonal attacks (`left → right`) | Use pole-vector-constrained 2-bone analytical IK (`upperarm → lowerarm → wrist`) keeping elbows pointed outward/downward (`Y ≤ shoulderY`) + soft reach clamp within anatomical arm length. |
| **Finger Pose Axis Mismatch vs Full Rig** | High | Fingers curl sideways or deform oddly when attached to full MPFB armature | Export characters from Blender using the exact MakeHuman `"default"` bone roll & orientation conventions verified in `build_hand_assets.py` + `left_rig_report.json`; validate poses `0–5` in a Blender preview render + Three.js preview before integrating. |
| **Raycast Collision Between Hand Hitbox & Body/Desk** | Medium | Clicking or hovering a hand hits forearm/torso or vice versa | Attach dedicated lightweight invisible raycast proxy meshes (or bind mesh-group `userData.handId` strictly to hand/finger zone + raycast layer filtering) so hand selection targets match V1.1 accuracy. |
| **Near-Player Head Blocking `Seated` / `Top View` Camera** | High | Camera sits inside or behind near student's head/hair, obscuring gameplay | Position `seated` camera slightly above/between eye-to-shoulder plane (`Y ≈ 1.48`) + slight forward-lean posture offset or selective upper-body visibility toggle in `topDown`. |
| **Mobile GPU Memory & Skinning Overhead** | Medium | Stutter or context loss on mobile Safari/Chrome from two high-res skinned characters | Cap per-character triangles at `≤ 20k`, limit bone influences (`max 4`), share material/texture instances where safe, disable `ContactShadows` on `low` quality, and keep character texture budgets `≤ 1024px`. |
| **Uncanny Facial Look / Plastic Skin Under ACES Filmic** | Medium | Harsh specular highlights or lifeless eyes break realism | Pair normal/roughness pore maps (`roughness ~0.58–0.68`, low `envMapIntensity ~0.42`) with `sheen`, warm brown melanin base tones, dual-layer sclera/cornea wet highlight, and natural eyelid resting droop. |
| **Animation Blending Conflicts During Slow-Motion Cinematics** | Medium | `finalAttack` (`0.25x`) or `split` (`0.42x`) timing drifts out of sync with facial/torso reactions | Drive facial/torso reaction intensity from a shared `cinematicTimeScale` factor (`0.25x` / `0.42x` / `1.0x`) rather than fixed wall-clock timers. |

---

## 6. Global Performance & Quality Targets (V2.0 Exit Criteria)
1. **Gameplay Parity:** 100% parity with V1.1 Best-of-3 rules, Easy/Medium/Hard AI & solver, equal-split restrictions, attack rollover (`5→0, 6→1, 7→2`), forbidden `4v4`, keyboard shortcuts (`1`/`2`/`S`/`V`/`F`), audio MP3s, and mobile haptics.
2. **Poly & Draw-Call Budget:** Active scene triangles `≤ 55,000` (hero characters + classroom); draw calls `≤ 110`.
3. **Asset Size Budget:** Combined `public/models/` payload `≤ 9 MB` (target `~6.5–8.5 MB` including HDRI).
4. **Frame Pacing:** Zero per-frame GC allocations inside `useFrame`, zero WebGL shader recompilations mid-round, `0` console/page errors.
