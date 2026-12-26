# Stage 1 art pipeline

Run in order from the repo root (`blender` = your Blender 5.3 executable):

1. `python assets-dev/stage1/01_desk_masks.py` - carvings, ink and scratches (needs Pillow)
2. `blender -b --factory-startup --python assets-dev/stage1/02_desk_textures.py` - teak textures
3. `blender -b --factory-startup --python assets-dev/stage1/03_build_scene_glbs.py` - desk, props, merged classroom
4. `blender -b --python assets-dev/stage1/05_build_hands.py` - hands and sleeves
5. `blender -b --factory-startup --python assets-dev/stage1/06_menu_props.py` - tiffin, chaya, manchadi, umbrella
6. `python assets-dev/stage1/07_window_view.py` - coconut grove outside the windows
7. `blender -b --python assets-dev/stage1/08_card_art.py -- all` - home screen card pictures (rerun if hands or desk change)
8. `python assets-dev/stage1/04_compress_glbs.py public/models/classroom/*.glb public/models/hands/*.glb`

Step 3 reads the untouched originals in `assets-dev/classroom/baseline-v1`.
