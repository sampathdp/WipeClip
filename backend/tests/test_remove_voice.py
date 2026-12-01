"""Removing the voice (audio_clean remove_voice): everything but the
separator's voice output, and the separation cached so splitting a track
into voice and music runs the model once. The separator is replaced by a
stand-in, so this runs without the model.

Run from the backend folder:  python -m unittest tests.test_remove_voice
"""

from __future__ import annotations

import asyncio
import os
import tempfile
import unittest
from unittest import mock

import numpy as np

from app.pipeline import audio_clean
from tests.test_audio_mix import RATE, audio_of
from tests.test_cleanup_options import write_wav


class RemoveVoiceTest(unittest.TestCase):
    def test_voice_and_music_add_up_and_separate_once(self) -> None:
        t = np.arange(4 * RATE) / RATE
        tone = 0.2 * np.sin(2 * np.pi * 440 * t)
        calls: list[int] = []

        def fake(x: np.ndarray, report) -> np.ndarray:
            calls.append(len(x))
            return x * 0.25  # "the voice": a quarter of the mix

        audio_clean._last_voice = None
        with tempfile.TemporaryDirectory() as d, mock.patch.object(audio_clean, "_separate_voice", fake):
            src = os.path.join(d, "in.wav")
            write_wav(src, tone)
            voice, music = os.path.join(d, "v.m4a"), os.path.join(d, "m.m4a")
            gv = asyncio.run(audio_clean.clean_audio(src, voice, 0, 4, 0.0, False, isolate=True))
            gm = asyncio.run(audio_clean.clean_audio(src, music, 0, 4, 0.0, False, remove_voice=True))
            v = audio_of(voice).astype(np.float64) * gv
            m = audio_of(music).astype(np.float64) * gm
        self.assertEqual(len(calls), 1, "the second stem reuses the separation")
        mid = slice(RATE, 3 * RATE)
        rms = lambda a: float(np.sqrt(np.mean(a[mid] ** 2)))  # noqa: E731
        self.assertAlmostEqual(rms(m) / rms(v), 3.0, delta=0.15)


if __name__ == "__main__":
    unittest.main()
