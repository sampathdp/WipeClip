"""Gameplay analysis for the Gaming Highlights Studio (level 1: fast,
no AI model): what the picture and the sound do over time, as evidence for
the editor's highlight scoring (src/lib/editor/gameplay.ts turns it into
ranked, explained moments).

Same approach as scene analysis (scenes.py): one decoding pass, small
frames, nothing expensive per frame, cached per file, nothing leaves the
machine.

Picture: one ffmpeg pass at 1-4 frames per second, decoded straight to a
small color copy (SCAN_WIDTH px wide). Per sample:
- motion: how much the picture changed (mean absolute difference);
- camera: how far the whole picture moved (phase correlation), as a share
  of the frame width per second - a fast camera means fast movement;
- action: what still changed once the camera's own movement is taken out,
  kept per cell of a coarse grid so the HUD can be removed afterwards and
  the action's centre found. HUD cells (health bars, counters, a minimap)
  are the ones that change much less than the rest of the picture while it
  is busy - judged on the plain frame difference, so a moving camera makes
  the world change everywhere but leaves the HUD nearly still, even a
  minimap that keeps scrolling a little;
- flash: how much brighter the picture got than the sample before;
- fire: share of bright, saturated warm pixels (flames, explosions,
  muzzle flashes - and sunsets, which is why it is never used alone);
- red / blue: shares of bright, saturated red and blue pixels (emergency
  lights flash both in turn; the editor looks for the two flickering
  together, since neon signs stay lit);
- color: colorfulness (Hasler and Suesstrunk), for scenic shots;
- cut: how different the picture is from the one before (histograms);
- cut_slow: how different its colors are (hue and saturation) from the
  picture about a second before, which catches fades and other gradual
  transitions a frame-to-frame comparison misses (edited videos and
  compilations use them between clips) - colors, because two scenes of
  similar brightness differ in them while a moving camera keeps them;
Afterwards, black bars (letterbox or pillarbox: rows or columns that stay
black in every sample) give the `content` box, so a crop for another shape
can leave them out; they're never counted as a HUD panel.

Sound: a second pass decodes the first audio track to 16 kHz mono. Per
50 ms: level, the low band's share (booms, engines, explosions) and
spectral flux, and the strongest tone between TONE_LO and TONE_HI with how
much of that band it holds; then reported per AUDIO_HOP. A siren-like
sound is a clear tone that glides smoothly up and down over a wide range
for a couple of seconds (`siren`, 0..1): police and ambulance sirens, and
also some alarms, a whistled tune or a revving engine's whine - the editor
treats it as evidence of a chase only together with fast movement. Sharp attacks - the level
jumping by IMPULSE_DB within one step, from a quieter moment - are listed
as `impulses` (gunshots, hits, crashes and also claps or a dropped mic:
the editor only treats several close together as evidence).

Nothing here names what is on screen. The names come later from the
editor, from the evidence that passed its thresholds, and say so.
"""

from __future__ import annotations

import base64
import hashlib
import json
import os
import subprocess
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable

import cv2
import numpy as np

from app.pipeline import speech
from app.pipeline.video import get_ffmpeg_path

VERSION = 7
SCAN_WIDTH = 192
GRID_W, GRID_H = 16, 9
DECODE_THREADS = max(1, min(4, (os.cpu_count() or 2) // 2))
AUDIO_RATE = 16000
AUDIO_STEP = 800  # 50 ms
AUDIO_HOP = 0.25  # seconds per reported audio value
IMPULSE_DB = 9.0
LOW_HZ = 250
TONE_LO, TONE_HI = 450, 1900
TONAL = 0.35  # share of the band's energy in its strongest tone (+-1 bin)
SIREN_WINDOW = 40  # steps (2 s)
# A cell is HUD when it is unchanged in this share of the busy samples.
HUD_STILL = 0.85
CELL_NOISE = 4.0  # mean absolute difference (0..255) below which a cell is unchanged
THUMB_WIDTH = 320
MAX_THUMBS = 80

Progress = Callable[[str, float], None]
_FLAGS = getattr(subprocess, "CREATE_NO_WINDOW", 0)


def scan_fps(duration: float) -> float:
    """Samples per second: 4 up to 30 minutes, 2 up to 2 hours, then 1
    (decoding is the cost; the samples themselves are cheap)."""
    return 4.0 if duration <= 30 * 60 else 2.0 if duration <= 2 * 3600 else 1.0


@dataclass
class PictureScan:
    fps: float
    width: int
    height: int
    times: list[float] = field(default_factory=list)
    motion: list[float] = field(default_factory=list)
    camera: list[float] = field(default_factory=list)
    flash: list[float] = field(default_factory=list)
    fire: list[float] = field(default_factory=list)
    red: list[float] = field(default_factory=list)
    blue: list[float] = field(default_factory=list)
    color: list[float] = field(default_factory=list)
    luma: list[float] = field(default_factory=list)
    cut: list[float] = field(default_factory=list)
    cut_slow: list[float] = field(default_factory=list)
    cells: list[np.ndarray] = field(default_factory=list)  # GRID_H x GRID_W residual change, float32
    raw: list[np.ndarray] = field(default_factory=list)  # GRID_H x GRID_W plain frame difference, float32
    # Brightest value each row / column reached in any sample.
    row_max: np.ndarray | None = None
    col_max: np.ndarray | None = None


def colorfulness(bgr: np.ndarray) -> float:
    """Hasler and Suesstrunk's colorfulness, roughly 0 (gray) to 1 (very
    colorful)."""
    b, g, r = (bgr[..., i].astype(np.float32) for i in range(3))
    rg = r - g
    yb = 0.5 * (r + g) - b
    std = float(np.hypot(rg.std(), yb.std()))
    mean = float(np.hypot(rg.mean(), yb.mean()))
    return min(1.0, (std + 0.3 * mean) / 110.0)


def light_shares(bgr: np.ndarray) -> tuple[float, float, float]:
    """Shares of bright, saturated orange-yellow (fire), red and blue pixels."""
    hsv = cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV)
    h, s, v = hsv[..., 0], hsv[..., 1], hsv[..., 2]
    bright = (s >= 150) & (v >= 200)
    warm = (h >= 5) & (h <= 35) & (s >= 120) & (v >= 200)
    red = bright & ((h <= 4) | (h >= 170))
    blue = bright & (h >= 100) & (h <= 130)
    return float(warm.mean()), float(red.mean()), float(blue.mean())


def fire_share(bgr: np.ndarray) -> float:
    """Share of bright, saturated orange-yellow pixels."""
    return light_shares(bgr)[0]


def color_hist(bgr: np.ndarray) -> np.ndarray:
    """Hue x saturation histogram (18 x 4), normalized."""
    hsv = cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV)
    h = cv2.calcHist([hsv], [0, 1], None, [18, 4], [0, 180, 0, 256])
    return cv2.normalize(h, h).flatten()


def _hist(gray: np.ndarray) -> np.ndarray:
    hist = cv2.calcHist([gray], [0], None, [32], [0, 256])
    return cv2.normalize(hist, hist).flatten()


def camera_shift(prev: np.ndarray, cur: np.ndarray) -> tuple[float, float, float]:
    """The whole picture's movement from `prev` to `cur` (gray float32), in
    pixels, and how sure phase correlation is (0..1)."""
    (dx, dy), response = cv2.phaseCorrelate(prev, cur)
    return float(dx), float(dy), float(response)


def residual_cells(prev: np.ndarray, cur: np.ndarray, dx: float, dy: float) -> np.ndarray:
    """Change left once `prev` is moved by the camera's shift, per grid cell
    (mean absolute difference, 0..255). The frame's borders, which the shift
    leaves without a match, count as unchanged."""
    h, w = prev.shape
    m = np.float32([[1, 0, dx], [0, 1, dy]])
    moved = cv2.warpAffine(prev, m, (w, h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    diff = cv2.absdiff(moved, cur)
    bx, by = int(np.ceil(abs(dx))) + 1, int(np.ceil(abs(dy))) + 1
    diff[:by, :] = 0
    diff[h - by :, :] = 0
    diff[:, :bx] = 0
    diff[:, w - bx :] = 0
    return cv2.resize(diff, (GRID_W, GRID_H), interpolation=cv2.INTER_AREA).astype(np.float32)


def scan_picture(path: str, duration: float, h: int, progress: Progress) -> PictureScan:
    fps = scan_fps(duration)
    ffmpeg = get_ffmpeg_path()
    proc = subprocess.Popen(
        [ffmpeg, "-v", "error", "-threads", str(DECODE_THREADS), "-i", path, "-map", "0:v:0", "-an", "-sn",
         "-vf", f"fps={fps},scale={SCAN_WIDTH}:{h}:flags=area,format=bgr24", "-f", "rawvideo", "pipe:1"],
        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, creationflags=_FLAGS,
    )  # fmt: skip
    size = SCAN_WIDTH * h * 3
    out = PictureScan(fps, SCAN_WIDTH, h)
    try:
        prev_gray = prev_f = prev_hist = None
        hists: list[np.ndarray] = []  # the last second's histograms
        back = max(1, int(round(fps)))
        prev_luma = 0.0
        i = 0
        last = 0.0
        while True:
            buf = proc.stdout.read(size)  # type: ignore[union-attr]
            if len(buf) < size:
                break
            bgr = np.frombuffer(buf, np.uint8).reshape(h, SCAN_WIDTH, 3)
            gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
            f = gray.astype(np.float32)
            hist = _hist(gray)
            luma = float(gray.mean())
            if prev_gray is None:
                motion = camera = flash = 0.0
                cut = 0.0
                cells = np.zeros((GRID_H, GRID_W), np.float32)
                raw = cells
            else:
                motion = float(cv2.absdiff(prev_gray, gray).mean()) / 255.0
                cut = max(0.0, 1.0 - float(cv2.compareHist(prev_hist, hist, cv2.HISTCMP_CORREL)))
                dx, dy, response = camera_shift(prev_f, f)
                if response < 0.05 or cut > 0.5:
                    # No reliable shift (a cut, a flash, a very busy picture):
                    # treat it as a still camera, so the change counts as action.
                    dx = dy = 0.0
                camera = float(np.hypot(dx, dy)) / SCAN_WIDTH * fps
                cells = residual_cells(prev_f, f, dx, dy)
                raw = cv2.resize(cv2.absdiff(prev_f, f), (GRID_W, GRID_H), interpolation=cv2.INTER_AREA)
                flash = max(0.0, luma - prev_luma) / 255.0
            out.times.append(round(i / fps, 3))
            out.motion.append(round(motion, 4))
            out.camera.append(round(camera, 4))
            out.flash.append(round(flash, 4))
            fire, red, blue = light_shares(bgr)
            out.fire.append(round(fire, 4))
            out.red.append(round(red, 5))
            out.blue.append(round(blue, 5))
            out.color.append(round(colorfulness(bgr), 4))
            out.luma.append(round(luma / 255.0, 4))
            out.cut.append(round(cut, 4))
            hists.append(color_hist(bgr))
            if len(hists) > back + 1:
                hists.pop(0)
            slow = max(0.0, 1.0 - float(cv2.compareHist(hists[0], hists[-1], cv2.HISTCMP_CORREL))) if len(hists) > back else 0.0
            out.cut_slow.append(round(slow, 4))
            out.cells.append(cells)
            out.raw.append(raw)
            rows, cols = gray.max(axis=1), gray.max(axis=0)
            out.row_max = rows if out.row_max is None else np.maximum(out.row_max, rows)
            out.col_max = cols if out.col_max is None else np.maximum(out.col_max, cols)
            prev_gray, prev_f, prev_hist, prev_luma = gray, f, hist, luma
            i += 1
            now = time.monotonic()
            if now - last > 0.3:
                last = now
                progress("scan", min(1.0, i / fps / max(0.1, duration)))
        proc.wait()
    finally:
        if proc.poll() is None:
            proc.kill()
            proc.wait()
        proc.stdout.close()  # type: ignore[union-attr]
    if not out.times:
        raise ValueError("No video frames")
    return out


# A cell changing less than this share of the picture's typical change in a
# busy sample counts as quiet there.
HUD_QUIET = 0.35


def hud_mask(cells: list[np.ndarray]) -> np.ndarray:
    """Grid cells that are HUD: quiet (changing less than HUD_QUIET of the
    picture's median change) in at least HUD_STILL of the samples where the
    picture is busy. All False when the video has too few busy samples to
    tell. `cells`: plain frame differences per cell."""
    if len(cells) < 8:
        return np.zeros((GRID_H, GRID_W), bool)
    stack = np.stack(cells)  # n x H x W
    level = np.median(stack.reshape(len(cells), -1), axis=1)
    pick = level >= max(CELL_NOISE * 1.5, float(np.median(level)))
    busy, busy_level = stack[pick], level[pick]
    if len(busy) < 6:
        return np.zeros((GRID_H, GRID_W), bool)
    quiet = (busy < HUD_QUIET * busy_level[:, None, None]).mean(axis=0)
    mask = quiet >= HUD_STILL
    # Never the whole picture: a static scene with one small busy patch
    # (a menu, a cutscene) has no HUD to speak of.
    if mask.mean() > 0.5:
        return np.zeros((GRID_H, GRID_W), bool)
    return mask


BAR_LUMA = 24  # 0..255: never brighter than this in any sample = a black bar
MIN_BAR = 0.03  # bars thinner than this (of the frame) are ignored


def content_box(row_max: np.ndarray | None, col_max: np.ndarray | None) -> list[float]:
    """The picture inside any black bars, as fractions [x, y, w, h]; the
    whole frame when there are none."""

    def span(v: np.ndarray | None) -> tuple[float, float]:
        if v is None or not len(v):
            return 0.0, 1.0
        lit = np.nonzero(v > BAR_LUMA)[0]
        if not len(lit):
            return 0.0, 1.0
        a, b = lit[0] / len(v), (lit[-1] + 1) / len(v)
        a = a if a >= MIN_BAR else 0.0
        b = b if 1 - b >= MIN_BAR else 1.0
        return (a, b) if b - a >= 0.5 else (0.0, 1.0)

    y0, y1 = span(row_max)
    x0, x1 = span(col_max)
    return [round(x0, 4), round(y0, 4), round(x1 - x0, 4), round(y1 - y0, 4)]


def in_content(mask: np.ndarray, content: list[float]) -> np.ndarray:
    """`mask` without cells whose center is in a black bar."""
    x, y, w, h = content
    gx = (np.arange(GRID_W) + 0.5) / GRID_W
    gy = (np.arange(GRID_H) + 0.5) / GRID_H
    inside = ((gy >= y) & (gy <= y + h))[:, None] & ((gx >= x) & (gx <= x + w))[None, :]
    return mask & inside


def hud_boxes(mask: np.ndarray) -> list[list[float]]:
    """The HUD cells as rectangles (fractions of the frame)."""
    n, labels, stats, _ = cv2.connectedComponentsWithStats(mask.astype(np.uint8), connectivity=4)
    boxes = []
    for k in range(1, n):
        x, y, w, h, _area = stats[k]
        boxes.append([round(x / GRID_W, 4), round(y / GRID_H, 4), round(w / GRID_W, 4), round(h / GRID_H, 4)])
    return boxes


def action_track(cells: list[np.ndarray], mask: np.ndarray) -> tuple[list[float], list[float], list[float], list[float]]:
    """Per sample: action (residual change outside the HUD, 0..1) and its
    centre x, y and spread (fractions of the frame; centre 0.5 when there's
    nothing to follow)."""
    keep = ~mask
    gx = (np.arange(GRID_W) + 0.5) / GRID_W
    gy = (np.arange(GRID_H) + 0.5) / GRID_H
    xs, ys = np.meshgrid(gx, gy)
    action, cx, cy, spread = [], [], [], []
    for c in cells:
        w = np.where(keep, np.maximum(0.0, c - CELL_NOISE), 0.0)
        total = float(w.sum())
        a = float(c[keep].mean()) / 255.0 if keep.any() else 0.0
        action.append(round(a, 4))
        if total <= 1e-6:
            cx.append(0.5)
            cy.append(0.5)
            spread.append(1.0)
            continue
        mx = float((w * xs).sum() / total)
        my = float((w * ys).sum() / total)
        sd = float(np.sqrt((w * ((xs - mx) ** 2 + (ys - my) ** 2)).sum() / total))
        cx.append(round(mx, 4))
        cy.append(round(my, 4))
        spread.append(round(sd, 4))
    return action, cx, cy, spread


@dataclass
class SoundScan:
    db: list[float]
    low: list[float]
    flux: list[float]
    siren: list[float]
    impulses: list[float]


class SoundFrames:
    """Per AUDIO_STEP of 16 kHz mono float samples, fed in blocks of any
    size: level (dBFS), the share of energy below LOW_HZ and spectral flux
    (how much the spectrum rose; normalized by `result`). Only these three
    numbers per 50 ms are kept, never the samples (an hour is 72,000
    steps)."""

    def __init__(self) -> None:
        self._rest = np.zeros(0, np.float32)
        self._prev: np.ndarray | None = None
        self._window = np.hanning(AUDIO_STEP).astype(np.float32)
        freqs = np.fft.rfftfreq(AUDIO_STEP, 1 / AUDIO_RATE)
        self._low_bins = freqs < LOW_HZ
        self._tone_bins = np.nonzero((freqs >= TONE_LO) & (freqs <= TONE_HI))[0]
        self._bin_hz = float(freqs[1])
        self.db: list[np.ndarray] = []
        self.low: list[np.ndarray] = []
        self.flux: list[np.ndarray] = []
        self.tone_f: list[np.ndarray] = []
        self.tone_q: list[np.ndarray] = []

    def feed(self, block: np.ndarray) -> None:
        data = np.concatenate([self._rest, block.astype(np.float32, copy=False)])
        n = len(data) // AUDIO_STEP
        self._rest = data[n * AUDIO_STEP :]
        if n == 0:
            return
        frames = data[: n * AUDIO_STEP].reshape(n, AUDIO_STEP)
        rms = np.sqrt(np.mean(frames**2, axis=1) + 1e-12)
        spec = np.abs(np.fft.rfft(frames * self._window, axis=1))
        energy = spec**2
        logspec = np.log1p(spec)
        before = np.vstack([logspec[:1] if self._prev is None else self._prev[None, :], logspec[:-1]])
        flux = np.maximum(0.0, logspec - before).mean(axis=1)
        if self._prev is None:
            flux[0] = 0.0
        self._prev = logspec[-1]
        self.db.append(20 * np.log10(rms + 1e-9))
        self.low.append(energy[:, self._low_bins].sum(axis=1) / (energy.sum(axis=1) + 1e-12))
        self.flux.append(flux.astype(np.float32))
        # The band's strongest tone: its frequency (parabolic peak) and share.
        band = energy[:, self._tone_bins]
        k = np.argmax(band, axis=1)
        rows = np.arange(n)
        left = band[rows, np.maximum(0, k - 1)]
        mid = band[rows, k]
        right = band[rows, np.minimum(band.shape[1] - 1, k + 1)]
        la, ma, ra = (np.log(v + 1e-12) for v in (left, mid, right))
        den = la - 2 * ma + ra
        shift = np.where(np.abs(den) > 1e-9, 0.5 * (la - ra) / np.where(np.abs(den) > 1e-9, den, 1), 0.0)
        self.tone_f.append(((self._tone_bins[k] + np.clip(shift, -0.5, 0.5)) * self._bin_hz).astype(np.float32))
        self.tone_q.append(((left + mid + right) / (band.sum(axis=1) + 1e-12)).astype(np.float32))

    def tones(self) -> tuple[np.ndarray, np.ndarray]:
        """Per step: the strongest tone's frequency (Hz) and its share of the band."""
        if not self.tone_f:
            return np.zeros(0), np.zeros(0)
        return np.concatenate(self.tone_f), np.concatenate(self.tone_q)

    def result(self) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
        if not self.db:
            return np.zeros(0), np.zeros(0), np.zeros(0)
        db, low, flux = (np.concatenate(v) for v in (self.db, self.low, self.flux))
        peak = float(np.quantile(flux, 0.995)) if len(flux) > 10 else float(flux.max(initial=0.0))
        return db, low, np.clip(flux / max(1e-6, peak), 0.0, 1.0)


def siren_score(freq: np.ndarray, share: np.ndarray, db: np.ndarray) -> np.ndarray:
    """Per step, 0..1: how siren-like the SIREN_WINDOW around it sounds - a
    clear tone most of the time (share >= TONAL, above -50 dBFS), moving in small
    steps rather than jumping between notes (most changes 0.3-6% of an
    octave per 50 ms) and covering a wide range (the 10th to 90th percentile
    at least a sixth of an octave apart)."""
    n = len(freq)
    out = np.zeros(n, np.float32)
    if n < SIREN_WINDOW:
        return out
    tonal = (share >= TONAL) & (db > -50)
    oct_ = np.log2(np.maximum(freq, 1.0))
    step = np.abs(np.diff(oct_, prepend=oct_[0]))
    glide = tonal & np.roll(tonal, 1) & (step > 0.003) & (step < 0.06)
    half = SIREN_WINDOW // 2
    for i in range(0, n, 4):  # every 200 ms is plenty
        a, b = max(0, i - half), min(n, i + half)
        t = tonal[a:b]
        frac = float(t.mean())
        if frac < 0.5:
            continue
        g = float(glide[a:b].sum()) / max(1, int(t.sum()))
        pitches = oct_[a:b][t]
        spread = float(np.quantile(pitches, 0.9) - np.quantile(pitches, 0.1))

        def ramp(v: float, lo: float, hi: float) -> float:
            return min(1.0, max(0.0, (v - lo) / (hi - lo)))

        out[i : i + 4] = ramp(frac, 0.5, 0.8) * ramp(g, 0.3, 0.6) * ramp(spread, 0.15, 0.5)
    return out


def sound_frames(samples: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """SoundFrames over one block of samples."""
    f = SoundFrames()
    f.feed(samples)
    return f.result()


def impulses(db: np.ndarray) -> list[float]:
    """Times (s) of sharp attacks: the level rises by IMPULSE_DB or more
    within 100 ms, most of it (3/4) in the last 50 ms step, to well above the
    quiet floor of the recording, at least 100 ms after the previous one. A
    sound that swells up over a few steps is not an attack."""
    if len(db) < 3:
        return []
    floor = float(np.quantile(db, 0.2))
    out: list[float] = []
    for i in range(1, len(db)):
        before = min(db[i - 1], db[max(0, i - 2)])
        if db[i] - before >= IMPULSE_DB and db[i] - db[i - 1] >= 0.75 * IMPULSE_DB and db[i] > floor + 12:
            t = i * AUDIO_STEP / AUDIO_RATE
            if not out or t - out[-1] >= 0.1:
                out.append(round(t, 3))
    return out


def scan_sound(path: str, duration: float, progress: Progress) -> SoundScan | None:
    """The first audio track's levels; None when the file has no sound."""
    ffmpeg = get_ffmpeg_path()
    proc = subprocess.Popen(
        [ffmpeg, "-v", "error", "-i", path, "-map", "0:a:0", "-vn", "-sn", "-ac", "1", "-ar", str(AUDIO_RATE), "-f", "f32le", "pipe:1"],
        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, creationflags=_FLAGS,
    )  # fmt: skip
    frames = SoundFrames()
    read = 0
    carry = b""
    try:
        last = 0.0
        while True:
            buf = proc.stdout.read(AUDIO_RATE * 4 * 10)  # type: ignore[union-attr]
            if not buf:
                break
            buf = carry + buf
            whole = len(buf) // 4 * 4
            carry = buf[whole:]
            frames.feed(np.frombuffer(buf[:whole], np.float32))
            read += whole // 4
            now = time.monotonic()
            if now - last > 0.3:
                last = now
                progress("listen", min(1.0, read / AUDIO_RATE / max(0.1, duration)))
        proc.wait()
    finally:
        if proc.poll() is None:
            proc.kill()
            proc.wait()
        proc.stdout.close()  # type: ignore[union-attr]
    db, low, flux = frames.result()
    tone_f, tone_q = frames.tones()
    siren = siren_score(tone_f, tone_q, db)
    if len(db) == 0:
        return None
    per = int(round(AUDIO_HOP * AUDIO_RATE / AUDIO_STEP))
    m = len(db) // per * per
    tail = len(db) - m

    def pool(v: np.ndarray, how: Callable[..., np.ndarray]) -> list[float]:
        main = how(v[:m].reshape(-1, per), axis=1) if m else np.zeros(0)
        if tail:
            main = np.append(main, how(v[m:]))
        return [round(float(x), 3) for x in main]

    return SoundScan(db=pool(db, np.max), low=pool(low, np.mean), flux=pool(flux, np.max), siren=pool(siren, np.max), impulses=impulses(db))


# --- the whole analysis --------------------------------------------------------------


def cache_dir() -> Path:
    raw = os.environ.get("WIPECLIP_GAMEPLAY_DIR")
    return Path(raw) if raw else speech.models_dir().parent / "gameplay-cache"


def cache_path(src: str) -> Path:
    st = os.stat(src)
    key = json.dumps([VERSION, os.path.abspath(src), st.st_size, st.st_mtime_ns])
    return cache_dir() / f"{hashlib.sha256(key.encode()).hexdigest()[:32]}.json"


def analyze(src: str, width: int, height: int, duration: float, progress: Progress) -> dict:
    """Level-1 evidence for the video `src` (display size width x height,
    length `duration`). Cached per file, size and date."""
    out = cache_path(src)
    if out.is_file():
        try:
            return json.loads(out.read_text("utf-8"))
        except (OSError, ValueError):
            pass
    started = time.monotonic()
    progress("scan", 0.0)
    h = max(2, round(height * SCAN_WIDTH / max(1, width) / 2) * 2)
    pic = scan_picture(src, duration, h, progress)
    scanned = time.monotonic()
    progress("listen", 0.0)
    snd = scan_sound(src, duration, progress)
    listened = time.monotonic()
    content = content_box(pic.row_max, pic.col_max)
    mask = hud_mask(pic.raw)
    hud = in_content(mask, content)
    action, cx, cy, spread = action_track(pic.cells, mask)
    result = {
        "version": VERSION,
        "duration": round(duration, 3),
        "width": width,
        "height": height,
        "fps": pic.fps,
        "picture": {
            "times": pic.times,
            "motion": pic.motion,
            "action": action,
            "camera": pic.camera,
            "flash": pic.flash,
            "fire": pic.fire,
            "red": pic.red,
            "blue": pic.blue,
            "color": pic.color,
            "luma": pic.luma,
            "cut": pic.cut,
            "cutSlow": pic.cut_slow,
            "cx": cx,
            "cy": cy,
            "spread": spread,
        },
        "hud": hud_boxes(hud),
        "content": content,
        "sound": None if snd is None else {"hop": AUDIO_HOP, "db": snd.db, "low": snd.low, "flux": snd.flux, "siren": snd.siren, "impulses": snd.impulses},
        "stats": {"scanSeconds": round(scanned - started, 2), "listenSeconds": round(listened - scanned, 2), "samples": len(pic.times)},
    }
    try:
        out.parent.mkdir(parents=True, exist_ok=True)
        tmp = out.with_suffix(".tmp")
        tmp.write_text(json.dumps(result, separators=(",", ":")), "utf-8")
        os.replace(tmp, out)
    except OSError:
        pass  # no cache: the next run measures again
    return result


def thumbnails(src: str, times: list[float], width: int = THUMB_WIDTH) -> list[str | None]:
    """Small JPEG data URLs (`width` px wide) of the frames at `times` (at
    most MAX_THUMBS), in the same order; None where a frame couldn't be read."""
    from app.pipeline.scenes import grab  # one frame reader for both analyses

    asked = [round(float(t), 3) for t in times[:MAX_THUMBS]]
    frames = grab(src, sorted({t for t in asked if np.isfinite(t) and t >= 0}))
    out: list[str | None] = []
    for t in asked:
        frame = frames.get(t)
        if frame is None:
            out.append(None)
            continue
        fh, fw = frame.shape[:2]
        small = cv2.resize(frame, (width, max(2, round(fh * width / max(1, fw)))), interpolation=cv2.INTER_AREA)
        ok, jpg = cv2.imencode(".jpg", small, [cv2.IMWRITE_JPEG_QUALITY, 72])
        out.append("data:image/jpeg;base64," + base64.b64encode(jpg.tobytes()).decode() if ok else None)
    return out


if __name__ == "__main__":
    # Level-1 evidence of one video as JSON on stdout, for
    # scripts/highlights-eval.ts:  python -m app.pipeline.gameplay VIDEO
    import sys

    from app.pipeline.editor import probe_media

    src = sys.argv[1]
    meta = probe_media(src)
    sys.stdout.write(json.dumps(analyze(src, meta.width, meta.height, meta.duration, lambda stage, value: None), separators=(",", ":")))
