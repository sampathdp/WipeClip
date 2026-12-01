"""Gaming Highlights Studio, end to end: a video from a link, through every
engine step the desktop app uses, to exported and validated files.

    python -m bench.studio_e2e [--video-url URL] [--refuse-url URL] [--out DIR]

1. Links: `--refuse-url` (a video-site page) must be refused with a reason;
   `--video-url` (a direct link to a video file you may use) is downloaded.
2. Probe, then level-1 analysis (picture and sound), with timing.
3. Level-1 moments (scripts/studio-e2e.ts, the app's own scoring).
4. Thumbnails, and image recognition of each moment's frames (the model
   downloads on first use).
5. Levels 2-3 applied, the best moments kept, then a vertical montage with
   a template (titles, look, zoom, slow motion, music under the game sound,
   a logo) and one single-moment video, composed by the app's own code.
6. Both exported through POST /api/video/export (as the app sends them,
   text layers drawn here instead of in the browser) and validated:
   size, length, streams, last second decodes, framing follows the plan.

Run in-process against the engine (the export's plan ticket is the only
thing stubbed). Use footage you're allowed to use: the default is the
Sintel trailer (Blender Foundation, CC BY 3.0).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
SINTEL = "https://download.blender.org/durian/trailer/sintel_trailer-480p.mp4"


def node(*args: str) -> dict:
    out = subprocess.run(
        ["node", "--experimental-strip-types", "--no-warnings", str(ROOT / "scripts" / "studio-e2e.ts"), *args],
        capture_output=True, cwd=ROOT, check=False,
    )  # fmt: skip
    if out.returncode != 0:
        raise SystemExit(f"studio-e2e.ts failed:\n{out.stderr.decode()[-2000:]}")
    return json.loads(out.stdout)


def text_png(text: str, size: float, canvas_h: int, path: str) -> int:
    """The text layer as a PNG (white, black outline), roughly as the app
    draws it; returns its width in pixels."""
    from PIL import Image, ImageDraw, ImageFont

    px = max(12, int(size * canvas_h))
    try:
        font = ImageFont.truetype("arialbd.ttf", px)
    except OSError:
        font = ImageFont.load_default()
    box = ImageDraw.Draw(Image.new("RGBA", (1, 1))).textbbox((0, 0), text, font=font, stroke_width=max(1, px // 12))
    img = Image.new("RGBA", (box[2] - box[0] + 8, box[3] - box[1] + 8), (0, 0, 0, 0))
    ImageDraw.Draw(img).text((4 - box[0], 4 - box[1]), text, font=font, fill="white", stroke_width=max(1, px // 12), stroke_fill="black")
    img.save(path)
    return img.width


def make_scene(path: str, seconds: float = 60.0) -> None:
    """A synthetic game scene (no real game's footage): a textured world the
    camera scrolls through - slowly, then fast from 30 to 45 s - a fixed map
    panel with a moving dot in the bottom-left corner, the player's yellow
    car near the middle, red and blue lights flashing in turn during the fast
    stretch, and an engine hum (no siren)."""
    from app.pipeline.video import get_ffmpeg_path

    graph = (
        # A world of soft, irregular blobs (random noise scaled up), so it has no repeating pattern.
        f"nullsrc=s=200x24:r=1:d=1,geq=lum='random(1)*255':cb='100+random(2)*60':cr='100+random(3)*60',scale=4000x360:flags=bicubic,"
        f"loop=loop=-1:size=1,fps=30,trim=duration={seconds},setpts=N/30/TB,format=yuv420p,"
        "crop=640:360:x='if(lt(t,30),t*8,240+(t-30)*160)':y=0[bg];"
        f"color=c=0x203040:s=150x100:r=30:d={seconds}[map];color=c=white:s=8x8:r=30:d={seconds}[dot];"
        f"color=c=yellow:s=48x28:r=30:d={seconds}[car];"
        f"color=c=red:s=26x14:r=30:d={seconds}[red];color=c=blue:s=26x14:r=30:d={seconds}[blue];"
        "[map][dot]overlay=x='20+mod(t*9,110)':y=46[m];"
        "[bg][m]overlay=x=12:y=248[a];"
        "[a][car]overlay=x='296+20*sin(t/2)':y=230[b];"
        "[b][red]overlay=x=480:y=60:enable='between(t,30,45)*lt(mod(t,0.5),0.25)'[c];"
        "[c][blue]overlay=x=510:y=60:enable='between(t,30,45)*gte(mod(t,0.5),0.25)'[v];"
        f"sine=f=95:d={seconds},volume=0.4[s]"
    )
    subprocess.run(
        [get_ffmpeg_path(), "-y", "-loglevel", "error", "-filter_complex", graph, "-map", "[v]", "-map", "[s]",
         "-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p", "-c:a", "aac", path],
        check=True,
    )  # fmt: skip


def run_scene(client, engine, out: Path) -> dict:
    """The fixes for chases without a siren, a picked subject, the map
    inset and markers as labels, on a synthetic game scene."""
    import math

    import cv2

    from app.pipeline import editor, encoders

    video = str(out / "scene.mp4")
    make_scene(video)
    r = client.post("/api/gameplay/analyze", data={"path": video})
    assert r.status_code == 200, r.text
    analysis = r.json()
    print(f"scene: HUD panels {analysis['hud']}")
    assert analysis["hud"], "the map panel is found"
    (out / "scene-analysis.json").write_text(json.dumps(analysis))
    settings = {"profile": "open-world", "duration": "short", "sensitivity": 0.5, "keep": 2, "video": {"width": 640, "height": 360, "fps": 30.0}, "reel": {"transition": "none"}}
    (out / "scene-settings.json").write_text(json.dumps(settings))
    level1 = node("moments", str(out / "scene-analysis.json"), str(out / "scene-settings.json"))
    for m in level1["moments"]:
        print(f"  {m['start']:6.1f}-{m['end']:6.1f}  {m['category']:<11} {m['score']:.2f} {m['confidence']:<6} {m['description']}")
    chase = next((m for m in level1["moments"] if m["category"] == "chase"), None)
    assert chase and 28 <= chase["peak"] <= 47, "the lights make the fast stretch a chase"
    # The player's car, picked at the chase's peak, followed through it.
    car = [(296 + 20 * math.sin(chase["peak"] / 2)) / 640, 230 / 360, 48 / 640, 28 / 360]
    r = client.post("/api/gameplay/track", data={"path": video, "start": chase["start"], "end": chase["end"], "at": chase["peak"], "box": json.dumps(car)})
    assert r.status_code == 200, r.text
    subject = r.json()
    print(f"subject followed through {subject['tracked'] * 100:.0f}% of the chase")
    assert subject["tracked"] > 0.8
    (out / "scene-embeds.json").write_text("{}")  # synthetic frames: no image recognition
    composed = node("compose", str(out / "scene-analysis.json"), str(out / "scene-settings.json"), str(out / "scene-embeds.json"))
    chase_id = next(m["id"] for m in composed["reviewed"] if m["category"] == "chase")
    (out / "scene-subject.json").write_text(json.dumps({"id": chase_id, **{k: subject[k] for k in ("times", "cx", "cy", "ok")}}))
    composed = node("compose", str(out / "scene-analysis.json"), str(out / "scene-settings.json"), str(out / "scene-embeds.json"), str(out / "scene-subject.json"))
    part = composed["montage"]
    print("  ", " ".join(part["notes"]))
    assert any("inset" in n for n in part["notes"]), part["notes"]
    assert any("subject you picked" in n for n in part["notes"]), part["notes"]
    proj = part["project"]
    files, handles = [], []
    for i, layer in enumerate(part["layers"]):
        if layer["kind"] == "video":
            # The inset's rounded frame is drawn as images by the app; this test sends it plain.
            keys = ("start", "end", "x", "y", "width", "rotation", "opacity", "animIn", "animOut", "offset", "volume", "crop")
            proj["overlays"].append({k: layer[k] for k in keys} | {"video": 0})
        elif layer["kind"] == "text":
            png = out / f"scene-layer{i}.png"
            text_png(layer["text"], layer["size"], 1280, str(png))
            fh = open(png, "rb")
            handles.append(fh)
            files.append(("overlays", (png.name, fh, "image/png")))
            proj["overlays"].append({k: layer[k] for k in ("start", "end", "x", "y", "width", "rotation", "opacity", "animIn", "animOut")} | {"image": len(files) - 1})
    if proj["audio"]:
        from app.pipeline.video import get_ffmpeg_path

        music = out / "scene-music.wav"
        subprocess.run([get_ffmpeg_path(), "-y", "-loglevel", "error", "-f", "lavfi", "-i", "sine=f=330:d=120,volume=0.5", str(music)], check=True)
        fh = open(music, "rb")
        handles.append(fh)
        files.append(("audios", ("music.wav", fh, "audio/wav")))
    body = json.dumps(proj)
    job = {"projectHash": hashlib.sha256(body.encode()).hexdigest(), "resolution": "720p", "branding": False, "compact": False}
    with mock.patch.object(engine.tickets, "verify", return_value=job):
        r = client.post("/api/video/export", data={"ticket": "t", "project": body, "source_paths": json.dumps([video])}, files=files)
    for fh in handles:
        fh.close()
    assert r.status_code == 200, r.text[:800]
    dest = out / "scene-montage.mp4"
    dest.write_bytes(r.content)
    encoders.validate_output(str(dest), duration=part["timeline"], width=None, height=None, video=True, audio=True, fps=30.0)
    probe = editor.probe_media(str(dest))
    assert (probe.width, probe.height) == (720, 1280)
    # The inset shows the map (dark blue) where it was placed.
    cap = cv2.VideoCapture(str(dest))
    cap.set(cv2.CAP_PROP_POS_FRAMES, 45)
    ok, frame = cap.read()
    cap.release()
    inset = next(o for o in proj["overlays"] if "video" in o)
    cx, cy = int(inset["x"] * 720), int(inset["y"] * 1280)
    b, g, rr = (int(v) for v in frame[cy, cx])
    print(f"{dest.name}: {probe.width}x{probe.height}, {probe.duration:.2f} s; inset center ({cx},{cy}) = rgb({rr},{g},{b})")
    assert b > rr and b > 40 and rr < 80, "the map's dark blue shows in the inset"
    cv2.imwrite(str(out / "scene-frame.jpg"), frame)
    # Markers as labels: a recording folder with a marker right after the chase.
    rec = out / "recording"
    rec.mkdir(exist_ok=True)
    os.replace(video, rec / "screen.mp4")
    manifest = {"tracks": [{"kind": "screen", "path": "screen.mp4", "hasVideo": True}], "markers": [{"tMs": 43000, "label": "police chase"}]}
    (rec / "recording.json").write_text(json.dumps(manifest))
    ev = subprocess.run(
        ["node", "--experimental-strip-types", "--no-warnings", str(ROOT / "scripts" / "highlights-eval.ts"), str(rec), "--duration", "short"],
        capture_output=True, cwd=ROOT, text=True, check=False,
    )  # fmt: skip
    print(ev.stdout.strip())
    assert ev.returncode == 0 and "found 1 of 1" in ev.stdout and "right kind 100%" in ev.stdout, ev.stdout + ev.stderr[-800:]
    return {"hud": analysis["hud"], "chase": chase, "tracked": subject["tracked"], "file": str(dest)}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--video-url", default=SINTEL)
    ap.add_argument("--refuse-url", default="https://youtu.be/GMZzFJsf844?si=F_MCFBLKr2_mPc5C")
    ap.add_argument("--out", default=tempfile.mkdtemp(prefix="studio-e2e-"))
    ap.add_argument("--profile", default="open-world")
    ap.add_argument("--template", default="crazy-driving")
    ap.add_argument("--scene-only", action="store_true", help="only the synthetic game scene")
    args = ap.parse_args()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    os.environ.setdefault("WIPECLIP_DOWNLOADS_DIR", str(out / "downloads"))
    os.environ.setdefault("WIPECLIP_GAMEPLAY_DIR", str(out / "cache"))

    from fastapi.testclient import TestClient

    from app import main as engine
    from app.pipeline import editor, encoders
    from app.pipeline.video import get_ffmpeg_path

    report: dict = {}
    patches = [mock.patch.object(engine, "LOCAL_MODE", True), mock.patch.object(engine.tickets, "claim", mock.AsyncMock()), mock.patch.object(engine.tickets, "refund", mock.AsyncMock())]
    for p in patches:
        p.start()
    client = TestClient(engine.app)

    def step(name: str) -> float:
        print(f"\n== {name}", flush=True)
        return time.monotonic()

    if args.scene_only:
        step("synthetic game scene")
        report["scene"] = run_scene(client, engine, out)
        print("\nScene steps passed.")
        return

    # 1. Links
    t = step("links")
    r = client.post("/api/media/download", data={"url": args.refuse_url})
    refused = r.json().get("detail", {})
    assert r.status_code == 400 and refused.get("code") == "video_site", r.text
    print(f"video-site link refused: {refused['message']}")
    r = client.post("/api/media/download", data={"url": args.video_url})
    assert r.status_code == 200, r.text
    got = r.json()
    video = got["path"]
    print(f"downloaded {got['name']} ({got['size'] / 1e6:.1f} MB) in {time.monotonic() - t:.1f} s")
    report["links"] = {"refused": refused, "downloaded": {"name": got["name"], "bytes": got["size"]}}

    # 2. Probe and level-1 analysis
    step("probe and analyze")
    r = client.post("/api/video/probe", data={"path": video})
    assert r.status_code == 200, r.text
    width, height = int(r.headers["X-Video-Width"]), int(r.headers["X-Video-Height"])
    fps, duration = float(r.headers["X-Video-Fps"]), float(r.headers["X-Video-Duration"])
    t = time.monotonic()
    r = client.post("/api/gameplay/analyze", data={"path": video, "job_id": "e2e-analyze-0000000001"})
    assert r.status_code == 200, r.text
    analysis = r.json()
    took = time.monotonic() - t
    print(f"{width}x{height} {fps:.0f} fps, {duration:.1f} s; analyzed in {took:.1f} s ({duration / took:.1f}x real time), HUD panels: {len(analysis['hud'])}")
    report["analysis"] = {"size": [width, height], "fps": fps, "duration": duration, "seconds": round(took, 2), "hud": analysis["hud"]}
    (out / "analysis.json").write_text(json.dumps(analysis))
    settings = {"profile": args.profile, "duration": "quick", "sensitivity": 0.6, "template": args.template, "keep": 3, "video": {"width": width, "height": height, "fps": fps}}
    (out / "settings.json").write_text(json.dumps(settings))

    # 3. Level-1 moments
    step("level-1 moments")
    level1 = node("moments", str(out / "analysis.json"), str(out / "settings.json"))
    for m in level1["moments"]:
        print(f"  {m['start']:6.1f}-{m['end']:6.1f}  {m['category']:<11} {m['score']:.2f} {m['confidence']:<6} {m['description']}")
    assert level1["moments"], "no moments found"

    # 4. Thumbnails and recognition
    step("thumbnails and image recognition")
    peaks = [m["peak"] for m in level1["moments"]]
    r = client.post("/api/gameplay/thumbnails", data={"path": video, "times": json.dumps(peaks)})
    assert r.status_code == 200 and all(r.json()["thumbs"]), r.text[:300]
    t = time.monotonic()
    r = client.post("/api/gameplay/recognize", data={"path": video, "times": json.dumps(level1["times"]), "job_id": "e2e-recognize-00000001"})
    assert r.status_code == 200, r.text[:300]
    embeds = dict(zip([str(x) for x in level1["times"]], r.json()["embeddings"]))
    print(f"{len(level1['times'])} frames read in {time.monotonic() - t:.1f} s (includes the model download on first use)")
    (out / "embeds.json").write_text(json.dumps(embeds))

    # 5. Review and compose
    step("levels 2-3, review, compose")
    composed = node("compose", str(out / "analysis.json"), str(out / "settings.json"), str(out / "embeds.json"))
    for m in composed["reviewed"]:
        mark = "KEEP" if m["id"] in composed["kept"] else "    "
        print(f"  {mark} {m['start']:6.1f}-{m['end']:6.1f}  {m['category']:<11} {m['score']:.2f} {m['confidence']:<6} {m['description']}")
    print("  framing:", composed["montage"]["framing"], "|", " ".join(composed["montage"]["notes"]))
    report["moments"] = composed["reviewed"]

    # Music (a made-up tune) and a logo for the template.
    music = out / "music.wav"
    subprocess.run([get_ffmpeg_path(), "-y", "-loglevel", "error", "-f", "lavfi", "-i", "sine=f=330:d=120,volume=0.5", str(music)], check=True)
    from PIL import Image

    logo = out / "logo.png"
    Image.new("RGBA", (200, 200), (230, 60, 60, 255)).save(logo)

    # 6. Export and validate
    for name in ("montage", "single"):
        step(f"export {name}")
        part = composed[name]
        proj = part["project"]
        canvas_h = 1280  # 720p vertical
        files = []
        handles = []
        for i, layer in enumerate(part["layers"]):
            png = out / f"{name}-layer{i}.png"
            if layer["kind"] == "text":
                text_png(layer["text"], layer["size"], canvas_h, str(png))
            else:
                png = logo
            fh = open(png, "rb")
            handles.append(fh)
            files.append(("overlays", (png.name, fh, "image/png")))
            proj["overlays"].append({k: layer[k] for k in ("start", "end", "x", "y", "width", "rotation", "opacity", "animIn", "animOut")} | {"image": len(files) - 1})
        if proj["audio"]:
            fh = open(music, "rb")
            handles.append(fh)
            files.append(("audios", ("music.wav", fh, "audio/wav")))
        body = json.dumps(proj)
        job = {"projectHash": hashlib.sha256(body.encode()).hexdigest(), "resolution": "720p", "branding": False, "compact": False}
        t = time.monotonic()
        with mock.patch.object(engine.tickets, "verify", return_value=job):
            r = client.post("/api/video/export", data={"ticket": "t", "project": body, "source_paths": json.dumps([video])}, files=files)
        for fh in handles:
            fh.close()
        assert r.status_code == 200, r.text[:800]
        dest = out / f"{name}.mp4"
        dest.write_bytes(r.content)
        took = time.monotonic() - t
        info = encoders.validate_output(str(dest), duration=part["timeline"], width=None, height=None, video=True, audio=True, fps=fps)
        probe = editor.probe_media(str(dest))
        assert (probe.width, probe.height) == (720, 1280), (probe.width, probe.height)
        assert abs(probe.duration - part["timeline"]) < 0.35, (probe.duration, part["timeline"])
        print(f"{dest.name}: {probe.width}x{probe.height}, {probe.duration:.2f} s (timeline {part['timeline']:.2f} s), audio {info['audio']}, rendered in {took:.1f} s")
        report[name] = {"file": str(dest), "size": [probe.width, probe.height], "duration": round(probe.duration, 2), "timeline": part["timeline"], "seconds": round(took, 1)}

    step("synthetic game scene")
    report["scene"] = run_scene(client, engine, out)
    for p in reversed(patches):
        p.stop()
    (out / "report.json").write_text(json.dumps(report, indent=1))
    print(f"\nAll steps passed. Files and report in {out}")


if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    main()
