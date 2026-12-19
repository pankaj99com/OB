"""Render the Office BOX journeys walkthrough (1920x1080, 25 fps) with narration and captions."""
import json, pathlib, subprocess, sys, textwrap, wave
import numpy as np
import imageio_ffmpeg
from PIL import Image, ImageDraw, ImageFilter, ImageFont
from script import SCENES

HERE = pathlib.Path(__file__).resolve().parent
SHOTS, AUD = HERE / "shots", HERE / "audio"
VID = HERE.parent.parent / "app" / "media" / "videos"
LOGO = Image.open(HERE.parent / "logo.png").convert("RGBA")
OUT = HERE.parent.parent / "Office_BOX_Journeys_Walkthrough.mp4"
W, H, FPS, PAD, XF = 1920, 1080, 25, 0.6, 12
TEAL, TEAL_D, ORANGE, WHITE = (0, 128, 128), (0, 79, 85), (242, 140, 40), (255, 255, 255)
FD = pathlib.Path(r"C:\Windows\Fonts")
F = lambda n, s: ImageFont.truetype(str(FD / n), s)
FB, FS, FR = "segoeuib.ttf", "seguisb.ttf", "segoeui.ttf"
FF = imageio_ffmpeg.get_ffmpeg_exe()
TIM = {m["id"]: m for m in json.loads((AUD / "timings.json").read_text(encoding="utf-8"))}


def gradient():
    a = np.linspace(0, 1, W)[None, :, None]; b = np.linspace(0, 1, H)[:, None, None]
    t = np.clip(0.6 * a + 0.4 * b, 0, 1)
    c0, c1 = np.array(TEAL_D), np.array([0, 128, 128])
    return Image.fromarray((c0 * (1 - t) + c1 * t).astype(np.uint8))


BG = gradient()


def rounded(im, r):
    m = Image.new("L", im.size, 0); ImageDraw.Draw(m).rounded_rectangle((0, 0, *im.size), r, fill=255)
    out = Image.new("RGBA", im.size); out.paste(im, (0, 0), m); return out


def phone(file, h=830):
    s = Image.open(SHOTS / f"{file}.png").convert("RGB")
    w = int(s.width * (h / s.height)); s = s.resize((w, h), Image.LANCZOS)
    bz = 16; body = Image.new("RGBA", (w + 2 * bz, h + 2 * bz), (0, 0, 0, 0))
    ImageDraw.Draw(body).rounded_rectangle((0, 0, *body.size), 64, fill=(17, 17, 17, 255))
    body.alpha_composite(rounded(s, 50), (bz, bz))
    ImageDraw.Draw(body).rounded_rectangle((body.width // 2 - 60, bz + 10, body.width // 2 + 60, bz + 38), 14, fill=(17, 17, 17, 255))
    sh = Image.new("RGBA", (body.width + 80, body.height + 80), (0, 0, 0, 0))
    ImageDraw.Draw(sh).rounded_rectangle((40, 50, body.width + 40, body.height + 50), 64, fill=(0, 0, 0, 110))
    sh = sh.filter(ImageFilter.GaussianBlur(22)); sh.alpha_composite(body, (40, 40)); return sh


def phone_stage(files, chapter):
    st = BG.copy().convert("RGBA"); d = ImageDraw.Draw(st)
    ps = [phone(f) for f in files]
    total = sum(p.width for p in ps) + 40 * (len(ps) - 1)
    x = W - total - (120 if len(ps) == 1 else 70)
    for p in ps:
        st.alpha_composite(p, (x, -18)); x += p.width + 40
    lg = LOGO.resize((150, 150), Image.LANCZOS); st.alpha_composite(lg, (110, 150))
    d.text((110, 330), "Mobile app", font=F(FS, 34), fill=(255, 210, 163))
    y = 380
    for line in textwrap.wrap(chapter.split("·")[-1].strip(), 16):
        d.text((110, y), line, font=F(FB, 74), fill=WHITE); y += 88
    d.text((110, y + 20), chapter.split("·")[0].strip(), font=F(FS, 30), fill=(200, 230, 230))
    return st.convert("RGB")


def title_card(kind):
    st = BG.copy().convert("RGBA"); ov = Image.new("RGBA", (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(ov)
    lg = LOGO.resize((260, 260), Image.LANCZOS); st.alpha_composite(lg, (W // 2 - 130, 120 if kind == "intro" else 150))
    if kind == "intro":
        d.text((W // 2, 450), "Eat Right For Your Report. Live Light Every Day.", font=F(FB, 58), fill=WHITE, anchor="mm")
        d.text((W // 2, 520), "How every journey works", font=F(FS, 38), fill=(255, 210, 163), anchor="mm")
        items = ["Member", "Payments", "Dietician", "Kitchen", "Delivery partner", "Admin"]
        x = W // 2 - (len(items) * 250) // 2
        for i, it in enumerate(items):
            bx = x + i * 250
            d.rounded_rectangle((bx + 10, 610, bx + 240, 700), 22, fill=(255, 255, 255, 40), outline=(255, 255, 255), width=2)
            d.ellipse((bx + 24, 638, bx + 58, 672), fill=ORANGE); d.text((bx + 41, 655), str(i + 1), font=F(FB, 20), fill=WHITE, anchor="mm")
            d.text((bx + 150, 655), it, font=F(FS, 24 if len(it) < 12 else 20), fill=WHITE, anchor="mm")
        d.text((W // 2, 800), "Dietician planned  ·  Doctor guided  ·  Delivered fresh in your own ID-tagged box", font=F(FR, 30), fill=(215, 240, 240), anchor="mm")
    else:
        d.text((W // 2, 480), "Thank you for watching", font=F(FB, 66), fill=WHITE, anchor="mm")
        steps = ["Upload report", "Talk to dietician", "Get your ID box", "Fresh meal at door"]
        x = W // 2 - 2 * 330
        for i, s in enumerate(steps):
            d.rounded_rectangle((x + i * 330 + 10, 580, x + i * 330 + 310, 660), 40, fill=ORANGE if i == 3 else (255, 255, 255, 45))
            d.text((x + i * 330 + 160, 620), s, font=F(FS, 28), fill=WHITE, anchor="mm")
            if i < 3: d.text((x + i * 330 + 320, 620), "›", font=F(FB, 40), fill=(255, 210, 163), anchor="mm")
        d.text((W // 2, 760), "Eat right. Live light.", font=F(FS, 40), fill=(255, 210, 163), anchor="mm")
        d.text((W // 2, 830), "Dietary support only – not a replacement for your doctor or medicine.", font=F(FR, 24), fill=(200, 230, 230), anchor="mm")
    st.alpha_composite(ov)
    return st.convert("RGB")


SCR_W, SCR_H, SCR_X, SCR_Y = 1616, 909, (1920 - 1616) // 2, 18  # desktop screen frame; caption band sits below it


def desk_stage(file=None):
    """Framed desktop screenshot over the brand gradient (static parts), plus the screenshot for zooming."""
    st = BG.copy().convert("RGBA")
    sh = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(sh).rounded_rectangle((SCR_X - 6, SCR_Y + 4, SCR_X + SCR_W + 6, SCR_Y + SCR_H + 14), 22, fill=(0, 0, 0, 120))
    st.alpha_composite(sh.filter(ImageFilter.GaussianBlur(14)))
    return st.convert("RGB"), (Image.open(SHOTS / f"{file}.png").convert("RGB") if file else None)


MASK = Image.new("L", (SCR_W, SCR_H), 0); ImageDraw.Draw(MASK).rounded_rectangle((0, 0, SCR_W, SCR_H), 18, fill=255)


def desk_frame(stage, shot, p):
    fr = stage.copy()
    fr.paste(zoom(shot, p).resize((SCR_W, SCR_H), Image.BICUBIC), (SCR_X, SCR_Y), MASK)
    return fr


def caption_layer(text, chapter, show_chapter=True):
    o = Image.new("RGBA", (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(o)
    if show_chapter:
        f = F(FB, 26); tw = d.textlength(chapter, font=f)
        x0 = W // 2 - (tw + 70) // 2
        d.rounded_rectangle((x0, SCR_Y + 14, x0 + tw + 70, SCR_Y + 62), 24, fill=TEAL_D + (235,))
        d.ellipse((x0 + 16, SCR_Y + 30, x0 + 32, SCR_Y + 46), fill=ORANGE); d.text((x0 + 44, SCR_Y + 38), chapter, font=f, fill=WHITE, anchor="lm")
    if text:
        f = F(FS, 33); lines = textwrap.wrap(text, 92)[:2]
        lh = 44; band_top = SCR_Y + SCR_H + 8
        y0 = band_top + (H - 10 - band_top - lh * len(lines)) / 2
        for i, l in enumerate(lines):
            d.text((W // 2 + 2, y0 + lh * i + lh / 2 + 2), l, font=f, fill=(0, 0, 0, 120), anchor="mm")
            d.text((W // 2, y0 + lh * i + lh / 2), l, font=f, fill=WHITE, anchor="mm")
    return o


def zoom(img, p, z0=1.0, z1=1.045, fx=0.5, fy=0.42):
    p = p * p * (3 - 2 * p); z = z0 + (z1 - z0) * p
    cw, ch = W / z, H / z; cx = W / 2 + (fx - 0.5) * (W - cw); cy = H / 2 + (fy - 0.5) * (H - ch)
    return img.resize((W, H), Image.BICUBIC, box=(cx - cw / 2, cy - ch / 2, cx + cw / 2, cy + ch / 2))


class Clip:
    def __init__(self, name, a, b, n_out):
        self.n_src = int((b - a) * FPS); self.n_out = n_out
        self.gen = imageio_ffmpeg.read_frames(str(VID / name), input_params=["-ss", str(a)], output_params=["-frames:v", str(self.n_src)])
        self.size = next(self.gen)["size"]; self.src_i = -1; self.cur = None
    def frame(self, i):
        want = min(self.n_src - 1, int(i * self.n_src / self.n_out))
        while self.src_i < want:
            try: self.cur = next(self.gen); self.src_i += 1
            except StopIteration: break
        return Image.frombytes("RGB", tuple(self.size), self.cur).resize((W, H), Image.BICUBIC)


def main():
    # 1) audio track: scene audio + padding
    sc_dur, wavs = [], []
    for sid, *_ in SCENES:
        sc_dur.append(TIM[sid]["duration"] + PAD)
    silence = AUD / "pad.wav"
    subprocess.run([FF, "-y", "-loglevel", "error", "-f", "lavfi", "-i", f"anullsrc=r=48000:cl=stereo", "-t", str(PAD), str(silence)], check=True)
    lst = AUD / "concat.txt"
    lst.write_text("".join(f"file '{(AUD / (s[0] + '.wav')).as_posix()}'\nfile '{silence.as_posix()}'\n" for s in SCENES), encoding="utf-8")
    full = AUD / "narration.wav"
    subprocess.run([FF, "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", str(lst), "-c", "copy", str(full)], check=True)
    with wave.open(str(full)) as w: total_audio = w.getnframes() / w.getframerate()
    total = sum(sc_dur); n_total = int(round(total_audio * FPS))
    print(f"total {total:.1f}s audio {total_audio:.1f}s frames {n_total}")

    writer = imageio_ffmpeg.write_frames(str(OUT), (W, H), fps=FPS, codec="libx264", quality=8, pix_fmt_out="yuv420p", macro_block_size=1,
                                         audio_path=str(full), audio_codec="aac", output_params=["-movflags", "+faststart", "-b:a", "160k", "-shortest"])
    writer.send(None)
    done, prev = 0, None
    for si, (sid, chapter, text, visuals) in enumerate(SCENES):
        n_scene = int(round(sc_dur[si] * FPS)) if si < len(SCENES) - 1 else n_total - done
        sents = TIM[sid]["sentences"]
        per = n_scene // len(visuals)
        cap_cache = {}
        for vi, (kind, arg) in enumerate(visuals):
            n_v = per if vi < len(visuals) - 1 else n_scene - per * (len(visuals) - 1)
            base, clip = None, None
            if kind == "desk": stage, shotimg = desk_stage(arg)
            elif kind == "phone": base = phone_stage([arg], chapter)
            elif kind == "phones": base = phone_stage(arg, chapter)
            elif kind == "title": base = title_card(arg)
            elif kind == "clip": clip = Clip(arg[0], arg[1], arg[2], n_v); stage, _ = desk_stage()
            for i in range(n_v):
                t_scene = (per * vi + i) / FPS
                if kind == "clip": fr = desk_frame(stage, clip.frame(i), 0)
                elif kind == "desk": fr = desk_frame(stage, shotimg, i / max(1, n_v - 1))
                else: fr = base
                cur = next((s["text"] for s in reversed(sents) if s["start"] <= t_scene + 0.15), sents[0]["text"] if sents else "")
                if t_scene > TIM[sid]["duration"] + 0.2: cur = ""
                key = (cur, kind)
                if key not in cap_cache: cap_cache[key] = caption_layer(cur, chapter, show_chapter=kind in ("desk", "clip"))
                fr = Image.alpha_composite(fr.convert("RGBA"), cap_cache[key])
                # progress bar
                ImageDraw.Draw(fr).rectangle((0, H - 8, int(W * (done + 1) / n_total), H), fill=ORANGE + (255,))
                fr = fr.convert("RGB")
                if prev is not None and i < XF: fr = Image.blend(prev, fr, (i + 1) / (XF + 1))
                writer.send(np.asarray(fr)); done += 1
            prev = fr
        print(f"{sid:10s} done ({done}/{n_total})", flush=True)
    writer.close()
    print("wrote", OUT)


if __name__ == "__main__":
    main()
