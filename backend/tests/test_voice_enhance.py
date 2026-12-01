"""Neural noise removal (app/pipeline/voice_enhance.py) and its place in the
cleaned copy (audio_clean, the default denoiser).

The window/cross-fade/mask plumbing is checked with a stand-in model (a
fixed mask), so it runs everywhere. The model itself (277 MB) is checked
when it's downloaded (WIPECLIP_MODELS_DIR) and skipped otherwise.

Run from the backend folder:  python -m unittest tests.test_voice_enhance
"""

from __future__ import annotations

import asyncio
import os
import tempfile
import unittest
from unittest import mock

import numpy as np

from app.pipeline import audio_clean, speech
from app.pipeline import voice_enhance as ve
from tests.test_audio_mix import RATE, audio_of
from tests.test_cleanup_options import write_wav
from tests.test_echo_background import speech_at


class _FixedMask:
    """Stands in for the model: the same gain in every bin and frame."""

    def __init__(self, gain: float) -> None:
        self.gain = gain
        self.calls = 0

    def run(self, _outputs, feeds):
        self.calls += 1
        frames = feeds["fbank"].shape[1]
        return [np.full((1, frames, 961), self.gain, np.float32)]


def _with(session):
    return mock.patch.object(ve, "_session", lambda: session)


class PlumbingTest(unittest.TestCase):
    def test_strength_is_the_old_reduction_range(self) -> None:
        self.assertAlmostEqual(20 * np.log10(ve.mask_floor(0.0)), -6.0, places=3)
        self.assertAlmostEqual(20 * np.log10(ve.mask_floor(0.5)), -23.0, places=3)
        self.assertAlmostEqual(20 * np.log10(ve.mask_floor(1.0)), -40.0, places=3)

    def test_features_shape(self) -> None:
        x = np.random.default_rng(0).standard_normal(RATE) * 3000
        f = ve.features(x)
        self.assertEqual(f.shape, (1 + (RATE - 1920) // 384, 180))
        self.assertTrue(np.all(np.isfinite(f)))

    def test_a_mask_of_one_gives_the_input_back_across_windows(self) -> None:
        # 25 s: three windows, two cross-fades; stereo, into a memmap.
        rng = np.random.default_rng(1)
        x = (0.3 * rng.standard_normal((25 * RATE + 123, 2))).astype(np.float32)
        with tempfile.TemporaryDirectory() as d:
            out = np.memmap(os.path.join(d, "o.f32"), np.float32, mode="w+", shape=x.shape)
            seen = []
            with _with(_FixedMask(1.0)), mock.patch("app.pipeline.dub._keep"):
                ve.denoise(x, 1.0, seen.append, out=out)
            err = np.abs(np.asarray(out) - x).max()
            del out
        self.assertLess(err, 1e-4)
        self.assertEqual(seen[-1], 1.0)
        self.assertTrue(all(a <= b for a, b in zip(seen, seen[1:])))

    def test_the_floor_limits_how_far_a_bin_goes_down(self) -> None:
        x = (0.3 * np.random.default_rng(2).standard_normal((3 * RATE, 1))).astype(np.float32)
        with _with(_FixedMask(0.0)), mock.patch("app.pipeline.dub._keep"):
            y = ve.denoise(x, 0.5)
        np.testing.assert_allclose(y, x * ve.mask_floor(0.5), atol=1e-4)

    def test_short_and_empty_input(self) -> None:
        with _with(_FixedMask(1.0)), mock.patch("app.pipeline.dub._keep"):
            short = np.full((500, 1), 0.1, np.float32)  # under one 40 ms frame
            self.assertEqual(ve.denoise(short, 1.0).shape, short.shape)
            self.assertEqual(ve.denoise(np.zeros((0, 2), np.float32), 1.0).shape, (0, 2))


    def test_loudness_is_evened_out_on_the_staged_path_too(self) -> None:
        # A clip's "Clean up audio" asks for -16 LUFS; the model's path (here
        # the repair stage, which takes the same path) must keep doing it.
        with tempfile.TemporaryDirectory() as d:
            src = os.path.join(d, "quiet.wav")
            write_wav(src, 0.05 * speech_at(6.0))
            out = os.path.join(d, "out.m4a")
            gain = asyncio.run(audio_clean.clean_audio(src, out, 0, 6, 0.0, True, repair=True))
            measured = audio_clean._loudness(out, "anull")
        self.assertEqual(gain, 1.0)
        assert measured is not None
        lufs, peak = measured
        self.assertTrue(abs(lufs - audio_clean.TARGET_LUFS) < 1.0 or peak > audio_clean.TRUE_PEAK_DB - 0.6, (lufs, peak))


class _FakeRestorer:
    """Stands in for the restoration model: the vocoder says a constant."""

    class _Predictor:
        def run(self, _outputs, feeds):
            return [np.zeros((1, feeds["input_features"].shape[1], 1024), np.float32)]

    class _Vocoder:
        def __init__(self) -> None:
            self.calls = 0

        def run(self, _outputs, feeds):
            self.calls += 1
            return [np.full((1, feeds["features"].shape[1] * 960), 0.5, np.float32)]

    def __init__(self) -> None:
        self.sessions = (self._Predictor(), self._Vocoder())


class RestorePlumbingTest(unittest.TestCase):
    def test_features_shape(self) -> None:
        x = 0.1 * np.random.default_rng(4).standard_normal(16000)
        f = ve.w2v_features(x)
        self.assertEqual(f.shape, (1, (1 + (16000 - 400) // 160) // 2, 160))
        # Normalized per bin over time.
        flat = f[0].reshape(-1, 2, 80).reshape(-1, 80)
        np.testing.assert_allclose(flat.mean(axis=0), 0, atol=1e-3)

    def test_windows_join_without_gaps_or_steps(self) -> None:
        # 23 s: three windows. The stand-in says 0.5 at the file's peak 0.9,
        # so every sample comes back as 0.5 / (0.9 / peak).
        rng = np.random.default_rng(5)
        x = (0.2 * rng.standard_normal((23 * RATE + 77, 2))).astype(np.float32)
        fake = _FakeRestorer()
        seen = []
        with mock.patch.object(ve, "_restorer", lambda: fake.sessions), mock.patch("app.pipeline.dub._keep"):
            y = ve.restore(x, seen.append)
        expected = 0.5 * float(np.max(np.abs(x))) / 0.9
        self.assertEqual(y.shape, x.shape)
        np.testing.assert_allclose(y, expected, rtol=1e-5)
        self.assertEqual(fake.sessions[1].calls, 3)
        self.assertEqual(seen[-1], 1.0)

    def test_silence_stays_silent(self) -> None:
        with mock.patch.object(ve, "_restorer", lambda: _FakeRestorer().sessions):
            y = ve.restore(np.zeros((RATE, 1), np.float32))
        self.assertFalse(np.any(y))

@unittest.skipUnless(speech.is_ready(ve.DENOISER), "the voice model isn't downloaded (WIPECLIP_MODELS_DIR)")
class ModelTest(unittest.TestCase):
    """The real model on speech in noise it hasn't seen."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.dir = tempfile.TemporaryDirectory()
        voice = speech_at(10.0)
        voice = 0.25 * voice / np.max(np.abs(voice))
        rng = np.random.default_rng(3)
        # Babble-like, not steady: noise bursts with a moving spectrum, plus hum.
        t = np.arange(len(voice)) / RATE
        noise = rng.standard_normal(len(voice)) * (0.5 + 0.5 * np.sin(2 * np.pi * 0.7 * t) ** 2)
        noise = np.convolve(noise, np.ones(8) / 8, mode="same") + 0.3 * np.sin(2 * np.pi * 50 * t)
        noise *= np.sqrt(np.mean(voice**2) / np.mean(noise**2)) / 10 ** (5 / 20)  # 5 dB SNR
        cls.voice, cls.noise = voice, noise
        cls.src = os.path.join(cls.dir.name, "noisy.wav")
        write_wav(cls.src, voice + noise)

    @classmethod
    def tearDownClass(cls) -> None:
        cls.dir.cleanup()

    def _snr(self, path: str) -> float:
        """Voice-to-rest ratio of a cleaned copy, dB, against the clean voice
        through the same chain (high-pass, AAC), so only the noise counts."""
        y = audio_of(path).astype(np.float64)
        n = min(len(y), len(self.reference))
        y, v = y[:n], self.reference[:n]
        a = np.dot(y, v) / np.dot(v, v)
        return float(10 * np.log10(np.sum((a * v) ** 2) / np.sum((y - a * v) ** 2)))

    @classmethod
    def _reference(cls) -> None:
        clean = os.path.join(cls.dir.name, "voice.wav")
        write_wav(clean, cls.voice)
        out = os.path.join(cls.dir.name, "voice.m4a")
        asyncio.run(audio_clean.clean_audio(clean, out, 0, 10, 0.0, False))
        cls.reference = audio_of(out).astype(np.float64)

    def test_noise_comes_out_and_the_copy_lines_up(self) -> None:
        self._reference()
        out = os.path.join(self.dir.name, "clean.m4a")
        stages = []
        asyncio.run(audio_clean.clean_audio(self.src, out, 0, 10, 0.8, False, report=lambda s, v: stages.append(s)))
        self.assertIn("denoise", stages)
        y = audio_of(out).astype(np.float64)
        self.assertAlmostEqual(len(y) / RATE, 10.0, delta=0.025)
        # Timing: the best match against the voice is at lag 0.
        n = min(len(y), len(self.reference))
        y, v = y[:n], self.reference[:n]
        lags = range(-48, 49)
        corr = [np.dot(v[max(0, k) : n + min(0, k)], y[max(0, -k) : n - max(0, k)]) for k in lags]
        self.assertEqual(lags[int(np.argmax(corr))], 0)
        # From 5 dB (measured: about 11 dB on this synthetic, moving noise;
        # the real-speech benchmark is in docs/desktop/AUDIO.md).
        self.assertGreater(self._snr(out), 9.0)

    def test_it_beats_the_basic_denoiser(self) -> None:
        self._reference()
        neural = os.path.join(self.dir.name, "neural.m4a")
        basic = os.path.join(self.dir.name, "basic.m4a")
        stages = []
        asyncio.run(audio_clean.clean_audio(self.src, neural, 0, 10, 0.8, False))
        asyncio.run(audio_clean.clean_audio(self.src, basic, 0, 10, 0.8, False, report=lambda s, v: stages.append(s), denoiser="basic"))
        self.assertNotIn("denoise", stages)
        self.assertAlmostEqual(len(audio_of(basic)) / RATE, 10.0, delta=0.025)
        self.assertGreater(self._snr(neural), self._snr(basic) + 3.0)


@unittest.skipUnless(speech.is_ready(ve.RESTORER), "the restoration model isn't downloaded (WIPECLIP_MODELS_DIR)")
class RestoreModelTest(unittest.TestCase):
    """The real restoration model: noise gone, timing kept."""

    def test_the_restored_copy_is_clean_and_lines_up(self) -> None:
        voice = speech_at(10.0)
        voice = 0.25 * voice / np.max(np.abs(voice))
        noise = 0.02 * np.random.default_rng(6).standard_normal(len(voice))
        with tempfile.TemporaryDirectory() as d:
            src = os.path.join(d, "noisy.wav")
            write_wav(src, voice + noise)
            out = os.path.join(d, "restored.m4a")
            stages = set()
            # `echo` is skipped with `restore` (the model takes echo out itself).
            asyncio.run(audio_clean.clean_audio(src, out, 0, 10, 0.8, False, echo=2, restore=True, report=lambda s, v: stages.add(s)))
            y = audio_of(out).astype(np.float64)
        self.assertIn("restore", stages)
        self.assertNotIn("echo", stages)
        self.assertNotIn("denoise", stages)
        self.assertAlmostEqual(len(y) / RATE, 10.0, delta=0.025)
        # Timing: loudness envelopes (1 ms) line up within 3 ms. The waveform
        # is new, so its phase can't be compared.
        hop = RATE // 1000
        env = lambda x: np.log(np.sqrt((x[: len(x) // hop * hop].reshape(-1, hop) ** 2).mean(1)) + 1e-4)  # noqa: E731
        a, b = env(voice), env(y[: len(voice)])
        n = min(len(a), len(b))
        a, b = a[:n], b[:n]
        lags = range(-20, 21)
        corr = [np.corrcoef(a[max(0, k) : n + min(0, k)], b[max(0, -k) : n - max(0, k)])[0, 1] for k in lags]
        self.assertLessEqual(abs(lags[int(np.argmax(corr))]), 3)
        # The hiss in the pauses is gone: at least 15 dB quieter there.
        fr = RATE // 50
        k = min(len(voice), len(y)) // fr
        ev = (voice[: k * fr].reshape(k, fr) ** 2).mean(1)
        pauses = ev < ev.max() * 1e-4
        self.assertGreater(pauses.sum(), 10)
        before = (noise[: k * fr].reshape(k, fr) ** 2).mean(1)[pauses].mean()
        after = (y[: k * fr].reshape(k, fr) ** 2).mean(1)[pauses].mean()
        self.assertLess(10 * np.log10(after / before), -15)


if __name__ == "__main__":
    unittest.main()
