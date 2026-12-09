import os
import math
import bpy
import bmesh
from mathutils import Vector, Matrix

from bl_ext.user_default.mpfb.services.humanservice import HumanService
from bl_ext.user_default.mpfb.services.materialservice import MaterialService

OUT_DIR = r"D:\Game\SPLIT\assets-dev\hands"
TEX_DIR = os.path.join(OUT_DIR, "textures")
os.makedirs(TEX_DIR, exist_ok=True)


def set_cycles_bake_engine(samples=16):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = False


def tune_south_asian_student_skin(mat):
    """Tune MPFB2 EnhancedSkinMaterial to warm medium-brown student skin."""
    nt = mat.node_tree
    colorgroup = nt.nodes.get("colorgroup")
    if colorgroup:
        if "SkinColor" in colorgroup.inputs:
            colorgroup.inputs["SkinColor"].default_value = (0.43, 0.215, 0.12, 1.0)
        if "SkinOverride" in colorgroup.inputs:
            colorgroup.inputs["SkinOverride"].default_value = 0.78
        if "VeinColor" in colorgroup.inputs:
            colorgroup.inputs["VeinColor"].default_value = (0.14, 0.23, 0.24, 1.0)
        if "FingernailsColor" in colorgroup.inputs:
            colorgroup.inputs["FingernailsColor"].default_value = (0.60, 0.35, 0.28, 1.0)
        if "FingernailsOverride" in colorgroup.inputs:
            colorgroup.inputs["FingernailsOverride"].default_value = 0.70

    bodygroup = nt.nodes.get("bodygroup")
    if bodygroup:
        for name, val in [
            ("Roughness", 0.58),
            ("DermalBumpStrength", 0.18),
            ("UnevennessBumpStrength", 0.10),
            ("VeinStrength", 0.14),
            ("SpotStrength", 0.20),
            ("ColorVariationStrength", 0.18),
            ("SSSWeight", 0.14),
        ]:
            if name in bodygroup.inputs:
                bodygroup.inputs[name].default_value = val


def bake_skin_textures(obj, size=2048):
    """Bake base albedo, normal, roughness, and AO from MPFB2 EnhancedSkinMaterial into PNGs."""
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    mat = obj.data.materials[0]
    nt = mat.node_tree

    def make_bake_target(name, colorspace="sRGB"):
        img = bpy.data.images.new(name, width=size, height=size, alpha=False)
        img.colorspace_settings.name = colorspace
        node = nt.nodes.new("ShaderNodeTexImage")
        node.image = img
        nt.nodes.active = node
        return img, node

    set_cycles_bake_engine(samples=4)
    albedo_img, albedo_node = make_bake_target("skin_albedo", "sRGB")
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"COLOR"}, use_clear=True, margin=8)
    albedo_path = os.path.join(TEX_DIR, "skin_albedo.png")
    albedo_img.filepath_raw = albedo_path
    albedo_img.file_format = "PNG"
    albedo_img.save()
    nt.nodes.remove(albedo_node)

    normal_img, normal_node = make_bake_target("skin_normal", "Non-Color")
    bpy.ops.object.bake(type="NORMAL", normal_space="TANGENT", use_clear=True, margin=8)
    normal_path = os.path.join(TEX_DIR, "skin_normal.png")
    normal_img.filepath_raw = normal_path
    normal_img.file_format = "PNG"
    normal_img.save()
    nt.nodes.remove(normal_node)

    rough_img, rough_node = make_bake_target("skin_roughness", "Non-Color")
    bpy.ops.object.bake(type="ROUGHNESS", use_clear=True, margin=8)
    rough_path = os.path.join(TEX_DIR, "skin_roughness.png")
    rough_img.filepath_raw = rough_path
    rough_img.file_format = "PNG"
    rough_img.save()
    nt.nodes.remove(rough_node)

    set_cycles_bake_engine(samples=16)
    ao_img, ao_node = make_bake_target("skin_ao", "Non-Color")
    bpy.ops.object.bake(type="AO", use_clear=True, margin=8)
    ao_path = os.path.join(TEX_DIR, "skin_ao.png")
    ao_img.filepath_raw = ao_path
    ao_img.file_format = "PNG"
    ao_img.save()
    nt.nodes.remove(ao_node)

    return {
        "albedo": albedo_path,
        "normal": normal_path,
        "roughness": rough_path,
        "ao": ao_path,
    }


def sculpt_anatomical_hand_details(hand_mesh, rig, side_suffix):
    """
    Sculpt real 3D anatomical landmarks onto the subdivided hand mesh:
    - Defined bony MCP, PIP, DIP knuckles & subtle phalanx shaft tapering
    - Dorsal extensor tendons fanning from wrist to knuckles
    - Thenar/hypothenar palmar volume & ulnar wrist styloid
    - Recessed 3D cuticle groove + convex fingernail plate curvature
    """
    b_data = rig.data.bones
    wrist = b_data[f"wrist.{side_suffix}"].head_local.copy()
    mid_mcp = b_data[f"finger3-1.{side_suffix}"].head_local.copy()
    idx_mcp = b_data[f"finger2-1.{side_suffix}"].head_local.copy()
    pnk_mcp = b_data[f"finger5-1.{side_suffix}"].head_local.copy()
    thumb_tip = b_data[f"finger1-3.{side_suffix}"].tail_local.copy()

    fwd = (mid_mcp - wrist).normalized()
    across = (idx_mcp - pnk_mcp).normalized()
    palm_n = across.cross(fwd).normalized()
    if (thumb_tip - idx_mcp).dot(palm_n) < 0:
        palm_n = -palm_n
    dorsal_n = -palm_n

    # Collect joint positions for MCP, PIP, DIP
    mcp_pts = [b_data[f"finger{f}-1.{side_suffix}"].head_local.copy() for f in range(2, 6)]
    pip_pts = [b_data[f"finger{f}-2.{side_suffix}"].head_local.copy() for f in range(2, 6)]
    dip_pts = [b_data[f"finger{f}-3.{side_suffix}"].head_local.copy() for f in range(2, 6)]
    all_joints = mcp_pts + pip_pts + dip_pts

    # Finger shaft midpoints (slightly tapered/slenderer between joints)
    shaft_pts = []
    for f in range(2, 6):
        b1 = b_data[f"finger{f}-1.{side_suffix}"]
        b2 = b_data[f"finger{f}-2.{side_suffix}"]
        shaft_pts.append(b1.head_local.lerp(b1.tail_local, 0.5))
        shaft_pts.append(b2.head_local.lerp(b2.tail_local, 0.5))

    nails_vg_idx = hand_mesh.vertex_groups.find("fingernails")
    nail_verts = set()
    if nails_vg_idx >= 0:
        for v in hand_mesh.data.vertices:
            for g in v.groups:
                if g.group == nails_vg_idx and g.weight > 0.5:
                    nail_verts.add(v.index)

    bm = bmesh.new()
    bm.from_mesh(hand_mesh.data)
    bm.verts.ensure_lookup_table()
    bm.normal_update()

    # Identify cuticle boundary vertices (skin vertices adjacent to nail vertices)
    cuticle_ring = set()
    for v in bm.verts:
        if v.index in nail_verts:
            continue
        if any(e.other_vert(v).index in nail_verts for e in v.link_edges):
            cuticle_ring.add(v.index)

    for v in bm.verts:
        co = v.co.copy()
        nrm = v.normal.normalized()
        dorsal_dot = nrm.dot(dorsal_n)
        palm_dot = nrm.dot(palm_n)

        # 1. Recessed nailbed cuticle groove + convex nail plate arch
        if v.index in nail_verts:
            # Raise center of nail slightly (+0.35mm), keep edge flush
            is_edge = any(e.other_vert(v).index not in nail_verts for e in v.link_edges)
            v.co += dorsal_n * (0.0001 if is_edge else 0.00045)
            continue
        elif v.index in cuticle_ring:
            # Subtle recessed nail fold around cuticle
            v.co -= nrm * 0.00045
            continue

        # 2. Dorsal knuckle condyle definition (MCP, PIP, DIP)
        if dorsal_dot > 0.15:
            for jp in all_joints:
                d = (co - jp).length
                if d < 0.011:
                    bump = math.exp(-((d / 0.0065) ** 2)) * 0.0012 * dorsal_dot
                    v.co += dorsal_n * bump

        # 3. Subtle phalanx shaft tapering between joints (less sausage-like)
        for sp in shaft_pts:
            d = (co - sp).length
            if d < 0.0095 and abs(dorsal_dot) < 0.7:
                taper = math.exp(-((d / 0.006) ** 2)) * 0.00045
                v.co -= nrm * taper

        # 4. Dorsal extensor tendons fanning from wrist to MCP knuckles
        if dorsal_dot > 0.35:
            for mcp in mcp_pts:
                seg = mcp - wrist
                seg_len = seg.length
                if seg_len < 1e-4:
                    continue
                seg_dir = seg / seg_len
                t = (co - wrist).dot(seg_dir)
                if 0.012 < t < seg_len - 0.005:
                    proj = wrist + seg_dir * t
                    perp_d = (co - proj).length
                    if perp_d < 0.0065:
                        ridge = math.exp(-((perp_d / 0.0032) ** 2)) * 0.00085 * dorsal_dot
                        v.co += dorsal_n * ridge

        # 5. Thenar muscle pad fullness at thumb base & palm hollow
        thumb_base = b_data[f"finger1-1.{side_suffix}"].head_local
        if palm_dot > 0.25:
            d_thenar = (co - thumb_base.lerp(wrist, 0.35)).length
            if d_thenar < 0.028:
                v.co += palm_n * math.exp(-((d_thenar / 0.018) ** 2)) * 0.0014 * palm_dot

    bm.normal_update()
    bm.to_mesh(hand_mesh.data)
    bm.free()
    hand_mesh.data.update()


def bake_anatomical_hand_detail_layer(hand_mesh, rig, side_suffix, tex_paths):
    """
    Create hand-specific 2048x2048 anatomical skin maps (knuckle wrinkles,
    palm creases, dorsal veins, roughness variation) by baking Blender procedural
    joint-proximity + crease attributes directly into the hand's UV layout.
    """
    # Create dedicated per-hand detail maps so left & right don't overwrite each other
    b_data = rig.data.bones
    wrist = b_data[f"wrist.{side_suffix}"].head_local.copy()
    mid_mcp = b_data[f"finger3-1.{side_suffix}"].head_local.copy()
    idx_mcp = b_data[f"finger2-1.{side_suffix}"].head_local.copy()
    pnk_mcp = b_data[f"finger5-1.{side_suffix}"].head_local.copy()
    thumb_tip = b_data[f"finger1-3.{side_suffix}"].tail_local.copy()

    fwd = (mid_mcp - wrist).normalized()
    across = (idx_mcp - pnk_mcp).normalized()
    palm_n = across.cross(fwd).normalized()
    if (thumb_tip - idx_mcp).dot(palm_n) < 0:
        palm_n = -palm_n
    dorsal_n = -palm_n

    joints = []
    for f in range(2, 6):
        for j in (1, 2, 3):
            joints.append(b_data[f"finger{f}-{j}.{side_suffix}"].head_local.copy())

    # Encode anatomical masks into vertex color attribute "AnatMask":
    # R = knuckle wrinkle zone, G = palmar crease zone, B = dorsal vein/tendon zone
    if "AnatMask" in hand_mesh.data.color_attributes:
        hand_mesh.data.color_attributes.remove(hand_mesh.data.color_attributes["AnatMask"])
    col_attr = hand_mesh.data.color_attributes.new(name="AnatMask", type="BYTE_COLOR", domain="CORNER")

    mesh = hand_mesh.data
    for poly in mesh.polygons:
        for li in poly.loop_indices:
            vi = mesh.loops[li].vertex_index
            v = mesh.vertices[vi]
            co = v.co
            nrm = v.normal
            d_dot = nrm.dot(dorsal_n)
            p_dot = nrm.dot(palm_n)

            # Knuckle wrinkle intensity (MCP/PIP/DIP dorsal bands)
            knuckle_w = 0.0
            if d_dot > 0.2:
                for jp in joints:
                    d_along = abs((co - jp).dot(fwd))
                    d_rad = (co - jp).length
                    if d_rad < 0.012 and d_along < 0.0055:
                        # Transverse wrinkle ripples
                        ripple = 0.5 + 0.5 * math.cos(d_along * 2200.0)
                        knuckle_w = max(knuckle_w, math.exp(-((d_rad / 0.008) ** 2)) * ripple * d_dot)

            # Palm crease intensity (transverse palmar lines + thenar arc + finger flex creases)
            palm_c = 0.0
            if p_dot > 0.25:
                t_palm = (co - wrist).dot(fwd)
                u_palm = (co - wrist).dot(across)
                c1 = math.exp(-(((t_palm - 0.068 - u_palm * 0.16) / 0.0022) ** 2))
                c2 = math.exp(-(((t_palm - 0.048 + u_palm * 0.12) / 0.0022) ** 2))
                c3 = math.exp(-(((u_palm * 0.75 + t_palm * 0.45 - 0.032) / 0.0025) ** 2))
                palm_c = min(1.0, (c1 + c2 * 0.85 + c3 * 0.7) * p_dot)

            # Dorsal vein / tendon warmth
            vein_w = 0.0
            if d_dot > 0.35:
                t_d = (co - wrist).dot(fwd)
                u_d = (co - wrist).dot(across)
                if 0.005 < t_d < 0.068:
                    v_wave = math.exp(-((abs(math.sin(u_d * 110.0 + t_d * 35.0)) / 0.22) ** 2))
                    vein_w = min(1.0, v_wave * 0.65 * d_dot)

            col_attr.data[li].color = (
                min(1.0, knuckle_w),
                min(1.0, palm_c),
                min(1.0, vein_w),
                1.0,
            )


def create_baked_pbr_skin_material(name, tex_paths):
    """Create a glTF-compatible Principled BSDF skin material combining baked 2K maps + AnatMask."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    tex_alb = nt.nodes.new("ShaderNodeTexImage")
    tex_alb.image = bpy.data.images.load(tex_paths["albedo"], check_existing=True)
    tex_alb.image.colorspace_settings.name = "sRGB"

    tex_ao = nt.nodes.new("ShaderNodeTexImage")
    tex_ao.image = bpy.data.images.load(tex_paths["ao"], check_existing=True)
    tex_ao.image.colorspace_settings.name = "Non-Color"

    # Anatomical vertex-color mask (R=knuckles, G=palm creases, B=veins)
    vcol = nt.nodes.new("ShaderNodeVertexColor")
    vcol.layer_name = "AnatMask"
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(vcol.outputs["Color"], sep.inputs["Color"])

    # AO multiply
    mix_ao = nt.nodes.new("ShaderNodeMix")
    mix_ao.data_type = "RGBA"
    mix_ao.blend_type = "MULTIPLY"
    mix_ao.inputs["Factor"].default_value = 0.45
    nt.links.new(tex_alb.outputs["Color"], mix_ao.inputs[6])
    nt.links.new(tex_ao.outputs["Color"], mix_ao.inputs[7])

    # Subtle palm crease darkening
    mix_palm = nt.nodes.new("ShaderNodeMix")
    mix_palm.data_type = "RGBA"
    mix_palm.blend_type = "MULTIPLY"
    mix_palm.inputs[7].default_value = (0.72, 0.56, 0.48, 1.0)
    nt.links.new(sep.outputs["Green"], mix_palm.inputs["Factor"])
    nt.links.new(mix_ao.outputs[2], mix_palm.inputs[6])

    # Subtle dorsal vein cool undertone
    mix_vein = nt.nodes.new("ShaderNodeMix")
    mix_vein.data_type = "RGBA"
    mix_vein.blend_type = "MIX"
    mix_vein.inputs[7].default_value = (0.30, 0.25, 0.21, 1.0)
    mul_vein = nt.nodes.new("ShaderNodeMath")
    mul_vein.operation = "MULTIPLY"
    mul_vein.inputs[1].default_value = 0.22
    nt.links.new(sep.outputs["Blue"], mul_vein.inputs[0])
    nt.links.new(mul_vein.outputs["Value"], mix_vein.inputs["Factor"])
    nt.links.new(mix_palm.outputs[2], mix_vein.inputs[6])

    nt.links.new(mix_vein.outputs[2], bsdf.inputs["Base Color"])

    # Roughness (matte-satin skin variation)
    tex_rgh = nt.nodes.new("ShaderNodeTexImage")
    tex_rgh.image = bpy.data.images.load(tex_paths["roughness"], check_existing=True)
    tex_rgh.image.colorspace_settings.name = "Non-Color"
    nt.links.new(tex_rgh.outputs["Color"], bsdf.inputs["Roughness"])

    # Normal + anatomical knuckle/palm bump
    tex_nrm = nt.nodes.new("ShaderNodeTexImage")
    tex_nrm.image = bpy.data.images.load(tex_paths["normal"], check_existing=True)
    tex_nrm.image.colorspace_settings.name = "Non-Color"
    nrm_map = nt.nodes.new("ShaderNodeNormalMap")
    nrm_map.inputs["Strength"].default_value = 0.65
    nt.links.new(tex_nrm.outputs["Color"], nrm_map.inputs["Color"])

    # Combine knuckle wrinkles + palm creases into Bump node on top of normal map
    add_bump = nt.nodes.new("ShaderNodeMath")
    add_bump.operation = "SUBTRACT"
    nt.links.new(sep.outputs["Red"], add_bump.inputs[0])
    nt.links.new(sep.outputs["Green"], add_bump.inputs[1])
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.28
    bump.inputs["Distance"].default_value = 0.0015
    nt.links.new(add_bump.outputs["Value"], bump.inputs["Height"])
    nt.links.new(nrm_map.outputs["Normal"], bump.inputs["Normal"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    if "Sheen Weight" in bsdf.inputs:
        bsdf.inputs["Sheen Weight"].default_value = 0.20
        bsdf.inputs["Sheen Roughness"].default_value = 0.80
        bsdf.inputs["Sheen Tint"].default_value = (0.94, 0.72, 0.60, 1.0)

    return mat


def generate_nail_texture(size=256):
    """Generate soft, realistic fingernail texture without harsh white outlines."""
    img = bpy.data.images.new("nail_albedo", width=size, height=size, alpha=False)
    img.colorspace_settings.name = "sRGB"
    pixels = [0.0] * (size * size * 4)
    for y in range(size):
        v = y / (size - 1)  # 0 = cuticle base, 1 = free edge
        for x in range(size):
            u = x / (size - 1)
            nx = (u - 0.5) * 2.0
            # Soft lunula crescent at base
            lunula = max(0.0, 1.0 - ((v - 0.10) / 0.18) ** 2 - (nx / 0.75) ** 2) * 0.45
            # Subtle warm-ivory free edge (never stark white)
            free_edge = max(0.0, min(1.0, (v - 0.82) / 0.18)) * 0.45
            # Soft cuticle pink-brown darkening at base & lateral edges
            cuticle = max(0.0, 1.0 - v / 0.14) * 0.35 + max(0.0, (abs(nx) - 0.78) / 0.22) * 0.25

            r = 0.72 - cuticle * 0.14 + lunula * 0.12 + free_edge * 0.12
            g = 0.50 - cuticle * 0.11 + lunula * 0.12 + free_edge * 0.14
            b = 0.40 - cuticle * 0.09 + lunula * 0.12 + free_edge * 0.14

            idx = (y * size + x) * 4
            pixels[idx] = max(0.0, min(1.0, r))
            pixels[idx + 1] = max(0.0, min(1.0, g))
            pixels[idx + 2] = max(0.0, min(1.0, b))
            pixels[idx + 3] = 1.0

    img.pixels[:] = pixels
    nail_path = os.path.join(TEX_DIR, "nail_albedo.png")
    img.filepath_raw = nail_path
    img.file_format = "PNG"
    img.save()
    return nail_path


def create_baked_pbr_nail_material(name):
    """Create a glTF-compatible fingernail material with natural translucency & gloss."""
    nail_path = generate_nail_texture(256)
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = bpy.data.images.load(nail_path, check_existing=True)
    tex.image.colorspace_settings.name = "sRGB"
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.48
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.10
        bsdf.inputs["Coat Roughness"].default_value = 0.30
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def generate_woven_navy_textures(size=1024):
    """Generate 1K woven navy cotton twill + stitched cuff seam maps."""
    alb_img = bpy.data.images.new("sleeve_albedo", width=size, height=size, alpha=False)
    alb_img.colorspace_settings.name = "sRGB"
    nrm_img = bpy.data.images.new("sleeve_normal", width=size, height=size, alpha=False)
    nrm_img.colorspace_settings.name = "Non-Color"

    alb_pixels = [0.0] * (size * size * 4)
    nrm_pixels = [0.0] * (size * size * 4)

    for y in range(size):
        v = y / (size - 1)
        # Cuff stitch bands at v ~ 0.04 and v ~ 0.28
        stitch_band = (abs(v - 0.04) < 0.004) or (abs(v - 0.28) < 0.004)
        for x in range(size):
            twill = ((x + y) % 4) < 2
            thread_x = math.sin(x * math.pi * 0.5)
            thread_y = math.sin(y * math.pi * 0.5)
            shade = 1.0 + (0.045 if twill else -0.045) + 0.02 * (thread_x * thread_y)
            if stitch_band and (x % 12) < 7:
                shade *= 0.72  # subtle dark thread stitch
            idx = (y * size + x) * 4
            alb_pixels[idx] = 0.038 * shade
            alb_pixels[idx + 1] = 0.062 * shade
            alb_pixels[idx + 2] = 0.108 * shade
            alb_pixels[idx + 3] = 1.0

            nx = 0.5 + 0.14 * thread_x
            ny = 0.5 + 0.14 * thread_y + (-0.18 if stitch_band else 0.0)
            nrm_pixels[idx] = max(0.0, min(1.0, nx))
            nrm_pixels[idx + 1] = max(0.0, min(1.0, ny))
            nrm_pixels[idx + 2] = 0.98
            nrm_pixels[idx + 3] = 1.0

    alb_img.pixels[:] = alb_pixels
    nrm_img.pixels[:] = nrm_pixels

    alb_path = os.path.join(TEX_DIR, "sleeve_albedo.png")
    nrm_path = os.path.join(TEX_DIR, "sleeve_normal.png")
    alb_img.filepath_raw = alb_path
    alb_img.file_format = "PNG"
    alb_img.save()
    nrm_img.filepath_raw = nrm_path
    nrm_img.file_format = "PNG"
    nrm_img.save()
    return alb_path, nrm_path


def create_sleeve_material(alb_path, nrm_path):
    mat = bpy.data.materials.new("UniformSleeve_PBR")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    tex_alb = nt.nodes.new("ShaderNodeTexImage")
    tex_alb.image = bpy.data.images.load(alb_path, check_existing=True)
    tex_alb.image.colorspace_settings.name = "sRGB"

    tex_nrm = nt.nodes.new("ShaderNodeTexImage")
    tex_nrm.image = bpy.data.images.load(nrm_path, check_existing=True)
    tex_nrm.image.colorspace_settings.name = "Non-Color"

    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (4.0, 1.0, 1.0)
    uv = nt.nodes.new("ShaderNodeTexCoord")
    nt.links.new(uv.outputs["UV"], mapping.inputs["Vector"])
    nt.links.new(mapping.outputs["Vector"], tex_alb.inputs["Vector"])
    nt.links.new(mapping.outputs["Vector"], tex_nrm.inputs["Vector"])

    nrm_map = nt.nodes.new("ShaderNodeNormalMap")
    nrm_map.inputs["Strength"].default_value = 0.8
    nt.links.new(tex_alb.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(tex_nrm.outputs["Color"], nrm_map.inputs["Color"])
    nt.links.new(nrm_map.outputs["Normal"], bsdf.inputs["Normal"])

    bsdf.inputs["Roughness"].default_value = 0.90
    if "Sheen Weight" in bsdf.inputs:
        bsdf.inputs["Sheen Weight"].default_value = 0.28
        bsdf.inputs["Sheen Roughness"].default_value = 0.88
        bsdf.inputs["Sheen Tint"].default_value = (0.35, 0.45, 0.62, 1.0)
    return mat


def create_button_material():
    mat = bpy.data.materials.new("CuffButton_PBR")
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.02, 0.026, 0.04, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.36
    return mat


def isolate_side_hand_and_rig(full_mesh, full_rig, side_suffix, skin_mat, nail_mat):
    """Duplicate full human + rig, keep only one side's forearm+hand & its 22 bones."""
    bpy.ops.object.select_all(action="DESELECT")
    full_rig.select_set(True)
    full_mesh.select_set(True)
    bpy.context.view_layer.objects.active = full_rig
    bpy.ops.object.duplicate()

    new_rig = bpy.context.active_object
    new_mesh = [o for o in bpy.context.selected_objects if o.type == "MESH"][0]
    new_rig.name = f"Armature_{side_suffix}"
    new_mesh.name = f"HandMesh_{side_suffix}"

    keep_prefixes = ("lowerarm01", "lowerarm02", "wrist", "metacarpal", "finger")
    keep_bones = {
        b.name for b in new_rig.data.bones
        if b.name.endswith(f".{side_suffix}") and b.name.startswith(keep_prefixes)
    }

    wrist_bone = new_rig.data.bones[f"wrist.{side_suffix}"]
    elbow_bone = new_rig.data.bones[f"lowerarm01.{side_suffix}"]
    wrist_pos = wrist_bone.head_local.copy()
    forearm_dir = (elbow_bone.head_local - wrist_pos).normalized()

    keep_vg_indices = {
        vg.index for vg in new_mesh.vertex_groups if vg.name in keep_bones
    }
    nails_vg_idx = new_mesh.vertex_groups.find("fingernails")

    bpy.context.view_layer.objects.active = new_mesh
    bpy.ops.object.mode_set(mode="EDIT")
    bm = bmesh.from_edit_mesh(new_mesh.data)
    bm.verts.ensure_lookup_table()

    verts_to_delete = []
    for v in bm.verts:
        d_vert = new_mesh.data.vertices[v.index]
        max_w = 0.0
        for g in d_vert.groups:
            if g.group in keep_vg_indices and g.weight > max_w:
                max_w = g.weight
        proj = (v.co - wrist_pos).dot(forearm_dir)
        if max_w < 0.05 or proj > 0.165:
            verts_to_delete.append(v)

    bmesh.ops.delete(bm, geom=verts_to_delete, context="VERTS")
    bmesh.update_edit_mesh(new_mesh.data)
    bpy.ops.object.mode_set(mode="OBJECT")

    # Keep largest connected component
    bpy.ops.object.mode_set(mode="EDIT")
    bm = bmesh.from_edit_mesh(new_mesh.data)
    bm.verts.ensure_lookup_table()
    visited = set()
    components = []
    for v in bm.verts:
        if v.index in visited:
            continue
        stack = [v]
        comp = []
        visited.add(v.index)
        while stack:
            curr = stack.pop()
            comp.append(curr)
            for e in curr.link_edges:
                other = e.other_vert(curr)
                if other.index not in visited:
                    visited.add(other.index)
                    stack.append(other)
        components.append(comp)
    if len(components) > 1:
        components.sort(key=len, reverse=True)
        for comp in components[1:]:
            bmesh.ops.delete(bm, geom=comp, context="VERTS")
    bmesh.update_edit_mesh(new_mesh.data)
    bpy.ops.object.mode_set(mode="OBJECT")

    new_mesh.data.materials.clear()
    new_mesh.data.materials.append(skin_mat)
    new_mesh.data.materials.append(nail_mat)

    if nails_vg_idx >= 0:
        nail_verts = set()
        for v in new_mesh.data.vertices:
            for g in v.groups:
                if g.group == nails_vg_idx and g.weight > 0.5:
                    nail_verts.add(v.index)
        for poly in new_mesh.data.polygons:
            if all(vi in nail_verts for vi in poly.vertices):
                poly.material_index = 1
            else:
                poly.material_index = 0

    bpy.context.view_layer.objects.active = new_rig
    bpy.ops.object.mode_set(mode="EDIT")
    ebones = new_rig.data.edit_bones
    for eb in list(ebones):
        if eb.name not in keep_bones:
            ebones.remove(eb)
    if f"lowerarm01.{side_suffix}" in ebones:
        ebones[f"lowerarm01.{side_suffix}"].parent = None
    bpy.ops.object.mode_set(mode="OBJECT")

    bpy.context.view_layer.objects.active = new_mesh
    if new_mesh.data.shape_keys:
        bpy.ops.object.shape_key_remove(all=True)

    sub = new_mesh.modifiers.new("Subsurf", "SUBSURF")
    sub.levels = 1
    sub.render_levels = 1
    bpy.ops.object.modifier_move_up(modifier=sub.name)
    bpy.ops.object.modifier_apply(modifier=sub.name)

    for mod in new_mesh.modifiers:
        if mod.type == "ARMATURE":
            mod.use_deform_preserve_volume = True

    return new_rig, new_mesh


def build_tailored_sleeve_for_hand(hand_mesh, rig, side_suffix, sleeve_mat, button_mat):
    """Build a snug, tailored navy cotton school shirt sleeve with cuff placket, pleats, stitching & button."""
    wrist_pos = rig.data.bones[f"wrist.{side_suffix}"].head_local.copy()
    elbow_pos = rig.data.bones[f"lowerarm01.{side_suffix}"].head_local.copy()
    mid_mcp = rig.data.bones[f"finger3-1.{side_suffix}"].head_local.copy()
    idx_mcp = rig.data.bones[f"finger2-1.{side_suffix}"].head_local.copy()
    pnk_mcp = rig.data.bones[f"finger5-1.{side_suffix}"].head_local.copy()
    thumb_tip = rig.data.bones[f"finger1-3.{side_suffix}"].tail_local.copy()

    forearm_axis = (elbow_pos - wrist_pos).normalized()
    fwd = (mid_mcp - wrist_pos).normalized()
    across = (idx_mcp - pnk_mcp).normalized()
    palm_n = across.cross(fwd).normalized()
    if (thumb_tip - idx_mcp).dot(palm_n) < 0:
        palm_n = -palm_n

    dorsal_axis = (-palm_n - forearm_axis * (-palm_n).dot(forearm_axis)).normalized()
    side_axis = dorsal_axis.cross(forearm_axis).normalized()

    bm_hand = bmesh.new()
    bm_hand.from_mesh(hand_mesh.data)
    bm_hand.verts.ensure_lookup_table()
    hand_pts = [v.co.copy() for v in bm_hand.verts]
    bm_hand.free()

    n_seg = 48
    # 13 tailored rings: snug cuff -> stitched cuff seam -> pleated gather -> draped forearm
    ring_specs = [
        (0.024, 0.0028, 0.0003, 4),  # Snug cuff front hem
        (0.036, 0.0034, 0.0004, 4),
        (0.052, 0.0036, 0.0005, 4),  # Mid cuff band
        (0.072, 0.0032, 0.0006, 5),
        (0.086, 0.0024, 0.0008, 7),  # Stitched cuff top-seam pinch
        (0.098, 0.0068, 0.0022, 6),  # Sleeve gather pleats above cuff
        (0.115, 0.0085, 0.0024, 5),
        (0.135, 0.0092, 0.0020, 4),
        (0.158, 0.0098, 0.0018, 4),
        (0.180, 0.0105, 0.0014, 4),
        (0.210, 0.0112, 0.0010, 4),
        (0.235, 0.0115, 0.0008, 4),
    ]

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    rings = []

    for r_idx, (dist, clearance, fold_amp, fold_freq) in enumerate(ring_specs):
        center = wrist_pos + forearm_axis * dist
        sector_max = [0.0] * n_seg
        for pt in hand_pts:
            rel = pt - center
            d_along = rel.dot(forearm_axis)
            if abs(d_along) > 0.018:
                continue
            rad_vec = rel - forearm_axis * d_along
            r_len = rad_vec.length
            if r_len < 0.005 or r_len > 0.062:
                continue
            ang = math.atan2(rad_vec.dot(dorsal_axis), rad_vec.dot(side_axis))
            if ang < 0:
                ang += math.tau
            sec = int((ang / math.tau) * n_seg) % n_seg
            if r_len > sector_max[sec]:
                sector_max[sec] = r_len

        last_valid = max([r for r in sector_max if r > 0] or [0.028])
        for i in range(n_seg):
            if sector_max[i] <= 0.014:
                sector_max[i] = last_valid
            else:
                last_valid = sector_max[i]

        smooth_r = list(sector_max)
        for _ in range(4):
            smooth_r = [
                max(0.025, sector_max[i], 0.25 * smooth_r[(i - 1) % n_seg] + 0.5 * smooth_r[i] + 0.25 * smooth_r[(i + 1) % n_seg])
                for i in range(n_seg)
            ]

        ring_verts = []
        for i in range(n_seg):
            ang = (i / n_seg) * math.tau
            ray_dir = (side_axis * math.cos(ang) + dorsal_axis * math.sin(ang)).normalized()
            # Overlapping cuff placket step on dorsal-outer side (ang ~ pi*0.35)
            placket_step = 0.0
            if dist < 0.088:
                diff = math.atan2(math.sin(ang - 1.15), math.cos(ang - 1.15))
                if 0.0 < diff < 0.45:
                    placket_step = 0.0018 * (1.0 - diff / 0.45)

            fold = (
                math.sin(ang * fold_freq + dist * 20.0) * 0.6
                + math.cos(ang * (fold_freq - 1) - dist * 14.0 + 0.7) * 0.4
            ) * fold_amp
            # Subtle gravity sag on palm/desk underside
            gravity = 0.0012 * max(0.0, -math.sin(ang)) if dist > 0.09 else 0.0
            final_r = smooth_r[i] + clearance + fold + placket_step + gravity
            co = center + ray_dir * final_r
            ring_verts.append(bm.verts.new(co))
        rings.append(ring_verts)

    for r in range(len(rings) - 1):
        r0 = rings[r]
        r1 = rings[r + 1]
        v0 = r / (len(rings) - 1)
        v1 = (r + 1) / (len(rings) - 1)
        for i in range(n_seg):
            nxt = (i + 1) % n_seg
            face = bm.faces.new((r0[i], r0[nxt], r1[nxt], r1[i]))
            u0 = i / n_seg
            u1 = (i + 1) / n_seg
            uvs = [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]
            for loop, uv in zip(face.loops, uvs):
                loop[uv_layer].uv = uv

    # Cap proximal sleeve opening cleanly so seated camera never sees an open stump
    last_ring = rings[-1]
    cap_center_co = sum((v.co for v in last_ring), Vector((0.0, 0.0, 0.0))) / len(last_ring)
    cap_vert = bm.verts.new(cap_center_co)
    for i in range(n_seg):
        nxt = (i + 1) % n_seg
        face = bm.faces.new((last_ring[i], last_ring[nxt], cap_vert))
        for loop in face.loops:
            loop[uv_layer].uv = (0.5, 0.98)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    sleeve_mesh_data = bpy.data.meshes.new(f"Sleeve_{side_suffix}")
    bm.to_mesh(sleeve_mesh_data)
    bm.free()

    sleeve_obj = bpy.data.objects.new(f"Sleeve_{side_suffix}", sleeve_mesh_data)
    bpy.context.collection.objects.link(sleeve_obj)
    sleeve_obj.data.materials.append(sleeve_mat)

    sol = sleeve_obj.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = 0.0018
    sol.offset = 1.0
    bpy.context.view_layer.objects.active = sleeve_obj
    bpy.ops.object.modifier_apply(modifier=sol.name)
    for p in sleeve_obj.data.polygons:
        p.use_smooth = True

    # Place beveled 4-hole cuff button cleanly on dorsal-outer cuff placket
    cuff_center = wrist_pos + forearm_axis * 0.054
    btn_dir = (dorsal_axis * 0.90 + side_axis * (0.42 if side_suffix == "R" else -0.42)).normalized()
    hit, loc, nrm, _ = sleeve_obj.ray_cast(cuff_center + btn_dir * 0.12, -btn_dir, distance=0.14)
    btn_pos = loc + nrm * 0.0006 if hit else cuff_center + btn_dir * 0.032
    btn_norm = nrm if hit else btn_dir

    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.0046, depth=0.0018, location=btn_pos)
    btn_obj = bpy.context.active_object
    btn_obj.data.materials.append(button_mat)
    btn_obj.rotation_euler = btn_norm.to_track_quat("Z", "Y").to_euler()
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)

    bpy.ops.object.select_all(action="DESELECT")
    sleeve_obj.select_set(True)
    btn_obj.select_set(True)
    bpy.context.view_layer.objects.active = sleeve_obj
    bpy.ops.object.join()

    dt = sleeve_obj.modifiers.new("DataTransfer", "DATA_TRANSFER")
    dt.object = hand_mesh
    dt.use_vert_data = True
    dt.data_types_verts = {"VGROUP_WEIGHTS"}
    dt.vert_mapping = "POLYINTERP_NEAREST"
    bpy.ops.object.datalayout_transfer(modifier=dt.name)
    bpy.ops.object.modifier_apply(modifier=dt.name)

    for vg in list(sleeve_obj.vertex_groups):
        if any(k in vg.name for k in ("finger", "metacarpal")):
            sleeve_obj.vertex_groups.remove(vg)

    arm_mod = sleeve_obj.modifiers.new("Armature", "ARMATURE")
    arm_mod.object = rig
    arm_mod.use_deform_preserve_volume = True
    sleeve_obj.parent = rig

    return sleeve_obj


def orient_hand_to_canonical_space(rig, side_suffix):
    """Parent rig under a canonical Root empty so wrist sits at (0,0,0), fingers -Z, palm -Y."""
    wrist_head = rig.data.bones[f"wrist.{side_suffix}"].head_local.copy()
    mid_mcp = rig.data.bones[f"finger3-1.{side_suffix}"].head_local.copy()
    idx_mcp = rig.data.bones[f"finger2-1.{side_suffix}"].head_local.copy()
    pnk_mcp = rig.data.bones[f"finger5-1.{side_suffix}"].head_local.copy()
    thumb_tip = rig.data.bones[f"finger1-3.{side_suffix}"].tail_local.copy()

    fwd = (mid_mcp - wrist_head).normalized()
    across = (idx_mcp - pnk_mcp).normalized()
    palm_n = across.cross(fwd).normalized()
    if (thumb_tip - idx_mcp).dot(palm_n) < 0:
        palm_n = -palm_n
    right_vec = (-palm_n).cross(fwd).normalized()
    rot_mat = Matrix((right_vec, -palm_n, -fwd)).transposed().to_4x4()
    xform = rot_mat.inverted() @ Matrix.Translation(-wrist_head)

    root_empty = bpy.data.objects.new(f"HandRoot_{side_suffix}", None)
    bpy.context.collection.objects.link(root_empty)
    rig.parent = root_empty
    rig.matrix_parent_inverse = Matrix.Identity(4)
    rig.matrix_basis = xform
    bpy.context.view_layer.update()
    return root_empty


def snap_armature_to_makehuman_joints(rig, basemesh, side_suffix):
    """Snap hand & forearm edit bones directly to MakeHuman joint-* vertex group centroids."""
    s = side_suffix.lower()

    def jc(vg_name):
        idx = basemesh.vertex_groups.find(vg_name)
        if idx < 0:
            return None
        pts = [v.co for v in basemesh.data.vertices if any(g.group == idx and g.weight > 0.5 for g in v.groups)]
        if not pts:
            return None
        return sum(pts, Vector()) / len(pts)

    elbow = jc(f"joint-{s}-elbow")
    wrist = jc(f"joint-{s}-hand")
    palm_mid = jc(f"joint-{s}-hand-2")

    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    eb = rig.data.edit_bones

    if elbow and wrist:
        mid_arm = elbow.lerp(wrist, 0.5)
        if f"lowerarm01.{side_suffix}" in eb:
            eb[f"lowerarm01.{side_suffix}"].head = elbow
            eb[f"lowerarm01.{side_suffix}"].tail = mid_arm
        if f"lowerarm02.{side_suffix}" in eb:
            eb[f"lowerarm02.{side_suffix}"].head = mid_arm
            eb[f"lowerarm02.{side_suffix}"].tail = wrist
        if f"wrist.{side_suffix}" in eb:
            eb[f"wrist.{side_suffix}"].head = wrist
            eb[f"wrist.{side_suffix}"].tail = palm_mid if palm_mid else wrist + (wrist - elbow).normalized() * 0.03

    for f_idx in range(1, 6):
        j1 = jc(f"joint-{s}-finger-{f_idx}-1")
        j2 = jc(f"joint-{s}-finger-{f_idx}-2")
        j3 = jc(f"joint-{s}-finger-{f_idx}-3")
        j4 = jc(f"joint-{s}-finger-{f_idx}-4")
        if f_idx >= 2 and f"metacarpal{f_idx - 1}.{side_suffix}" in eb and wrist and j1:
            eb[f"metacarpal{f_idx - 1}.{side_suffix}"].head = (palm_mid or wrist)
            eb[f"metacarpal{f_idx - 1}.{side_suffix}"].tail = j1
        if j1 and j2 and f"finger{f_idx}-1.{side_suffix}" in eb:
            eb[f"finger{f_idx}-1.{side_suffix}"].head = j1
            eb[f"finger{f_idx}-1.{side_suffix}"].tail = j2
        if j2 and j3 and f"finger{f_idx}-2.{side_suffix}" in eb:
            eb[f"finger{f_idx}-2.{side_suffix}"].head = j2
            eb[f"finger{f_idx}-2.{side_suffix}"].tail = j3
        if j3 and j4 and f"finger{f_idx}-3.{side_suffix}" in eb:
            eb[f"finger{f_idx}-3.{side_suffix}"].head = j3
            eb[f"finger{f_idx}-3.{side_suffix}"].tail = j4

    bpy.ops.object.mode_set(mode="OBJECT")


def bake_final_gltf_skin_material(hand_mesh, proc_mat, tex_paths, side_suffix, size=1024):
    """Bake AnatMask + AO + Base + Normal into pure glTF-exportable image maps."""
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = hand_mesh
    hand_mesh.select_set(True)

    hand_mesh.data.materials[0] = proc_mat
    nt = proc_mat.node_tree

    set_cycles_bake_engine(samples=2)
    alb_img = bpy.data.images.new(f"final_alb_{side_suffix}", width=size, height=size, alpha=False)
    alb_img.colorspace_settings.name = "sRGB"
    alb_node = nt.nodes.new("ShaderNodeTexImage")
    alb_node.image = alb_img
    nt.nodes.active = alb_node
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"COLOR"}, use_clear=True, margin=8)
    alb_path = os.path.join(TEX_DIR, f"skin_final_albedo_{side_suffix}.png")
    alb_img.filepath_raw = alb_path
    alb_img.file_format = "PNG"
    alb_img.save()
    nt.nodes.remove(alb_node)

    nrm_img = bpy.data.images.new(f"final_nrm_{side_suffix}", width=size, height=size, alpha=False)
    nrm_img.colorspace_settings.name = "Non-Color"
    nrm_node = nt.nodes.new("ShaderNodeTexImage")
    nrm_node.image = nrm_img
    nt.nodes.active = nrm_node
    bpy.ops.object.bake(type="NORMAL", normal_space="TANGENT", use_clear=True, margin=8)
    nrm_path = os.path.join(TEX_DIR, f"skin_final_normal_{side_suffix}.png")
    nrm_img.filepath_raw = nrm_path
    nrm_img.file_format = "PNG"
    nrm_img.save()
    nt.nodes.remove(nrm_node)

    # Pure glTF-compatible Principled BSDF
    final_mat = bpy.data.materials.new(f"HandSkin_GLTF_{side_suffix}")
    final_mat.use_nodes = True
    fnt = final_mat.node_tree
    fnt.nodes.clear()
    out = fnt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = fnt.nodes.new("ShaderNodeBsdfPrincipled")
    fnt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    t_alb = fnt.nodes.new("ShaderNodeTexImage")
    t_alb.image = bpy.data.images.load(alb_path, check_existing=True)
    t_alb.image.colorspace_settings.name = "sRGB"
    fnt.links.new(t_alb.outputs["Color"], bsdf.inputs["Base Color"])

    t_rgh = fnt.nodes.new("ShaderNodeTexImage")
    t_rgh.image = bpy.data.images.load(tex_paths["roughness"], check_existing=True)
    t_rgh.image.colorspace_settings.name = "Non-Color"
    fnt.links.new(t_rgh.outputs["Color"], bsdf.inputs["Roughness"])

    t_nrm = fnt.nodes.new("ShaderNodeTexImage")
    t_nrm.image = bpy.data.images.load(nrm_path, check_existing=True)
    t_nrm.image.colorspace_settings.name = "Non-Color"
    nrm_map = fnt.nodes.new("ShaderNodeNormalMap")
    nrm_map.inputs["Strength"].default_value = 0.9
    fnt.links.new(t_nrm.outputs["Color"], nrm_map.inputs["Color"])
    fnt.links.new(nrm_map.outputs["Normal"], bsdf.inputs["Normal"])

    if "Sheen Weight" in bsdf.inputs:
        bsdf.inputs["Sheen Weight"].default_value = 0.20
        bsdf.inputs["Sheen Roughness"].default_value = 0.80
        bsdf.inputs["Sheen Tint"].default_value = (0.94, 0.72, 0.60, 1.0)

    hand_mesh.data.materials[0] = final_mat
    if "AnatMask" in hand_mesh.data.color_attributes:
        hand_mesh.data.color_attributes.remove(hand_mesh.data.color_attributes["AnatMask"])
    return final_mat


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)

    basemesh = HumanService.create_human(
        mask_helpers=True,
        detailed_helpers=True,
        extra_vertex_groups=True,
        feet_on_ground=True,
        scale=0.1,
    )
    skin_mat_proc = MaterialService.create_v2_skin_material("SkinProc", basemesh)
    tune_south_asian_student_skin(skin_mat_proc)
    full_rig = HumanService.add_builtin_rig(basemesh, "default", import_weights=True)
    snap_armature_to_makehuman_joints(full_rig, basemesh, "R")
    snap_armature_to_makehuman_joints(full_rig, basemesh, "L")

    expected_tex = {
        "albedo": os.path.join(TEX_DIR, "skin_albedo.png"),
        "normal": os.path.join(TEX_DIR, "skin_normal.png"),
        "roughness": os.path.join(TEX_DIR, "skin_roughness.png"),
        "ao": os.path.join(TEX_DIR, "skin_ao.png"),
    }
    if all(os.path.exists(p) for p in expected_tex.values()):
        tex_paths = expected_tex
        print("REUSING_BAKED_SKIN_TEXTURES")
    else:
        tex_paths = bake_skin_textures(basemesh, size=2048)

    skin_pbr = create_baked_pbr_skin_material("HandSkin_PBR", tex_paths)
    nail_pbr = create_baked_pbr_nail_material("HandNails_PBR")
    slv_alb, slv_nrm = generate_woven_navy_textures(size=1024)
    sleeve_pbr = create_sleeve_material(slv_alb, slv_nrm)
    button_pbr = create_button_material()

    r_rig, r_hand = isolate_side_hand_and_rig(basemesh, full_rig, "R", skin_pbr, nail_pbr)
    sculpt_anatomical_hand_details(r_hand, r_rig, "R")
    bake_anatomical_hand_detail_layer(r_hand, r_rig, "R", tex_paths)
    bake_final_gltf_skin_material(r_hand, skin_pbr, tex_paths, "R", size=1024)
    r_sleeve = build_tailored_sleeve_for_hand(r_hand, r_rig, "R", sleeve_pbr, button_pbr)
    r_root = orient_hand_to_canonical_space(r_rig, "R")

    l_rig, l_hand = isolate_side_hand_and_rig(basemesh, full_rig, "L", skin_pbr, nail_pbr)
    sculpt_anatomical_hand_details(l_hand, l_rig, "L")
    bake_anatomical_hand_detail_layer(l_hand, l_rig, "L", tex_paths)
    bake_final_gltf_skin_material(l_hand, skin_pbr, tex_paths, "L", size=1024)
    l_sleeve = build_tailored_sleeve_for_hand(l_hand, l_rig, "L", sleeve_pbr, button_pbr)
    l_root = orient_hand_to_canonical_space(l_rig, "L")

    bpy.data.objects.remove(basemesh, do_unlink=True)
    bpy.data.objects.remove(full_rig, do_unlink=True)

    blend_path = os.path.join(OUT_DIR, "hand_rigged_v2.blend")
    bpy.ops.wm.save_as_mainfile(filepath=blend_path)
    print("SAVED_BLEND:", blend_path)

    for side_name, root_obj, rig_obj, hand_obj, slv_obj in [
        ("right", r_root, r_rig, r_hand, r_sleeve),
        ("left", l_root, l_rig, l_hand, l_sleeve),
    ]:
        bpy.ops.object.select_all(action="DESELECT")
        root_obj.select_set(True)
        rig_obj.select_set(True)
        hand_obj.select_set(True)
        slv_obj.select_set(True)
        bpy.context.view_layer.objects.active = root_obj
        glb_path = os.path.join(OUT_DIR, f"{side_name}_hand_v2.glb")
        bpy.ops.export_scene.gltf(
            filepath=glb_path,
            export_format="GLB",
            use_selection=True,
            export_apply=False,
            export_texcoords=True,
            export_normals=True,
            export_materials="EXPORT",
            export_skins=True,
            export_all_influences=False,
        )
        print(f"EXPORTED_{side_name.upper()}:", glb_path, "bytes:", os.path.getsize(glb_path))


if __name__ == "__main__":
    main()
