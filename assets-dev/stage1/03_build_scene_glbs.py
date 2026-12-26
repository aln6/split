"""Rebuilds the hero desk and merges static classroom meshes by material (far fewer draw calls).

Reads the uncompressed originals, writes public/models/classroom. Run with: blender -b --factory-startup --python
"""
import math
import os
import bpy
import bmesh
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
TEX = os.path.join(HERE, "textures")
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
SRC = os.path.join(ROOT, "assets-dev", "classroom", "baseline-v1")
OUT = os.path.join(ROOT, "public", "models", "classroom")
TOP = 0.74


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def swap_image(name, path):
    for node_img in [i for i in bpy.data.images if i.name.split(".")[0] == name]:
        new = bpy.data.images.load(path, check_existing=True)
        node_img.user_remap(new)


def soften_floor():
    """Worn, trowelled cement: keep only a hint of the blotchy scan."""
    img = next((i for i in bpy.data.images if i.name.startswith("cement_floor_albedo")), None)
    if not img:
        return
    w, h = img.size
    a = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(a)
    a = a.reshape(-1, 4)
    lum = a[:, :3].mean(1, keepdims=True)
    a[:, :3] = np.clip(np.array([0.50, 0.465, 0.41]) * (1 + (lum / lum.mean() - 1) * 0.38), 0, 1)
    new = bpy.data.images.new("cement_floor_warm", w, h, alpha=False)
    new.pixels.foreach_set(a.ravel().astype(np.float32))
    new.filepath_raw = os.path.join(TEX, "cement_floor_albedo.jpg")
    new.file_format = "JPEG"
    new.save(quality=88)
    loaded = bpy.data.images.load(new.filepath_raw)
    img.user_remap(loaded)


def apply_all(o):
    if o.parent:
        mw = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = mw
    if o.data.users > 1:
        o.data = o.data.copy()
    o.data.transform(o.matrix_world)
    o.matrix_world = Matrix.Identity(4)


def join(objs, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    objs[0].name = name
    objs[0].data.name = name
    return objs[0]


def set_origin(o, p):
    o.data.transform(Matrix.Translation(-p))
    o.matrix_world = Matrix.Translation(p)


def merge_file(fname, tweak=None):
    reset()
    bpy.ops.import_scene.gltf(filepath=os.path.join(SRC, fname))
    swap_image("teak_furniture_albedo", os.path.join(TEX, "teak_furniture_albedo.jpg"))
    swap_image("teak_dark_albedo", os.path.join(TEX, "teak_dark_albedo.jpg"))
    if tweak:
        tweak()
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    before = len(meshes)
    crowns, groups, blades = {}, {}, []
    for o in meshes:
        if "_Frond_" in o.name:
            crowns.setdefault(o.name.split("_Frond_")[0], [o.matrix_world.translation.copy(), []])[1].append(o)
        elif o.name.startswith("FanBlade_"):
            blades.append(o)
        elif o.name == "FanMotor":
            continue
        else:
            key = "+".join(m.name for m in o.data.materials)
            groups.setdefault(key, []).append(o)
    for o in meshes:
        if o.name != "FanMotor":
            apply_all(o)
    for palm, (crown, fr) in crowns.items():
        set_origin(join(fr, f"{palm}_Frond_All"), crown)
    if blades:
        join(blades, "FanBlade_All")
    for key, objs in groups.items():
        join(objs, f"Merged_{key}")
    after = export(fname)
    print(f"MERGED {fname}: {before} -> {after} meshes")


def export(fname):
    for o in list(bpy.data.objects):
        if o.type != "MESH":
            bpy.data.objects.remove(o)
    n = len(bpy.data.objects)
    p = os.path.join(OUT, fname)
    bpy.ops.export_scene.gltf(filepath=p, export_format="GLB", export_yup=True, export_apply=True,
                              export_image_format="AUTO", export_tangents=False)
    print("  size", os.path.getsize(p) // 1024, "KB")
    return n


# ---------------------------------------------------------------- hero desk
def pbr(name, color=(0.5, 0.5, 0.5), rough=0.6, alb=None, nrm=None, orm=None, nstr=1.0, metal=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal

    def tex(path, cs):
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = bpy.data.images.load(path, check_existing=True)
        t.image.colorspace_settings.name = cs
        return t
    if alb:
        nt.links.new(tex(alb, "sRGB").outputs["Color"], b.inputs["Base Color"])
    if orm:
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(tex(orm, "Non-Color").outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Green"], b.inputs["Roughness"])
    if nrm:
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nm.inputs["Strength"].default_value = nstr
        nt.links.new(tex(nrm, "Non-Color").outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], b.inputs["Normal"])
    return m


def obj(name, bm, mat, smooth=True, loc=(0, 0, 0), rz=0.0):
    me = bpy.data.meshes.new(name)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat)
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    o.matrix_world = Matrix.Translation(loc) @ Matrix.Rotation(rz, 4, "Z")
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
        bpy.context.view_layer.objects.active = o
        o.select_set(True)
        bpy.ops.object.shade_auto_smooth(angle=math.radians(38))
        for md in list(o.modifiers):
            bpy.ops.object.modifier_apply(modifier=md.name)
        o.select_set(False)
    return o


def box(name, size, loc, mat, bevel=0.0, segs=3, rz=0.0, uv=None):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    if bevel:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=segs, profile=0.5, affect="EDGES")
    lay = bm.loops.layers.uv.new("UVMap")
    for f in bm.faces:
        for l in f.loops:
            c = l.vert.co
            if uv == "top":      # planar from above; sides reuse the border strip
                l[lay].uv = (min(.998, max(.002, c.x / size[0] + .5)), min(.998, max(.002, c.y / size[1] + .5)))
            else:                # wood grain along the longest axis, real-world scale
                ax = max(range(3), key=lambda i: size[i])
                other = [i for i in range(3) if i != ax]
                n = f.normal
                v = other[0] if abs(n[other[1]]) > abs(n[other[0]]) else other[1]
                l[lay].uv = (c[ax] * 1.1 + loc[0], c[v] * 1.1 + loc[1] + loc[2])
    return obj(name, bm, mat, loc=loc, rz=rz)


def lathe(name, profile, mat, loc, rz, segs=20, flat=0):
    """Revolve (x, radius) profile around the X axis, then lay it on the desk."""
    bm = bmesh.new()
    rings = [[bm.verts.new((x, r * math.cos(a), r * math.sin(a))) for a in (i / segs * math.tau for i in range(segs))] for x, r in profile]
    for a, b in zip(rings, rings[1:]):
        for i in range(segs):
            j = (i + 1) % segs
            bm.faces.new((a[i], a[j], b[j], b[i]))
    bm.faces.new(rings[0])
    bm.faces.new(rings[-1][::-1])
    return obj(name, bm, mat, loc=loc, rz=rz)


def build_desk():
    reset()
    bpy.ops.import_scene.gltf(filepath=os.path.join(SRC, "hero_desk_v2.glb"))
    keep = {}
    for i in bpy.data.images:
        if i.name.startswith(("notebook_cover", "ruler_albedo")):
            p = os.path.join(TEX, i.name.split(".")[0] + ".png")
            i.filepath_raw = p
            i.file_format = "PNG"
            i.save()
            keep[i.name.split("_")[0]] = p
    reset()
    t = lambda n: os.path.join(TEX, n)
    top = pbr("Teak_Hero", rough=0.5, alb=t("desk_top_albedo.jpg"), nrm=t("desk_top_normal.jpg"), orm=t("desk_top_orm.jpg"))
    frame = pbr("Teak_DarkFrame", rough=0.62, alb=t("teak_dark_albedo.jpg"))
    W, D, T = 1.56, 0.88, 0.036
    box("HeroDesk_Top", (W, D, T), (0, 0, TOP - T / 2), top, bevel=0.007, segs=4, uv="top")
    lx, ly = W / 2 - 0.08, D / 2 - 0.07
    az = TOP - T - 0.045
    for s in (-1, 1):
        box(f"ApronY{s}", (W - 0.18, 0.024, 0.09), (0, s * ly, az), frame, 0.003)
        box(f"ApronX{s}", (0.024, D - 0.16, 0.09), (s * lx, 0, az), frame, 0.003)
        box(f"Cross{s}", (0.034, D - 0.14, 0.042), (s * lx, 0, 0.16), frame, 0.004)
        for q in (-1, 1):
            box(f"Leg{s}{q}", (0.052, 0.052, TOP - T), (s * lx, q * ly, (TOP - T) / 2), frame, 0.005)
    box("Shelf", (W - 0.20, D - 0.22, 0.022), (0, 0, TOP - 0.18), frame, 0.003)

    # Notebook: hard cover, page block with visible edge, rounded spine
    cover = pbr("NotebookCover", rough=0.55, alb=keep["notebook"])
    paper = pbr("NotebookPaper", (0.70, 0.60, 0.42), 0.9)
    nx, ny, rz = -0.585, -0.17, 0.24
    box("NbPages", (0.202, 0.142, 0.015), (nx + 0.002, ny, TOP + 0.0105), paper, 0.0015, 2, rz)
    for z in (0.0015, 0.0195):
        o = box(f"NbCover{z}", (0.215, 0.152, 0.003), (nx, ny, TOP + z), cover, 0.0012, 2, rz, uv="top")
    c, s = math.cos(rz), math.sin(rz)
    box("NbSpine", (0.006, 0.152, 0.021), (nx - 0.106 * c, ny - 0.106 * s, TOP + 0.0105), cover, 0.0028, 3, rz, uv="top")

    # Ball-point pen: tapered steel tip, ribbed grip, blue barrel, clip and clicker
    blue = pbr("PenBlue", (0.02, 0.07, 0.30), 0.18)
    steel = pbr("PenSteel", (0.62, 0.62, 0.60), 0.24, metal=1.0)
    black = pbr("PenGrip", (0.012, 0.012, 0.014), 0.6)
    px, py, pr, pz = -0.43, -0.335, 0.32, TOP + 0.0052
    lathe("PenBarrel", [(-0.052, .0046), (-0.050, .0050), (0.024, .0050), (0.026, .0047)], blue, (px, py, pz), pr)
    grip = [(0.026, .0047)]
    for k in range(7):
        x = 0.028 + k * 0.0034
        grip += [(x, .0052), (x + .0020, .0052), (x + .0024, .0047), (x + .0032, .0047)]
    lathe("PenGrip", grip + [(0.053, .0046)], black, (px, py, pz), pr)
    lathe("PenTip", [(0.053, .0045), (0.066, .0018), (0.0695, .0010), (0.071, .0004)], steel, (px, py, pz), pr)
    lathe("PenCap", [(-0.062, .0024), (-0.0615, .0028), (-0.054, .0028), (-0.0538, .0051), (-0.0505, .0051), (-0.050, .0050)], steel, (px, py, pz), pr)
    c, s = math.cos(pr), math.sin(pr)
    box("PenClip", (0.034, 0.0032, 0.0012), (px - 0.036 * c, py - 0.036 * s, pz + 0.0068), steel, 0.0005, 2, pr)

    # Used eraser in its paper sleeve
    rubber = pbr("EraserChalk", (0.74, 0.70, 0.63), 0.85)
    wrap = pbr("EraserSleeve", (0.05, 0.16, 0.36), 0.6)
    ex, ey, er = 0.43, -0.30, -0.35
    box("Eraser", (0.046, 0.021, 0.0125), (ex, ey, TOP + 0.0063), rubber, 0.0032, 4, er)
    box("EraserWrap", (0.026, 0.0216, 0.0130), (ex + 0.009 * math.cos(er), ey + 0.009 * math.sin(er), TOP + 0.0066), wrap, 0.0012, 2, er)

    ruler = pbr("WoodRuler", rough=0.5, alb=keep["ruler"])
    box("Ruler", (0.032, 0.30, 0.0035), (0.685, -0.05, TOP + 0.0018), ruler, 0.0008, 2, -0.22, uv="top")

    ms = [o for o in bpy.data.objects if o.type == "MESH"]
    groups = {}
    for o in ms:
        apply_all(o)
        groups.setdefault(o.data.materials[0].name, []).append(o)
    for k, v in groups.items():
        join(v, f"HeroDesk_{k}")
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, "hero_desk.blend"))
    print("DESK meshes", export("hero_desk_v2.glb"), "tris", sum(len(p.vertices) - 2 for o in bpy.data.objects for p in o.data.polygons))


merge_file("classroom_shell.glb", soften_floor)
merge_file("classroom_furniture.glb")
merge_file("chalkboard_wall_props.glb")
merge_file("kerala_exterior.glb")
build_desk()
