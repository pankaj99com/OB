"""Generate Indian-English male narration (en-IN-PrabhatNeural) per scene, with sentence timings."""
import asyncio, json, pathlib, subprocess, wave
import edge_tts
import imageio_ffmpeg
from script import SCENES

HERE = pathlib.Path(__file__).resolve().parent
AUD = HERE / "audio"; AUD.mkdir(exist_ok=True)
VOICE, RATE, PITCH = "en-IN-PrabhatNeural", "-3%", "-2Hz"
FF = imageio_ffmpeg.get_ffmpeg_exe()


async def tts(sid, text):
    comm = edge_tts.Communicate(text, VOICE, rate=RATE, pitch=PITCH, boundary="SentenceBoundary")
    mp3 = AUD / f"{sid}.mp3"
    sentences = []
    with open(mp3, "wb") as f:
        async for chunk in comm.stream():
            if chunk["type"] == "audio":
                f.write(chunk["data"])
            elif chunk["type"] in ("SentenceBoundary", "WordBoundary"):
                sentences.append({"start": chunk["offset"] / 1e7, "end": (chunk["offset"] + chunk["duration"]) / 1e7, "text": chunk["text"]})
    wav = AUD / f"{sid}.wav"
    subprocess.run([FF, "-y", "-loglevel", "error", "-i", str(mp3), "-ar", "48000", "-ac", "2", str(wav)], check=True)
    with wave.open(str(wav)) as w:
        dur = w.getnframes() / w.getframerate()
    return {"id": sid, "duration": dur, "sentences": sentences}


async def main():
    meta = []
    for sid, chapter, text, visuals in SCENES:
        for attempt in range(3):
            try:
                m = await tts(sid, text); break
            except Exception as e:  # transient network errors
                print("retry", sid, e); await asyncio.sleep(2)
        m["chapter"] = chapter
        meta.append(m)
        print(f"{sid:10s} {m['duration']:6.1f}s  {len(m['sentences'])} sentences")
    (AUD / "timings.json").write_text(json.dumps(meta, indent=1), encoding="utf-8")
    print("total", round(sum(m["duration"] for m in meta), 1), "s")

asyncio.run(main())
