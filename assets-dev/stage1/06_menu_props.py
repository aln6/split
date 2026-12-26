"""Home-screen still life: tiffin carrier, chaya, manchadi seeds, umbrella. blender -b --factory-startup --python"""
import math
import os
import random
import bpy
import bmesh
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "..", "public", "models", "classroom", "menu_props.glb")
TOP = 0.74
bpy.ops.wm.read_factory_settings(use_empty=True)
rng = random.Random(5)


def mat(name, color, rough, metal=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    return m


steel = mat("PropSteel", (0.86, 0.79, 0.68), 0.27, 1.0)
tea = mat("PropChaya", (0.46, 0.20, 0.075), 0.25)
foam = mat("PropFoam", (0.72, 0.50, 0.30), 0.8)
glass = mat("PropGlassRim", (0.50, 0.42, 0.32), 0.06)
seed = mat("PropManchadi", (0.62, 0.018, 0.012), 0.16)
black = mat("PropUmbrella", (0.012, 0.012, 0.015), 0.62)
cane = mat("PropCane", (0.34, 0.15, 0.05), 0.35)


def add(name, bm, m, M=Matrix.Identity(4)):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(m)
    me.transform(M)
    for p in me.polygons:
        p.use_smooth = True
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.shade_auto_smooth(angle=math.radians(35))
    for md in list(o.modifiers):
        bpy.ops.object.modifier_apply(modifier=md.name)
    return o


def lathe(name, prof, m, loc, segs=40, flute=0.0):
    """prof: (radius, z) pairs from bottom to top."""
    bm = bmesh.new()
    rings = []
    for r, z in prof:
        rings.append([bm.verts.new(((r * (1 - flute * (i % 2))) * math.cos(i / segs * math.tau),
                                    (r * (1 - flute * (i % 2))) * math.sin(i / segs * math.tau), z)) for i in range(segs)])
    for a, b in zip(rings, rings[1:]):
        for i in range(segs):
            bm.faces.new((a[i], a[(i + 1) % segs], b[(i + 1) % segs], b[i]))
    bm.faces.new(rings[0])
    bm.faces.new(rings[-1])
    return add(name, bm, m, Matrix.Translation(loc))


def tube(name, pts, r, m, segs=10):
    bm = bmesh.new()
    rings = []
    pts = [Vector(p) for p in pts]
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        ref = Vector((1, 0, 0)) if abs(t.x) < 0.9 else Vector((0, 1, 0))
        u = t.cross(ref).normalized()
        v = t.cross(u)
        rr = r[i] if isinstance(r, list) else r
        rings.append([bm.verts.new(p + (u * math.cos(a) + v * math.sin(a)) * rr) for a in (k / segs * math.tau for k in range(segs))])
    for a, b in zip(rings, rings[1:]):
        for k in range(segs):
            bm.faces.new((a[k], a[(k + 1) % segs], b[(k + 1) % segs], b[k]))
    bm.faces.new(rings[0])
    bm.faces.new(rings[-1])
    return add(name, bm, m)


# Three-tier tiffin carrier (Blender y = -game z)
tx, ty = 0.55, 0.27
prof = [(0.050, 0.0), (0.056, 0.003)]
for k in range(3):
    z = 0.004 + k * 0.047
    prof += [(0.0565, z), (0.0570, z + 0.030), (0.0570, z + 0.039), (0.0600, z + 0.040), (0.0600, z + 0.0445), (0.0565, z + 0.046)]
prof += [(0.0575, 0.147), (0.0560, 0.156), (0.0420, 0.163), (0.0120, 0.166), (0.0100, 0.170), (0.0120, 0.176), (0.0060, 0.180)]
lathe("Tiffin", prof, steel, (tx, ty, TOP))
ang = 0.5
c, s = math.cos(ang), math.sin(ang)
side = lambda q, z: (tx + c * q, ty + s * q, TOP + z)
arc = [side(-0.066, 0.004)] + [side(-0.066, z) for z in (0.06, 0.12, 0.165)]
arc += [side(-0.066 * math.cos(a), 0.165 + 0.048 * math.sin(a)) for a in [i / 12 * math.pi for i in range(1, 12)]]
arc += [side(0.066, z) for z in (0.165, 0.12, 0.06, 0.004)]
tube("TiffinHandle", arc, 0.0036, steel)

# Small fluted tea-shop glass of chaya
gx, gy = 0.40, 0.10
lathe("ChayaBody", [(0.0225, 0.006), (0.0235, 0.010), (0.0295, 0.072)], tea, (gx, gy, TOP), 28, 0.035)
lathe("ChayaFoam", [(0.0294, 0.072), (0.0297, 0.0752), (0.0270, 0.0765)], foam, (gx, gy, TOP), 28)
lathe("GlassBase", [(0.0225, 0.0), (0.0240, 0.002), (0.0236, 0.0065)], glass, (gx, gy, TOP), 28)
bm = bmesh.new()
R = []
for r, z in [(0.0300, 0.075), (0.0308, 0.0835), (0.0298, 0.0838), (0.0288, 0.0765)]:
    R.append([bm.verts.new((r * math.cos(i / 28 * math.tau), r * math.sin(i / 28 * math.tau), z)) for i in range(28)])
for a, b in zip(R, R[1:] + R[:1]):
    for i in range(28):
        bm.faces.new((a[i], a[(i + 1) % 28], b[(i + 1) % 28], b[i]))
add("GlassRim", bm, glass, Matrix.Translation((gx, gy, TOP)))

# Manchadikuru, the red lucky seeds every Kerala child collects
bm = bmesh.new()
for i in range(34):
    a, d = rng.uniform(0, math.tau), abs(rng.gauss(0, 0.032))
    x, y = 0.30 + math.cos(a) * d * 1.3, -0.02 + math.sin(a) * d
    T = Matrix.Translation((x, y, TOP + 0.0026)) @ Matrix.Rotation(rng.uniform(0, 3), 4, "Z") @ Matrix.Diagonal((1.0, 0.86, 0.62, 1))
    bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=7, radius=0.0042, matrix=T)
add("Manchadi", bm, seed)

# Black school umbrella hooked on the desk edge
ux, uy = 0.795, -0.05
hook = [(ux - 0.052 + 0.0, uy, TOP - 0.004)]
hook = [(ux - 0.026 - 0.026 * math.cos(a), uy, TOP + 0.010 + 0.034 * math.sin(a)) for a in [i / 10 * math.pi for i in range(0, 11)]]
hook += [(ux, uy, TOP - 0.02), (ux, uy, TOP - 0.10)]
tube("UmbrellaHandle", hook, 0.0066, cane, 12)
bm = bmesh.new()
rings = []
segs = 32
for z, r in [(-0.095, 0.012), (-0.11, 0.021), (-0.20, 0.031), (-0.34, 0.030), (-0.50, 0.022), (-0.60, 0.010), (-0.615, 0.004)]:
    rings.append([bm.verts.new((ux + (r * (1 + 0.20 * math.cos(8 * a + z * 9))) * math.cos(a), uy + (r * (1 + 0.20 * math.cos(8 * a + z * 9))) * math.sin(a), TOP + z)) for a in (k / segs * math.tau for k in range(segs))])
for a, b in zip(rings, rings[1:]):
    for k in range(segs):
        bm.faces.new((a[k], a[(k + 1) % segs], b[(k + 1) % segs], b[k]))
bm.faces.new(rings[0])
bm.faces.new(rings[-1])
add("Umbrella", bm, black)
lathe("UmbrellaTip", [(0.004, -0.66), (0.0045, -0.61)], steel, (ux, uy, TOP), 10)

# Modelled on the right edge, then swung round to the side the home camera sees
swing = Matrix.Translation((-0.32, -0.34, 0)) @ Matrix.Rotation(math.pi / 2, 4, "Z")
for o in bpy.data.objects:
    if o.name.startswith("Umbrella"):
        o.data.transform(swing)

groups = {}
for o in [o for o in bpy.data.objects if o.type == "MESH"]:
    groups.setdefault(o.data.materials[0].name, []).append(o)
for k, v in groups.items():
    bpy.ops.object.select_all(action="DESELECT")
    for o in v:
        o.select_set(True)
    bpy.context.view_layer.objects.active = v[0]
    if len(v) > 1:
        bpy.ops.object.join()
    v[0].name = k
bpy.ops.export_scene.gltf(filepath=os.path.abspath(OUT), export_format="GLB", export_yup=True)
print("PROPS", len(groups), "meshes", os.path.getsize(OUT) // 1024, "KB")
