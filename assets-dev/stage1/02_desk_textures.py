"""Composes warm teak textures from the CC0 wood scan + desk masks. Run with: blender -b --python"""
import os
import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "textures")
PBR = os.path.join(HERE, "..", "classroom", "pbr")


def load(path):
    img = bpy.data.images.load(os.path.abspath(path), check_existing=False)
    img.colorspace_settings.name = "Non-Color"
    w, h = img.size
    a = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(a)
    return a.reshape(h, w, 4)[::-1, :, :3].copy()  # row 0 = top


def save(name, a, quality=90):
    h, w = a.shape[:2]
    if a.ndim == 2:
        a = np.repeat(a[..., None], 3, 2)
    rgba = np.ones((h, w, 4), np.float32)
    rgba[..., :3] = np.clip(a, 0, 1)
    img = bpy.data.images.new(name, w, h, alpha=False)
    img.colorspace_settings.name = "Non-Color"
    img.pixels.foreach_set(rgba[::-1].ravel())
    img.filepath_raw = os.path.join(OUT, name + ".jpg")
    img.file_format = "JPEG"
    img.save(quality=quality)


def resize(a, h, w):
    ys, xs = np.linspace(0, a.shape[0] - 1, h), np.linspace(0, a.shape[1] - 1, w)
    y0, x0 = ys.astype(int), xs.astype(int)
    y1, x1 = np.minimum(y0 + 1, a.shape[0] - 1), np.minimum(x0 + 1, a.shape[1] - 1)
    fy, fx = (ys - y0)[:, None, None], (xs - x0)[None, :, None]
    return ((a[y0][:, x0] * (1 - fx) + a[y0][:, x1] * fx) * (1 - fy)
            + (a[y1][:, x0] * (1 - fx) + a[y1][:, x1] * fx) * fy).astype(np.float32)


def blur(a, r):
    k = np.exp(-0.5 * (np.arange(-3 * r, 3 * r + 1) / r) ** 2)
    k /= k.sum()
    p = np.pad(a, 3 * r, mode="edge")
    p = np.apply_along_axis(np.convolve, 0, p, k, "valid")
    return np.apply_along_axis(np.convolve, 1, p, k, "valid").astype(np.float32)


def noise(h, w, cells, seed):
    r = np.random.default_rng(seed)
    out = np.zeros((h, w), np.float32)
    amp = 1.0
    for o in range(4):
        n = max(2, int(cells * 2 ** o))
        g = r.random((n, max(2, int(n * w / h)), 1)).astype(np.float32)
        out += amp * resize(g, h, w)[..., 0]
        amp *= 0.5
    return (out - out.min()) / (out.max() - out.min())


def teak(wood, gain=1.0):
    """Re-grade the scan to warm brown teak: keep the grain, drop the red cast."""
    lum = wood @ np.array([0.30, 0.59, 0.11], np.float32)
    lum = lum / lum.mean()
    t = np.clip(0.5 + (lum - 1) * 0.62, 0, 1)[..., None]
    dark, mid, light = (np.array(c, np.float32) for c in ([0.20, 0.105, 0.055], [0.50, 0.300, 0.165], [0.76, 0.520, 0.310]))
    c = np.where(t < 0.5, dark + (mid - dark) * t * 2, mid + (light - mid) * (t - 0.5) * 2)
    return np.clip(c * gain, 0, 1)


def normal_from_height(hgt, strength):
    gy, gx = np.gradient(hgt)
    n = np.dstack([-gx * strength, gy * strength, np.ones_like(hgt)])
    return n / np.linalg.norm(n, axis=2, keepdims=True)


wood = load(os.path.join(PBR, "wood_diffuse.png"))
wood_n = load(os.path.join(PBR, "wood_nor_gl.png")) * 2 - 1
wood_r = load(os.path.join(PBR, "wood_rough.png"))[..., 0]

# --- Shared furniture maps -------------------------------------------------
f = resize(wood, 1024, 1024)
save("teak_furniture_albedo", teak(f, 0.80))
save("teak_dark_albedo", teak(f, 0.58))

# --- Hero desk top ---------------------------------------------------------
W, H = 2048, 1156
carve, scratch, ink = (load(os.path.join(OUT, f"mask_{n}.png"))[..., 0] for n in ("carve", "scratch", "ink"))
rng = np.random.default_rng(4)
edges = [0, 262, 566, 842, H]
alb = np.zeros((H, W, 3), np.float32)
nrm = np.zeros((H, W, 3), np.float32)
rgh = np.zeros((H, W), np.float32)
hgt = np.zeros((H, W), np.float32)
big, big_n = wood, wood_n
S = big.shape[0]
for i, (a, b) in enumerate(zip(edges, edges[1:])):
    ph = b - a
    span = int(ph * S / W * 1.05)
    oy = [int(v * S) for v in (0.02, 0.27, 0.52, 0.78)][i]
    ox = int(rng.integers(0, S))
    rows, cols = (np.arange(oy, oy + span) % S), ((np.arange(S) + ox) % S)
    flip = -1 if i % 2 else 1
    p = big[rows][:, cols][:, ::flip]
    pn = big_n[rows][:, cols][:, ::flip].copy()
    pn[..., 0] *= flip
    alb[a:b] = teak(resize(p, ph, W), [1.0, 0.90, 1.07, 0.95][i])
    nrm[a:b] = resize(pn, ph, W)
    rgh[a:b] = resize(wood_r[rows][:, cols][:, ::flip][..., None], ph, W)[..., 0]
    # Rounded plank edges falling into the joint
    e = np.minimum(np.arange(ph), np.arange(ph)[::-1]).astype(np.float32)
    hgt[a:b] -= (np.exp(-e / 2.2) * 5.0 + np.exp(-e / 7.0) * 1.3)[:, None]
gap = np.exp(-np.min([np.abs(np.arange(H) - q) for q in edges[1:-1]], axis=0) / 1.9)[:, None]

soft = blur(carve, 2)
rim = np.clip(blur(carve, 4) - soft, 0, 1)
hgt += -soft * 9.0 + rim * 4.0 - scratch * 1.5
stain = noise(H, W, 3, 7)
wear = noise(H, W, 5, 11)

alb *= (0.84 + 0.30 * stain)[..., None]
# Years of forearms polish the playing area lighter and smoother
yy, xx = np.mgrid[0:H, 0:W]
worn = np.exp(-(((xx / W - 0.5) / 0.36) ** 2 + ((yy / H - 0.5) / 0.42) ** 2) ** 1.4)
alb *= (1 + 0.10 * worn)[..., None]
alb = alb * (1 - 0.86 * gap[..., None])
fresh = np.array([0.72, 0.50, 0.31], np.float32)
alb += (fresh - alb) * (scratch * 0.42)[..., None]
alb *= (1 - 0.56 * soft)[..., None]
alb += (fresh - alb) * (rim * 0.75)[..., None]
alb += (np.array([0.075, 0.095, 0.26], np.float32) - alb) * (ink * 0.80)[..., None]
border = np.minimum.reduce([xx, W - 1 - xx, yy, H - 1 - yy]).astype(np.float32)
chip = np.exp(-border / 9.0) * np.clip(wear * 2 - 0.55, 0, 1)
alb += (fresh * 1.05 - alb) * (chip * 0.65)[..., None]

n = normal_from_height(hgt, 0.55)
n[..., :2] += nrm[..., :2] * 0.55
n /= np.linalg.norm(n, axis=2, keepdims=True)
rough = np.clip(0.44 + (rgh - rgh.mean()) * 0.5 + 0.18 * wear - 0.09 * worn + 0.35 * soft + 0.2 * scratch, 0.30, 0.95)
# glTF packs roughness in G; keep metal (B) at 0
orm = np.dstack([np.ones_like(rough), rough, np.zeros_like(rough)])
save("desk_top_albedo", alb, 90)
save("desk_top_normal", n * 0.5 + 0.5, 90)
save("desk_top_orm", resize(orm, H // 2, W // 2), 88)
print("desk textures written")
