"""Render Office BOX kitchen batch videos (cook -> portion -> ID label -> dispatch scan).

Usage: python render_videos.py   (writes MP4 + poster JPG into ../app/media/videos)
"""
import math
import pathlib

import imageio_ffmpeg
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = pathlib.Path(__file__).resolve().parent
FR = ROOT / "frames"
OUT = ROOT.parent / "app" / "media" / "videos"
OUT.mkdir(parents=True, exist_ok=True)

W, H, FPS = 1280, 720, 25
TEAL, TEAL_D, ORANGE = (0, 128, 128), (0, 79, 85), (242, 140, 40)
GREEN, RED, WHITE = (27, 158, 90), (214, 48, 49), (255, 255, 255)
FD = pathlib.Path(r"C:\Windows\Fonts")


def font(name, size):
    return ImageFont.truetype(str(FD / name), size)


F = {
    "b40": font("segoeuib.ttf", 40), "b30": font("segoeuib.ttf", 30), "b24": font("segoeuib.ttf", 24),
    "b20": font("segoeuib.ttf", 20), "b16": font("segoeuib.ttf", 16), "s20": font("seguisb.ttf", 20),
    "r18": font("segoeui.ttf", 18), "r16": font("segoeui.ttf", 16), "m18": font("consolab.ttf", 18),
    "b56": font("segoeuib.ttf", 56), "lbl": font("consolab.ttf", 64), "lbl2": font("segoeuib.ttf", 30),
}

# Label quads (TL, TR, BR, BL) measured on label-box.png (1536x1024)
LABEL_QUADS = [
    [(532, 512), (651, 481), (677, 502), (530, 537)],
    [(1010, 442), (1123, 415), (1145, 430), (1015, 460)],
]


def perspective_coeffs(dst, src):
    """Coefficients for PIL PERSPECTIVE mapping output (dst) points to input (src) points."""
    m = []
    for (x, y), (u, v) in zip(dst, src):
        m.append([x, y, 1, 0, 0, 0, -u * x, -u * y])
        m.append([0, 0, 0, x, y, 1, -v * x, -v * y])
    a = np.array(m, dtype=float)
    b = np.array(src, dtype=float).reshape(8)
    return np.linalg.solve(a, b).tolist()


def print_label(img, quad, box_id, plan):
    lw, lh = 600, 130
    lab = Image.new("L", (lw, lh), 0)
    d = ImageDraw.Draw(lab)
    d.text((22, 4), box_id, font=F["lbl"], fill=255)
    d.text((24, 82), plan.upper(), font=F["lbl2"], fill=200)
    for i in range(18):  # mini barcode
        x = 470 + i * 6
        d.rectangle([x, 16, x + (2 if i % 3 else 4), 110], fill=255)
    coeffs = perspective_coeffs(quad, [(0, 0), (lw, 0), (lw, lh), (0, lh)])
    mask = lab.transform(img.size, Image.PERSPECTIVE, coeffs, Image.BICUBIC).filter(ImageFilter.GaussianBlur(0.6))
    ink = Image.new("RGB", img.size, (30, 34, 38))
    img.paste(ink, (0, 0), mask.point(lambda p: int(p * 0.92)))
    return img


def load(name):
    return Image.open(FR / name).convert("RGB")


def kenburns(src, t, dur, z0=1.0, z1=1.12, fx=0.5, fy=0.5):
    sw, sh = src.size
    p = t / dur
    p = p * p * (3 - 2 * p)
    ch = 864 / (z0 + (z1 - z0) * p)
    cw = ch * 16 / 9
    cx = min(max(fx * sw, cw / 2), sw - cw / 2)
    cy = min(max(fy * sh, ch / 2), sh - ch / 2)
    cx = sw / 2 + (cx - sw / 2) * p
    cy = sh / 2 + (cy - sh / 2) * p
    box = (cx - cw / 2, cy - ch / 2, cx + cw / 2, cy + ch / 2)
    return src.resize((W, H), Image.BICUBIC, box=box)


def rrect(d, xy, r, fill, outline=None, width=1):
    d.rounded_rectangle(xy, r, fill=fill, outline=outline, width=width)


def check(d, x, y, s, col=WHITE, w=4):
    d.line([(x, y + s * .5), (x + s * .38, y + s * .85), (x + s, y + s * .1)], fill=col, width=w, joint="curve")


def cross(d, x, y, s, col=WHITE, w=4):
    d.line([(x, y), (x + s, y + s)], fill=col, width=w)
    d.line([(x + s, y), (x, y + s)], fill=col, width=w)


def ease(x):
    x = min(max(x, 0), 1)
    return 1 - (1 - x) ** 3


def hud(frame, t, total, cfg):
    o = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(o)
    rrect(d, (24, 22, 430, 62), 10, (0, 0, 0, 150))
    if int(t * 2) % 2 == 0:
        d.ellipse((38, 34, 54, 50), fill=(255, 59, 59, 255))
    d.text((62, 29), "REC", font=F["b20"], fill=WHITE)
    d.text((112, 31), f"KITCHEN CAM 01  ·  BATCH {cfg['batch']}", font=F["r18"], fill=WHITE)
    secs = cfg["start"] + t * 20
    hh, mm, ss = int(secs // 3600), int(secs % 3600 // 60), int(secs % 60)
    rrect(d, (W - 352, 22, W - 24, 62), 10, (0, 0, 0, 150))
    d.text((W - 338, 31), f"19-12-2026  {hh:02d}:{mm:02d}:{ss:02d} IST", font=F["m18"], fill=WHITE)
    d.text((W - 150, 68), "TIME-LAPSE ×20", font=F["b16"], fill=(255, 255, 255, 200))
    d.rectangle((0, H - 6, int(W * t / total), H), fill=ORANGE + (255,))
    return Image.alpha_composite(frame.convert("RGBA"), o)


def lower_third(img, t, step, title, sub):
    o = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(o)
    k = ease(t / 0.6)
    x = int(-700 + 724 * k)
    rrect(d, (x, H - 148, x + 690, H - 34), 16, (0, 79, 85, 225))
    rrect(d, (x + 18, H - 134, x + 150, H - 102), 8, ORANGE + (255,))
    d.text((x + 30, H - 133), step, font=F["b20"], fill=WHITE)
    d.text((x + 164, H - 138), title, font=F["b30"], fill=WHITE)
    d.text((x + 20, H - 90), sub, font=F["r18"], fill=(215, 240, 240, 255))
    return Image.alpha_composite(img, o)


def side_card(img, t, rows, title, col=TEAL, delay=0.8):
    if t < delay:
        return img
    o = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(o)
    k = ease((t - delay) / 0.5)
    x = int(W + 10 - 384 * k)
    hgt = 64 + 34 * len(rows)
    rrect(d, (x, 96, x + 360, 96 + hgt), 16, (255, 255, 255, 238))
    rrect(d, (x, 96, x + 360, 140), 16, col + (255,))
    d.rectangle((x, 124, x + 360, 140), fill=col + (255,))
    d.text((x + 18, 104), title, font=F["b20"], fill=WHITE)
    for i, (k1, v1, ok) in enumerate(rows):
        y = 152 + i * 34
        d.text((x + 18, y), k1, font=F["r16"], fill=(93, 111, 114, 255))
        d.text((x + 150, y - 2), v1, font=F["s20"] if len(v1) < 20 else F["r16"], fill=(29, 43, 46, 255))
        if ok:
            d.ellipse((x + 324, y, x + 344, y + 20), fill=GREEN + (255,))
            check(d, x + 328, y + 5, 12, WHITE, 3)
    return Image.alpha_composite(img, o)


def scan_result(img, t, cfg):
    o = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(o)
    seq = []
    if cfg.get("mismatch"):
        seq.append((0.6, 2.6, False, cfg["wrong_box"], f"Belongs to {cfg['wrong_order']} · set aside, not packed"))
        seq.append((3.2, 99, True, cfg["box"], f"{cfg['order']} · {cfg['plan']} · packed in bag R-4"))
    else:
        seq.append((0.9, 99, True, cfg["box"], f"{cfg['order']} · {cfg['plan']} · packed in bag R-4"))
    # scanning beam pulse
    for (t0, t1, ok, box, msg) in seq:
        if t0 - 0.6 <= t < t0:
            a = int(160 + 80 * math.sin(t * 25))
            rrect(d, (W // 2 - 150, 100, W // 2 + 150, 146), 23, (0, 0, 0, 170))
            d.text((W // 2 - 118, 109), "SCANNING ID LABEL …", font=F["b20"], fill=(255, 80, 80, a))
        if t0 <= t < t1:
            k = ease((t - t0) / 0.35)
            col = GREEN if ok else RED
            y = int(90 + 20 * (1 - k))
            rrect(d, (W // 2 - 330, y, W // 2 + 330, y + 118), 20, col + (int(235 * k),))
            d.ellipse((W // 2 - 310, y + 24, W // 2 - 240, y + 94), fill=(255, 255, 255, int(255 * k)))
            (check if ok else cross)(d, W // 2 - 293 + (0 if ok else 4), y + 42 + (0 if ok else 4), 36 if ok else 28, col + (255,), 7)
            d.text((W // 2 - 222, y + 14), ("ID MATCH  ·  " if ok else "WRONG BOX  ·  ") + box, font=F["b30"], fill=WHITE)
            d.text((W // 2 - 222, y + 62), msg, font=F["r18"], fill=WHITE)
    return Image.alpha_composite(img, o)


def title_card(bg, t, cfg, logo, end=False):
    base = bg.filter(ImageFilter.GaussianBlur(14)).convert("RGBA")
    o = Image.new("RGBA", (W, H), (0, 79, 85, 200))
    img = Image.alpha_composite(base, o)
    d = ImageDraw.Draw(img)
    k = ease(t / 0.8)
    lg = logo.resize((150, 150))
    img.alpha_composite(lg, (W // 2 - 75, int(110 - 30 * (1 - k))))
    if not end:
        d.text((W // 2, 300), cfg["dish"], font=F["b56"], fill=WHITE, anchor="mm")
        d.text((W // 2, 360), f"{cfg['plan']}  ·  Batch {cfg['batch']}  ·  {cfg['chef']}", font=F["s20"], fill=(255, 210, 163), anchor="mm")
        d.text((W // 2, 420), "Every batch is recorded from stove to sealed, ID-tagged box.", font=F["r18"], fill=WHITE, anchor="mm")
    else:
        d.text((W // 2, 296), "Packed in the correct box", font=F["b56"], fill=WHITE, anchor="mm")
        items = [f"Cooked · core temp {cfg['temp']}", f"Portion {cfg['weight']} (target {cfg['target']})",
                 f"Labels {cfg['box']} + {cfg['box2']}", f"ID scan matched {cfg['order']}", f"QA sign-off · {cfg['qa']}"]
        for i, s in enumerate(items):
            if t > 0.3 + i * 0.25:
                y = 350 + i * 44
                d.ellipse((W // 2 - 230, y, W // 2 - 202, y + 28), fill=GREEN)
                check(d, W // 2 - 224, y + 7, 16, WHITE, 3)
                d.text((W // 2 - 188, y), s, font=F["s20"], fill=WHITE)
    return img


def render(cfg, logo):
    cook, portion = load(cfg["cook"]), load(cfg["portion"])
    label = load("label-box.png")
    print_label(label, LABEL_QUADS[0], cfg["box"], cfg["plan"])
    print_label(label, LABEL_QUADS[1], cfg["box2"], cfg["plan"])
    scan = load("scan-dispatch.png")
    scenes = [
        ("title", 3.0, cook), ("cook", 6.0, cook), ("portion", 6.0, portion),
        ("label", 6.0, label), ("scan", 7.0 if cfg.get("mismatch") else 5.5, scan), ("end", 4.0, scan),
    ]
    total = sum(s[1] for s in scenes)
    path = OUT / f"{cfg['batch']}.mp4"
    w = imageio_ffmpeg.write_frames(str(path), (W, H), fps=FPS, codec="libx264", quality=8,
                                    pix_fmt_out="yuv420p", output_params=["-movflags", "+faststart"])
    w.send(None)
    t_global, prev_last = 0.0, None
    for si, (kind, dur, src) in enumerate(scenes):
        n = int(dur * FPS)
        for i in range(n):
            t = i / FPS
            if kind == "title":
                fr = title_card(kenburns(src, 0, 1), t, cfg, logo)
            elif kind == "end":
                fr = title_card(kenburns(src, 1, 1, 1.0, 1.1, .5, .55), t, cfg, logo, end=True)
            else:
                if kind == "cook":
                    fr = kenburns(src, t, dur, 1.0, 1.18, cfg["cook_fx"], cfg["cook_fy"]).convert("RGBA")
                    fr = lower_third(fr, t, "STEP 1/4", "Cooking on camera", f"{cfg['chef']} · Ingredient lot {cfg['lot']} · hairnet, mask & gloves")
                    fr = side_card(fr, t, [("Dish", cfg["dish_short"], False), ("Core temp", cfg["temp"], True),
                                           ("Oil used", cfg["oil"], True), ("Allergen check", "Passed", True)], "BATCH RECORD")
                elif kind == "portion":
                    fr = kenburns(src, t, dur, 1.0, 1.25, .42, .72).convert("RGBA")
                    fr = lower_third(fr, t, "STEP 2/4", "Portion & weigh", "Dietician portion rules applied per member plan")
                    fr = side_card(fr, t, [("Weight", cfg["weight"], True), ("Target", cfg["target"], False),
                                           ("Compartments", "3 / 3 filled", True), ("Plan rule", cfg["rule"], True)], "PORTION CHECK")
                elif kind == "label":
                    fr = kenburns(src, t, dur, 1.0, 1.45, .48, .5).convert("RGBA")
                    fr = lower_third(fr, t, "STEP 3/4", "Print & apply ID labels", "2 complimentary boxes per member · A + B")
                    fr = side_card(fr, t, [("Box A", cfg["box"], True), ("Box B", cfg["box2"], True),
                                           ("Order", cfg["order"], True), ("Plan", cfg["plan_short"], True)], "ID LABEL PRINTED", ORANGE)
                elif kind == "scan":
                    fr = kenburns(src, t, dur, 1.0, 1.2, .5, .62).convert("RGBA")
                    fr = lower_third(fr, t, "STEP 4/4", "ID scan before dispatch", "Box is only packed if its ID matches the order")
                    fr = scan_result(fr, t, cfg)
                fr = hud(fr, t_global + t, total, cfg)
            fr = fr.convert("RGB")
            if si > 0 and i < 12 and prev_last is not None:  # crossfade
                fr = Image.blend(prev_last, fr, (i + 1) / 13)
            w.send(np.asarray(fr))
            last = fr
        prev_last = last
        t_global += dur
    w.close()
    poster = kenburns(portion, 1, 1, 1.0, 1.05, .45, .7)
    poster.save(OUT / f"{cfg['batch']}.jpg", quality=88)
    print("wrote", path, f"{total:.1f}s")


VIDEOS = [
    dict(batch="B-1219-03", dish="Foxtail Millet Khichdi Box", dish_short="Millet Khichdi", plan="Blood Sugar Friendly",
         plan_short="Low GI", chef="Chef Ravi", lot="L-8841", qa="Anil (Kitchen Lead)", cook="cook-khichdi.png",
         portion="portion-khichdi.png", box="OB-2471-A", box2="OB-2471-B", order="ORD-1042", weight="482 g",
         target="480 ± 10 g", temp="88 °C", oil="1 tsp", rule="Low GI", start=6 * 3600 + 52 * 60,
         cook_fx=.3, cook_fy=.7),
    dict(batch="B-1219-04", dish="Quinoa Chickpea Bowl", dish_short="Quinoa Bowl", plan="PCOS & Weight",
         plan_short="High protein", chef="Chef Meera", lot="L-8856", qa="Anil (Kitchen Lead)", cook="cook-paneer.png",
         portion="portion-quinoa.png", box="OB-3318-A", box2="OB-3318-B", order="ORD-1043", weight="455 g",
         target="450 ± 10 g", temp="82 °C", oil="1 tsp", rule="24 g protein", start=7 * 3600 + 20 * 60,
         cook_fx=.35, cook_fy=.8, mismatch=True, wrong_box="OB-2471-B", wrong_order="ORD-1042"),
]

if __name__ == "__main__":
    logo = Image.open(ROOT / "logo.png").convert("RGBA")
    for v in VIDEOS:
        render(v, logo)
