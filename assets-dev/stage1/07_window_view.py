"""Hazy backlit coconut grove seen through the classroom windows. System Python + Pillow."""
import math
import os
import random
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "..", "public", "models", "classroom", "window_view.jpg")
W, H = 1536, 768
rng = random.Random(21)
sky = Image.new("RGB", (W, H))
px = ImageDraw.Draw(sky)
for y in range(H):
    t = y / H
    a, b = (255, 236, 190), (214, 214, 142)
    px.line((0, y, W, y), fill=tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3)))


def palm(d, x, base, h, col, lean):
    n = 16
    pts = [(x + lean * (i / n) ** 1.6, base - h * i / n) for i in range(n + 1)]
    for i in range(n):
        d.line((*pts[i], *pts[i + 1]), fill=col, width=max(3, int(h * 0.030 * (1 - 0.45 * i / n))))
    cx, cy = pts[-1]
    for k in range(15):
        ang = -math.pi / 2 + (k - 7) * 0.40 + rng.uniform(-0.1, 0.1)
        L = h * rng.uniform(0.36, 0.48)
        prev = (cx, cy)
        for q in range(1, 13):
            t = q / 12
            fx = cx + math.cos(ang) * L * t
            fy = cy + math.sin(ang) * L * t * 0.8 + L * 0.62 * t * t
            d.line((*prev, fx, fy), fill=col, width=max(2, int(h * 0.007)))
            leaf = L * 0.24 * math.sin(math.pi * min(1, t * 0.9 + 0.1))
            for sgn in (-1, 1):
                la = math.atan2(fy - prev[1], fx - prev[0]) + sgn * 1.0
                d.line((fx, fy, fx + math.cos(la) * leaf, fy + abs(math.sin(la)) * leaf + leaf * 0.35), fill=col, width=max(2, int(h * 0.006)))
            prev = (fx, fy)
    for k in range(5):
        r = h * 0.018
        ox, oy = cx + rng.uniform(-2, 2) * r, cy + rng.uniform(0.5, 2) * r
        d.ellipse((ox - r, oy - r, ox + r, oy + r), fill=col)


img = sky
for col, n, hs, blur, base in (
    ((186, 196, 122), 16, (250, 360), 5, 0.80),
    ((128, 156, 74), 11, (360, 480), 3, 0.90),
    ((66, 104, 40), 7, (470, 610), 1.6, 1.0),
):
    lay = Image.new("RGBA", (W, H), (*col, 0))
    d = ImageDraw.Draw(lay)
    for x in range(-40, W + 40, 26):      # undergrowth
        r = rng.randint(34, 78)
        y = H * base + rng.randint(-26, 26)
        d.ellipse((x - r, y - r, x + r, y + r), fill=(*col, 255))
    d.rectangle((0, int(H * base), W, H), fill=(*col, 255))
    for i in range(n):
        palm(d, (i + rng.uniform(0.2, 0.8)) * W / n, H * base, rng.randint(*hs), (*col, 255), rng.uniform(-90, 90))
    lay = lay.filter(ImageFilter.GaussianBlur(blur))
    img = Image.alpha_composite(img.convert("RGBA"), lay).convert("RGB")
glow = Image.new("L", (W, H), 0)
ImageDraw.Draw(glow).ellipse((W * 0.40, -H * 0.35, W * 0.92, H * 0.55), fill=165)
img = Image.composite(Image.new("RGB", (W, H), (255, 240, 200)), img, glow.filter(ImageFilter.GaussianBlur(120)))
img.save(OUT, quality=84)
print("window view", os.path.getsize(OUT) // 1024, "KB")
