"""Neural voice cleanup for "Clean up audio" in the desktop app: background
noise taken out of speech by a speech-enhancement model, instead of the
FFT denoiser's steady-noise subtraction. Runs on the user's machine with
onnxruntime and numpy; the model is downloaded once, on first use, into
WIPECLIP_MODELS_DIR (speech.ensure_model), pinned to a revision and checked
against its published hash.

The model: MossFormer2_SE_48K (Alibaba Speech Lab's ClearerVoice-Studio,
Apache-2.0), full band at 48 kHz, as a dynamic-length ONNX export (also
Apache-2.0). It predicts a real-valued mask per STFT bin from Kaldi fbank
features; the mask is applied to the input's own spectrum, so the voice
that's kept is the recording's voice, not a re-synthesis.

Front-end (checked against kaldi-native-fbank to 1e-3 on log energies):
- 60-bin Kaldi fbank of the audio scaled to int16 range: 40 ms Hamming
  frames every 8 ms (1920/384 samples), DC removed, pre-emphasis 0.97, FFT
  2048, mel 20 Hz..Nyquist, log power; plus first and second deltas
  (window 5, edges repeated): 180 values a frame.
- The mask (961 bins) multiplies the STFT with the same frames (symmetric
  Hamming, no centering), then overlap-add with the window's square sum.

Strength is a floor on the mask: the most a bin can be turned down, the
same 6..40 dB range the FFT denoiser's `denoise` 0..1 mapped to, so Light
keeps a little room tone and Strong takes out all it can.

Measured (docs/desktop/AUDIO.md, "Neural noise removal"): French, German
and Spanish speech in nine real noise types at 0, 5 and 10 dB SNR.
"""

from __future__ import annotations

from functools import lru_cache

import numpy as np

from . import speech
from .speech import Download, SpeechModel

RATE = 48000
_WIN = 1920  # 40 ms
_HOP = 384  # 8 ms
_MELS = 60
# Windows the audio is cut into: the model's attention runs over a whole
# window, so memory grows with it (about 1.9 GB at 15 s in the export's own
# measurement); 10 s keeps it near 1 GB. Neighbours overlap by 1 s and are
# cross-faded.
_CHUNK = 10 * RATE
_OVERLAP = 1 * RATE

_MOSSFORMER = ("Oulasong/MossFormer2_SE_48K-ONNX", "a8a871f4c2f447efd5723134a0d878b1da9f9e95")
DENOISER = SpeechModel(
    "denoiser",
    (Download(*_MOSSFORMER, "mossformer2_se_48k.onnx", 276_918_638, sha256="e4d75c70c06e1f51685355465182460c0dfdcb42abccd13085ea4dc2897930bd"),),
    converted=False,
)


def mask_floor(denoise: float) -> float:
    """`denoise` 0..1 as the least gain the mask may give: 6..40 dB down,
    as the FFT denoiser's reduction was."""
    d = max(0.0, min(1.0, denoise))
    return float(10 ** (-(6 + 34 * d) / 20))


# --- Front-end: Kaldi fbank -------------------------------------------------


def _hamming(n: int) -> np.ndarray:
    return 0.54 - 0.46 * np.cos(2 * np.pi * np.arange(n) / (n - 1))


def _povey(n: int) -> np.ndarray:
    return (0.5 - 0.5 * np.cos(2 * np.pi * np.arange(n) / (n - 1))) ** 0.85


_WINDOW = _hamming(_WIN)


def _mel(f):
    return 1127.0 * np.log(1.0 + np.asarray(f, np.float64) / 700.0)


@lru_cache(maxsize=4)
def _mel_banks(rate: int, nfft: int, mels: int) -> np.ndarray:
    """Kaldi's triangular mel filters, (mels, nfft/2 + 1): 20 Hz to Nyquist
    (the Nyquist bin gets no weight)."""
    bins = nfft // 2
    lo, hi = _mel(20.0), _mel(rate / 2)
    delta = (hi - lo) / (mels + 1)
    b = np.arange(mels)[:, None]
    left, center, right = lo + b * delta, lo + (b + 1) * delta, lo + (b + 2) * delta
    mel = _mel(rate / nfft * np.arange(bins))[None, :]
    w = np.maximum(0.0, np.minimum((mel - left) / (center - left), (right - mel) / (right - center)))
    return np.pad(w, ((0, 0), (0, 1)))


def _frames(x: np.ndarray, win: int = _WIN, hop: int = _HOP) -> np.ndarray:
    n = 1 + (len(x) - win) // hop
    idx = np.arange(win)[None, :] + hop * np.arange(n)[:, None]
    return x[idx]


def kaldi_fbank(x: np.ndarray, rate: int, win: int, hop: int, mels: int, window: np.ndarray) -> np.ndarray:
    """Log mel energies as Kaldi computes them (dither 0, frames that fit
    whole): DC removed, pre-emphasis 0.97, FFT rounded up to a power of
    two, power spectrum. `x` int16-scaled."""
    nfft = 1 << (win - 1).bit_length()
    fr = _frames(np.asarray(x, np.float64), win, hop)
    fr = fr - fr.mean(axis=1, keepdims=True)
    fr = fr - 0.97 * np.concatenate([fr[:, :1], fr[:, :-1]], axis=1)
    power = np.abs(np.fft.rfft(fr * window, n=nfft, axis=1)) ** 2
    return np.log(np.maximum(power @ _mel_banks(rate, nfft, mels).T, np.finfo(np.float32).eps))


def _deltas(x: np.ndarray) -> np.ndarray:
    p = np.pad(x, ((2, 2), (0, 0)), mode="edge")
    t = len(x)
    return ((p[3 : 3 + t] - p[1 : 1 + t]) + 2 * (p[4 : 4 + t] - p[:t])) / 10.0


def features(x: np.ndarray) -> np.ndarray:
    """(frames, 180) denoiser input for `x` (float, int16-scaled, 48 kHz,
    at least one frame long)."""
    fb = kaldi_fbank(x, RATE, _WIN, _HOP, _MELS, _WINDOW)
    d1 = _deltas(fb)
    return np.concatenate([fb, d1, _deltas(d1)], axis=1).astype(np.float32)


# --- The model ---------------------------------------------------------------


def _session():
    from .dub import _kept_session

    return _kept_session(speech._model_path(DENOISER) / DENOISER.files[0].name, speech._cpu_threads())


def _mask(session, mono: np.ndarray) -> np.ndarray:
    """(frames, 961) mask for `mono` (int16-scaled)."""
    return session.run(None, {"fbank": features(mono)[None]})[0][0]


def _apply(x: np.ndarray, mask: np.ndarray, floor: float) -> np.ndarray:
    """`x` (n, channels), int16-scaled, with `mask` applied to each channel's
    spectrum. Samples no frame covers (the last < 8 ms) come out silent; the
    caller pads them away."""
    m = np.maximum(mask, floor)
    n = len(x)
    out = np.zeros(x.shape, np.float64)
    norm = np.zeros(n, np.float64)
    f = min(len(m), 1 + (n - _WIN) // _HOP)
    w2 = _WINDOW**2
    for ch in range(x.shape[1]):
        spec = np.fft.rfft(_frames(x[:, ch].astype(np.float64))[:f] * _WINDOW, axis=1) * m[:f]
        y = np.fft.irfft(spec, n=_WIN, axis=1) * _WINDOW
        for i in range(f):
            out[i * _HOP : i * _HOP + _WIN, ch] += y[i]
    for i in range(f):
        norm[i * _HOP : i * _HOP + _WIN] += w2
    return out / np.maximum(norm, 1e-8)[:, None]


def denoise_window(session, x: np.ndarray, floor: float) -> np.ndarray:
    """One window, `x` (n, channels) float in -1..1 at 48 kHz: the voice,
    the same shape. The mask comes from the channels' mean, so a stereo
    recording keeps its image."""
    n = len(x)
    pad = _WIN + (-(n - _WIN) % _HOP if n > _WIN else _WIN - n)
    xi = np.pad(x.astype(np.float64), ((0, pad), (0, 0))) * 32768.0
    mask = _mask(session, xi.mean(axis=1))
    return (_apply(xi, mask, floor)[:n] / 32768.0).astype(np.float32)


def denoise(x: np.ndarray, denoise: float, progress=lambda v: None, out: np.ndarray | None = None) -> np.ndarray:
    """`x` (n, channels) at 48 kHz, noise taken out, into `out` (a new
    array if None; may be a memmap, as `x` may: a long track never has to
    be in memory whole). 10 s windows, each cross-faded into the last over
    1 s. The model must be downloaded (speech.ensure_model). `progress`
    may raise to cancel."""
    from .dub import _keep

    n = len(x)
    if out is None:
        out = np.empty(x.shape, np.float32)
    if n == 0:
        return out
    session = _session()
    floor = mask_floor(denoise)
    fade = ((np.arange(_OVERLAP, dtype=np.float32) + 0.5) / _OVERLAP)[:, None]
    stride = _CHUNK - _OVERLAP
    tail: np.ndarray | None = None  # the last window's overlap, not yet written
    try:
        start = 0
        while True:
            end = min(n, start + _CHUNK)
            y = denoise_window(session, np.asarray(x[start:end], np.float32), floor)
            if tail is not None:
                k = min(_OVERLAP, len(y))
                y[:k] = tail[:k] * (1 - fade[:k]) + y[:k] * fade[:k]
            if end >= n:
                out[start:end] = y
                progress(1.0)
                break
            out[start : end - _OVERLAP] = y[:-_OVERLAP]
            tail = y[-_OVERLAP:]
            progress(end / n)
            start += stride
    finally:
        _keep()
    return out


# --- Restoration: the voice rebuilt ------------------------------------------
#
# Sidon v0.1 (sarulab-speech, MIT; base encoder w2v-BERT 2.0, MIT; DAC
# decoder) as ONNX (soniqo/Sidon-ONNX, MIT): the voice's self-supervised
# features are predicted clean (noise, echo and a dull or band-limited
# microphone taken out) and a vocoder speaks them again at 48 kHz. Unlike
# the denoiser it re-synthesizes the voice: the cleanest result, but the
# waveform is new (its phase differs) and the voice can sound a little
# different, so it's an option of its own, not the default.
#
# Int8 weights (weight-only, per channel; the export's own check: speaker
# similarity 0.791 against fp32's 0.795): 300 MB.
#
# Front-end, as the authors' demo: peak to 0.9, a 50 Hz high-pass, 16 kHz,
# 10 ms of silence either side; then w2v-BERT 2.0's feature extractor
# (80-bin Kaldi fbank, Povey window, 25/10 ms; each bin normalized over
# time; frames stacked in pairs: 160 values every 20 ms - checked against
# transformers' SeamlessM4TFeatureExtractor to 3e-6). Each 20 ms frame
# comes back as 960 samples at 48 kHz, 7.5 ms late (measured on 39 clips:
# median 7.5 ms, std 1.3 ms), which is taken off.

_SIDON = ("soniqo/Sidon-ONNX", "a6dce244cbcd0361ef79c030e246e6f9671770c1")
RESTORER = SpeechModel(
    "restorer",
    (
        Download(*_SIDON, "int8/sidon-predictor.onnx", 195_258_154, sha256="ff50dc41f309903ac5dc071afb969a3f950b15e77f7e226222fd0011e76910c7"),
        Download(*_SIDON, "int8/sidon-vocoder.onnx", 105_055_596, sha256="b2598f7fae8913ee42a4ddedc4bb50ccd76f15546ec1f93520c19187f4a33644"),
    ),
    converted=False,
)
_R_RATE = 16000
_R_DELAY = 360  # output samples (48 kHz) the restored voice comes late
# 10 s windows with 1 s of context either side: memory is about 1.7 GB at
# 10 s (2.9 GB at 20 s, measured with 6 threads).
_R_CHUNK = 10 * RATE
_R_CONTEXT = 1 * RATE
# Neighbouring windows are two different renditions of the voice, so they're
# joined with a short cross-fade at the quietest moment near the boundary,
# not blended over a long overlap (that would sound phasey).
_R_SEARCH = RATE // 2  # look this far either side of the boundary
_R_FADE = RATE // 100  # 10 ms


def w2v_features(x16: np.ndarray) -> np.ndarray:
    """(1, frames, 160) restorer input for 16 kHz audio in -1..1."""
    fb = kaldi_fbank(np.asarray(x16, np.float64) * 32768.0, _R_RATE, 400, 160, 80, _povey(400))
    fb = (fb - fb.mean(axis=0, keepdims=True)) / np.sqrt(fb.var(axis=0, ddof=1, keepdims=True) + 1e-7)
    t = len(fb) - len(fb) % 2
    return fb[:t].reshape(t // 2, 160)[None].astype(np.float32)


def _to16(x48: np.ndarray) -> np.ndarray:
    """50 Hz high-pass and 16 kHz (the bundled ffmpeg), the same timing."""
    import subprocess

    import imageio_ffmpeg

    cmd = [
        imageio_ffmpeg.get_ffmpeg_exe(), "-v", "error", "-f", "f32le", "-ar", str(RATE), "-ac", "1", "-i", "pipe:0",
        "-af", f"highpass=f=50,aresample={_R_RATE}", "-f", "f32le", "-ac", "1", "pipe:1",
    ]  # fmt: skip
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    out = subprocess.run(cmd, input=np.ascontiguousarray(x48, "<f4").tobytes(), capture_output=True, check=True, creationflags=flags)
    return np.frombuffer(out.stdout, "<f4")


def _restorer():
    from .dub import _kept_session

    path = speech._model_path(RESTORER)
    threads = speech._cpu_threads()
    return _kept_session(path / RESTORER.files[0].name, threads), _kept_session(path / RESTORER.files[1].name, threads)


def restore_window(sessions, x48: np.ndarray, scale: float) -> np.ndarray:
    """The restored voice of one window (mono, 48 kHz, times `scale` - the
    file's peak to 0.9), the same length and timing."""
    predictor, vocoder = sessions
    n = len(x48)
    # 100 ms of silence after it: the last 20 ms frame and the delay taken
    # off would otherwise leave the window's end short.
    x16 = _to16(np.pad(x48 * scale, (0, RATE // 10)))
    f = w2v_features(np.pad(x16, (160, 160)))
    if f.shape[1] == 0:
        return np.zeros(n, np.float32)
    h = predictor.run(None, {"input_features": f})[0]
    y = vocoder.run(None, {"features": h.astype(np.float32)})[0].reshape(-1)[_R_DELAY:]
    y = y[:n] if len(y) >= n else np.pad(y, (0, n - len(y)))
    return (y / scale).astype(np.float32)


def _quiet_cut(x: np.ndarray, lo: int, hi: int) -> int:
    """The start of the quietest 10 ms in x[lo:hi]."""
    seg = np.asarray(x[lo:hi], np.float64)
    k = len(seg) // _R_FADE
    if k < 2:
        return lo
    e = (seg[: k * _R_FADE].reshape(k, _R_FADE) ** 2).mean(axis=1)
    return lo + int(np.argmin(e[:-1])) * _R_FADE  # room for the fade after it


def restore(x: np.ndarray, progress=lambda v: None, out: np.ndarray | None = None) -> np.ndarray:
    """`x` (n, channels) at 48 kHz, the voice rebuilt clean, into `out` (a
    new array if None; may be a memmap). Mono out (every channel gets the
    same voice). The model must be downloaded (speech.ensure_model).
    `progress` may raise to cancel."""
    from .dub import _keep

    n = len(x)
    if out is None:
        out = np.empty(x.shape, np.float32)
    if n == 0:
        return out
    peak = 0.0
    for s in range(0, n, _R_CHUNK):
        peak = max(peak, float(np.max(np.abs(x[s : s + _R_CHUNK]))))
    if peak <= 0:
        out[:] = 0
        return out
    scale = 0.9 / peak
    sessions = _restorer()
    written = 0  # out[:written] is final
    prev: tuple[int, np.ndarray] | None = None  # the last window's output and where it starts
    try:
        start = 0
        while written < n:
            lo, hi = max(0, start - _R_CONTEXT), min(n, start + _R_CHUNK + _R_CONTEXT)
            mono = np.asarray(x[lo:hi], np.float32).mean(axis=1)
            y = restore_window(sessions, mono, scale)
            if prev is None:
                cut = 0
            else:
                p0, py = prev
                b = start
                cut = _quiet_cut(mono, b - lo - _R_SEARCH if b - lo > _R_SEARCH else 0, min(len(mono) - _R_FADE, b - lo + _R_SEARCH)) + lo
                cut = max(written, min(cut, p0 + len(py) - _R_FADE))
                out[written:cut] = py[written - p0 : cut - p0, None]
                ramp = (np.arange(_R_FADE, dtype=np.float32) + 0.5) / _R_FADE
                m = min(_R_FADE, n - cut)
                out[cut : cut + m] = (py[cut - p0 : cut - p0 + m] * (1 - ramp[:m]) + y[cut - lo : cut - lo + m] * ramp[:m])[:, None]
                cut += m
            written = cut
            if hi >= n:
                out[written:n] = y[written - lo :, None]
                written = n
                progress(1.0)
                break
            prev = (lo, y)
            start += _R_CHUNK
            progress(start / n)
    finally:
        _keep()
    return out
