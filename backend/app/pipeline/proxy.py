"""Preview proxies (desktop engine): a small, quick-to-seek copy of a big
video that the editor plays while editing - 720p (never upscaled), a
keyframe every half second, AAC sound - so 4K or long camera files scrub
smoothly. The export always reads the original. Proxies live in the matte
cache folder (named "proxy-...", the editor may already play files there)
and share its size limit: an evicted proxy is simply made again."""

from __future__ import annotations

import hashlib
import os
import threading
from pathlib import Path
from typing import Callable, Optional

from app.pipeline import matte
from app.pipeline.video import _run_ffmpeg, get_ffmpeg_path

PROXY_VERSION = 1
PROXY_HEIGHT = 720
# Below this many pixels (about 1440p) the original plays well enough.
MIN_PIXELS = 2560 * 1440 * 0.9

def needs_proxy(width: int, height: int) -> bool:
    return width * height >= MIN_PIXELS


def proxy_path(src: str) -> Path:
    """Where `src`'s proxy goes: named by the file, its size and modified
    time (nothing about the video in the name)."""
    st = os.stat(src)
    key = f"proxy{PROXY_VERSION}|{os.path.abspath(src)}|{st.st_size}|{st.st_mtime_ns}"
    return matte.cache_dir() / f"proxy-{hashlib.sha256(key.encode()).hexdigest()[:32]}.mp4"


def proxy_args(src: str, out: str, fps: float) -> list[str]:
    gop = max(1, round(min(fps if fps > 0 else 30, 60) / 2))
    return [
        "-y", "-hide_banner", "-i", src,
        "-map", "0:v:0", "-map", "0:a:0?",
        "-vf", f"scale=-2:'min({PROXY_HEIGHT},ih)':flags=bicubic,format=yuv420p",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "25", "-g", str(gop), "-keyint_min", str(gop), "-sc_threshold", "0",
        "-c:a", "aac", "-b:a", "128k",
        "-movflags", "+faststart", "-f", "mp4",
        out,
    ]  # fmt: skip


async def make_proxy(src: str, fps: float, progress: Optional[Callable[[float], None]] = None, cancel: Optional[threading.Event] = None) -> Path:
    """The proxy of `src`, made first if it isn't cached. `progress` gets
    seconds encoded."""
    out = proxy_path(src)
    if out.is_file():
        os.utime(out)  # recently used: evicted last
        return out
    out.parent.mkdir(parents=True, exist_ok=True)
    # ".part" (not .mp4) so the cache never counts or evicts a half-made file.
    part = out.with_name(out.name + ".part")
    try:
        await _run_ffmpeg(proxy_args(src, str(part), fps), progress=progress, cancel=cancel)
        os.replace(part, out)
    finally:
        part.unlink(missing_ok=True)
    matte._evict(out)
    return out


__all__ = ["make_proxy", "needs_proxy", "proxy_path", "get_ffmpeg_path"]
