import math
import os
import random
from PIL import Image, ImageChops, ImageDraw, ImageEnhance, ImageFilter, ImageFont

TEX_DIR = r"d:\Game\SPLIT\assets-dev\classroom\textures"
PBR_DIR = r"d:\Game\SPLIT\assets-dev\classroom\pbr"
os.makedirs(TEX_DIR, exist_ok=True)
rng = random.Random(202612)


def load_pbr(name, size):
    return Image.open(os.path.join(PBR_DIR, name)).convert("RGB").resize(size, Image.Resampling.LANCZOS)


def load_pbr_gray(name, size):
    return Image.open(os.path.join(PBR_DIR, name)).convert("L").resize(size, Image.Resampling.LANCZOS)


def make_chalkboard():
    w, h = 2048, 1024
    # Use concrete diffuse/roughness as organic slate micro-texture base
    slate_tex = load_pbr_gray("concrete_diffuse.png", (w, h))
    base = Image.new("RGB", (w, h), (22, 42, 33))
    bpx = base.load()
    spx = slate_tex.load()

    for y in range(h):
        vy = y / h
        tray_dust = max(0.0, (vy - 0.80) / 0.20) ** 1.5 * 28.0
        edge_wear = max(0.0, 1.0 - min(vx := 0.5, 1.0))  # placeholder
        for x in range(w):
            vx = x / w
            micro = (spx[x, y] - 128) * 0.22
            wipe = (
                max(0.0, math.sin(vx * 18.0 + math.sin(vy * 5.0) * 1.4)) * 9.0
                + max(0.0, math.cos(vx * 7.0 - vy * 3.0)) * 6.0
            ) * (1.0 - abs(vy - 0.48) * 1.15)
            border = (max(0.0, 0.04 - min(vx, 1.0 - vx, vy, 1.0 - vy)) / 0.04) * 14.0
            d = micro + max(0.0, wipe) + tray_dust + border + rng.randint(-3, 3)
            r = max(14, min(210, int(23 + d * 0.92)))
            g = max(24, min(220, int(43 + d * 1.05)))
            b = max(18, min(208, int(33 + d * 0.92)))
            bpx[x, y] = (r, g, b)

    draw = ImageDraw.Draw(base)
    for _ in range(55):
        x0 = rng.randint(30, w - 30)
        y0 = rng.randint(30, h - 30)
        draw.line((x0, y0, x0 + rng.randint(-140, 140), y0 + rng.randint(-28, 28)), fill=(52, 72, 60), width=1)

    raw_path = os.path.join(TEX_DIR, "chalk_text_raw.png")
    if os.path.exists(raw_path):
        txt = Image.open(raw_path).convert("RGBA")
        # Slight hand-written baseline wobble & chalk dust break-up
        wobbled = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        tpx = txt.load()
        wpx = wobbled.load()
        for y in range(h):
            dx_off = int(math.sin(y * 0.09) * 1.6)
            for x in range(w):
                dy_off = int(math.sin(x * 0.045) * 2.2)
                sx = min(w - 1, max(0, x + dx_off))
                sy = min(h - 1, max(0, y + dy_off))
                r, g, b, a = tpx[sx, sy]
                if a > 8:
                    porosity = 0.56 + 0.44 * ((math.sin(x * 0.65 + y * 0.45) + 1.0) * 0.5) * (0.65 + 0.35 * rng.random())
                    wpx[x, y] = (r, g, b, int(a * porosity))
        halo = wobbled.filter(ImageFilter.GaussianBlur(radius=1.6))
        hpx = halo.load()
        for y in range(h):
            for x in range(w):
                r, g, b, a = hpx[x, y]
                if a > 0:
                    hpx[x, y] = (r, g, b, int(a * 0.25))
        base = Image.alpha_composite(base.convert("RGBA"), halo)
        base = Image.alpha_composite(base, wobbled.filter(ImageFilter.GaussianBlur(radius=0.45))).convert("RGB")

    base.save(os.path.join(TEX_DIR, "chalkboard_albedo.png"))

    rough = Image.new("L", (1024, 512), 196)
    s_small = slate_tex.resize((1024, 512), Image.Resampling.BILINEAR)
    rpx = rough.load()
    sspx = s_small.load()
    for y in range(512):
        for x in range(1024):
            rpx[x, y] = max(145, min(244, 175 + int((sspx[x, y] - 128) * 0.45)))
    rough.save(os.path.join(TEX_DIR, "chalkboard_roughness.png"))


def make_timetable_and_clock():
    tt = Image.new("RGB", (512, 640), (222, 212, 186))
    d = ImageDraw.Draw(tt)
    try:
        f_title = ImageFont.truetype(r"C:\Windows\Fonts\Nirmala.ttc", 36)
        f_row = ImageFont.truetype(r"C:\Windows\Fonts\Nirmala.ttc", 26)
    except Exception:
        f_title = ImageFont.load_default()
        f_row = ImageFont.load_default()

    d.rectangle((22, 22, 490, 618), outline=(72, 58, 44), width=3)
    d.text((150, 48), "TIME TABLE", fill=(48, 38, 30), font=f_title)
    d.line((40, 112, 472, 112), fill=(72, 58, 44), width=2)
    rows = [("I", "Malayalam"), ("II", "English"), ("III", "Mathematics"), ("IV", "Science"), ("V", "Social Science")]
    for i, (num, subj) in enumerate(rows):
        ry = 140 + i * 86
        d.text((62, ry + 12), num, fill=(52, 44, 36), font=f_row)
        d.text((146, ry + 12), subj, fill=(52, 44, 36), font=f_row)
        d.line((40, ry + 72, 472, ry + 72), fill=(118, 106, 88), width=2)
    d.line((124, 112, 124, 570), fill=(118, 106, 88), width=2)
    tt.save(os.path.join(TEX_DIR, "timetable_albedo.png"))

    ck = Image.new("RGB", (512, 512), (236, 228, 206))
    cd = ImageDraw.Draw(ck)
    cx, cy = 256, 256
    cd.ellipse((14, 14, 498, 498), outline=(45, 34, 24), width=8)
    for i in range(60):
        ang = (i / 60.0) * math.tau - math.pi / 2
        r0 = 205 if i % 5 == 0 else 218
        r1 = 230
        cd.line((cx + math.cos(ang) * r0, cy + math.sin(ang) * r0, cx + math.cos(ang) * r1, cy + math.sin(ang) * r1),
                fill=(40, 34, 28), width=4 if i % 5 == 0 else 2)
    for n in range(1, 13):
        ang = (n / 12.0) * math.tau - math.pi / 2
        tx = cx + math.cos(ang) * 172 - 12
        ty = cy + math.sin(ang) * 172 - 16
        cd.text((tx, ty), str(n), fill=(32, 28, 24), font=f_row)
    cd.line((cx, cy, cx + math.cos(-0.2) * 115, cy + math.sin(-0.2) * 115), fill=(28, 24, 20), width=8)
    cd.line((cx, cy, cx + math.cos(-2.1) * 165, cy + math.sin(-2.1) * 165), fill=(28, 24, 20), width=5)
    cd.ellipse((cx - 9, cy - 9, cx + 9, cy + 9), fill=(28, 24, 20))
    ck.save(os.path.join(TEX_DIR, "clock_dial.png"))


def make_walls_and_floor():
    sz = (512, 512)
    plaster_diff = load_pbr("plaster_diffuse.png", sz)
    plaster_nrm = load_pbr("plaster_nor_gl.png", sz)
    plaster_rgh = load_pbr_gray("plaster_rough.png", sz)
    plaster_nrm.save(os.path.join(TEX_DIR, "wall_plaster_normal.png"))
    plaster_rgh.save(os.path.join(TEX_DIR, "wall_plaster_rough.png"))

    # Grade plaster to aged Kerala cream & muted grey dado
    cream = ImageChops.multiply(plaster_diff, Image.new("RGB", sz, (226, 214, 184)))
    cream = ImageEnhance.Brightness(cream).enhance(1.18)
    cream.save(os.path.join(TEX_DIR, "wall_cream_albedo.png"))

    grey = ImageChops.multiply(plaster_diff, Image.new("RGB", sz, (132, 130, 122)))
    grey = ImageEnhance.Brightness(grey).enhance(1.08)
    grey.save(os.path.join(TEX_DIR, "wall_grey_dado_albedo.png"))

    conc_diff = load_pbr("concrete_diffuse.png", sz)
    conc_nrm = load_pbr("concrete_nor_gl.png", sz)
    conc_rgh = load_pbr_gray("concrete_rough.png", sz)
    conc_diff = ImageEnhance.Brightness(ImageChops.multiply(conc_diff, Image.new("RGB", sz, (165, 162, 154)))).enhance(1.12)
    conc_diff.save(os.path.join(TEX_DIR, "cement_floor_albedo.png"))
    conc_nrm.save(os.path.join(TEX_DIR, "cement_floor_normal.png"))
    conc_rgh.save(os.path.join(TEX_DIR, "cement_floor_rough.png"))


def make_teak_textures():
    sz = (1024, 1024)
    w_diff = load_pbr("wood_diffuse.png", sz)
    w_nrm = load_pbr("wood_nor_gl.png", sz)
    w_rgh = load_pbr_gray("wood_rough.png", sz)

    w_nrm.save(os.path.join(TEX_DIR, "teak_normal.png"))
    w_rgh.save(os.path.join(TEX_DIR, "teak_roughness.png"))

    # Warm dark aged Kerala teak
    furn = ImageEnhance.Color(ImageChops.multiply(w_diff, Image.new("RGB", sz, (164, 110, 74)))).enhance(1.15)
    furn = ImageEnhance.Brightness(furn).enhance(1.10)
    furn.save(os.path.join(TEX_DIR, "teak_furniture_albedo.png"))

    dark = ImageEnhance.Brightness(furn).enhance(0.76)
    dark.save(os.path.join(TEX_DIR, "teak_dark_albedo.png"))

    # Hero desk: add plank joinery, subtle scratches, and handwritten chalk SPLIT + tic-tac-toe
    hero = furn.copy()
    d = ImageDraw.Draw(hero)
    for py in (256, 512, 768):
        d.line((0, py, 1024, py), fill=(42, 24, 14), width=3)
    for _ in range(75):
        x0 = rng.randint(30, 994)
        y0 = rng.randint(30, 994)
        d.line((x0, y0, x0 + rng.randint(-65, 65), y0 + rng.randint(-12, 12)), fill=(138, 98, 66), width=1)

    # Hand-chalked SPLIT & tic-tac-toe on right-front corner
    chalk_layer = Image.new("RGBA", sz, (0, 0, 0, 0))
    cd = ImageDraw.Draw(chalk_layer)
    try:
        f_chalk = ImageFont.truetype(r"C:\Windows\Fonts\Nirmala.ttc", 36)
    except Exception:
        f_chalk = ImageFont.load_default()
    cd.text((645, 725), "SPLIT", fill=(215, 205, 188, 175), font=f_chalk)
    cd.line((640, 772, 748, 770), fill=(205, 195, 178, 160), width=2)
    gx, gy = 825, 704
    for k in (24, 48):
        cd.line((gx + k, gy, gx + k + rng.randint(-2, 2), gy + 72), fill=(196, 186, 170, 155), width=2)
        cd.line((gx, gy + k, gx + 72, gy + k + rng.randint(-2, 2)), fill=(196, 186, 170, 155), width=2)
    hero = Image.alpha_composite(hero.convert("RGBA"), chalk_layer.filter(ImageFilter.GaussianBlur(radius=0.6))).convert("RGB")
    hero.save(os.path.join(TEX_DIR, "teak_hero_albedo.png"))


def make_props_textures():
    # Worn brown notebook cover with white school label
    nb = Image.new("RGB", (512, 512), (82, 48, 28))
    npx = nb.load()
    for y in range(512):
        for x in range(512):
            spine = 0.72 if x < 44 else 1.0
            n = rng.randint(-7, 7) + int(math.sin(y * 0.08) * 4)
            npx[x, y] = (max(10, min(200, int((82 + n) * spine))), max(8, min(180, int((48 + n) * spine))), max(6, min(160, int((28 + n) * spine))))
    d = ImageDraw.Draw(nb)
    d.rectangle((165, 120, 385, 220), fill=(224, 214, 192), outline=(120, 96, 72), width=2)
    d.line((185, 155, 365, 155), fill=(150, 140, 125), width=2)
    d.line((185, 185, 365, 185), fill=(150, 140, 125), width=2)
    nb.save(os.path.join(TEX_DIR, "notebook_cover_albedo.png"))

    # Wooden ruler with millimeter ticks
    rl = Image.new("RGB", (256, 512), (174, 126, 68))
    rd = ImageDraw.Draw(rl)
    for i in range(61):
        y = 16 + int((i / 60.0) * 480)
        w = 48 if i % 5 == 0 else 26
        rd.line((0, y, w, y), fill=(48, 32, 18), width=2 if i % 5 == 0 else 1)
    rl.save(os.path.join(TEX_DIR, "ruler_albedo.png"))


def make_palm_frond():
    sz = 512
    img = Image.new("RGBA", (sz, sz), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.line((256, 505, 256, 16), fill=(72, 102, 38, 255), width=6)
    for i in range(26):
        t = i / 25.0
        y0 = int(490 - t * 455)
        span = max(34, int((1.0 - abs(t - 0.42) * 1.32) * 222))
        for side in (-1, 1):
            tip_x = 256 + side * span
            tip_y = y0 - int(span * 0.40)
            mid_x = 256 + side * int(span * 0.56)
            mid_y = y0 - int(span * 0.24)
            col = (52 + rng.randint(-8, 12), 98 + rng.randint(-10, 14), 30 + rng.randint(-6, 8), 255)
            d.polygon([(256, y0 - 4), (mid_x, mid_y - 7), (tip_x, tip_y), (mid_x, mid_y + 4), (256, y0 + 5)], fill=col)
    img.save(os.path.join(TEX_DIR, "palm_frond_albedo.png"))


if __name__ == "__main__":
    make_chalkboard()
    make_timetable_and_clock()
    make_walls_and_floor()
    make_teak_textures()
    make_props_textures()
    make_palm_frond()
    print("GENERATED_PBR_CLASSROOM_TEXTURES")
