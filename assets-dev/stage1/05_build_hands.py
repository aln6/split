"""Hands v3: repacked UVs with baked skin detail, and tailored sleeves that run out of frame.

Reads assets-dev/hands/hand_rigged_v2.blend, writes public/models/hands. Run with: blender -b --python
"""
import math
import os
import bpy
import bmesh
import numpy as np
from mathutils import Vector, noise

HERE = os.path.dirname(os.path.abspath(__file__))
TEX = os.path.join(HERE, "textures")
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
SIZE = 1024
bpy.ops.wm.open_mainfile(filepath=os.path.join(ROOT, "assets-dev", "hands", "hand_rigged_v2.blend"))
sc = bpy.context.scene
sc.render.engine = "CYCLES"
sc.cycles.device = "CPU"
sc.cycles.samples = 4
sc.cycles.use_denoising = False


def smooth(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def activate(o):
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o


class Frame:
    """Anatomical axes of one hand in armature space."""

    def __init__(self, rig, s):
        b = lambda n: rig.data.bones[f"{n}.{s}"]
        self.b = b
        self.wrist = b("wrist").head_local.copy()
        mid = b("finger3-1").head_local
        idx, pnk = b("finger2-1").head_local, b("finger5-1").head_local
        fwd = (mid - self.wrist).normalized()
        across = (idx - pnk).normalized()
        palm = across.cross(fwd).normalized()
        if (b("finger1-3").tail_local - idx).dot(palm) < 0:
            palm = -palm
        self.up = -palm                                  # back of the hand
        self.back = (-fwd - self.up * (-fwd).dot(self.up)).normalized()   # towards the elbow
        self.side = self.back.cross(self.up).normalized()
        self.forearm = (b("lowerarm01").head_local - self.wrist).normalized()


# ------------------------------------------------------------------ skin
def paint_masks(o, f):
    me = o.data
    joints = []
    for d in range(1, 6):
        for k in range(1, 4):
            bone = f.b(f"finger{d}-{k}")
            joints.append((d, k, bone.head_local.copy(), (bone.tail_local - bone.head_local).normalized()))
    a = me.color_attributes.new("mA", "FLOAT_COLOR", "POINT")   # knuckle, along-joint, palm side, tip
    c = me.color_attributes.new("mB", "FLOAT_COLOR", "POINT")   # tendon, dorsum, nail-along, forearm
    tips = {d: f.b(f"finger{d}-3").tail_local.copy() for d in range(1, 6)}
    for i, v in enumerate(me.vertices):
        p, n = v.co, v.normal
        dorsal = n.dot(f.up)
        best = min(joints, key=lambda j: (p - j[2]).length)
        d, k, h, ax = best
        r = {1: 0.0125, 2: 0.0095, 3: 0.0075}[k] * (1.15 if d == 1 else 1)
        kn = math.exp(-((p - h).length / r) ** 2 * 0.75)
        along = (p - h).dot(ax)
        tip = max(math.exp(-((p - t).length / 0.012) ** 2) for t in tips.values())
        tend = 0.0
        for q in range(2, 6):
            m = f.b(f"finger{q}-1").head_local
            seg = m - f.wrist
            t = max(0.12, min(1.0, (p - f.wrist).dot(seg) / seg.length_squared))
            tend = max(tend, math.exp(-(((p - (f.wrist + seg * t)) - f.up * (p - (f.wrist + seg * t)).dot(f.up)).length / 0.0032) ** 2) * smooth(0.1, 0.35, t))
        dl = (p - f.wrist).dot(-f.back)
        dorsum = smooth(0.1, 0.7, dorsal) * smooth(-0.03, 0.02, dl) * (1 - smooth(0.075, 0.10, dl))
        a.data[i].color = (kn, along * 50 + 0.5, smooth(-0.1, 0.6, -dorsal), tip)
        near = min(range(1, 6), key=lambda q: (p - tips[q]).length)
        b3 = f.b(f"finger{near}-3")
        ax3 = (b3.tail_local - b3.head_local).normalized()
        c.data[i].color = (tend * smooth(0.2, 0.7, dorsal), dorsum, (p - b3.tail_local).dot(ax3) * 50 + 0.5, smooth(0.0, 0.05, (p - f.wrist).dot(f.back)))


def skin_nodes(mat, nail):
    """Procedural skin (or nail) with colour, roughness and bump outputs for baking."""
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    N, L = nt.nodes.new, nt.links.new

    def math_(op, a, b=None, clamp=False):
        m = N("ShaderNodeMath")
        m.operation = op
        m.use_clamp = clamp
        for s, v in zip(m.inputs, (a, b)):
            if v is None:
                continue
            if isinstance(v, (int, float)):
                s.default_value = v
            else:
                L(v, s)
        return m.outputs[0]

    def mix(fac, a, b):
        m = N("ShaderNodeMix")
        m.data_type = "RGBA"
        for s, v in ((m.inputs[0], fac), (m.inputs[6], a), (m.inputs[7], b)):
            if isinstance(v, (int, float)):
                s.default_value = v
            elif isinstance(v, tuple):
                s.default_value = (*v, 1)
            else:
                L(v, s)
        return m.outputs[2]

    def ramp(v, a, b):
        m = N("ShaderNodeMapRange")
        m.interpolation_type = "SMOOTHSTEP"
        m.inputs[1].default_value, m.inputs[2].default_value = a, b
        L(v, m.inputs[0])
        return m.outputs[0]

    def attr(name):
        at = N("ShaderNodeAttribute")
        at.attribute_name = name
        sp = N("ShaderNodeSeparateColor")
        L(at.outputs["Color"], sp.inputs[0])
        return (*sp.outputs[:3], at.outputs["Alpha"])

    co = N("ShaderNodeTexCoord").outputs["Object"]

    def nse(scale, detail=3, rough=0.55, dist=0.0):
        t = N("ShaderNodeTexNoise")
        t.inputs["Scale"].default_value = scale
        t.inputs["Detail"].default_value = detail
        t.inputs["Roughness"].default_value = rough
        t.inputs["Distortion"].default_value = dist
        L(co, t.inputs["Vector"])
        return t.outputs[0]

    kn, along, palm, tip = attr("mA")
    tend, dorsum, nailt, arm = attr("mB")
    out = N("ShaderNodeOutputMaterial")
    if nail:
        # 0.5 = finger tip; lunula near the cuticle, pale free edge at the tip
        col = mix(ramp(nailt, 0.22, 0.02), (0.58, 0.27, 0.195), (0.66, 0.40, 0.31))
        col = mix(ramp(nailt, 0.53, 0.60), col, (0.72, 0.52, 0.40))
        rough = math_("ADD", 0.36, math_("MULTIPLY", nse(300), 0.08))
        height = math_("MULTIPLY", nse(700), 0.02)
    else:
        blotch = ramp(nse(38, 4), 0.32, 0.70)
        fine = nse(420, 4, 0.65)
        col = mix(blotch, (0.400, 0.186, 0.102), (0.500, 0.252, 0.148))
        col = mix(math_("MULTIPLY", palm, 0.72), col, (0.640, 0.370, 0.262))
        col = mix(math_("MULTIPLY", kn, math_("SUBTRACT", 0.62, math_("MULTIPLY", palm, 0.5))), col, (0.330, 0.128, 0.078))
        col = mix(math_("MULTIPLY", tip, 0.45), col, (0.600, 0.265, 0.190))
        # Faint veins under the back of the hand
        vv = N("ShaderNodeTexVoronoi")
        vv.feature = "DISTANCE_TO_EDGE"
        vv.inputs["Scale"].default_value = 36
        warp = N("ShaderNodeVectorMath")
        nz = N("ShaderNodeTexNoise")
        nz.inputs["Scale"].default_value = 45
        L(co, nz.inputs["Vector"])
        sc_ = N("ShaderNodeVectorMath")
        sc_.operation = "SCALE"
        sc_.inputs["Scale"].default_value = 0.022
        L(nz.outputs["Color"], sc_.inputs[0])
        L(co, warp.inputs[0])
        L(sc_.outputs[0], warp.inputs[1])
        L(warp.outputs[0], vv.inputs["Vector"])
        vein = math_("MULTIPLY", ramp(vv.outputs["Distance"], 0.085, 0.0), dorsum)
        col = mix(math_("MULTIPLY", vein, 0.09), col, (0.250, 0.205, 0.165))
        # Transverse folds across each joint, deeper on the knuckle side
        wob = math_("MULTIPLY", math_("SUBTRACT", nse(130, 2), 0.5), 0.55)
        wave = math_("SINE", math_("MULTIPLY", math_("ADD", along, wob), 30.0))
        fold = math_("MULTIPLY", ramp(wave, 0.25, 1.0), math_("POWER", kn, 1.5))
        col = mix(math_("MULTIPLY", fold, 0.24), col, (0.215, 0.090, 0.055))
        cells = N("ShaderNodeTexVoronoi")
        cells.feature = "DISTANCE_TO_EDGE"
        cells.inputs["Scale"].default_value = 780
        L(co, cells.inputs["Vector"])
        pores = ramp(cells.outputs["Distance"], 0.0, 0.22)
        col = mix(math_("MULTIPLY", math_("SUBTRACT", 1.0, pores), 0.13), col, (0.24, 0.11, 0.07))
        col = mix(math_("MULTIPLY", ramp(fine, 0.60, 0.78), 0.16), col, (0.28, 0.13, 0.08))
        rough = math_("SUBTRACT", math_("ADD", 0.53, math_("MULTIPLY", fine, 0.20)), math_("MULTIPLY", tip, 0.07))
        height = math_("ADD", math_("MULTIPLY", pores, 0.05), math_("MULTIPLY", fold, -0.24))
        height = math_("ADD", height, math_("MULTIPLY", tend, 0.22))
        height = math_("ADD", height, math_("MULTIPLY", vein, 0.05))
        height = math_("ADD", height, math_("MULTIPLY", fine, 0.07))
    bump = N("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.6
    bump.inputs["Distance"].default_value = 0.0011
    L(height, bump.inputs["Height"])
    bs = N("ShaderNodeBsdfPrincipled")
    L(bump.outputs[0], bs.inputs["Normal"])
    em = N("ShaderNodeEmission")
    return dict(nt=nt, out=out, bs=bs, em=em, col=col, rough=rough)


def bake_hand(o, s, f):
    activate(o)
    for m in list(o.modifiers):
        if m.type == "MASK":
            bpy.ops.object.modifier_apply(modifier=m.name)
    # Drop the forearm that the sleeve always hides
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if (v.co - f.wrist).dot(f.forearm) > 0.085], context="VERTS")
    bm.to_mesh(o.data)
    bm.free()
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(margin=0.012)
    bpy.ops.object.mode_set(mode="OBJECT")
    paint_masks(o, f)
    sm, nm = bpy.data.materials.new("tmpSkin"), bpy.data.materials.new("tmpNail")
    ns = [skin_nodes(sm, False), skin_nodes(nm, True)]
    o.data.materials[0], o.data.materials[1] = sm, nm
    imgs = {}
    arm = next(m for m in o.modifiers if m.type == "ARMATURE")
    arm.show_render = arm.show_viewport = False
    for kind in ("albedo", "roughness", "normal"):
        im = bpy.data.images.new(f"hand_{kind}_{s}", SIZE, SIZE, alpha=False)
        im.colorspace_settings.name = "sRGB" if kind == "albedo" else "Non-Color"
        for d in ns:
            nt = d["nt"]
            t = nt.nodes.new("ShaderNodeTexImage")
            t.image = im
            nt.nodes.active = t
            for l in list(d["out"].inputs[0].links):
                nt.links.remove(l)
            if kind == "normal":
                nt.links.new(d["bs"].outputs[0], d["out"].inputs[0])
            else:
                nt.links.new(d["col"] if kind == "albedo" else d["rough"], d["em"].inputs[0])
                nt.links.new(d["em"].outputs[0], d["out"].inputs[0])
        bpy.ops.object.bake(type="NORMAL" if kind == "normal" else "EMIT", margin=16, use_clear=True)
        im.filepath_raw = os.path.join(TEX, f"hand_{kind}_{s}.jpg")
        im.file_format = "JPEG"
        im.save(quality=92)
        imgs[kind] = im.filepath_raw
    arm.show_render = arm.show_viewport = True
    # Single final material for skin + nails
    m = bpy.data.materials.new("HandSkin")
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]

    def tex(p, cs):
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = bpy.data.images.load(p)
        t.image.colorspace_settings.name = cs
        return t.outputs["Color"]
    nt.links.new(tex(imgs["albedo"], "sRGB"), b.inputs["Base Color"])
    sp = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(tex(imgs["roughness"], "Non-Color"), sp.inputs[0])
    nt.links.new(sp.outputs[1], b.inputs["Roughness"])
    nn = nt.nodes.new("ShaderNodeNormalMap")
    nt.links.new(tex(imgs["normal"], "Non-Color"), nn.inputs["Color"])
    nt.links.new(nn.outputs[0], b.inputs["Normal"])
    for p in o.data.polygons:
        p.material_index = 0
        p.use_smooth = True
    o.data.materials.clear()
    o.data.materials.append(m)
    for n in ("mA", "mB"):
        o.data.color_attributes.remove(o.data.color_attributes[n])


# ---------------------------------------------------------------- sleeves
def weave_maps():
    n = 256
    y, x = np.mgrid[0:n, 0:n]
    c = 8
    twill = ((x // (c // 2) + y // (c // 2)) % 4 < 2).astype(np.float32)
    prof = np.abs(np.sin(x / c * math.pi)) * twill + np.abs(np.sin(y / c * math.pi)) * (1 - twill)
    rng = np.random.default_rng(3)
    lum = 0.80 + 0.16 * prof + rng.normal(0, 0.03, (n, n)).astype(np.float32)
    gy, gx = np.roll(prof, -1, 0) - np.roll(prof, 1, 0), np.roll(prof, -1, 1) - np.roll(prof, 1, 1)
    nr = np.dstack([-gx * 0.6, -gy * 0.6, np.ones_like(prof)])
    nr = nr / np.linalg.norm(nr, axis=2, keepdims=True) * 0.5 + 0.5
    out = []
    for name, arr, cs in (("cloth_albedo", np.dstack([lum] * 3), "sRGB"), ("cloth_normal", nr, "Non-Color")):
        im = bpy.data.images.new(name, n, n, alpha=False)
        im.colorspace_settings.name = cs
        px = np.ones((n, n, 4), np.float32)
        px[..., :3] = np.clip(arr, 0, 1)
        im.pixels.foreach_set(px.ravel())
        im.filepath_raw = os.path.join(TEX, name + ".jpg")
        im.file_format = "JPEG"
        im.save(quality=90)
        out.append(im.filepath_raw)
    return out


def cloth_material():
    alb, nrm = weave_maps()
    m = bpy.data.materials.new("UniformSleeve")
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Roughness"].default_value = 0.86
    ta, tn, vc, mx, nn = (nt.nodes.new(k) for k in ("ShaderNodeTexImage", "ShaderNodeTexImage", "ShaderNodeVertexColor", "ShaderNodeMix", "ShaderNodeNormalMap"))
    ta.image, tn.image = bpy.data.images.load(alb), bpy.data.images.load(nrm)
    tn.image.colorspace_settings.name = "Non-Color"
    vc.layer_name = "Color"
    mx.data_type, mx.blend_type = "RGBA", "MULTIPLY"
    mx.inputs[0].default_value = 1
    nt.links.new(ta.outputs[0], mx.inputs[6])
    nt.links.new(vc.outputs[0], mx.inputs[7])
    nt.links.new(mx.outputs[2], b.inputs["Base Color"])
    nt.links.new(vc.outputs[1], b.inputs["Alpha"])
    nn.inputs["Strength"].default_value = 0.6
    nt.links.new(tn.outputs[0], nn.inputs["Color"])
    nt.links.new(nn.outputs[0], b.inputs["Normal"])
    return m


NAVY = Vector((0.030, 0.042, 0.092))


def build_sleeve(name, rig, f, s, wr, mat, bent, seed):
    seg = 40
    cuff_end = 0.080
    total = 0.84 if bent else 0.86
    # Ring positions: dense at the cuff and first folds, sparse once off screen
    st, d = [], 0.018
    while d < total:
        st.append(d)
        d += 0.0050 if d < 0.10 else 0.0100 if d < (0.42 if bent else 0.33) else 0.032
    st.append(total)
    elbow = 0.29
    # Centre line: leave the cuff along the forearm, settle parallel to the desk, then bend up if needed
    pts, dirs, p, prev = [], [], f.wrist.copy(), 0.0
    for q in st:
        for _ in range(4):
            u = prev + (q - prev) / 4
            t = smooth(0.03, 0.16, u)
            base = f.forearm.lerp((f.back + f.up * 0.10).normalized(), t).normalized()
            if bent:
                a = smooth(elbow - 0.055, elbow + 0.06, u) * math.radians(66)
                base = (base * math.cos(a) + f.up * math.sin(a)).normalized()
            p = p + base * (u - prev)
            prev = u
        pts.append(p.copy())
        dirs.append(base.copy())
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    col = bm.verts.layers.float_color.new("Color")
    off = Vector((seed * 7.3, seed * 3.1, seed * 5.7))

    def ring(i, q, inset=0.0):
        T = dirs[i]
        Sd = (f.side - T * f.side.dot(T)).normalized()
        U = Sd.cross(T).normalized()
        if U.dot(f.up) < 0 and not bent:
            U = -U
        grow = smooth(cuff_end, 0.30, q)
        rs, ru = wr[0] + 0.013 * grow, wr[1] + 0.017 * grow
        cuff = q < cuff_end
        gather = math.exp(-((q - cuff_end - 0.012) / 0.018) ** 2)
        eb = math.exp(-((q - elbow) / 0.075) ** 2)
        out = []
        for k in range(seg):
            a = k / seg * math.tau
            ca, sa = math.cos(a), math.sin(a)
            # Folds run around the arm, slightly spiralling, never perfectly even
            c3 = Vector((ca * 0.85, sa * 0.85, q * 21 + ca * 0.55 + sa * 0.35)) + off
            w = noise.noise(c3) + 0.5 * noise.noise(c3 * 2.1)
            ridge = 1 - abs(w) * 2.0
            if cuff:
                h = 0.0007 * noise.noise(c3 * 1.4)
                # placket overlap on the outer side
                da = math.atan2(math.sin(a - 0.9), math.cos(a - 0.9))
                h += 0.0016 if 0 < da < 0.5 else 0.0
                h -= 0.0010 * (math.exp(-((q - 0.0235) / 0.0016) ** 2) + math.exp(-((q - 0.0745) / 0.0016) ** 2))
                cav = 1.0 - 0.30 * (math.exp(-((q - 0.0235) / 0.0022) ** 2) + math.exp(-((q - 0.0745) / 0.0022) ** 2))
                h += 0.0016
            else:
                amp = 0.0034 + 0.0030 * eb + 0.0016 * grow
                pleat = math.sin(a * 11 + noise.noise(c3) * 2) * 0.0019 * gather
                h = amp * ridge * smooth(cuff_end, cuff_end + 0.03, q) + pleat + 0.0045 * gather
                cav = 0.72 + 0.34 * max(0.0, min(1.0, ridge)) - 0.10 * gather * (pleat < 0)
            if q < 0.0801 and q > 0.0770:
                h -= 0.0030
                cav *= 0.55
            v = bm.verts.new(pts[i] + Sd * ca * (rs + h - inset) + U * sa * (ru + h - inset))
            fade = 1 - smooth(total - 0.36, total - 0.02, q) if bent else 1.0
            shade = cav * (0.93 + 0.10 * noise.noise(c3 * 0.4)) * (0.45 if inset else 1.0)
            v[col] = (NAVY.x * shade, NAVY.y * shade, NAVY.z * shade, fade)
            out.append(v)
        return out

    rows = [(0.034, ring(3, 0.034, 0.0042)), (0.018, ring(0, 0.018, 0.0030))]    # turned-in hem
    rows += [(q, ring(i, q)) for i, q in enumerate(st)]
    SC = 1 / 0.026
    for (qa, a), (qb, b) in zip(rows, rows[1:]):
        for k in range(seg):
            j = (k + 1) % seg
            fc = bm.faces.new((a[k], a[j], b[j], b[k]))
            circ = 2 * math.pi * wr[0]
            for l, (kk, qq) in zip(fc.loops, ((k, qa), (k + 1, qa), (k + 1, qb), (k, qb))):
                l[uv].uv = (round(circ * SC) * kk / seg, qq * SC)
    if not bent:
        bm.faces.new(rows[-1][1])

    # Four-hole shirt button on the placket
    i = min(range(len(st)), key=lambda z: abs(st[z] - 0.050))
    T = dirs[i]
    Sd = (f.side - T * f.side.dot(T)).normalized()
    U = Sd.cross(T).normalized()
    ang = 1.18
    nrm = (Sd * math.cos(ang) * wr[1] + U * math.sin(ang) * wr[0]).normalized()
    ctr = pts[i] + Sd * math.cos(ang) * (wr[0] + 0.0036) + U * math.sin(ang) * (wr[1] + 0.0036)
    e1 = T
    e2 = nrm.cross(e1).normalized()
    btn = []
    for r, z, sh in ((0.0056, -0.001, .8), (0.0058, 0.0010, 1.0), (0.0052, 0.0018, 1.25), (0.0041, 0.0017, .85), (0.0034, 0.0012, .75), (0.0013, 0.0012, .8)):
        rr = []
        for k in range(16):
            a = k / 16 * math.tau
            v = bm.verts.new(ctr + (e1 * math.cos(a) + e2 * math.sin(a)) * r + nrm * z)
            hole = 0.12 if r == 0.0013 and k % 4 == 0 else 1.0
            v[col] = (0.10 * sh * hole, 0.12 * sh * hole, 0.20 * sh * hole, 1)
            rr.append(v)
        btn.append(rr)
    for a, b in zip(btn, btn[1:]):
        for k in range(16):
            bm.faces.new((a[k], a[(k + 1) % 16], b[(k + 1) % 16], b[k]))
    bm.faces.new(btn[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat)
    for pl in me.polygons:
        pl.use_smooth = True
    me.color_attributes.active_color_index = 0
    me.color_attributes.render_color_index = 0
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    o.parent = rig
    o.matrix_parent_inverse.identity()
    vg = o.vertex_groups.new(name=f"lowerarm02.{s}")
    vg.add(range(len(me.vertices)), 1.0, "REPLACE")
    am = o.modifiers.new("Armature", "ARMATURE")
    am.object = rig
    return o


cloth = cloth_material()
for s, out in (("R", "left"), ("L", "right")):       # the game mirrors sides: MakeHuman R is the left.glb
    rig, hand, old, root = (bpy.data.objects[f"{n}_{s}"] for n in ("Armature", "HandMesh", "Sleeve", "HandRoot"))
    f = Frame(rig, s)
    bpy.data.objects.remove(old, do_unlink=True)
    cs = [(v.co - f.wrist) for v in hand.data.vertices if 0.015 < (v.co - f.wrist).dot(f.forearm) < 0.06]
    wr = (max(abs(c.dot(f.side)) for c in cs) + 0.0045, max(abs((c - f.forearm * c.dot(f.forearm)).dot(f.up)) for c in cs) + 0.0045)
    print("WRIST", s, [round(x, 4) for x in wr])
    bake_hand(hand, s, f)
    near = build_sleeve("SleeveNear", rig, f, s, wr, cloth, False, 1 if s == "R" else 2)
    far = build_sleeve("SleeveFar", rig, f, s, wr, cloth, True, 3 if s == "R" else 4)
    bpy.ops.object.select_all(action="DESELECT")
    for o in (root, rig, hand, near, far):
        o.select_set(True)
    bpy.context.view_layer.objects.active = root
    p = os.path.join(ROOT, "public", "models", "hands", out + ".glb")
    bpy.ops.export_scene.gltf(filepath=p, export_format="GLB", use_selection=True, export_apply=False,
                              export_skins=True, export_all_influences=False, export_image_format="AUTO",
                              export_vertex_color="ACTIVE", export_animations=False)
    print("EXPORTED", out, os.path.getsize(p) // 1024, "KB", {o.name: len(o.data.polygons) for o in (hand, near, far)})
    near.name, far.name = near.name + "_" + s, far.name + "_" + s
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, "hands_v3.blend"))
