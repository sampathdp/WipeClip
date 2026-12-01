"""Clip enhancements (editor.enhance_filters): the filters ffmpeg runs."""
import subprocess

from app.pipeline import editor
from app.pipeline.video import get_ffmpeg_path


def test_off_adds_nothing():
    assert editor.enhance_filters(0, 0) == []


def test_strength_scales_filters():
    weak = editor.enhance_filters(10, 0)[0]
    strong = editor.enhance_filters(100, 0)[0]
    assert weak.startswith("hqdn3d=") and strong.startswith("hqdn3d=")
    assert weak != strong
    assert editor.enhance_filters(0, 50)[0].startswith("bilateral=")


def test_ffmpeg_runs_them():
    chain = ",".join(editor.enhance_filters(60, 60))
    res = subprocess.run(
        [get_ffmpeg_path(), "-hide_banner", "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=160x120:rate=10:duration=0.5", "-vf", chain, "-f", "null", "-"],
        capture_output=True,
        text=True,
        timeout=60,
    )
    assert res.returncode == 0, res.stderr


def test_smooth_slow_only_when_slowed():
    clip = editor.PlanClip.__new__(editor.PlanClip)
    clip.smooth_slow, clip.freeze, clip.speed, clip.ramp = True, False, 0.5, []
    assert editor.slowed(clip)
    clip.speed = 1.0
    assert not editor.slowed(clip)
    clip.ramp = [1.0, 0.3, 1.0]
    assert editor.slowed(clip)
    clip.smooth_slow = False
    assert not editor.slowed(clip)


def test_ffmpeg_interpolates_frames():
    """A 5 fps clip slowed to half speed, made at 30 fps: the frames in
    between are new (they differ from both neighbours), not repeats."""
    chain = f"setpts=2*PTS,{editor.smooth_fps_filter(30)}"
    res = subprocess.run(
        [get_ffmpeg_path(), "-hide_banner", "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=160x120:rate=5:duration=1", "-vf", chain, "-f", "rawvideo", "-pix_fmt", "gray", "-"],
        capture_output=True,
        timeout=120,
    )
    assert res.returncode == 0, res.stderr
    import numpy as np

    frames = np.frombuffer(res.stdout, np.uint8).reshape(-1, 120, 160).astype(int)
    assert len(frames) >= 30
    same = sum(1 for a, b in zip(frames, frames[1:]) if np.abs(a - b).mean() < 0.01)
    assert same < len(frames) // 4, f"{same} repeated frames"
