import math
import os
import bpy
import bmesh
from mathutils import Vector, Euler

BASE_DIR = r"d:\Game\SPLIT\assets-dev\classroom"
TEX_DIR = os.path.join(BASE_DIR, "textures")
OUT_GLB_DIR = r"d:\Game\SPLIT\public\dev-classroom"
os.makedirs(OUT_GLB_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def get_or_create_collection(name):
    if name in bpy.data.collections:
        return bpy.data.collections[name]
    col = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(col)
    return col


def link_obj(obj, col):
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    col.objects.link(obj)


def load_tex(filename, colorspace="sRGB"):
    path = os.path.join(TEX_DIR, filename)
    img = bpy.data.images.load(path, check_existing=True)
    img.colorspace_settings.name = colorspace
    return img


def make_pbr_mat(name, base_color=(0.5, 0.5, 0.5, 1.0), tex_file=None, rough=0.75, rough_file=None, normal_file=None, alpha_clip=False):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = rough
    if tex_file:
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = load_tex(tex_file, "sRGB")
        nt.links.new(t.outputs["Color"], bsdf.inputs["Base Color"])
        if alpha_clip:
            nt.links.new(t.outputs["Alpha"], bsdf.inputs["Alpha"])
            mat.blend_method = "CLIP"
    else:
        bsdf.inputs["Base Color"].default_value = base_color

    if rough_file:
        rt = nt.nodes.new("ShaderNodeTexImage")
        rt.image = load_tex(rough_file, "Non-Color")
        nt.links.new(rt.outputs["Color"], bsdf.inputs["Roughness"])

    if normal_file:
        nmt = nt.nodes.new("ShaderNodeTexImage")
        nmt.image = load_tex(normal_file, "Non-Color")
        nrm_node = nt.nodes.new("ShaderNodeNormalMap")
        nrm_node.inputs["Strength"].default_value = 0.75
        nt.links.new(nmt.outputs["Color"], nrm_node.inputs["Color"])
        nt.links.new(nrm_node.outputs["Normal"], bsdf.inputs["Normal"])

    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def create_box(name, size_xyz, loc_xyz, mat, col, bevel=0.0, rot_euler=(0, 0, 0), uv_scale=(1.0, 1.0)):
    sx, sy, sz = size_xyz
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=bm.verts)
    if bevel > 0.0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=2, affect="EDGES")
    uv_layer = bm.loops.layers.uv.new("UVMap")
    for f in bm.faces:
        n = f.normal
        for loop in f.loops:
            co = loop.vert.co
            if abs(n.z) > 0.7:
                u = (co.x / max(0.01, sx) + 0.5) * uv_scale[0]
                v = (co.y / max(0.01, sy) + 0.5) * uv_scale[1]
            elif abs(n.x) > 0.7:
                u = (co.y / max(0.01, sy) + 0.5) * uv_scale[0]
                v = (co.z / max(0.01, sz) + 0.5) * uv_scale[1]
            else:
                u = (co.x / max(0.01, sx) + 0.5) * uv_scale[0]
                v = (co.z / max(0.01, sz) + 0.5) * uv_scale[1]
            loop[uv_layer].uv = (u, v)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc_xyz
    obj.rotation_euler = rot_euler
    obj.data.materials.append(mat)
    link_obj(obj, col)
    return obj


def create_clock_face(name, radius, depth, loc_xyz, mat, col):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=32, radius1=radius, radius2=radius, depth=depth)
    uv_layer = bm.loops.layers.uv.new("UVMap")
    for f in bm.faces:
        for loop in f.loops:
            co = loop.vert.co
            loop[uv_layer].uv = (0.5 + co.x / (2.0 * radius), 0.5 + co.y / (2.0 * radius))
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc_xyz
    obj.rotation_euler = (math.pi * 0.5, 0.0, 0.0)
    obj.data.materials.append(mat)
    link_obj(obj, col)
    return obj


def create_cylinder(name, radius, depth, loc_xyz, mat, col, segs=16, rot_euler=(0, 0, 0)):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs, radius1=radius, radius2=radius, depth=depth)
    uv_layer = bm.loops.layers.uv.new("UVMap")
    for f in bm.faces:
        for loop in f.loops:
            co = loop.vert.co
            loop[uv_layer].uv = (0.5 + co.x / (2 * max(0.001, radius)), 0.5 + co.z / max(0.001, depth))
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc_xyz
    obj.rotation_euler = rot_euler
    obj.data.materials.append(mat)
    link_obj(obj, col)
    return obj


def build_shell(mats):
    col = get_or_create_collection("ClassroomShell")
    # Dimensions: X in [-3.6, +3.6], Y in [-4.4, +4.85], Z in [0, 3.45]
    # Worn cement floor + raised teaching dais
    create_box("CementFloor", (7.4, 9.45, 0.10), (0.0, 0.225, -0.05), mats["floor"], col, uv_scale=(4.0, 5.0))
    create_box("TeachingDais", (7.16, 1.35, 0.14), (0.0, 4.175, 0.07), mats["floor"], col, bevel=0.008, uv_scale=(3.5, 0.8))

    # Front wall (Y = +4.85) - dado + upper cream
    create_box("FrontWallDado", (7.4, 0.16, 1.25), (0.0, 4.93, 0.625), mats["grey_dado"], col, uv_scale=(3.0, 1.0))
    create_box("FrontWallUpper", (7.4, 0.16, 2.20), (0.0, 4.93, 2.35), mats["cream_wall"], col, uv_scale=(3.0, 1.5))

    # Back wall (Y = -4.40)
    create_box("BackWallDado", (7.4, 0.16, 1.25), (0.0, -4.48, 0.625), mats["grey_dado"], col, uv_scale=(3.0, 1.0))
    create_box("BackWallUpper", (7.4, 0.16, 2.20), (0.0, -4.48, 2.35), mats["cream_wall"], col, uv_scale=(3.0, 1.5))

    # Right wall (X = +3.60) with doorway at Y in [2.6, 3.65], Z in [0, 2.25]
    create_box("RightWallDado_A", (0.16, 7.0, 1.25), (3.68, -0.90, 0.625), mats["grey_dado"], col, uv_scale=(3.0, 1.0))
    create_box("RightWallUpper_A", (0.16, 7.0, 2.20), (3.68, -0.90, 2.35), mats["cream_wall"], col, uv_scale=(3.0, 1.5))
    create_box("RightWallDoorHeader", (0.16, 1.05, 1.20), (3.68, 3.125, 2.85), mats["cream_wall"], col)
    create_box("RightWallDado_B", (0.16, 1.20, 1.25), (3.68, 4.25, 0.625), mats["grey_dado"], col)
    create_box("RightWallUpper_B", (0.16, 1.20, 2.20), (3.68, 4.25, 2.35), mats["cream_wall"], col)

    # Traditional wooden entrance door + frame (slightly ajar)
    create_box("DoorFrame_L", (0.18, 0.07, 2.25), (3.62, 2.61, 1.125), mats["teak_dark"], col, bevel=0.004)
    create_box("DoorFrame_R", (0.18, 0.07, 2.25), (3.62, 3.64, 1.125), mats["teak_dark"], col, bevel=0.004)
    create_box("DoorFrame_T", (0.18, 1.10, 0.07), (3.62, 3.125, 2.22), mats["teak_dark"], col, bevel=0.004)
    create_box("ClassroomDoor", (0.045, 0.96, 2.16), (3.60, 3.125, 1.08), mats["teak_furn"], col, bevel=0.004, rot_euler=(0, 0, -0.18))

    # Left wall (X = -3.60) with TWO large Kerala windows:
    # Window 1: Y in [-1.45, +0.75], Z in [1.02, 2.88]
    # Pilaster column: Y in [0.75, 1.45]
    # Window 2: Y in [+1.45, +3.65], Z in [1.02, 2.88]
    # Wall below windows:
    create_box("LeftWallBelow", (0.18, 9.45, 1.02), (-3.69, 0.225, 0.51), mats["grey_dado"], col, uv_scale=(4.0, 1.0))
    # Wall above windows:
    create_box("LeftWallAbove", (0.18, 9.45, 0.57), (-3.69, 0.225, 3.165), mats["cream_wall"], col, uv_scale=(4.0, 0.5))
    # Wall piers (back, center pilaster, front):
    create_box("LeftWallBackPier_D", (0.18, 2.95, 0.23), (-3.69, -2.925, 1.135), mats["grey_dado"], col)
    create_box("LeftWallBackPier_U", (0.18, 2.95, 1.63), (-3.69, -2.925, 2.065), mats["cream_wall"], col)
    create_box("LeftWallFrontPier_D", (0.18, 1.20, 0.23), (-3.69, 4.25, 1.135), mats["grey_dado"], col)
    create_box("LeftWallFrontPier_U", (0.18, 1.20, 1.63), (-3.69, 4.25, 2.065), mats["cream_wall"], col)

    # Protruding structural pilaster between windows (iconic in master-reference.png)
    create_box("LeftPilasterDado", (0.32, 0.70, 1.25), (-3.56, 1.10, 0.625), mats["grey_dado"], col, bevel=0.005)
    create_box("LeftPilasterUpper", (0.32, 0.70, 2.20), (-3.56, 1.10, 2.35), mats["cream_wall"], col, bevel=0.005)

    # Two traditional wooden multi-pane windows with iron security bars & concrete sills
    for idx, yc in enumerate([-0.35, 2.55]):
        w_len = 2.20
        w_h = 1.86
        z_bot = 1.02
        zc = z_bot + w_h * 0.5
        # Concrete sill
        create_box(f"WinSill_{idx}", (0.28, w_len + 0.08, 0.06), (-3.62, yc, z_bot - 0.01), mats["grey_dado"], col, bevel=0.004)
        # Outer timber frame
        create_box(f"WinFrameB_{idx}", (0.14, w_len, 0.07), (-3.64, yc, z_bot + 0.035), mats["teak_dark"], col, bevel=0.003)
        create_box(f"WinFrameT_{idx}", (0.14, w_len, 0.07), (-3.64, yc, z_bot + w_h - 0.035), mats["teak_dark"], col, bevel=0.003)
        create_box(f"WinFrameL_{idx}", (0.14, 0.07, w_h), (-3.64, yc - w_len * 0.5 + 0.035, zc), mats["teak_dark"], col, bevel=0.003)
        create_box(f"WinFrameR_{idx}", (0.14, 0.07, w_h), (-3.64, yc + w_len * 0.5 - 0.035, zc), mats["teak_dark"], col, bevel=0.003)
        # Vertical wooden mullions (3 inner)
        for m in (-0.55, 0.0, 0.55):
            create_box(f"WinVMull_{idx}_{m}", (0.07, 0.045, w_h - 0.10), (-3.64, yc + m, zc), mats["teak_dark"], col)
        # Horizontal wooden transoms (2 inner)
        for tz in (z_bot + 0.62, z_bot + 1.24):
            create_box(f"WinHTrans_{idx}_{tz:.2f}", (0.07, w_len - 0.10, 0.045), (-3.64, yc, tz), mats["teak_dark"], col)
        # Metal security bars (horizontal + vertical iron rods)
        for bz in (z_bot + 0.31, z_bot + 0.93, z_bot + 1.55):
            create_cylinder(f"WinBarH_{idx}_{bz:.2f}", 0.008, w_len - 0.08, (-3.69, yc, bz), mats["iron"], col, segs=8, rot_euler=(math.pi * 0.5, 0, 0))
        for by in (-0.82, -0.27, 0.27, 0.82):
            create_cylinder(f"WinBarV_{idx}_{by:.2f}", 0.007, w_h - 0.08, (-3.69, yc + by, zc), mats["iron"], col, segs=8)

    # Ceiling & exposed concrete beams
    create_box("CeilingSlab", (7.5, 9.5, 0.12), (0.0, 0.225, 3.51), mats["cream_wall"], col, uv_scale=(4.0, 5.0))
    for by in (-2.6, -0.4, 1.8, 3.8):
        create_box(f"CeilingBeam_{by:.1f}", (7.28, 0.26, 0.24), (0.0, by, 3.33), mats["cream_wall"], col, bevel=0.006)

    # Traditional 3-blade ceiling fan (center-front bay, matching master-reference.png)
    fan_x, fan_y, fan_z = -0.35, 1.85, 2.96
    create_cylinder("FanCanopy", 0.06, 0.05, (fan_x, fan_y, 3.42), mats["iron"], col, segs=16)
    create_cylinder("FanRod", 0.014, 0.46, (fan_x, fan_y, 3.19), mats["iron"], col, segs=12)
    create_cylinder("FanMotor", 0.11, 0.08, (fan_x, fan_y, fan_z), mats["iron"], col, segs=20)
    for bi in range(3):
        ang = bi * (math.tau / 3.0) + 0.4
        bx = fan_x + math.cos(ang) * 0.34
        by = fan_y + math.sin(ang) * 0.34
        create_box(f"FanBlade_{bi}", (0.56, 0.11, 0.012), (bx, by, fan_z - 0.01), mats["iron"], col, bevel=0.003, rot_euler=(0.08, 0.0, ang))

    # Fluorescent tube lights on ceiling beams
    for lx, ly in [(0.8, 3.8), (-1.4, -0.4)]:
        create_box(f"TubeHousing_{lx:.1f}", (1.24, 0.07, 0.05), (lx, ly, 3.19), mats["metal_white"], col)
        create_cylinder(f"TubeBulb_{lx:.1f}", 0.016, 1.18, (lx, ly, 3.16), mats["tube_emissive"], col, segs=10, rot_euler=(0, math.pi * 0.5, 0))


def build_wooden_desk(name_prefix, center_xy, w, d, h, top_mat, frame_mat, col, bevel_top=0.009):
    cx, cy = center_xy
    top_t = 0.036
    # Tabletop (top surface exactly at h)
    create_box(f"{name_prefix}_Top", (w, d, top_t), (cx, cy, h - top_t * 0.5), top_mat, col, bevel=bevel_top)
    # Apron frame
    leg_x = w * 0.5 - 0.08
    leg_y = d * 0.5 - 0.07
    apron_z = h - top_t - 0.045
    create_box(f"{name_prefix}_ApronF", (w - 0.18, 0.024, 0.09), (cx, cy + leg_y, apron_z), frame_mat, col)
    create_box(f"{name_prefix}_ApronL", (0.024, d - 0.16, 0.09), (cx - leg_x, cy, apron_z), frame_mat, col)
    create_box(f"{name_prefix}_ApronR", (0.024, d - 0.16, 0.09), (cx + leg_x, cy, apron_z), frame_mat, col)
    # Under-desk shelf
    create_box(f"{name_prefix}_Shelf", (w - 0.20, d - 0.22, 0.022), (cx, cy, h - 0.18), frame_mat, col)
    # Four legs + side crossbars
    leg_h = h - top_t
    for sx in (-1, 1):
        for sy in (-1, 1):
            create_box(f"{name_prefix}_Leg_{sx}_{sy}", (0.052, 0.052, leg_h), (cx + sx * leg_x, cy + sy * leg_y, leg_h * 0.5), frame_mat, col, bevel=0.003)
        create_box(f"{name_prefix}_Cross_{sx}", (0.034, d - 0.14, 0.042), (cx + sx * leg_x, cy, 0.16), frame_mat, col)


def build_wooden_bench(name_prefix, center_xy, w, d, h, mat, col):
    cx, cy = center_xy
    create_box(f"{name_prefix}_Seat", (w, d, 0.032), (cx, cy, h - 0.016), mat, col, bevel=0.005)
    leg_x = w * 0.5 - 0.12
    leg_y = d * 0.5 - 0.05
    for sx in (-1, 1):
        for sy in (-1, 1):
            create_box(f"{name_prefix}_Leg_{sx}_{sy}", (0.046, 0.046, h - 0.032), (cx + sx * leg_x, cy + sy * leg_y, (h - 0.032) * 0.5), mat, col, bevel=0.002)
        create_box(f"{name_prefix}_Rail_{sx}", (0.032, d - 0.08, 0.036), (cx + sx * leg_x, cy, 0.14), mat, col)


def build_hero_desk(mats):
    col = get_or_create_collection("HeroDesk")
    # Exact DESK_DIMENSIONS: width=1.56, depth=0.88, topY=0.74
    build_wooden_desk("HeroDesk", (0.0, 0.0), 1.56, 0.88, 0.74, mats["teak_hero"], mats["teak_dark"], col, bevel_top=0.008)

    # Nostalgic school accessories placed outside hand interaction zones ([-0.36..+0.36, -0.28..+0.28])
    # 1. Worn leather/cardboard ruled notebook on left-front
    nb_x, nb_y = -0.52, -0.15
    create_box("HeroNotebook_Cover", (0.21, 0.15, 0.018), (nb_x, nb_y, 0.74 + 0.009), mats["notebook"], col, bevel=0.002, rot_euler=(0, 0, 0.24))
    create_box("HeroNotebook_Pages", (0.20, 0.142, 0.012), (nb_x + 0.003, nb_y, 0.74 + 0.009), mats["paper"], col, rot_euler=(0, 0, 0.24))

    # 2. Blue & silver ballpoint pen next to notebook (barrel + grip + clip + tip)
    pen_x, pen_y = -0.35, -0.29
    create_cylinder("HeroPen_Barrel", 0.0055, 0.125, (pen_x, pen_y, 0.74 + 0.0055), mats["pen_blue"], col, segs=14, rot_euler=(0, math.pi * 0.5, 0.42))
    create_cylinder("HeroPen_Grip", 0.0058, 0.032, (pen_x + 0.038, pen_y + 0.017, 0.74 + 0.0058), mats["iron"], col, segs=14, rot_euler=(0, math.pi * 0.5, 0.42))
    create_cylinder("HeroPen_Tip", 0.0028, 0.016, (pen_x + 0.068, pen_y + 0.031, 0.74 + 0.0038), mats["iron"], col, segs=10, rot_euler=(0, math.pi * 0.5, 0.42))
    create_box("HeroPen_Clip", (0.028, 0.004, 0.003), (pen_x - 0.038, pen_y - 0.017, 0.74 + 0.011), mats["iron"], col, rot_euler=(0, 0, 0.42))

    # 3. White rubber eraser near front-center
    create_box("HeroEraser", (0.044, 0.024, 0.013), (0.08, -0.34, 0.74 + 0.0065), mats["eraser"], col, bevel=0.002, rot_euler=(0, 0, -0.18))

    # 4. Wooden 30cm ruler on right side (clear of tic-tac-toe chalk)
    create_box("HeroRuler", (0.032, 0.30, 0.0045), (0.64, -0.16, 0.74 + 0.0023), mats["ruler"], col, bevel=0.001, rot_euler=(0, 0, -0.22))


def build_furniture(mats):
    col = get_or_create_collection("ClassroomFurniture")
    # Student desk + bench pairs (matching master-reference.png layout)
    desk_positions = [
        (-1.68, 0.20),
        (-1.68, 1.45),
        (-1.68, 2.70),
        (1.68, 1.45),
        (1.68, 2.70),
        (0.0, 2.55),
    ]
    for i, (dx, dy) in enumerate(desk_positions):
        build_wooden_desk(f"StudentDesk_{i}", (dx, dy), 1.32, 0.56, 0.74, mats["teak_furn"], mats["teak_dark"], col)
        build_wooden_bench(f"StudentBench_{i}", (dx, dy - 0.52), 1.24, 0.28, 0.44, mats["teak_furn"], col)

    # Teacher's table & chair on the raised dais (front-right)
    build_wooden_desk("TeacherDesk", (1.65, 4.10), 1.25, 0.68, 0.76 + 0.14, mats["teak_furn"], mats["teak_dark"], col)
    # Teacher chair behind desk
    cx, cy, cz = 1.65, 4.48, 0.14
    create_box("TeacherChair_Seat", (0.44, 0.42, 0.032), (cx, cy, cz + 0.44), mats["teak_furn"], col, bevel=0.004)
    create_box("TeacherChair_Back", (0.44, 0.028, 0.42), (cx, cy + 0.20, cz + 0.68), mats["teak_furn"], col, bevel=0.004)
    for sx in (-0.19, 0.19):
        for sy in (-0.18, 0.18):
            create_box(f"TeacherChair_Leg_{sx}_{sy}", (0.038, 0.038, 0.44), (cx + sx, cy + sy, cz + 0.22), mats["teak_dark"], col)


def build_chalkboard_and_wall_props(mats):
    col = get_or_create_collection("ChalkboardWallProps")
    # Dark-green Malayalam chalkboard on front wall (Y = 4.82)
    bx, by, bz = 0.20, 4.81, 1.98
    bw, bh = 3.10, 1.32
    create_box("ChalkboardSlate", (bw, 0.024, bh), (bx, by, bz), mats["chalkboard"], col)
    # Wooden frame
    ft = 0.055
    create_box("CB_FrameT", (bw + ft * 2, 0.045, ft), (bx, by - 0.01, bz + bh * 0.5 + ft * 0.5), mats["teak_dark"], col, bevel=0.004)
    create_box("CB_FrameB", (bw + ft * 2, 0.09, ft), (bx, by - 0.03, bz - bh * 0.5 - ft * 0.5), mats["teak_dark"], col, bevel=0.004)
    create_box("CB_FrameL", (ft, 0.045, bh), (bx - bw * 0.5 - ft * 0.5, by - 0.01, bz), mats["teak_dark"], col, bevel=0.004)
    create_box("CB_FrameR", (ft, 0.045, bh), (bx + bw * 0.5 + ft * 0.5, by - 0.01, bz), mats["teak_dark"], col, bevel=0.004)

    # Chalk pieces & wooden duster on tray
    tray_z = bz - bh * 0.5 - 0.002
    create_box("ChalkDuster", (0.14, 0.048, 0.034), (bx + 0.72, by - 0.045, tray_z + 0.017), mats["teak_furn"], col, bevel=0.003)
    for ci, cx_off in enumerate((-0.42, -0.31, 0.48)):
        create_cylinder(f"Chalk_{ci}", 0.006, 0.065, (bx + cx_off, by - 0.045, tray_z + 0.006), mats["eraser"], col, segs=8, rot_euler=(0, math.pi * 0.5, 0.15 * ci))

    # Wall clock above chalkboard
    ck_x, ck_y, ck_z = 0.20, 4.81, 2.98
    create_cylinder("ClockCase", 0.195, 0.045, (ck_x, ck_y, ck_z), mats["teak_dark"], col, segs=32, rot_euler=(math.pi * 0.5, 0, 0))
    create_clock_face("ClockFace", 0.175, 0.012, (ck_x, ck_y - 0.022, ck_z), mats["clock_dial"], col)

    # Framed TIME TABLE left of chalkboard
    tx, ty, tz = -2.15, 4.82, 2.02
    create_box("TimeTableBoard", (0.58, 0.018, 0.72), (tx, ty, tz), mats["timetable"], col)
    create_box("TimeTableFrame_T", (0.62, 0.032, 0.025), (tx, ty - 0.006, tz + 0.37), mats["teak_dark"], col)
    create_box("TimeTableFrame_B", (0.62, 0.032, 0.025), (tx, ty - 0.006, tz - 0.37), mats["teak_dark"], col)
    create_box("TimeTableFrame_L", (0.025, 0.032, 0.72), (tx - 0.30, ty - 0.006, tz), mats["teak_dark"], col)
    create_box("TimeTableFrame_R", (0.025, 0.032, 0.72), (tx + 0.30, ty - 0.006, tz), mats["teak_dark"], col)


def build_palm_tree(name, base_xyz, height, lean_xy, mats, col):
    bx, by, bz = base_xyz
    # Curved segmented trunk
    segs = 8
    prev = Vector((bx, by, bz))
    for i in range(segs):
        t0 = i / segs
        t1 = (i + 1) / segs
        p0 = Vector((bx + lean_xy[0] * (t0 ** 1.4), by + lean_xy[1] * (t0 ** 1.4), bz + height * t0))
        p1 = Vector((bx + lean_xy[0] * (t1 ** 1.4), by + lean_xy[1] * (t1 ** 1.4), bz + height * t1))
        mid = (p0 + p1) * 0.5
        seg_vec = p1 - p0
        rot = seg_vec.to_track_quat("Z", "Y").to_euler()
        r = 0.16 - 0.07 * t0
        create_cylinder(f"{name}_Trunk_{i}", r, seg_vec.length * 1.05, tuple(mid), mats["palm_trunk"], col, segs=8, rot_euler=tuple(rot))
        prev = p1

    # Crown of 9 arched pinnate fronds using alpha-cutout palm_frond_albedo.png
    crown = prev
    for fi in range(9):
        az = (fi / 9.0) * math.tau + 0.25
        pitch = 0.32 + (fi % 3) * 0.22
        frond_len = 2.05
        frond_w = 0.95
        mesh = bpy.data.meshes.new(f"{name}_Frond_{fi}")
        bm = bmesh.new()
        uv_layer = bm.loops.layers.uv.new("UVMap")
        # 4 arched quads along frond length
        steps = 4
        rows = []
        for s in range(steps + 1):
            u_t = s / steps
            dist = u_t * frond_len
            droop = -(u_t ** 2) * 0.75
            v_l = bm.verts.new((-frond_w * 0.5, dist, droop))
            v_r = bm.verts.new((frond_w * 0.5, dist, droop))
            rows.append((v_l, v_r, u_t))
        for s in range(steps):
            l0, r0, t0 = rows[s]
            l1, r1, t1 = rows[s + 1]
            f = bm.faces.new((l0, r0, r1, l1))
            for loop, uv in zip(f.loops, [(0.0, t0), (1.0, t0), (1.0, t1), (0.0, t1)]):
                loop[uv_layer].uv = uv
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(mesh)
        bm.free()
        obj = bpy.data.objects.new(f"{name}_Frond_{fi}", mesh)
        obj.location = tuple(crown)
        obj.rotation_euler = Euler((pitch, 0.0, az), "XYZ")
        obj.data.materials.append(mats["palm_frond"])
        link_obj(obj, col)


def build_exterior(mats):
    col = get_or_create_collection("KeralaExterior")
    # Schoolyard ground outside left windows
    create_box("SchoolyardGround", (16.0, 20.0, 0.10), (-11.8, 1.0, -0.05), mats["yard_ground"], col)
    # Adjacent school building wing visible through window 2 (with red-tiled pitched roof!)
    create_box("AdjBuildingWall", (3.6, 8.0, 3.2), (-12.8, 3.0, 1.6), mats["cream_wall"], col)
    create_box("AdjBuildingRoof", (4.2, 8.4, 0.18), (-12.5, 3.0, 3.45), mats["terracotta_roof"], col, rot_euler=(0, 0.34, 0))
    # Courtyard low wall
    create_box("CourtyardWall", (0.25, 16.0, 1.1), (-7.2, 1.5, 0.55), mats["grey_dado"], col)

    # Coconut palms outside both windows (spaced cleanly outside window wall so zero fronds clip interior)
    build_palm_tree("Palm_1", (-6.1, -0.7, 0.0), 2.75, (0.25, 0.25), mats, col)
    build_palm_tree("Palm_2", (-6.8, 1.9, 0.0), 3.05, (-0.15, 0.28), mats, col)
    build_palm_tree("Palm_3", (-6.2, 3.4, 0.0), 2.70, (0.15, -0.25), mats, col)
    build_palm_tree("Palm_4", (-8.5, -1.3, 0.0), 3.55, (0.35, 0.20), mats, col)
    build_palm_tree("Palm_5", (-8.2, 2.8, 0.0), 3.70, (-0.20, 0.15), mats, col)

    # Tropical broad-leaf foliage shrubs along courtyard wall
    for si, (sx, sy, sr) in enumerate([(-6.4, -1.6, 0.85), (-6.6, 0.4, 0.95), (-6.5, 2.5, 0.90), (-7.0, 4.0, 1.05)]):
        mesh = bpy.data.meshes.new(f"TropShrub_{si}")
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=sr)
        for v in bm.verts:
            v.co.z *= 0.78
            v.co.x += math.sin(v.co.y * 4.0 + si) * 0.14
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(mesh)
        bm.free()
        obj = bpy.data.objects.new(f"TropShrub_{si}", mesh)
        obj.location = (sx, sy, 1.15)
        obj.data.materials.append(mats["shrub_green"])
        link_obj(obj, col)


def export_collection_glb(col_name, filename):
    bpy.ops.object.select_all(action="DESELECT")
    col = bpy.data.collections[col_name]
    for obj in col.objects:
        obj.select_set(True)
    out_path = os.path.join(OUT_GLB_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_materials="EXPORT",
    )
    print(f"EXPORTED_CLASSROOM_GLB: {out_path} ({os.path.getsize(out_path)} bytes)")


def main():
    clear_scene()
    mats = {
        "cream_wall": make_pbr_mat("Wall_Cream", tex_file="wall_cream_albedo.png", rough=0.88, rough_file="wall_plaster_rough.png", normal_file="wall_plaster_normal.png"),
        "grey_dado": make_pbr_mat("Wall_GreyDado", tex_file="wall_grey_dado_albedo.png", rough=0.86, rough_file="wall_plaster_rough.png", normal_file="wall_plaster_normal.png"),
        "floor": make_pbr_mat("Cement_Floor", tex_file="cement_floor_albedo.png", rough=0.84, rough_file="cement_floor_rough.png", normal_file="cement_floor_normal.png"),
        "teak_hero": make_pbr_mat("Teak_Hero", tex_file="teak_hero_albedo.png", rough=0.68, rough_file="teak_roughness.png", normal_file="teak_normal.png"),
        "teak_furn": make_pbr_mat("Teak_Furniture", tex_file="teak_furniture_albedo.png", rough=0.72, rough_file="teak_roughness.png", normal_file="teak_normal.png"),
        "teak_dark": make_pbr_mat("Teak_DarkFrame", tex_file="teak_dark_albedo.png", rough=0.74, rough_file="teak_roughness.png", normal_file="teak_normal.png"),
        "iron": make_pbr_mat("WindowIron", base_color=(0.05, 0.05, 0.055, 1.0), rough=0.42),
        "metal_white": make_pbr_mat("TubeFixture", base_color=(0.78, 0.78, 0.75, 1.0), rough=0.45),
        "tube_emissive": make_pbr_mat("TubeEmissive", base_color=(0.92, 0.94, 0.90, 1.0), rough=0.25),
        "chalkboard": make_pbr_mat("MalayalamChalkboard", tex_file="chalkboard_albedo.png", rough=0.85, rough_file="chalkboard_roughness.png"),
        "timetable": make_pbr_mat("TimeTable", tex_file="timetable_albedo.png", rough=0.82),
        "clock_dial": make_pbr_mat("ClockDial", tex_file="clock_dial.png", rough=0.55),
        "notebook": make_pbr_mat("NotebookCover", tex_file="notebook_cover_albedo.png", rough=0.72),
        "paper": make_pbr_mat("NotebookPaper", base_color=(0.82, 0.77, 0.66, 1.0), rough=0.85),
        "pen_blue": make_pbr_mat("PenBlue", base_color=(0.08, 0.22, 0.56, 1.0), rough=0.24),
        "eraser": make_pbr_mat("EraserChalk", base_color=(0.86, 0.85, 0.81, 1.0), rough=0.90),
        "ruler": make_pbr_mat("WoodRuler", tex_file="ruler_albedo.png", rough=0.62),
        "palm_trunk": make_pbr_mat("PalmTrunk", base_color=(0.22, 0.17, 0.12, 1.0), rough=0.90),
        "palm_frond": make_pbr_mat("PalmFrond", tex_file="palm_frond_albedo.png", rough=0.68, alpha_clip=True),
        "shrub_green": make_pbr_mat("ShrubGreen", base_color=(0.14, 0.28, 0.09, 1.0), rough=0.82),
        "yard_ground": make_pbr_mat("YardGround", base_color=(0.22, 0.26, 0.15, 1.0), rough=0.92),
        "terracotta_roof": make_pbr_mat("TerracottaRoof", base_color=(0.48, 0.19, 0.12, 1.0), rough=0.78),
    }

    build_shell(mats)
    build_hero_desk(mats)
    build_furniture(mats)
    build_chalkboard_and_wall_props(mats)
    build_exterior(mats)

    blend_path = os.path.join(BASE_DIR, "classroom_v2.blend")
    bpy.ops.wm.save_as_mainfile(filepath=blend_path)
    print("SAVED_CLASSROOM_BLEND:", blend_path)

    export_collection_glb("ClassroomShell", "classroom_shell.glb")
    export_collection_glb("HeroDesk", "hero_desk_v2.glb")
    export_collection_glb("ClassroomFurniture", "classroom_furniture.glb")
    export_collection_glb("ChalkboardWallProps", "chalkboard_wall_props.glb")
    export_collection_glb("KeralaExterior", "kerala_exterior.glb")


if __name__ == "__main__":
    main()
