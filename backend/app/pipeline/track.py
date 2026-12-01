"""Following one subject through a clip, for the Gaming Highlights Studio's
reframing: the user points at it (a car, a character) in one frame, and
OpenCV's CSRT tracker (opencv-contrib, which the engine already ships)
follows it forwards and backwards from there.

Frames are decoded once at TRACK_FPS and TRACK_WIDTH px, only for the
clip's range. Where the tracker loses the subject (its box jumps, or it
reports failure) the rest of that direction is marked lost - never guessed
- and the editor's framing holds its last position there.

Returns per sample: time, the box's center (fractions of the frame) and
whether it was tracked. Nothing leaves the machine.
"""

from __future__ import annotations

import subprocess
from typing import Callable

import cv2
import numpy as np

from app.pipeline.video import get_ffmpeg_path

TRACK_FPS = 8.0
TRACK_WIDTH = 320
MAX_SECONDS = 120.0
# A box moving more than this (share of the frame width) between samples is
# a jump to something else, not the subject moving.
MAX_JUMP = 0.25

Progress = Callable[[str, float], None]
_FLAGS = getattr(subprocess, "CREATE_NO_WINDOW", 0)


def frames(path: str, start: float, end: float, width: int, height: int) -> list[np.ndarray]:
    h = max(2, round(height * TRACK_WIDTH / max(1, width) / 2) * 2)
    proc = subprocess.run(
        [get_ffmpeg_path(), "-v", "error", "-ss", f"{start:.3f}", "-t", f"{end - start:.3f}", "-i", path, "-map", "0:v:0", "-an", "-sn",
         "-vf", f"fps={TRACK_FPS},scale={TRACK_WIDTH}:{h}:flags=area,format=bgr24", "-f", "rawvideo", "pipe:1"],
        capture_output=True, stdin=subprocess.DEVNULL, creationflags=_FLAGS,
    )  # fmt: skip
    if proc.returncode != 0:
        raise ValueError("This video couldn't be read.")
    size = TRACK_WIDTH * h * 3
    n = len(proc.stdout) // size
    return [np.frombuffer(proc.stdout, np.uint8, size, i * size).reshape(h, TRACK_WIDTH, 3) for i in range(n)]


def _create():
    maker = getattr(cv2, "TrackerCSRT_create", None) or cv2.TrackerCSRT.create
    return maker()


def follow(seq: list[np.ndarray], box: tuple[int, int, int, int]) -> list[tuple[float, float] | None]:
    """Centers (pixels) of the subject in `seq`, starting from `box` in
    seq[0]; None from where it was lost."""
    if not seq:
        return []
    tracker = _create()
    tracker.init(seq[0], box)
    w = seq[0].shape[1]
    x, y, bw, bh = box
    out: list[tuple[float, float] | None] = [(x + bw / 2, y + bh / 2)]
    prev = out[0]
    for f in seq[1:]:
        ok, b = tracker.update(f)
        if not ok or prev is None:
            out.extend([None] * (len(seq) - len(out)))
            break
        c = (b[0] + b[2] / 2, b[1] + b[3] / 2)
        if np.hypot(c[0] - prev[0], c[1] - prev[1]) > MAX_JUMP * w:
            out.extend([None] * (len(seq) - len(out)))
            break
        out.append(c)
        prev = c
    return out


def track(path: str, width: int, height: int, start: float, end: float, at: float, box: list[float], progress: Progress) -> dict:
    """The subject in `box` ([x, y, w, h], fractions of the frame) at source
    second `at`, followed from there to `start` and to `end`."""
    end = min(end, start + MAX_SECONDS)
    at = min(max(at, start), end)
    progress("track", 0.0)
    seq = frames(path, start, end, width, height)
    if not seq:
        raise ValueError("No frames in that range.")
    fh, fw = seq[0].shape[:2]
    i = min(len(seq) - 1, max(0, round((at - start) * TRACK_FPS)))
    # A quarter of the box's size around it as context: CSRT holds on to a
    # small, plain subject much better with some of its surroundings.
    pw, ph = box[2] * fw * 0.25, box[3] * fh * 0.25
    x0, y0 = max(0, int(box[0] * fw - pw)), max(0, int(box[1] * fh - ph))
    x1, y1 = min(fw, int((box[0] + box[2]) * fw + pw)), min(fh, int((box[1] + box[3]) * fh + ph))
    bx = (x0, y0, max(8, x1 - x0), max(8, y1 - y0))
    progress("track", 0.2)
    ahead = follow(seq[i:], bx)
    progress("track", 0.6)
    back = follow(seq[: i + 1][::-1], bx)[::-1]
    progress("track", 1.0)
    centers = back[:-1] + ahead
    times, cx, cy, ok = [], [], [], []
    for k, c in enumerate(centers):
        times.append(round(start + k / TRACK_FPS, 3))
        cx.append(round(c[0] / fw, 4) if c else 0.5)
        cy.append(round(c[1] / fh, 4) if c else 0.5)
        ok.append(c is not None)
    return {"times": times, "cx": cx, "cy": cy, "ok": ok, "tracked": round(sum(ok) / max(1, len(ok)), 3)}
