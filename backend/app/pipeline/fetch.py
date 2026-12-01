"""Video links for the Gaming Highlights Studio: a direct link to a video
file, downloaded to this machine so it can be analyzed and edited like a
picked file.

Only plain files are fetched, the way a browser would download them from a
public link:
- https only, no credentials, cookies or sign-in of any kind sent;
- the host must resolve to public addresses only (never this machine or
  the local network: the engine itself listens on localhost) - checked
  again for every redirect, at most MAX_REDIRECTS of them;
- links to the pages of video and streaming sites are refused before
  anything is requested: those pages aren't files, and their videos are
  only theirs to hand out (the user can download their own videos with
  the site's creator tools and add the file);
- streaming playlists (HLS, DASH) and anything that isn't a video file are
  refused; nothing protected is worked around;
- at most MAX_BYTES, written to a ".part" file that only becomes the video
  once it is complete and ffmpeg reads it as a video.

Files land in WIPECLIP_DOWNLOADS_DIR (the app's data folder), named by a
random id and the link's file name; the desktop app lets the editor play
only files from there (src-tauri/src/media.rs download_open). Links and
names aren't logged.
"""

from __future__ import annotations

import ipaddress
import os
import re
import socket
import ssl
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path
from typing import Callable

from app.pipeline import speech

MAX_BYTES = 8 * 1024**3
MAX_REDIRECTS = 5
TIMEOUT = 20
CHUNK = 1024 * 1024
VIDEO_SUFFIXES = (".mp4", ".mov", ".m4v", ".webm", ".mkv", ".avi")
_BY_TYPE = {
    "video/mp4": ".mp4",
    "video/quicktime": ".mov",
    "video/x-m4v": ".m4v",
    "video/webm": ".webm",
    "video/x-matroska": ".mkv",
    "video/x-msvideo": ".avi",
    "video/avi": ".avi",
}
_PLAYLISTS = ("application/vnd.apple.mpegurl", "application/x-mpegurl", "audio/mpegurl", "application/dash+xml")

# Video and streaming sites: their pages are never fetched.
_SITES = (
    "youtube.com", "youtu.be", "youtube-nocookie.com", "twitch.tv", "tiktok.com", "instagram.com", "facebook.com", "fb.watch",
    "x.com", "twitter.com", "vimeo.com", "dailymotion.com", "kick.com", "rumble.com", "bilibili.com", "streamable.com",
    "medal.tv", "reddit.com", "v.redd.it", "snapchat.com", "threads.net",
)  # fmt: skip


class FetchError(Exception):
    """A link that can't be downloaded; `code` for the editor, the message
    for the user."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


SITE_MESSAGE = (
    "This links to a page on a video site, not to a video file. WipeClip doesn't download from video sites. "
    "If it's your own video, download it with the site's own creator tools, then add the file here."
)


def downloads_dir() -> Path:
    raw = os.environ.get("WIPECLIP_DOWNLOADS_DIR")
    return Path(raw) if raw else speech.models_dir().parent / "downloaded-videos"


def is_site(host: str) -> bool:
    host = host.lower().rstrip(".")
    return any(host == s or host.endswith("." + s) for s in _SITES)


def check_url(raw: str) -> urllib.parse.SplitResult:
    """The link, if it may be requested at all (before any network use)."""
    raw = raw.strip()
    try:
        u = urllib.parse.urlsplit(raw)
    except ValueError as exc:
        raise FetchError("invalid", "That isn't a valid link.") from exc
    if u.scheme.lower() != "https" or not u.hostname:
        raise FetchError("invalid", "Use a full https:// link to a video file.")
    if u.username or u.password:
        raise FetchError("invalid", "Links with a user name or password aren't supported.")
    if is_site(u.hostname):
        raise FetchError("video_site", SITE_MESSAGE)
    return u


def public_host(host: str, port: int) -> None:
    """Raises unless every address `host` resolves to is a public one."""
    try:
        infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except socket.gaierror as exc:
        raise FetchError("unreachable", "That site can't be found. Check the link.") from exc
    for info in infos:
        ip = ipaddress.ip_address(info[4][0].split("%")[0])
        if not ip.is_global or ip.is_multicast:
            raise FetchError("private", "Links to this computer or the local network aren't allowed.")


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):  # noqa: ANN002, ANN003 - handled by fetch()
        return None


def _open(url: str) -> object:
    opener = urllib.request.build_opener(_NoRedirect, urllib.request.HTTPSHandler(context=ssl.create_default_context()))
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (compatible; video-download)", "Accept": "video/*, */*;q=0.1"})
    return opener.open(req, timeout=TIMEOUT)


def _suffix(path: str, content_type: str) -> str | None:
    ext = Path(urllib.parse.unquote(path)).suffix.lower()
    if ext in VIDEO_SUFFIXES:
        return ext
    return _BY_TYPE.get(content_type)


def _name(path: str, suffix: str) -> str:
    stem = Path(urllib.parse.unquote(path)).stem or "video"
    stem = re.sub(r"[^\w\- ]+", "", stem).strip()[:60] or "video"
    return f"{stem}{suffix}"


def fetch(url: str, progress: Callable[[int, int | None], None], check_video: Callable[[str], bool]) -> dict:
    """Downloads the video file at `url`. `progress(done, total)` is called
    as bytes arrive (it may raise to cancel); `check_video(path)` says
    whether the finished file is a readable video. Returns its path, a
    display name and its size."""
    u = check_url(url)
    current = urllib.parse.urlunsplit(u)
    resp = None
    for _ in range(MAX_REDIRECTS + 1):
        parts = urllib.parse.urlsplit(current)
        if parts.scheme.lower() != "https" or not parts.hostname:
            raise FetchError("invalid", "The link redirects somewhere WipeClip won't download from.")
        if is_site(parts.hostname):
            raise FetchError("video_site", SITE_MESSAGE)
        public_host(parts.hostname, parts.port or 443)
        try:
            resp = _open(current)
            break
        except urllib.error.HTTPError as exc:
            if exc.code in (301, 302, 303, 307, 308) and exc.headers.get("Location"):
                current = urllib.parse.urljoin(current, exc.headers["Location"])
                continue
            if exc.code in (401, 403):
                raise FetchError("needs_access", "This video needs a sign-in or permission. WipeClip doesn't sign in to other sites: download it yourself and add the file.") from exc
            if exc.code == 404:
                raise FetchError("not_found", "Nothing was found at that link.") from exc
            raise FetchError("unreachable", f"The site answered with an error ({exc.code}).") from exc
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            raise FetchError("unreachable", "That site couldn't be reached. Check the link and your connection.") from exc
    if resp is None:
        raise FetchError("invalid", "The link redirects too many times.")
    with resp:  # type: ignore[attr-defined]
        ctype = (resp.headers.get("Content-Type") or "").split(";")[0].strip().lower()  # type: ignore[attr-defined]
        final = urllib.parse.urlsplit(resp.geturl())  # type: ignore[attr-defined]
        if ctype in _PLAYLISTS or final.path.lower().endswith((".m3u8", ".mpd")):
            raise FetchError("stream", "This is a streaming playlist, not a video file. Only links straight to a video file can be added.")
        if ctype.startswith("text/html"):
            raise FetchError("page", "This link opens a web page, not a video file. Use the link of the video file itself, or download it and add the file.")
        suffix = _suffix(final.path, ctype)
        if suffix is None or not (ctype.startswith("video/") or ctype in ("application/octet-stream", "binary/octet-stream", "")):
            raise FetchError("not_video", "That link isn't a video file WipeClip can open (MP4, MOV, M4V, WebM, MKV or AVI).")
        length = resp.headers.get("Content-Length")  # type: ignore[attr-defined]
        total = int(length) if length and length.isdigit() else None
        if total is not None and total > MAX_BYTES:
            raise FetchError("too_large", f"That video is over {MAX_BYTES // 1024**3} GB.")
        folder = downloads_dir()
        folder.mkdir(parents=True, exist_ok=True)
        name = _name(final.path, suffix)
        dest = folder / f"{uuid.uuid4().hex[:12]}-{name}"
        part = dest.with_name(dest.name + ".part")
        done = 0
        try:
            with open(part, "wb") as f:
                progress(0, total)
                while True:
                    chunk = resp.read(CHUNK)  # type: ignore[attr-defined]
                    if not chunk:
                        break
                    done += len(chunk)
                    if done > MAX_BYTES:
                        raise FetchError("too_large", f"That video is over {MAX_BYTES // 1024**3} GB.")
                    f.write(chunk)
                    progress(done, total)
            if total is not None and done < total:
                raise FetchError("incomplete", "The download stopped before the end. Try again.")
            if done == 0 or not check_video(str(part)):
                raise FetchError("not_video", "The downloaded file isn't a video WipeClip can read.")
            os.replace(part, dest)
        except BaseException:
            part.unlink(missing_ok=True)
            raise
    return {"path": str(dest), "name": name, "size": done}
