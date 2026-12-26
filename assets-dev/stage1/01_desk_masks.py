"""Draws the hero desk's carving / ink / scratch masks. Run with system Python (needs Pillow).

Image space: x = desk left..right (1.56 m), y = far edge..near edge (0.88 m).
"""
import math
import os
import random
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "textures")
W, H = 2048, 1156
PX = W / 1.56  # pixels per metre
rng = random.Random(10)
FONTS = r"C:\Windows\Fonts"


def at(x, z):
    """Desk metres (three.js x, z) to pixels."""
    return (x + 0.78) * PX, (z + 0.44) * PX


def new():
    return Image.new("L", (W, H), 0)


def text(img, s, x, z, size_m, font, angle=0, fill=255):
    f = ImageFont.truetype(os.path.join(FONTS, font), int(size_m * PX))
    box = f.getbbox(s)
    layer = Image.new("L", (box[2] + 40, box[3] + 40), 0)
    ImageDraw.Draw(layer).text((20, 10), s, font=f, fill=fill)
    layer = layer.rotate(angle, expand=True, resample=Image.Resampling.BICUBIC)
    cx, cy = at(x, z)
    img.paste(255, (int(cx - layer.width / 2), int(cy - layer.height / 2)), layer)


def wobbly(draw, pts, width, fill=255, jitter=1.6):
    out = []
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        n = max(2, int(math.hypot(x1 - x0, y1 - y0) / 14))
        out += [(x0 + (x1 - x0) * i / n + rng.uniform(-jitter, jitter),
                 y0 + (y1 - y0) * i / n + rng.uniform(-jitter, jitter)) for i in range(n)]
    out.append(pts[-1])
    draw.line(out, fill=fill, width=width, joint="curve")


carve = new()
d = ImageDraw.Draw(carve)
text(carve, "SPLIT", 0.0, 0.335, 0.085, "segoeprb.ttf", 3)
x0, y0 = at(-0.10, 0.392)
wobbly(d, [(x0, y0), (x0 + 0.21 * PX, y0 - 10)], 5)
text(carve, "LAST BENCH", 0.02, -0.365, 0.042, "segoeprb.ttf", -2)
text(carve, "10-B", -0.60, -0.30, 0.075, "segoeprb.ttf", 9)
text(carve, "2+3=0", 0.60, 0.21, 0.040, "segoeprb.ttf", -7)
# Heart with initials
hx, hy = at(-0.47, -0.10)
heart = []
for i in range(41):
    t = i / 40 * math.tau
    heart.append((hx + 3.4 * 16 * math.sin(t) ** 3 * 0.95,
                  hy - 3.4 * (13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t))))
wobbly(d, heart, 5)
text(carve, "R+S", -0.47, -0.105, 0.030, "segoeprb.ttf", 4)
# Tally marks: someone has been counting wins
tx, ty = at(0.42, -0.33)
for k in range(4):
    wobbly(d, [(tx + k * 17, ty), (tx + k * 17 + 3, ty + 52)], 4)
wobbly(d, [(tx - 12, ty + 42), (tx + 66, ty + 8)], 4)
# Compass-point arcs
for cx, cz, r in [(0.02, 0.02, 0.052), (-0.66, 0.33, 0.045)]:
    px, py = at(cx, cz)
    rr = r * PX
    d.arc((px - rr, py - rr, px + rr, py + rr), rng.randint(0, 90), rng.randint(300, 420), fill=150, width=2)
    d.ellipse((px - 4, py - 4, px + 4, py + 4), fill=255)
carve.filter(ImageFilter.GaussianBlur(0.8)).save(os.path.join(OUT, "mask_carve.png"))

scratch = new()
d = ImageDraw.Draw(scratch)
for _ in range(150):
    x, y = rng.uniform(0, W), rng.uniform(0, H)
    ang = rng.gauss(0, 0.9)
    ln = rng.uniform(20, 210) * (1.6 if rng.random() < 0.12 else 1)
    bend = rng.uniform(-0.12, 0.12)
    pts = [(x + math.cos(ang + bend * t) * ln * t, y + math.sin(ang + bend * t) * ln * t) for t in (0, .25, .5, .75, 1)]
    d.line(pts, fill=rng.randint(45, 170), width=1 if rng.random() < 0.8 else 2)
scratch.filter(ImageFilter.GaussianBlur(0.6)).save(os.path.join(OUT, "mask_scratch.png"))

ink = new()
d = ImageDraw.Draw(ink)
# Biro noughts and crosses
gx, gy = at(0.46, 0.02)
c = 38
for k in (1, 2):
    wobbly(d, [(gx + k * c, gy), (gx + k * c + 2, gy + 3 * c)], 3, 210)
    wobbly(d, [(gx, gy + k * c), (gx + 3 * c, gy + k * c - 2)], 3, 210)
for i, m in enumerate("XO.OXX..O"):
    mx, my = gx + (i % 3) * c + 9, gy + (i // 3) * c + 9
    if m == "X":
        d.line((mx, my, mx + 20, my + 20), fill=215, width=3)
        d.line((mx + 20, my, mx, my + 20), fill=215, width=3)
    elif m == "O":
        d.ellipse((mx, my, mx + 20, my + 20), outline=215, width=3)
# Pen-nib test squiggle and leaked ink
sx, sy = at(-0.16, -0.24)
d.line([(sx + i * 2.4, sy + math.sin(i * 0.55) * 11 + i * 0.12) for i in range(62)], fill=170, width=2)
blot = new()
bd = ImageDraw.Draw(blot)
for bx, bz, r in [(0.15, 0.17, 15), (-0.70, -0.06, 20)]:
    px, py = at(bx, bz)
    for _ in range(16):
        ox, oy, q = rng.gauss(0, r * .55), rng.gauss(0, r * .4), rng.uniform(r * .3, r * .8)
        bd.ellipse((px + ox - q, py + oy - q, px + ox + q, py + oy + q), fill=150)
blot = blot.filter(ImageFilter.GaussianBlur(3.2))
ImageChops.lighter(ink.filter(ImageFilter.GaussianBlur(0.7)), blot).save(os.path.join(OUT, "mask_ink.png"))
print("masks written")
