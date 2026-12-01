"""Image recognition for the Gaming Highlights Studio (level 2): what a few
chosen frames look like, as image embeddings the editor compares with the
game profile's prompts (src/lib/editor/recognition.ts).

Model: SigLIP base, patch 16, 224 px (google/siglip-base-patch16-224,
Apache-2.0), the 8-bit ONNX export published at
Xenova/siglip-base-patch16-224 (pinned revision, SHA-256 checked), run by
onnxruntime on the CPU, which the engine already ships. Downloaded on first
use into the app's models folder - never bundled.

- The vision encoder (about 100 MB) embeds frames. The game profiles'
  prompts are embedded once at build time (scripts/build-prompt-
  embeddings.ts), so the Studio needs nothing else.
- The text encoder (about 111 MB) and its tokenizer are fetched only for
  the editor's visual search (src/lib/editor/visualSearch.ts): what the
  user types ("a dog on a beach") is embedded here and compared with the
  frames' embeddings.

Only the frames the editor asks for are read: a few per promising moment,
never every frame. Embeddings are cached per file, size, date and time.
Nothing leaves the machine; frames and results aren't logged.
"""

from __future__ import annotations

import base64
import hashlib
import json
import os
import tempfile
import threading
import urllib.request
from pathlib import Path
from typing import Callable

import cv2
import numpy as np

from app.pipeline import speech

REVISION = "4649052661e53c7000355844105f8a1792088239"
URL = f"https://huggingface.co/Xenova/siglip-base-patch16-224/resolve/{REVISION}/onnx/vision_model_quantized.onnx"
SHA256 = "ef14a954f3d57e1806666432bd9785004c1dc27100aa260eee0cb0f10a5de058"
SIZE = 99_499_129
FILE = "siglip-base-patch16-224-vision-q8.onnx"
MODEL_ID = "siglip-base-patch16-224-q8"
INPUT = 224
DIM = 768
MAX_TIMES = 300
# Few threads: recognition runs while the user keeps working.
THREADS = max(1, min(4, (os.cpu_count() or 2) // 2))

# The text side, for visual search.
TEXT_URL = f"https://huggingface.co/Xenova/siglip-base-patch16-224/resolve/{REVISION}/onnx/text_model_quantized.onnx"
TEXT_SHA256 = "ad0329b1f35acc66d8953ff2559ce358da8eb0a7011794cf951523d63a4dbce2"
TEXT_SIZE = 111_475_220
TEXT_FILE = "siglip-base-patch16-224-text-q8.onnx"
TOKENIZER_URL = f"https://huggingface.co/Xenova/siglip-base-patch16-224/resolve/{REVISION}/tokenizer.json"
TOKENIZER_SHA256 = "4a17c975210be5ab4c36b47d8dae4eefb866dbfb1e676e394aad85dc30a3ae08"
TOKENIZER_SIZE = 2_398_744
TOKENIZER_FILE = "siglip-base-patch16-224-tokenizer.json"
# SigLIP was trained on lower-cased text padded to 64 tokens with </s> (id 1).
TEXT_LEN = 64
PAD_ID = 1
MAX_QUERIES = 8
MAX_QUERY_CHARS = 200

Progress = Callable[[str, float], None]  # (stage, 0..1); raises to cancel

_verified: Path | None = None
_lock = threading.Lock()
_session = None
_text_session = None
_tokenizer = None
_verified_files: dict[str, Path] = {}


def model_dir() -> Path:
    return speech.models_dir() / "recognition"


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def ready() -> bool:
    """Whether the model is downloaded (size check only; verified on use)."""
    p = model_dir() / FILE
    return p.is_file() and p.stat().st_size == SIZE


def model_path(progress: Progress, fetch: bool = True) -> Path:
    """The verified model file, downloaded first when missing."""
    global _verified
    with _lock:
        if _verified is not None and _verified.is_file():
            return _verified
        dest = model_dir() / FILE
        if dest.is_file() and dest.stat().st_size == SIZE and _sha256(dest) == SHA256:
            _verified = dest
            return dest
        if not fetch:
            raise FileNotFoundError(FILE)
        dest.parent.mkdir(parents=True, exist_ok=True)
        fd, tmp = tempfile.mkstemp(dir=dest.parent, suffix=".part")
        try:
            req = urllib.request.Request(URL, headers={"User-Agent": "WipeClip-desktop"})
            done = 0
            with os.fdopen(fd, "wb") as out, urllib.request.urlopen(req, timeout=60) as res:  # noqa: S310 - fixed https URL
                while chunk := res.read(1 << 20):
                    out.write(chunk)
                    done += len(chunk)
                    progress("download", min(1.0, done / SIZE))
            if _sha256(Path(tmp)) != SHA256:
                raise OSError("The image recognition model didn't match its pinned checksum")
            os.replace(tmp, dest)
        finally:
            if os.path.exists(tmp):
                os.unlink(tmp)
        _verified = dest
        return dest


def _fetch(url: str, sha: str, size: int, name: str, progress: Progress, start: float = 0.0, share: float = 1.0) -> Path:
    """A verified file of the models folder, downloaded first when missing;
    download progress reported as start..start+share of stage "download"."""
    with _lock:
        known = _verified_files.get(name)
        if known is not None and known.is_file():
            return known
        dest = model_dir() / name
        if not (dest.is_file() and dest.stat().st_size == size and _sha256(dest) == sha):
            dest.parent.mkdir(parents=True, exist_ok=True)
            fd, tmp = tempfile.mkstemp(dir=dest.parent, suffix=".part")
            try:
                req = urllib.request.Request(url, headers={"User-Agent": "WipeClip-desktop"})
                done = 0
                with os.fdopen(fd, "wb") as out, urllib.request.urlopen(req, timeout=60) as res:  # noqa: S310 - fixed https URL
                    while chunk := res.read(1 << 20):
                        out.write(chunk)
                        done += len(chunk)
                        progress("download", min(1.0, start + share * done / size))
                if _sha256(Path(tmp)) != sha:
                    raise OSError(f"{name} didn't match its pinned checksum")
                os.replace(tmp, dest)
            finally:
                if os.path.exists(tmp):
                    os.unlink(tmp)
        _verified_files[name] = dest
        return dest


def text_ready() -> bool:
    """Whether visual search's text model and tokenizer are downloaded."""
    return all((model_dir() / f).is_file() and (model_dir() / f).stat().st_size == n for f, n in ((TEXT_FILE, TEXT_SIZE), (TOKENIZER_FILE, TOKENIZER_SIZE)))


def search_missing_bytes() -> int:
    """What visual search still has to download (both encoders)."""
    missing = 0 if ready() else SIZE
    for f, n in ((TEXT_FILE, TEXT_SIZE), (TOKENIZER_FILE, TOKENIZER_SIZE)):
        p = model_dir() / f
        if not (p.is_file() and p.stat().st_size == n):
            missing += n
    return missing


def _get_text(progress: Progress):
    """The text encoder and tokenizer, downloaded first when missing."""
    global _text_session, _tokenizer
    total = TEXT_SIZE + TOKENIZER_SIZE
    tok_path = _fetch(TOKENIZER_URL, TOKENIZER_SHA256, TOKENIZER_SIZE, TOKENIZER_FILE, progress, 0.0, TOKENIZER_SIZE / total)
    model = _fetch(TEXT_URL, TEXT_SHA256, TEXT_SIZE, TEXT_FILE, progress, TOKENIZER_SIZE / total, TEXT_SIZE / total)
    with _lock:
        if _text_session is None:
            import onnxruntime as ort
            from tokenizers import Tokenizer

            opts = ort.SessionOptions()
            opts.intra_op_num_threads = THREADS
            opts.inter_op_num_threads = 1
            _text_session = ort.InferenceSession(str(model), opts, providers=["CPUExecutionProvider"])
            _tokenizer = Tokenizer.from_file(str(tok_path))
        return _text_session, _tokenizer


def text_ids(tokenizer, text: str) -> list[int]:
    """SigLIP's text input: lower-cased, at most TEXT_LEN tokens, padded."""
    ids = tokenizer.encode(" ".join(text.lower().split())).ids[:TEXT_LEN]
    return ids + [PAD_ID] * (TEXT_LEN - len(ids))


def embed_text(texts: list[str], progress: Progress = lambda s, v: None) -> list[str]:
    """Packed, normalized text embeddings, in order - comparable with the
    frames' (embed_times) by their dot product."""
    session, tokenizer = _get_text(progress)
    ids = np.array([text_ids(tokenizer, t) for t in texts], dtype=np.int64)
    (pooled,) = session.run(["pooler_output"], {"input_ids": ids})
    pooled = pooled / np.maximum(1e-9, np.linalg.norm(pooled, axis=1, keepdims=True))
    return [pack(v) for v in pooled]


def _get_session(progress: Progress):
    global _session
    path = model_path(progress)
    with _lock:
        if _session is None:
            import onnxruntime as ort

            opts = ort.SessionOptions()
            opts.intra_op_num_threads = THREADS
            opts.inter_op_num_threads = 1
            _session = ort.InferenceSession(str(path), opts, providers=["CPUExecutionProvider"])
        return _session


def preprocess(bgr: np.ndarray) -> np.ndarray:
    """SigLIP's image processor: RGB, 224 x 224 (bicubic, no crop), scaled
    to -1..1, channels first."""
    rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
    small = cv2.resize(rgb, (INPUT, INPUT), interpolation=cv2.INTER_CUBIC).astype(np.float32)
    return ((small / 255.0 - 0.5) / 0.5).transpose(2, 0, 1)


def embed(frames: list[np.ndarray], progress: Progress = lambda s, v: None) -> np.ndarray:
    """Normalized image embeddings (n x DIM) of BGR frames."""
    session = _get_session(progress)
    out = np.zeros((len(frames), DIM), np.float32)
    for i in range(0, len(frames), 4):
        batch = np.stack([preprocess(f) for f in frames[i : i + 4]])
        (pooled,) = session.run(["pooler_output"], {"pixel_values": batch})
        out[i : i + len(batch)] = pooled
        progress("recognize", min(1.0, (i + len(batch)) / max(1, len(frames))))
    out /= np.maximum(1e-9, np.linalg.norm(out, axis=1, keepdims=True))
    return out


def pack(v: np.ndarray) -> str:
    """A normalized vector as int8 (x127), base64 - as the prompt table."""
    return base64.b64encode(np.clip(np.round(v * 127), -127, 127).astype(np.int8).tobytes()).decode()


def _cache_file(src: str) -> Path:
    st = os.stat(src)
    key = json.dumps([MODEL_ID, os.path.abspath(src), st.st_size, st.st_mtime_ns])
    from app.pipeline.gameplay import cache_dir

    return cache_dir() / f"rec-{hashlib.sha256(key.encode()).hexdigest()[:32]}.json"


def embed_times(src: str, times: list[float], progress: Progress) -> list[str | None]:
    """Packed embeddings of the frames of `src` at `times`, in order; None
    where no frame could be read. Cached."""
    from app.pipeline.scenes import grab

    asked = [round(float(t), 2) for t in times[:MAX_TIMES]]
    cache_path = _cache_file(src)
    try:
        cache: dict[str, str] = json.loads(cache_path.read_text("utf-8"))
    except (OSError, ValueError):
        cache = {}
    todo = sorted({t for t in asked if f"{t:.2f}" not in cache and np.isfinite(t) and t >= 0})
    if todo:
        _get_session(progress)  # the download first, with its own progress
        progress("recognize", 0.0)
        frames = grab(src, todo)
        have = [t for t in todo if t in frames]
        if have:
            vecs = embed([frames[t] for t in have], progress)
            for t, v in zip(have, vecs):
                cache[f"{t:.2f}"] = pack(v)
        for t in todo:
            cache.setdefault(f"{t:.2f}", "")
        try:
            cache_path.parent.mkdir(parents=True, exist_ok=True)
            tmp = cache_path.with_suffix(".tmp")
            tmp.write_text(json.dumps(cache, separators=(",", ":")), "utf-8")
            os.replace(tmp, cache_path)
        except OSError:
            pass
    return [cache.get(f"{t:.2f}") or None for t in asked]
