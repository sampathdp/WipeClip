"""Preview proxies (desktop engine): a small, quick-to-seek copy of a big
video that the editor plays while editing - 720p (never upscaled), a
keyframe every half second, AAC sound - so 4K or long camera files scrub
smoothly. The export always reads the original. Proxies live in the matte
cache folder (named "proxy-...", the editor may already play files there)
and share its size limit: an evicted proxy is simply made again."""

from __future__ import annotations

import asyncio
import hashlib
import os
import subprocess
import threading
from pathlib import Path
from typing import TYPE_CHECKING, Callable, Optional

from app.pipeline import encoders, matte
from app.pipeline.video import _run_ffmpeg, get_ffmpeg_path

if TYPE_CHECKING:
    from app.pipeline.editor import MediaInfo

PROXY_VERSION = 2  # 2: HDR tone mapped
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


def proxy_args(src: str, out: str, fps: float, info: "Optional[MediaInfo]" = None) -> list[str]:
    gop = max(1, round(min(fps if fps > 0 else 30, 60) / 2))
    # Scaled down first, so an HDR video's tone mapping runs on fewer pixels.
    vf = ",".join([f"scale=-2:'min({PROXY_HEIGHT},ih)':flags=bicubic", *(sdr_filters(info) if info else []), "format=yuv420p"])
    return [
        "-y", "-hide_banner", "-i", src,
        "-map", "0:v:0", "-map", "0:a:0?",
        "-vf", vf,
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "25", "-g", str(gop), "-keyint_min", str(gop), "-sc_threshold", "0",
        "-c:a", "aac", "-b:a", "128k",
        "-movflags", "+faststart", "-f", "mp4",
        out,
    ]  # fmt: skip


async def make_proxy(
    src: str, fps: float, progress: Optional[Callable[[float], None]] = None, cancel: Optional[threading.Event] = None, info: "Optional[MediaInfo]" = None
) -> Path:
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
        await _run_ffmpeg(proxy_args(src, str(part), fps, info), progress=progress, cancel=cancel)
        os.replace(part, out)
    finally:
        part.unlink(missing_ok=True)
    matte._evict(out)
    return out


# --- Playable copies ------------------------------------------------------
# A video the editor's WebView can't decode - on Windows, HEVC without
# Microsoft's extension, and 10-bit HDR HEVC (many phones' default) - is
# converted once to a full-size H.264 copy, which the editor then plays.
# HDR is tone mapped to SDR on the way, which the export also does for an
# HDR source (it reads this same copy, see sdr_source), so what plays is
# what exports. Kept in the matte cache like proxies: an evicted copy is
# simply made again.

PLAYABLE_VERSION = 1
# High quality: the export reads it too for an HDR source.
PLAYABLE_CRF = 17

_ZSCALE: Optional[bool] = None


def has_zscale() -> bool:
    """Whether the bundled ffmpeg has zscale (zimg), which tone mapping needs."""
    global _ZSCALE
    if _ZSCALE is None:
        try:
            out = subprocess.run([get_ffmpeg_path(), "-hide_banner", "-filters"], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=30).stdout
            _ZSCALE = " zscale " in out and " tonemap " in out
        except (OSError, subprocess.SubprocessError):
            _ZSCALE = False
    return _ZSCALE


def sdr_filters(info: "MediaInfo") -> list[str]:
    """Filters turning an HDR video's frames into SDR BT.709 (none for an
    SDR one, or an ffmpeg without zscale). Mobius keeps faces and mid tones
    close to how the phone shows them in SDR; hable came out darker and a
    straight conversion blew out the highlights (measured on a phone's HLG video).
    tonemap's default desaturation, as desat=0 left purple specks in
    bright areas."""
    if not info.hdr or not has_zscale():
        return []
    primaries = info.primaries if info.primaries and info.primaries != "unknown" else "bt2020"
    matrix = info.matrix if info.matrix and info.matrix != "unknown" else "bt2020nc"
    return [
        f"zscale=tin={info.transfer}:min={matrix}:pin={primaries}:rin=tv:t=linear:npl=100",
        "format=gbrpf32le",
        "zscale=p=bt709",
        "tonemap=tonemap=mobius",
        "zscale=t=bt709:m=bt709:r=tv",
    ]


def playable_path(src: str) -> Path:
    """Where `src`'s playable copy goes, named like a proxy (nothing about
    the video in the name)."""
    st = os.stat(src)
    key = f"playable{PLAYABLE_VERSION}|{os.path.abspath(src)}|{st.st_size}|{st.st_mtime_ns}"
    return matte.cache_dir() / f"playable-{hashlib.sha256(key.encode()).hexdigest()[:32]}.mp4"


def playable_args(src: str, out: str, info: "MediaInfo", encoder: str = encoders.SOFTWARE) -> list[str]:
    fps = info.fps if info.fps > 0 else 30
    gop = max(1, round(min(fps, 60)))  # a keyframe a second, for seeking
    vf = ",".join([*sdr_filters(info), "format=yuv420p"])
    return [
        "-y", "-hide_banner", "-i", src,
        "-map", "0:v:0", "-map", "0:a:0?",
        "-vf", vf,
        *encoders.encoder_args(encoder, PLAYABLE_CRF), "-g", str(gop),
        "-c:a", "aac", "-b:a", "192k",
        "-movflags", "+faststart", "-f", "mp4",
        out,
    ]  # fmt: skip


async def make_playable(src: str, info: "MediaInfo", progress: Optional[Callable[[float], None]] = None, cancel: Optional[threading.Event] = None) -> Path:
    """The playable copy of `src`, made first if it isn't cached. `progress`
    gets seconds encoded."""
    out = playable_path(src)
    if out.is_file():
        os.utime(out)  # recently used: evicted last
        return out
    out.parent.mkdir(parents=True, exist_ok=True)
    part = out.with_name(out.name + ".part")
    # The export's encoder (NVENC when it works); libx264 if that fails.
    encoder = await asyncio.to_thread(encoders.pick_encoder)
    try:
        try:
            await _run_ffmpeg(playable_args(src, str(part), info, encoder), progress=progress, cancel=cancel)
        except RuntimeError:
            if encoder == encoders.SOFTWARE:
                raise
            encoders.give_up_hardware()
            await _run_ffmpeg(playable_args(src, str(part), info), progress=progress, cancel=cancel)
        os.replace(part, out)
    finally:
        part.unlink(missing_ok=True)
    matte._evict(out)
    return out


async def sdr_source(src: str, info: "MediaInfo", progress: Optional[Callable[[float], None]] = None, cancel: Optional[threading.Event] = None) -> str:
    """What the export reads for `src`: the video itself, or for an HDR one
    its tone mapped playable copy (made now if needed), so the export's
    colors match the preview instead of coming out grey and flat."""
    if not sdr_filters(info):
        return src
    return str(await make_playable(src, info, progress, cancel))


__all__ = ["make_proxy", "needs_proxy", "proxy_path", "get_ffmpeg_path", "make_playable", "playable_path", "sdr_source", "sdr_filters"]
