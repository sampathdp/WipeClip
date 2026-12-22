"""GPU and hardware benchmark for the desktop engine: repeatable, and it only
ever reports what it measured.

Each suite runs the engine's own code (not a copy of it) and records numbers
with the hardware, drivers and model versions they were taken on, as JSON
(and a Markdown summary) in OUT_DIR. A suite whose prerequisite is missing
(no NVIDIA card, a model not downloaded, no speech file) is recorded as
"skipped" with the reason: there is no placeholder, estimate or default
value anywhere in the output. Run it on each machine you want numbers for
and commit the file it writes; the first thing in it says what the machine
was.

  detect        the GPU(s), driver, compute capability, CUDA devices
                CTranslate2 sees, and whether this is the target card
                (an RTX 2060 with 8 GB)
  whisper       speech recognition on the GPU and on the CPU: model load
                time, first and warm transcription time, real-time factor,
                VRAM
  ai-audio      the neural noise remover (MossFormer2, ONNX): time, real-time
                factor, and which ONNX Runtime provider actually ran it
  vram          how much graphics memory can be allocated (CTranslate2
                buffers) before the safety cap, and what is released
  model-cycle   load and unload the Whisper model repeatedly: load times and
                VRAM after each unload (a leak shows as growth)
  nvenc         H.264/HEVC hardware encoding against libx264 on synthetic
                1080p30 and 1440p60 video: wall time, frames per second,
                encoder engine use, size
  cpu-fallback  the engine's own fallbacks: a GPU speech failure falling back
                to the CPU, and a failed hardware export falling back to
                libx264
  long-video    a long export through the real /api/video/export endpoint,
                hardware and software encoder, with VRAM

Each suite runs in a process of its own (--in-process turns that off): the
graphics memory CTranslate2 allocates stays with its process until it exits,
so suites run together would start from each other's leftovers. The report
also records the card's memory before each suite and after its process ended.

Run from the backend folder:

    python bench/gpu_bench.py OUT_DIR [--speech FILE] [--suites a,b,...]
        [--language en] [--speech-seconds 60] [--long-minutes 10]
        [--cycles 5] [--encode-seconds 20] [--download]

--speech is a recording of real speech (a synthetic signal says nothing about
a speech model). --download lets whisper/ai-audio fetch a missing model;
without it a missing model skips the suite. Everything else is generated.
Windows with an NVIDIA card is the target; other machines just skip suites.
"""

from __future__ import annotations

import argparse
import datetime
import gc
import hashlib
import json
import os
import platform
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import traceback
from pathlib import Path
from typing import Any, Callable

# The engine's own configuration, as the desktop app starts it: hardware
# encoding and the per-job paths only exist in local mode.
os.environ.setdefault("WIPECLIP_LOCAL", "1")
os.environ.setdefault("WIPECLIP_LOCAL_TOKEN", "b" * 40)
BACKEND = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND))
sys.path.insert(0, str(BACKEND / "bench"))

import numpy as np  # noqa: E402

from app.pipeline import encoders, speech  # noqa: E402
from app.pipeline.video import get_ffmpeg_path  # noqa: E402

FF = get_ffmpeg_path()
TARGET = {"name_contains": "2060", "min_memory_mb": 7900, "label": "NVIDIA GeForce RTX 2060, 8 GB"}


# --- measuring ---------------------------------------------------------------------


def smi(fields: str) -> list[list[str]]:
    """nvidia-smi --query-gpu rows, [] when there is no NVIDIA driver."""
    try:
        out = subprocess.run(
            ["nvidia-smi", f"--query-gpu={fields}", "--format=csv,noheader,nounits"], capture_output=True, text=True, timeout=15
        ).stdout
    except (OSError, subprocess.SubprocessError):
        return []
    return [[c.strip() for c in line.split(",")] for line in out.splitlines() if line.strip()]


def vram_used_mb() -> int | None:
    rows = smi("memory.used")
    try:
        return int(float(rows[0][0])) if rows else None
    except ValueError:
        return None


class Vram:
    """Samples the card's used graphics memory while a block runs. It is the
    whole card's figure (Windows' display driver does not report per-process
    memory), so `baseline_mb` is taken first and `peak_over_baseline_mb` is
    what the block added, other programs permitting."""

    def __init__(self, every: float = 0.2) -> None:
        self.every = every
        self.samples: list[int] = []
        self._stop = threading.Event()
        self.baseline_mb = vram_used_mb()

    def __enter__(self) -> "Vram":
        self._t = threading.Thread(target=self._run, daemon=True)
        self._t.start()
        return self

    def _run(self) -> None:
        while not self._stop.is_set():
            v = vram_used_mb()
            if v is not None:
                self.samples.append(v)
            self._stop.wait(self.every)

    def __exit__(self, *a: object) -> None:
        self._stop.set()
        self._t.join(5)

    def result(self) -> dict:
        if self.baseline_mb is None or not self.samples:
            return {"vram_available": False}
        peak = max(self.samples)
        return {"vram_baseline_mb": self.baseline_mb, "vram_peak_mb": peak, "vram_peak_over_baseline_mb": peak - self.baseline_mb}


def timed(fn: Callable[[], Any]) -> tuple[Any, float]:
    t0 = time.perf_counter()
    out = fn()
    return out, round(time.perf_counter() - t0, 3)


def version(pkg: str) -> str | None:
    try:
        from importlib.metadata import version as v

        return v(pkg)
    except Exception:  # noqa: BLE001
        return None


def ffmpeg_info() -> dict:
    out = subprocess.run([FF, "-hide_banner", "-version"], capture_output=True, text=True).stdout.splitlines()
    enc = subprocess.run([FF, "-hide_banner", "-encoders"], capture_output=True, text=True).stdout
    return {
        "version": out[0] if out else None,
        "path": FF,
        "encoders": [e for e in ("libx264", "h264_nvenc", "hevc_nvenc", "h264_qsv", "h264_amf") if f" {e} " in enc],
    }


def total_ram_mb() -> int | None:
    if sys.platform != "win32":
        return None
    import ctypes

    class MS(ctypes.Structure):
        _fields_ = [("l", ctypes.c_ulong), ("load", ctypes.c_ulong), ("tp", ctypes.c_ulonglong), ("ap", ctypes.c_ulonglong),
                    ("tpf", ctypes.c_ulonglong), ("apf", ctypes.c_ulonglong), ("tv", ctypes.c_ulonglong), ("av", ctypes.c_ulonglong),
                    ("ae", ctypes.c_ulonglong)]  # fmt: skip

    m = MS()
    m.l = ctypes.sizeof(MS)
    ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(m))  # type: ignore[attr-defined]
    return int(m.tp / 2**20)


def cpu_name() -> str:
    if sys.platform == "win32":
        try:
            out = subprocess.run(
                ["powershell", "-NoProfile", "-Command", "(Get-CimInstance Win32_Processor | Select-Object -First 1 -ExpandProperty Name)"],
                capture_output=True, text=True, timeout=30,
            ).stdout.strip()  # fmt: skip
            if out:
                return out
        except (OSError, subprocess.SubprocessError):
            pass
    return platform.processor() or "unknown"


def environment() -> dict:
    gpus = []
    for r in smi("name,memory.total,driver_version,compute_cap,pci.bus_id,pcie.link.gen.max,pcie.link.width.max"):
        if len(r) >= 7:
            gpus.append(dict(zip(("name", "memory_total_mb", "driver", "compute_capability", "pci_bus", "pcie_gen_max", "pcie_width_max"), r)))
    ct: dict = {"version": version("ctranslate2")}
    ort: dict = {"version": version("onnxruntime")}
    try:
        import ctranslate2

        ct["cuda_devices"] = ctranslate2.get_cuda_device_count()
        ct["cuda_compute_types"] = sorted(ctranslate2.get_supported_compute_types("cuda")) if ct["cuda_devices"] else []
    except Exception as exc:  # noqa: BLE001
        ct["error"] = str(exc)
    try:
        import onnxruntime

        ort["providers"] = onnxruntime.get_available_providers()
    except Exception as exc:  # noqa: BLE001
        ort["error"] = str(exc)
    return {
        "host": socket.gethostname(),
        "os": platform.platform(),
        "cpu": cpu_name(),
        "logical_cores": os.cpu_count(),
        "ram_mb": total_ram_mb(),
        "gpus": gpus,
        "python": sys.version.split()[0],
        "packages": {"faster-whisper": version("faster-whisper"), "numpy": version("numpy"), "opencv": version("opencv-contrib-python-headless"), "imageio-ffmpeg": version("imageio-ffmpeg")},
        "ctranslate2": ct,
        "onnxruntime": ort,
        "ffmpeg": ffmpeg_info(),
    }


def is_target(env: dict) -> dict:
    hit = [
        g for g in env["gpus"]
        if TARGET["name_contains"] in g["name"] and float(g["memory_total_mb"] or 0) >= TARGET["min_memory_mb"]
    ]  # fmt: skip
    return {"target": TARGET["label"], "matched": bool(hit), "found": [f'{g["name"]} ({g["memory_total_mb"]} MiB)' for g in env["gpus"]]}


# --- inputs ---------------------------------------------------------------------------


def decode(path: str, rate: int, seconds: float, channels: int = 1) -> np.ndarray:
    """First `seconds` of the file's audio as float32 (n, channels) at `rate`."""
    raw = subprocess.run(
        [FF, "-v", "error", "-i", path, "-t", str(seconds), "-vn", "-ac", str(channels), "-ar", str(rate), "-f", "f32le", "-"],
        capture_output=True, check=True,
    ).stdout  # fmt: skip
    return np.frombuffer(raw, np.float32).reshape(-1, channels).copy()


def file_facts(path: str) -> dict:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return {"name": os.path.basename(path), "bytes": os.path.getsize(path), "sha256": h.hexdigest()}


def model_facts(spec: speech.SpeechModel) -> dict:
    return {
        "key": spec.key,
        "files": [{"repo": d.repo, "revision": d.revision, "name": d.name, "bytes": d.size} for d in spec.files],
        "ready": speech.is_ready(spec),
    }


class Skip(Exception):
    """A suite that cannot run here, and why. Reported as skipped."""


def need_gpu(ctx: dict) -> None:
    if not ctx["env"]["gpus"]:
        raise Skip("No NVIDIA GPU (nvidia-smi found none).")
    if not ctx["env"]["ctranslate2"].get("cuda_devices"):
        raise Skip("CTranslate2 sees no CUDA device.")


def noop(*_a: object) -> None:
    return None


# --- suites ---------------------------------------------------------------------------


def suite_detect(ctx: dict) -> dict:
    env = ctx["env"]
    return {"hardware_target": is_target(env), "cuda_status_from_engine": speech.gpu_status(), "gpus": env["gpus"]}


def _speech_audio(ctx: dict) -> np.ndarray:
    if not ctx["speech"]:
        raise Skip("No --speech file given (a recording of real speech is needed).")
    return decode(ctx["speech"], speech.RATE, ctx["speech_seconds"])[:, 0]


def suite_whisper(ctx: dict) -> dict:
    audio = _speech_audio(ctx)
    spec = speech.model_for(ctx["language"])
    if spec.key == "europe":
        raise Skip(f"{ctx['language']} uses the Parakeet model, which runs on the CPU (not Whisper); pick another --language.")
    if not speech.is_ready(spec) and not ctx["download"]:
        raise Skip(f"Model '{spec.key}' is not downloaded (use --download).")
    seconds = round(len(audio) / speech.RATE, 2)
    devices = [True] if ctx["env"]["ctranslate2"].get("cuda_devices") and speech.gpu_status()["ready"] else []
    gpu_note = None if devices else "GPU run skipped: no CUDA device, or its libraries are not downloaded (speech.gpu_status)."
    runs = []
    for gpu in [*devices, False]:
        if gpu:
            speech.ensure_gpu(noop)  # puts the cuBLAS folder on PATH, as transcribe() does
        with speech._load_lock:
            speech._loaded.clear()
        gc.collect()
        with Vram() as v:
            _, load_s = timed(lambda: speech._whisper(spec, noop, gpu))
            first, first_s = timed(lambda: speech._transcribe(audio, ctx["language"], noop, gpu))
            second, second_s = timed(lambda: speech._transcribe(audio, ctx["language"], noop, gpu))
        runs.append({
            "device": "cuda" if gpu else "cpu",
            "compute_type": "int8_float16" if gpu else "int8",
            "cpu_threads": None if gpu else speech._cpu_threads(),
            "model_load_seconds": load_s,
            "first_transcribe_seconds": first_s,
            "warm_transcribe_seconds": second_s,
            "real_time_factor_warm": round(second_s / seconds, 3),
            "words": len(second["words"]),
            "same_words_on_both_runs": [w["text"] for w in first["words"]] == [w["text"] for w in second["words"]],
            **v.result(),
        })  # fmt: skip
    with speech._load_lock:
        speech._loaded.clear()
    return {"model": model_facts(spec), "language": ctx["language"], "audio_seconds": seconds, "audio": file_facts(ctx["speech"]), "runs": runs, **({"note": gpu_note} if gpu_note else {})}


def suite_ai_audio(ctx: dict) -> dict:
    from app.pipeline import dub, voice_enhance

    if not ctx["speech"]:
        raise Skip("No --speech file given.")
    spec = voice_enhance.DENOISER
    if not speech.is_ready(spec) and not ctx["download"]:
        raise Skip("The noise-removal model is not downloaded (use --download).")
    if not speech.is_ready(spec):
        speech.ensure_model(spec, noop)
    x = decode(ctx["speech"], voice_enhance.RATE, ctx["speech_seconds"], channels=1)
    seconds = round(len(x) / voice_enhance.RATE, 2)
    dub.release_sessions()
    with Vram() as v:
        session, load_s = timed(voice_enhance._session)
        providers = session.get_providers()
        first, first_s = timed(lambda: voice_enhance.denoise(x, 0.7))
        _, warm_s = timed(lambda: voice_enhance.denoise(x, 0.7))
    dub.release_sessions()
    return {
        "model": model_facts(spec),
        "audio_seconds": seconds,
        "onnx_providers_used": providers,
        "ran_on": "cuda" if "CUDAExecutionProvider" in providers else "cpu",
        "model_load_seconds": load_s,
        "first_run_seconds": first_s,
        "warm_run_seconds": warm_s,
        "real_time_factor_warm": round(warm_s / seconds, 3),
        "output_finite": bool(np.isfinite(first).all()),
        **v.result(),
    }  # fmt: skip


def suite_vram(ctx: dict) -> dict:
    need_gpu(ctx)
    import ctranslate2 as ct

    gpu = ctx["env"]["gpus"][0]
    total, used = int(float(gpu["memory_total_mb"])), vram_used_mb() or 0
    # Never past 85% of the card or the last 256 MB free: the display shares it.
    cap = max(0, min(int(total * 0.85) - used, total - used - 256))
    step = 128
    held: list = []
    err = None
    with Vram() as v:
        try:
            while (len(held) + 1) * step <= cap:
                buf = np.zeros(step * 2**20 // 4, np.float32)
                held.append(ct.StorageView.from_array(buf).to_device(ct.Device.cuda))
        except Exception as exc:  # noqa: BLE001
            err = f"{type(exc).__name__}: {exc}"
        time.sleep(0.5)
        at_peak = vram_used_mb()
    allocated = len(held) * step
    held.clear()
    gc.collect()
    time.sleep(1.0)
    after = vram_used_mb()
    return {
        "card_total_mb": total,
        "used_before_mb": used,
        "safety_cap_mb": cap,
        "allocated_mb": allocated,
        "used_at_peak_mb": at_peak,
        "used_after_release_mb": after,
        "released_mb": None if at_peak is None or after is None else at_peak - after,
        "stopped_by": "allocation error" if err else "safety cap",
        **({"error": err} if err else {}),
        **v.result(),
    }  # fmt: skip


def suite_model_cycle(ctx: dict) -> dict:
    need_gpu(ctx)
    spec = speech.model_for(ctx["language"])
    if spec.key == "europe" or not speech.is_ready(spec):
        raise Skip("The Whisper model for --language is not available here (not downloaded, or not a Whisper language).")
    if not speech.gpu_status()["ready"]:
        raise Skip("The CUDA libraries are not downloaded (speech.gpu_status).")
    with speech._load_lock:
        speech._loaded.clear()
    gc.collect()
    time.sleep(1)
    speech.ensure_gpu(noop)
    baseline = vram_used_mb()
    cycles = []
    for i in range(ctx["cycles"]):
        _, load_s = timed(lambda: speech._whisper(spec, noop, True))
        time.sleep(0.5)
        loaded = vram_used_mb()
        with speech._load_lock:
            speech._loaded.clear()
        gc.collect()
        time.sleep(1.0)
        after = vram_used_mb()
        cycles.append({"cycle": i + 1, "load_seconds": load_s, "vram_loaded_mb": loaded, "vram_after_unload_mb": after})
    leak = None if baseline is None or cycles[-1]["vram_after_unload_mb"] is None else cycles[-1]["vram_after_unload_mb"] - baseline
    return {
        "model": model_facts(spec),
        "vram_baseline_mb": baseline,
        "cycles": cycles,
        "vram_left_after_last_unload_over_baseline_mb": leak,
        "load_seconds_first": cycles[0]["load_seconds"],
        "load_seconds_median": sorted(c["load_seconds"] for c in cycles)[len(cycles) // 2],
    }  # fmt: skip


def ffmpeg_run(args: list[str]) -> dict:
    import export_bench as eb

    return eb.run_ffmpeg(args)


def encode_case(work: str, enc: str, size: str, fps: int, seconds: int) -> dict:
    out = os.path.join(work, f"{enc}-{size}-{fps}.mp4")
    args = ["-y", "-f", "lavfi", "-i", f"testsrc2=s={size}:r={fps}:d={seconds}", *encoders.encoder_args(enc, 23), "-an", out]
    with Vram() as v:
        r = ffmpeg_run(args)
    frames = seconds * fps
    return {"encoder": enc, "size": size, "fps": fps, "seconds_of_video": seconds, "frames": frames, **r, "encode_fps": round(frames / r["seconds"], 1),
            "speed_x_realtime": round(seconds / r["seconds"], 2), "output_mb": round(os.path.getsize(out) / 1e6, 1), **v.result()}  # fmt: skip


def suite_nvenc(ctx: dict) -> dict:
    if "h264_nvenc" not in ctx["env"]["ffmpeg"]["encoders"]:
        raise Skip("This ffmpeg build has no h264_nvenc.")
    works = {e: encoders._works(e) for e in ("h264_nvenc",)}
    if not works["h264_nvenc"]:
        raise Skip("h264_nvenc is listed but a one second test encode failed (no NVENC-capable card or driver).")
    work = tempfile.mkdtemp(prefix="gpu-bench-")
    try:
        s = ctx["encode_seconds"]
        cases = []
        for enc in ("libx264", "h264_nvenc"):
            cases.append(encode_case(work, enc, "1920x1080", 30, s))
            cases.append(encode_case(work, enc, "2560x1440", 60, max(5, s // 2)))
        if "hevc_nvenc" in ctx["env"]["ffmpeg"]["encoders"]:
            args = ["-y", "-f", "lavfi", "-i", f"testsrc2=s=1920x1080:r=30:d={s}", "-c:v", "hevc_nvenc", "-preset", "p5", "-pix_fmt", "yuv420p", "-an", os.path.join(work, "h.mp4")]
            try:
                with Vram() as v:
                    r = ffmpeg_run(args)
                cases.append({"encoder": "hevc_nvenc", "size": "1920x1080", "fps": 30, "seconds_of_video": s, **r, "encode_fps": round(s * 30 / r["seconds"], 1),
                              "speed_x_realtime": round(s / r["seconds"], 2), "output_mb": round(os.path.getsize(os.path.join(work, "h.mp4")) / 1e6, 1), **v.result()})
            except RuntimeError as exc:
                cases.append({"encoder": "hevc_nvenc", "failed": str(exc)[-200:]})
        return {
            "engine_pick_encoder_now": encoders.pick_encoder(),
            "engine_nvenc_args": encoders.encoder_args("h264_nvenc", 23),
            "source": "ffmpeg lavfi testsrc2 (synthetic: compresses far better than real footage, so compare encoders with each other, not file sizes with real exports; export_bench.py uses real media)",
            "cases": cases,
        }  # fmt: skip
    finally:
        shutil.rmtree(work, ignore_errors=True)


def suite_cpu_fallback(ctx: dict) -> dict:
    out: dict = {}
    # 1. A hardware export that fails falls back to libx264 for the session.
    saved = encoders._chosen
    encoders._chosen = "h264_nvenc"
    encoders.give_up_hardware()
    out["export_encoder_after_hardware_failure"] = encoders.pick_encoder() if os.environ.get("WIPECLIP_ENCODER", "auto") == "auto" else f"forced by WIPECLIP_ENCODER={os.environ['WIPECLIP_ENCODER']}"
    encoders._chosen = saved
    # 2. A GPU speech failure falls back to the CPU and still returns words.
    try:
        audio = _speech_audio(ctx)
        spec = speech.model_for(ctx["language"])
        need_gpu(ctx)
        if spec.key == "europe" or not speech.is_ready(spec) or not speech.gpu_status()["ready"]:
            raise Skip("Needs the Whisper model and the CUDA libraries downloaded.")
    except Skip as s:
        out["speech_gpu_failure"] = {"status": "skipped", "reason": str(s)}
        return out
    real = speech._transcribe
    calls: list[bool] = []

    def failing(a, lang, progress, gpu, *rest, **kw):  # the GPU run fails as CTranslate2 reports a CUDA error
        calls.append(gpu)
        if gpu:
            raise RuntimeError("benchmark: simulated CUDA failure")
        return real(a, lang, progress, gpu, *rest, **kw)

    flag = speech._gpu_failed
    speech._transcribe = failing  # type: ignore[assignment]
    try:
        res, secs = timed(lambda: speech.transcribe(audio, ctx["language"], noop, gpu=True))
    finally:
        speech._transcribe = real  # type: ignore[assignment]
        gpu_stuck = speech._gpu_failed
        speech._gpu_failed = flag
        with speech._load_lock:
            speech._loaded.clear()
    out["speech_gpu_failure"] = {
        "status": "ok",
        "attempts_gpu_then_cpu": calls,
        "returned_words": len(res["words"]),
        "seconds_including_cpu_load": secs,
        "engine_stays_on_cpu_afterwards": gpu_stuck,
    }
    return out


def suite_long_video(ctx: dict) -> dict:
    import base64
    from fastapi.testclient import TestClient

    from app import main
    from tests.test_local_path_export import project

    if not main.LOCAL_MODE:
        raise Skip("The engine is not in local mode.")
    minutes = ctx["long_minutes"]
    seconds = int(minutes * 60)
    work = tempfile.mkdtemp(prefix="gpu-bench-long-")
    os.environ["WIPECLIP_EXPORTS_DIR"] = os.path.join(work, "exports")  # where keep_output puts the result
    os.makedirs(os.environ["WIPECLIP_EXPORTS_DIR"], exist_ok=True)
    try:
        src = os.path.join(work, "long.mp4")
        # A cheap, long, 1080p30 source with audio. The generation time is not measured.
        subprocess.run(
            [FF, "-y", "-loglevel", "error", "-f", "lavfi", "-i", f"testsrc2=s=1920x1080:r=30:d={seconds}", "-f", "lavfi", "-i", f"sine=f=440:r=48000:d={seconds}",
             "-c:v", "libx264", "-preset", "ultrafast", "-crf", "30", "-c:a", "aac", "-b:a", "96k", "-shortest", src],
            check=True,
        )  # fmt: skip
        proj = project(1)
        proj["clips"][0]["end"] = seconds
        text = json.dumps(proj)
        client = TestClient(main.app)
        runs = []
        encs = ["libx264"] + (["h264_nvenc"] if "h264_nvenc" in ctx["env"]["ffmpeg"]["encoders"] and encoders._works("h264_nvenc") else [])
        for enc in encs:
            payload = {"kind": "export", "resolution": "1080p", "branding": False, "compact": False, "projectHash": hashlib.sha256(text.encode()).hexdigest(),
                       "local": True, "maxSeconds": None, "id": enc, "exp": (time.time() + 7200) * 1000}  # fmt: skip
            ticket = base64.urlsafe_b64encode(json.dumps(payload).encode()).rstrip(b"=").decode() + ".unchecked-in-dev"
            old = os.environ.get("WIPECLIP_ENCODER")
            os.environ["WIPECLIP_ENCODER"] = enc
            try:
                with Vram() as v:
                    res, wall = timed(lambda: client.post(
                        "/api/video/export",
                        data={"ticket": ticket, "project": text, "source_paths": json.dumps([src]), "keep_output": "true"},
                        files=[("project_file", ("p.json", b"", "application/json"))],
                        headers={"X-Local-Token": os.environ["WIPECLIP_LOCAL_TOKEN"]},
                    ))
            finally:
                if old is None:
                    os.environ.pop("WIPECLIP_ENCODER", None)
                else:
                    os.environ["WIPECLIP_ENCODER"] = old
            row: dict = {"encoder": enc, "http_status": res.status_code, "wall_seconds": wall, **v.result()}
            if res.status_code == 200:
                info = res.json()
                row.update({"speed_x_realtime": round(seconds / wall, 2), "output_mb": round(info["size"] / 1e6, 1)})
                try:
                    os.remove(info["path"])
                except OSError:
                    pass
            else:
                row["error"] = res.text[:300]
            runs.append(row)
        bad = [r for r in runs if r["http_status"] != 200]
        if bad:  # a run that did not produce a file is a failure, not a timing
            raise RuntimeError(f"export returned HTTP {bad[0]['http_status']} with {bad[0]['encoder']}: {bad[0].get('error', '')}")
        return {"video_minutes": minutes, "source": "synthetic testsrc2 1080p30 + sine, H.264 ultrafast", "through": "POST /api/video/export (the engine's real export path, keep_output)", "runs": runs}
    finally:
        shutil.rmtree(work, ignore_errors=True)


SUITES: dict[str, Callable[[dict], dict]] = {
    "detect": suite_detect,
    "whisper": suite_whisper,
    "ai-audio": suite_ai_audio,
    "vram": suite_vram,
    "model-cycle": suite_model_cycle,
    "nvenc": suite_nvenc,
    "cpu-fallback": suite_cpu_fallback,
    "long-video": suite_long_video,
}


# --- report ---------------------------------------------------------------------------


def markdown(report: dict) -> str:
    env, lines = report["environment"], []
    t = report["hardware_target"]
    lines += [f"# GPU benchmark - {report['finished_utc']}", "", f"- Host: {env['host']} ({env['os']})", f"- CPU: {env['cpu']} ({env['logical_cores']} logical cores), RAM {env['ram_mb']} MB"]
    for g in env["gpus"]:
        lines.append(f"- GPU: {g['name']}, {g['memory_total_mb']} MiB, driver {g['driver']}, compute {g['compute_capability']}")
    if not env["gpus"]:
        lines.append("- GPU: none found (nvidia-smi)")
    lines += [f"- **Target hardware ({t['target']}): {'MATCHED' if t['matched'] else 'NOT matched - these are not RTX 2060 numbers'}**",
              f"- Versions: faster-whisper {env['packages']['faster-whisper']}, CTranslate2 {env['ctranslate2'].get('version')}, ONNX Runtime {env['onnxruntime'].get('version')} {env['onnxruntime'].get('providers')}, {env['ffmpeg']['version']}",
              "", "| Suite | Status | Detail |", "|---|---|---|"]  # fmt: skip
    for name, r in report["suites"].items():
        detail = r.get("reason") or r.get("error") or ""
        lines.append(f"| {name} | {r['status']} | {detail} |")
    lines += ["", "Full numbers are in the JSON file next to this one.", ""]
    return "\n".join(lines)


def run_isolated(name: str, a: argparse.Namespace) -> dict:
    """One suite in a process of its own. The graphics memory CTranslate2
    allocates stays with its process until it exits, so a suite run in the
    same process as another would start from the other's leftovers. The
    parent also records the card's memory before the suite and after its
    process has exited."""
    fd, path = tempfile.mkstemp(suffix=".json", prefix="gpu-bench-result-")
    os.close(fd)
    cmd = [sys.executable, os.path.abspath(__file__), ".", "--child", name, "--result-file", path, "--language", a.language,
           "--speech-seconds", str(a.speech_seconds), "--long-minutes", str(a.long_minutes), "--cycles", str(a.cycles), "--encode-seconds", str(a.encode_seconds)]  # fmt: skip
    if a.speech:
        cmd += ["--speech", a.speech]
    if a.download:
        cmd.append("--download")
    before = vram_used_mb()
    t0 = time.perf_counter()
    rc = subprocess.run(cmd).returncode
    wall = round(time.perf_counter() - t0, 1)
    time.sleep(1.5)  # the driver releases a finished process's memory a moment later
    after = vram_used_mb()
    try:
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
    except (OSError, ValueError):
        data = {"status": "failed", "error": f"the suite's process exited with code {rc} and wrote no result"}
    finally:
        try:
            os.remove(path)
        except OSError:
            pass
    data["wall_seconds"] = data.get("wall_seconds", wall)
    if before is not None and after is not None:
        data["card_memory_used_before_suite_mb"] = before
        data["card_memory_used_after_suite_process_exit_mb"] = after
    return data


def run_suite(name: str, ctx: dict) -> dict:
    t0 = time.perf_counter()
    try:
        data = SUITES[name](ctx)
        return {"status": "ok", "wall_seconds": round(time.perf_counter() - t0, 1), **data}
    except Skip as s:
        return {"status": "skipped", "reason": str(s)}
    except Exception as exc:  # noqa: BLE001 - one suite failing must not hide the others
        return {"status": "failed", "error": f"{type(exc).__name__}: {exc}", "trace": traceback.format_exc()[-1500:]}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("out_dir")
    ap.add_argument("--speech", help="a recording of real speech (whisper, ai-audio, fallback)")
    ap.add_argument("--suites", default=",".join(SUITES), help="comma list; default all")
    ap.add_argument("--language", default="en")
    ap.add_argument("--speech-seconds", type=float, default=60.0)
    ap.add_argument("--long-minutes", type=float, default=10.0)
    ap.add_argument("--cycles", type=int, default=5)
    ap.add_argument("--encode-seconds", type=int, default=20)
    ap.add_argument("--download", action="store_true", help="let whisper/ai-audio download a missing model")
    ap.add_argument("--in-process", action="store_true", help="run every suite in this process (their GPU memory then carries over)")
    ap.add_argument("--child", help=argparse.SUPPRESS)
    ap.add_argument("--result-file", help=argparse.SUPPRESS)
    a = ap.parse_args()
    if a.child:  # one suite for run_isolated: write its result and leave
        env = environment()
        ctx = {"env": env, "speech": a.speech, "language": a.language, "speech_seconds": a.speech_seconds, "long_minutes": a.long_minutes,
               "cycles": a.cycles, "encode_seconds": a.encode_seconds, "download": a.download}  # fmt: skip
        Path(a.result_file).write_text(json.dumps(run_suite(a.child, ctx)), encoding="utf-8")
        return 0
    names = [s.strip() for s in a.suites.split(",") if s.strip()]
    bad = [n for n in names if n not in SUITES]
    if bad:
        ap.error(f"unknown suite(s): {', '.join(bad)}; choose from {', '.join(SUITES)}")

    env = environment()
    ctx = {"env": env, "speech": a.speech, "language": a.language, "speech_seconds": a.speech_seconds, "long_minutes": a.long_minutes,
           "cycles": a.cycles, "encode_seconds": a.encode_seconds, "download": a.download}  # fmt: skip
    report: dict = {"started_utc": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"), "environment": env,
                    "hardware_target": is_target(env), "suites": {}}  # fmt: skip
    for name in names:
        print(f"[{name}] ...", flush=True)
        report["suites"][name] = run_suite(name, ctx) if a.in_process else run_isolated(name, a)
        print(f"[{name}] {report['suites'][name]['status']}", flush=True)
    report["finished_utc"] = datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")

    out = Path(a.out_dir)
    out.mkdir(parents=True, exist_ok=True)
    partial = "" if set(names) == set(SUITES) else "-" + "+".join(names)
    stem = f"gpu-bench-{report['finished_utc'][:10]}-{env['host']}{partial}".replace(" ", "_")
    (out / f"{stem}.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    (out / f"{stem}.md").write_text(markdown(report), encoding="utf-8")
    print(f"written: {out / stem}.json / .md")
    return 1 if any(r["status"] == "failed" for r in report["suites"].values()) else 0


if __name__ == "__main__":
    raise SystemExit(main())
