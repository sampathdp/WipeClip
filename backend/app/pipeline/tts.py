"""Text to speech (desktop engine): a typed script said in a voice taken
from the project - the video's speaker or a recorded voiceover - with the
voice models of voice translation (dub.py). All of it on this computer.

1. The voice is taken out of the reference audio (the separator), and up to
   9.5 s of it, whole sentences, becomes the speaker sample
   (dub.voice_sample).
2. The script is split into sentences; each is said in that voice (the
   "fast" voice speaks English, French, German, Spanish and Italian; the
   "accurate" one English only) and they're joined with short pauses, a
   longer one between paragraphs.
3. The result is levelled to a steady speaking loudness.
"""

from __future__ import annotations

import re
from typing import Callable

import numpy as np

from app.pipeline import dub, speech

Progress = Callable[[str, float], None]

# Pauses between sentences and between paragraphs (blank-line separated).
SENTENCE_GAP = 0.3
PARAGRAPH_GAP = 0.7
# The voice's level: active speech at -20 dBFS, peaks under -1 dBFS.
LEVEL = 0.1
PEAK = 0.89
# The longest script, and the most reference audio read for the sample.
MAX_CHARS = 5000
MAX_REFERENCE_SECONDS = 90


class EmptyScript(Exception):
    pass


def sentences(script: str) -> list[list[str]]:
    """The script's paragraphs, each a list of sentences: split after . ! ?
    (and their full-width forms) followed by a space, and at line breaks."""
    out: list[list[str]] = []
    for para in re.split(r"\n\s*\n", script.strip()):
        parts: list[str] = []
        for line in para.splitlines():
            for s in re.split(r"(?<=[.!?…。！？])\s+", line.strip()):
                s = " ".join(s.split())
                if s:
                    parts.append(s)
        if parts:
            out.append(parts)
    return out


def models_needed(voice: str, target: str) -> tuple[speech.SpeechModel, ...]:
    return (dub.SEPARATOR, dub.VOICES[voice][target])


def models_status(voice: str | None, target: str) -> dict:
    target = target if target in dub.TO_LANGUAGES else "en"
    voice = dub.voice_for(voice, target)
    ms = models_needed(voice, target)
    return {
        "ready": all(speech.is_ready(m) for m in ms),
        "sizeMb": sum(m.size_mb for m in ms if not speech.is_ready(m)),
        "voice": voice,
        "target": target,
    }


def speak(
    script: str,
    reference: np.ndarray,
    spans: list[tuple[float, float]],
    progress: Progress,
    voice: str = "fast",
    target: str = "en",
) -> tuple[np.ndarray, float]:
    """`script` said in the voice heard in `reference` ((2, n) at 44.1 kHz;
    `spans`: seconds of it where someone speaks, or [] to find the loudest
    stretch). Returns the speech (mono, 24 kHz) and the seconds of voice
    the sample held. Progress stages: "download", "separate", "voice",
    "speak"; progress() may raise to cancel."""
    if target not in dub.VOICES.get(voice, {}):
        raise ValueError(f"no {voice!r} voice for {target!r}")
    paragraphs = sentences(script[:MAX_CHARS])
    if not paragraphs:
        raise EmptyScript()
    with dub._lock:
        try:
            return _speak(paragraphs, reference, spans, progress, voice, target)
        finally:
            dub._keep()


def _speak(
    paragraphs: list[list[str]], reference: np.ndarray, spans: list[tuple[float, float]], progress: Progress, voice: str, target: str
) -> tuple[np.ndarray, float]:
    missing = [m for m in models_needed(voice, target) if not speech.is_ready(m)]
    total = sum(m.size_mb for m in missing) or 1
    done = 0
    for m in missing:
        speech.ensure_model(m, lambda stage, v, m=m, done=done: progress("download", (done + v * m.size_mb) / total))
        done += m.size_mb

    progress("separate", 0.0)
    mix = np.ascontiguousarray(reference[:, : int(MAX_REFERENCE_SECONDS * dub.RATE)], np.float32)
    separated = dub.separate(mix, lambda v: progress("separate", v))
    background = (mix - separated).mean(axis=0)
    mono = separated.mean(axis=0)
    length = mono.shape[0] / dub.RATE
    spans = [(max(0.0, a), min(length, b)) for a, b in spans if b > a and a < length]

    progress("voice", 0.0)
    sample, sample_seconds = dub.voice_sample(mono, spans, background)
    model = (dub.FastVoice if voice == "fast" else dub.Voice)(sample, target)

    flat = [s for para in paragraphs for s in para]
    last = [0.0]

    def speaking(v: float) -> None:
        last[0] = v
        progress("speak", v)

    progress("speak", 0.0)
    spoken, _ = model.say_all(flat, lambda: progress("speak", last[0]), speaking)
    del model

    pieces: list[np.ndarray] = []
    k = 0
    for p, para in enumerate(paragraphs):
        for i in range(len(para)):
            wav = spoken[k]
            k += 1
            if len(wav):
                pieces.append(wav)
            last_in_para = i == len(para) - 1
            if not (last_in_para and p == len(paragraphs) - 1):
                gap = PARAGRAPH_GAP if last_in_para else SENTENCE_GAP
                pieces.append(np.zeros(int(gap * dub.VOICE_RATE), np.float32))
    out = np.concatenate(pieces) if pieces else np.zeros(0, np.float32)
    return level(out), sample_seconds


def level(wav: np.ndarray) -> np.ndarray:
    """Active speech at LEVEL, peaks under PEAK."""
    if not len(wav):
        return wav
    own = dub.active_rms(wav, dub.VOICE_RATE)
    out = wav * (LEVEL / own) if own > 0 else wav.copy()
    peak = float(np.max(np.abs(out)))
    if peak > PEAK:
        out *= PEAK / peak
    return out.astype(np.float32)
