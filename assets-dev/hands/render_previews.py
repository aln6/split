import os
import math
import bpy
from mathutils import Vector, Quaternion

OUT_DIR = r"D:\Game\SPLIT\assets-dev\hands"
RENDER_DIR = os.path.join(OUT_DIR, "renders")
os.makedirs(RENDER_DIR, exist_ok=True)


def reset_armature_pose(armature):
    for pb in armature.pose.bones:
        pb.rotation_mode = "QUATERNION"
        pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)


def apply_hand_pose(armature, pose_id, side_suffix="R", set_root_transform=True):
    """Apply pose_id ('neutral' or 0..5) to the MakeHuman default hand rig."""
    reset_armature_pose(armature)
    if pose_id == "neutral":
        if set_root_transform and armature.parent:
            armature.parent.location = (0.0, 0.0, 0.0)
            armature.parent.rotation_euler = (0.0, 0.0, 0.0)
        bpy.context.view_layer.update()
        return

    splay_sign = 1.0 if side_suffix == "R" else -1.0

    # (curl1, curl2, curl3, splay1) -> +ang curls palmarly (-Y)
    TUCKED_THUMB = (0.36, 0.56, 0.44, 0.88)
    FIST_THUMB = (0.44, 0.52, 0.34, 0.64)
    EXT_THUMB = (-0.38, -0.06, -0.04, 0.48)

    def ext(splay=0.0):
        return (0.04, 0.06, 0.04, splay)

    def curl(splay=0.0, tight=1.0):
        return (1.44 * tight, 1.60 * tight, 1.04 * tight, splay)

    POSES = {
        0: {
            "finger1": FIST_THUMB,
            "finger2": curl(-0.02, 0.98),
            "finger3": curl(0.02, 1.00),
            "finger4": curl(0.06, 1.02),
            "finger5": curl(0.14, 1.03),
        },
        1: {
            "finger1": TUCKED_THUMB,
            "finger2": ext(0.03),
            "finger3": curl(0.03, 1.00),
            "finger4": curl(0.08, 1.02),
            "finger5": curl(0.16, 1.03),
        },
        2: {
            "finger1": TUCKED_THUMB,
            "finger2": ext(0.08),
            "finger3": ext(-0.04),
            "finger4": curl(0.08, 1.02),
            "finger5": curl(0.16, 1.03),
        },
        3: {
            "finger1": TUCKED_THUMB,
            "finger2": ext(0.09),
            "finger3": ext(0.01),
            "finger4": ext(-0.07),
            "finger5": curl(0.16, 1.03),
        },
        4: {
            "finger1": TUCKED_THUMB,
            "finger2": ext(0.10),
            "finger3": ext(0.03),
            "finger4": ext(-0.04),
            "finger5": ext(-0.10),
        },
        5: {
            "finger1": EXT_THUMB,
            "finger2": ext(0.12),
            "finger3": ext(0.03),
            "finger4": ext(-0.04),
            "finger5": ext(-0.12),
        },
    }

    spec = POSES[pose_id]
    for fkey, (c1, c2, c3, spl) in spec.items():
        for idx, ang in enumerate((c1, c2, c3), start=1):
            bname = f"{fkey}-{idx}.{side_suffix}"
            if bname not in armature.pose.bones:
                continue
            pb = armature.pose.bones[bname]
            q_curl = Quaternion((1.0, 0.0, 0.0), ang)
            if idx == 1 and spl != 0.0:
                q_splay = Quaternion((0.0, 0.0, 1.0), spl * splay_sign)
                pb.rotation_quaternion = q_splay @ q_curl
            else:
                pb.rotation_quaternion = q_curl

    if set_root_transform and armature.parent:
        desk_lifts = {0: 0.046, 1: 0.043, 2: 0.043, 3: 0.043, 4: 0.012, 5: 0.0}
        armature.parent.rotation_mode = "XYZ"
        armature.parent.location = (0.0, desk_lifts.get(pose_id, 0.0), 0.0)
        armature.parent.rotation_euler = (0.0, 0.0, 0.0)

    bpy.context.view_layer.update()


def setup_classroom_validation_scene():
    """Set up a realistic Kerala wooden desk + natural window sunlight validation environment."""
    scene = bpy.context.scene
    scene.render.engine = (
        "BLENDER_EEVEE_NEXT"
        if "BLENDER_EEVEE_NEXT" in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items
        else "BLENDER_EEVEE"
    )
    scene.render.resolution_x = 1024
    scene.render.resolution_y = 768

    # Worn wooden school desk plane at y = -0.025 (with procedural wood grain + roughness)
    bpy.ops.mesh.primitive_plane_add(size=2.4, location=(0, -0.025, 0), rotation=(math.pi / 2, 0, 0))
    desk = bpy.context.active_object
    desk.name = "ValidationDesk"
    dmat = bpy.data.materials.new("KeralaDeskWood")
    dmat.use_nodes = True
    nt = dmat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    tex_coord = nt.nodes.new("ShaderNodeTexCoord")
    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (2.5, 14.0, 1.0)
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 6.0
    noise.inputs["Detail"].default_value = 8.0
    noise.inputs["Roughness"].default_value = 0.65
    noise.inputs["Distortion"].default_value = 1.6
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.25
    ramp.color_ramp.elements[0].color = (0.065, 0.032, 0.014, 1.0)
    ramp.color_ramp.elements[1].position = 0.78
    ramp.color_ramp.elements[1].color = (0.165, 0.088, 0.038, 1.0)
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.14
    bump.inputs["Distance"].default_value = 0.002

    nt.links.new(tex_coord.outputs["Object"], mapping.inputs["Vector"])
    nt.links.new(mapping.outputs["Vector"], noise.inputs["Vector"])
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    bsdf.inputs["Roughness"].default_value = 0.64
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    desk.data.materials.append(dmat)

    # Subtle classroom chalkboard/wall backdrop far behind desk
    bpy.ops.mesh.primitive_plane_add(size=4.0, location=(0, 0.6, 1.2), rotation=(0, 0, 0))
    wall = bpy.context.active_object
    wall.name = "ClassroomBackdrop"
    wmat = bpy.data.materials.new("ChalkboardBackdrop")
    wmat.use_nodes = True
    wbsdf = wmat.node_tree.nodes.get("Principled BSDF")
    wbsdf.inputs["Base Color"].default_value = (0.045, 0.068, 0.052, 1.0)
    wbsdf.inputs["Roughness"].default_value = 0.92
    wall.data.materials.append(wmat)

    world = bpy.data.worlds.new("ClassroomWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs[0].default_value = (0.12, 0.10, 0.085, 1.0)
    bg.inputs[1].default_value = 0.85

    # Natural golden-hour window sunlight + cool classroom sky fill + warm wood bounce
    for name, energy, color, loc, target in [
        ("WindowSun", 14.0, (1.0, 0.92, 0.80), (-0.75, 0.85, 0.35), (0, 0, -0.06)),
        ("SkyFill", 10.0, (0.78, 0.88, 1.0), (0.65, 0.55, -0.45), (0, 0, -0.06)),
        ("DeskBounce", 5.5, (0.90, 0.66, 0.44), (0.0, -0.45, -0.06), (0, 0, -0.06)),
    ]:
        ldata = bpy.data.lights.new(name, type="AREA")
        ldata.energy = energy
        ldata.color = color
        ldata.size = 0.75
        lobj = bpy.data.objects.new(name, ldata)
        scene.collection.objects.link(lobj)
        lobj.location = loc
        lobj.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()

    cam_data = bpy.data.cameras.new("RenderCam")
    cam_data.lens = 45
    cam_obj = bpy.data.objects.new("RenderCam", cam_data)
    scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj
    return cam_obj, desk, wall


def render_view(cam_obj, loc, target, filename, lens=45):
    cam_obj.data.lens = lens
    cam_obj.location = loc
    direction = Vector(target) - Vector(loc)
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    out_path = os.path.join(RENDER_DIR, filename)
    bpy.context.scene.render.filepath = out_path
    bpy.ops.render.render(write_still=True)
    print("RENDERED:", out_path)


def set_hand_visible(rig, visible):
    rig.hide_render = not visible
    for ch in rig.children:
        ch.hide_render = not visible


def main():
    bpy.ops.wm.open_mainfile(filepath=os.path.join(OUT_DIR, "hand_rigged_v2.blend"))
    r_rig = bpy.data.objects["Armature_R"]
    l_rig = bpy.data.objects["Armature_L"]
    cam_obj, desk, wall = setup_classroom_validation_scene()

    set_hand_visible(l_rig, False)

    # 1. Neutral + All 6 poses
    apply_hand_pose(r_rig, "neutral", "R")
    render_view(cam_obj, (0.14, 0.24, -0.22), (0.0, 0.0, -0.04), "neutral.png")

    for p in range(6):
        apply_hand_pose(r_rig, p, "R")
        render_view(cam_obj, (0.06, 0.38, -0.28), (0.0, 0.01, -0.04), f"pose_{p}.png", lens=40)

    # 2. Closed fist close-up (Pose 0)
    apply_hand_pose(r_rig, 0, "R")
    render_view(cam_obj, (0.08, 0.16, -0.22), (0.0, 0.02, -0.06), "closeup_fist.png", lens=55)

    # 3. Top, Side, Palm views (Pose 5)
    apply_hand_pose(r_rig, 5, "R")
    render_view(cam_obj, (0.0, 0.42, -0.05), (0.0, 0.0, -0.05), "view_top.png", lens=40)
    render_view(cam_obj, (0.24, 0.07, -0.05), (0.0, 0.0, -0.05), "view_side.png", lens=45)

    desk.hide_render = True
    wall.hide_render = True
    render_view(cam_obj, (0.02, -0.34, -0.05), (0.0, 0.0, -0.05), "view_palm.png", lens=42)
    desk.hide_render = False
    wall.hide_render = False

    # 4. Macro close-ups: nails/knuckles & sleeve/cuff
    render_view(cam_obj, (0.02, 0.15, -0.15), (0.0, 0.0, -0.11), "closeup_nails_knuckles.png", lens=70)
    render_view(cam_obj, (0.15, 0.13, 0.10), (0.0, 0.01, 0.04), "closeup_sleeve_wrist.png", lens=60)

    # 5. Refined Palm-to-Palm Contact (Equal Split) — angled arms, flush palms, no sleeve overlap
    set_hand_visible(l_rig, True)
    apply_hand_pose(r_rig, 5, "R", set_root_transform=False)
    apply_hand_pose(l_rig, 5, "L", set_root_transform=False)
    r_root = r_rig.parent
    l_root = l_rig.parent
    r_root.rotation_mode = "ZXY"
    l_root.rotation_mode = "ZXY"
    # Angle each forearm outward ~22 deg so sleeves stay separated while palms meet flush at X=0
    r_root.location = (0.015, 0.08, 0.02)
    r_root.rotation_euler = (math.radians(82), math.radians(-22), math.radians(-90))
    l_root.location = (-0.015, 0.08, 0.02)
    l_root.rotation_euler = (math.radians(82), math.radians(22), math.radians(90))
    render_view(cam_obj, (0.0, 0.16, -0.44), (0.0, 0.12, -0.02), "palm_contact.png", lens=45)

    # 6. Gameplay-style Seated & Top-Down previews (player [1, 2] vs opponent [1, 0])
    # Reuse R and L as player right/left hands resting on the Kerala desk
    apply_hand_pose(r_rig, 2, "R", set_root_transform=False)
    apply_hand_pose(l_rig, 1, "L", set_root_transform=False)
    r_root.rotation_mode = "XYZ"
    l_root.rotation_mode = "XYZ"
    r_root.location = (0.14, 0.043, 0.04)
    r_root.rotation_euler = (0.0, 0.0, 0.0)
    l_root.location = (-0.14, 0.043, 0.04)
    l_root.rotation_euler = (0.0, 0.0, 0.0)
    render_view(cam_obj, (0.0, 0.34, 0.36), (0.0, 0.02, -0.06), "gameplay_seated.png", lens=36)
    render_view(cam_obj, (0.0, 0.56, 0.02), (0.0, 0.0, -0.04), "gameplay_topdown.png", lens=38)


if __name__ == "__main__":
    main()
