import math
import os
import bpy
from mathutils import Vector

BASE_DIR = r"d:\Game\SPLIT\assets-dev\classroom"
BLEND_PATH = os.path.join(BASE_DIR, "classroom_v2.blend")
HAND_BLEND_PATH = r"d:\Game\SPLIT\assets-dev\hands\hand_rigged_v2.blend"
RENDER_DIR = os.path.join(BASE_DIR, "renders")
os.makedirs(RENDER_DIR, exist_ok=True)


def setup_eevee_and_lighting():
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items] else "BLENDER_EEVEE"
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 720
    scene.render.resolution_percentage = 100
    scene.view_settings.view_transform = "AgX" if "AgX" in [i.identifier for i in scene.view_settings.bl_rna.properties["view_transform"].enum_items] else "Filmic"
    scene.view_settings.exposure = 0.15

    # Warm late-afternoon sun entering through left windows (-X)
    sun_data = bpy.data.lights.new("KeralaSun", type="SUN")
    sun_data.energy = 4.8
    sun_data.color = (1.0, 0.87, 0.68)
    sun_data.angle = math.radians(1.8)
    sun_obj = bpy.data.objects.new("KeralaSun", sun_data)
    sun_obj.location = (-8.0, 0.5, 4.5)
    direction = Vector((1.0, 0.25, -0.45)).normalized()
    sun_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(sun_obj)

    # Soft window sky bounce area lights
    for idx, yc in enumerate([-0.35, 2.55]):
        area = bpy.data.lights.new(f"WinBounce_{idx}", type="AREA")
        area.shape = "RECTANGLE"
        area.size = 2.0
        area.size_y = 1.6
        area.energy = 65.0
        area.color = (0.86, 0.92, 1.0)
        a_obj = bpy.data.objects.new(f"WinBounce_{idx}", area)
        a_obj.location = (-3.45, yc, 1.95)
        a_obj.rotation_euler = Vector((1.0, 0.0, -0.15)).to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(a_obj)

    # Subtle warm classroom ambient fill
    world = bpy.data.worlds.new("KeralaWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.86, 0.92, 0.98, 1.0)
        bg.inputs["Strength"].default_value = 1.25


def render_view(cam_obj, pos_three, target_three, filename, lens=32):
    # Convert Three.js (X, Y_up, Z) -> Blender (X, -Z, Y_up)
    bx, by, bz = pos_three[0], -pos_three[2], pos_three[1]
    tx, ty, tz = target_three[0], -target_three[2], target_three[1]
    cam_obj.location = (bx, by, bz)
    cam_obj.data.lens = lens
    direction = Vector((tx - bx, ty - by, tz - bz)).normalized()
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.render.filepath = os.path.join(RENDER_DIR, filename)
    bpy.ops.render.render(write_still=True)
    print("RENDERED_CLASSROOM:", filename)


def main():
    bpy.ops.wm.open_mainfile(filepath=BLEND_PATH)
    setup_eevee_and_lighting()

    cam_data = bpy.data.cameras.new("PreviewCam")
    cam_obj = bpy.data.objects.new("PreviewCam", cam_data)
    bpy.context.scene.collection.objects.link(cam_obj)
    bpy.context.scene.camera = cam_obj

    # 1. Wide classroom view
    render_view(cam_obj, (1.65, 1.62, 2.35), (-0.35, 1.18, -1.6), "wide_classroom.png", lens=26)
    # 1b. Main Menu perspective (lower, intimate master-reference composition)
    render_view(cam_obj, (0.68, 1.02, 0.72), (-0.28, 1.06, -1.85), "main_menu.png", lens=24)
    # 2. Window-side perspective
    render_view(cam_obj, (-2.1, 1.58, 1.4), (-3.7, 1.72, -1.1), "window_side.png", lens=28)
    # 3. Chalkboard close-up
    render_view(cam_obj, (0.20, 1.85, -1.6), (0.20, 1.85, -4.85), "chalkboard_closeup.png", lens=36)
    # 4. Hero desk close-up
    render_view(cam_obj, (0.48, 1.15, 0.88), (0.0, 0.75, 0.0), "desk_closeup.png", lens=38)
    # 5. Seated gameplay camera
    render_view(cam_obj, (0.0, 1.46, 1.32), (0.0, 0.72, -0.08), "seated_gameplay.png", lens=36)
    # 6. Top-down gameplay camera
    render_view(cam_obj, (0.0, 2.26, 0.06), (0.0, 0.74, 0.0), "topdown_gameplay.png", lens=36)


if __name__ == "__main__":
    main()
