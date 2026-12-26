"""Ray-traced menu card art from the game's own hands. blender -b --python 08_card_art.py -- <card|all>"""
import math
import os
import sys
import bpy
from mathutils import Matrix, Quaternion, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
MODELS = os.path.join(ROOT, "public", "models")
OUT = os.path.join(ROOT, "src", "ui", "cards")
want = sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else "all"
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
C = Matrix.Rotation(-math.pi / 2, 4, "X")       # Blender Z-up -> glTF Y-up
Ci = C.inverted()


def load(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    return [o for o in bpy.data.objects if o not in before]


for f in ("hero_desk_v2", "menu_props", "classroom_shell", "classroom_furniture", "chalkboard_wall_props"):
    load(os.path.join(MODELS, "classroom", f + ".glb"))

# Finger curl per pose, matching src/hands/handPoses.ts (proximal, middle, tip)
OPEN, CURL = (0.04, 0.06, 0.04), (1.44, 1.60, 1.04)
SPLAY = {1: (.88, .03, .03, .09, .18), 2: (.88, .08, -.04, .09, .18), 3: (.88, .09, .01, -.07, .18), 4: (.88, .10, .03, -.04, -.10), 0: (.64, -.02, .02, .08, .16)}


def hand(side, seat, count, x, z, y=0.0, yaw=0.0, pitch=0.0, roll=0.0):
    objs = load(os.path.join(MODELS, "hands", side + ".glb"))
    arm = next(o for o in objs if o.type == "ARMATURE")
    drop = "SleeveFar" if seat == "near" else "SleeveNear"
    for o in objs:
        if o.name.startswith(drop):
            o.hide_render = True
        if o.type == "MESH":
            for m in o.data.materials:
                if m and "Skin" in m.name:
                    nt = m.node_tree
                    b = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
                    src = b.inputs["Base Color"].links[0].from_socket
                    mx = nt.nodes.new("ShaderNodeMix")
                    mx.data_type, mx.blend_type = "RGBA", "MULTIPLY"
                    mx.inputs[0].default_value = 1
                    mx.inputs[7].default_value = (0.66, 0.50, 0.40, 1)
                    nt.links.new(src, mx.inputs[6])
                    nt.links.new(mx.outputs[2], b.inputs["Base Color"])
                    b.inputs["Subsurface Weight"].default_value = 0.08
                    b.inputs["Subsurface Radius"].default_value = (0.010, 0.004, 0.002)
                if m and "Sleeve" in m.name:
                    m.surface_render_method = "BLENDED"
    sgn = 1 if side == "left" else -1
    for pb in arm.pose.bones:
        n = pb.name.split(".")[0]
        if not n.startswith("finger"):
            continue
        f, j = int(n[6]), int(n[8])
        if f == 1:
            curl = ((.44, .52, .34) if count == 0 else (.36, .56, .44))[j - 1]
        else:
            curl = (OPEN if f - 1 <= count else CURL)[j - 1]
        pb.rotation_mode = "QUATERNION"
        rest = pb.rotation_quaternion.copy()
        q = Quaternion((1, 0, 0), -curl)      # Blender's importer flips the bone's X axis
        if j == 1:
            q = Quaternion((0, 0, 1), -SPLAY[count][f - 1] * sgn) @ q
        pb.rotation_quaternion = rest @ q if rest.magnitude else q
    lift = {0: .045, 4: .016}.get(count, .042)
    ry = (0 if seat == "near" else math.pi) + yaw
    T = (Matrix.Translation((x, 0.74 + 0.028 + lift + y, z)) @ Matrix.Rotation(ry, 4, "Y") @ Matrix.Rotation(pitch, 4, "X")
         @ Matrix.Rotation(roll, 4, "Z") @ Matrix.Rotation(math.pi / 2, 4, "X") @ Matrix.Scale(1.05, 4))
    M = Ci @ T @ C
    for o in objs:
        if o.parent is None:
            o.matrix_world = M @ o.matrix_world
    return objs


def g(p):
    """Game coordinates to Blender."""
    return Ci @ Vector(p)


def light(kind, pos, target, energy, color, size=0.0):
    d = bpy.data.lights.new("L", kind)
    d.energy, d.color = energy, color
    if kind == "SUN":
        d.angle = 0.02
    if kind == "AREA":
        d.size = size
    o = bpy.data.objects.new("L", d)
    sc.collection.objects.link(o)
    o.location = g(pos)
    o.rotation_euler = (g(target) - g(pos)).to_track_quat("-Z", "Y").to_euler()
    return o


w = bpy.data.worlds.new("W")
sc.world = w
w.use_nodes = True
w.node_tree.nodes["Background"].inputs[0].default_value = (0.75, 0.80, 0.86, 1)
w.node_tree.nodes["Background"].inputs[1].default_value = 0.35
light("SUN", (-9.2, 3.9, 2.2), (0, 0, 0), 11, (1.0, 0.72, 0.42))
rim = light("AREA", (0.9, 1.5, -0.9), (0, 0.8, 0), 14, (1.0, 0.80, 0.55), 0.8)
light("AREA", (0.2, 1.7, 1.2), (0, 0.8, 0), 7, (0.85, 0.92, 1.0), 1.2)

sc.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
for kind in ("OPTIX", "CUDA"):
    try:
        prefs.compute_device_type = kind
        prefs.get_devices()
        for d in prefs.devices:
            d.use = d.type == kind
        if any(d.use for d in prefs.devices):
            sc.cycles.device = "GPU"
            break
    except TypeError:
        continue
sc.cycles.samples = 96
sc.cycles.use_denoising = True
sc.cycles.max_bounces = 5
sc.view_settings.view_transform = "AgX"
sc.view_settings.look = "AgX - Medium High Contrast"
sc.view_settings.exposure = 0.35
sc.render.image_settings.file_format = "JPEG"
sc.render.image_settings.quality = 86


def shoot(name, pos, target, lens, focus, size, fstop=2.2):
    cd = bpy.data.cameras.new(name)
    cd.lens = lens
    cd.clip_start = 0.02
    cd.dof.use_dof = True
    cd.dof.focus_distance = (g(focus) - g(pos)).length
    cd.dof.aperture_fstop = fstop
    co = bpy.data.objects.new(name, cd)
    sc.collection.objects.link(co)
    co.location = g(pos)
    co.rotation_euler = (g(target) - g(pos)).to_track_quat("-Z", "Y").to_euler()
    sc.camera = co
    sc.render.resolution_x, sc.render.resolution_y = size
    sc.render.filepath = os.path.join(OUT, name + ".jpg")
    bpy.ops.render.render(write_still=True)
    print("CARD", name, os.path.getsize(sc.render.filepath) // 1024, "KB", sc.cycles.device)


if want in ("single", "all"):
    a = hand("right", "near", 2, 0.10, 0.17, yaw=0.18) + hand("left", "far", 1, 0.02, -0.17, yaw=0.10)
    shoot("single", (-0.24, 0.98, 0.30), (0.055, 0.80, -0.01), 38, (0.05, 0.80, 0.03), (760, 860))
    for o in a:
        bpy.data.objects.remove(o, do_unlink=True)
if want in ("online", "all"):
    a = hand("left", "near", 3, -0.03, 0.155, y=0.03, pitch=0.10) + hand("right", "far", 4, -0.02, -0.17)
    shoot("online", (0.46, 0.93, 0.05), (-0.03, 0.80, -0.01), 40, (-0.02, 0.80, 0.0), (760, 860))
    for o in a:
        bpy.data.objects.remove(o, do_unlink=True)
if want in ("friend", "all"):
    a = []
    for s, seat, n, x, z in (("left", "near", 1, -.15, .20), ("right", "near", 2, .15, .20), ("left", "far", 3, .15, -.20), ("right", "far", 1, -.15, -.20)):
        a += hand(s, seat, n, x, z)
    shoot("friend", (0.02, 1.62, 0.05), (0.0, 0.74, 0.0), 42, (0, 0.80, 0), (900, 420), 8)
    for o in a:
        bpy.data.objects.remove(o, do_unlink=True)
if want in ("rules", "all"):
    shoot("rules", (0.02, 0.92, 0.34), (0.44, 0.775, -0.14), 40, (0.40, 0.78, -0.10), (900, 420), 2.8)
