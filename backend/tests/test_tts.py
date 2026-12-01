"""Text to speech (app/pipeline/tts.py): the script split into sentences
and paragraphs, said in order with pauses, levelled; the endpoint's checks.
The models are replaced by stand-ins, so this runs without them.

Run from the backend folder:  python -m unittest tests.test_tts
"""

from __future__ import annotations

import io
import json
import unittest
import wave
from unittest import mock

import numpy as np
from fastapi.testclient import TestClient

from app import main
from app.pipeline import dub, tts


class FakeVoice:
    """Says each text as a tone, 0.05 s per character."""

    def __init__(self, sample, target="en") -> None:
        self.sample = sample

    def say_all(self, texts, cancelled, progress=lambda v: None):
        out = []
        for t in texts:
            n = int(0.05 * len(t) * dub.VOICE_RATE)
            out.append((0.5 * np.sin(np.arange(n) * 0.05)).astype(np.float32))
        progress(1.0)
        return out, []


def stand_ins():
    return [
        mock.patch.object(tts.speech, "is_ready", lambda m: True),
        mock.patch.object(dub, "separate", lambda mix, p: mix * 0.5),
        mock.patch.object(dub, "FastVoice", FakeVoice),
        mock.patch.object(dub, "Voice", FakeVoice),
    ]


class SentencesTest(unittest.TestCase):
    def test_split(self) -> None:
        got = tts.sentences("Hello there. How are you?\nFine!\n\n  Second   paragraph  ")
        self.assertEqual(got, [["Hello there.", "How are you?", "Fine!"], ["Second paragraph"]])
        self.assertEqual(tts.sentences("  \n\n "), [])


class SpeakTest(unittest.TestCase):
    def test_sentences_said_in_order_with_pauses(self) -> None:
        reference = (0.2 * np.random.default_rng(1).standard_normal((2, 5 * dub.RATE))).astype(np.float32)
        stages: list[str] = []
        patches = stand_ins()
        for p in patches:
            p.start()
        try:
            wav, seconds = tts.speak("One two. Three four five.\n\nSix.", reference, [(0.5, 3.0)], lambda s, v: stages.append(s), "fast", "fr")
        finally:
            for p in patches:
                p.stop()
        chars = len("One two.") + len("Three four five.") + len("Six.")
        expected = 0.05 * chars + tts.SENTENCE_GAP + tts.PARAGRAPH_GAP
        self.assertAlmostEqual(len(wav) / dub.VOICE_RATE, expected, delta=0.01)
        self.assertGreater(seconds, 0)
        self.assertLessEqual(float(np.max(np.abs(wav))), tts.PEAK + 1e-6)
        for s in ("separate", "voice", "speak"):
            self.assertIn(s, stages)

    def test_endpoint(self) -> None:
        reference = (0.2 * np.random.default_rng(2).standard_normal((3 * dub.RATE, 2))).astype("<f4")
        patches = stand_ins()
        for p in patches:
            p.start()
        try:
            with mock.patch.object(main, "LOCAL_MODE", True), TestClient(main.app) as client:
                files = {"audio": ("ref.f32", reference.tobytes(), "application/octet-stream")}
                res = client.post("/api/tts/render", data={"script": "Bonjour à tous.", "target": "fr", "spans": json.dumps([[0, 2]])}, files=files)
                self.assertEqual(res.status_code, 200, res.text)
                with wave.open(io.BytesIO(res.content)) as w:
                    self.assertEqual((w.getnchannels(), w.getframerate()), (1, dub.VOICE_RATE))
                    self.assertGreater(w.getnframes(), 0)
                self.assertIn("X-Sample-Seconds", res.headers)
                bad = client.post("/api/tts/render", data={"script": "Hi.", "target": "pt"}, files=files)
                self.assertEqual(bad.status_code, 400)
                empty = client.post("/api/tts/render", data={"script": "   ", "target": "en"}, files=files)
                self.assertEqual(empty.status_code, 400)
                silent = {"audio": ("ref.f32", np.zeros((3 * dub.RATE, 2), "<f4").tobytes(), "application/octet-stream")}
                self.assertEqual(client.post("/api/tts/render", data={"script": "Hi.", "target": "en"}, files=silent).status_code, 400)
                status = client.get("/api/tts/models?target=de").json()
                self.assertEqual(status["target"], "de")
        finally:
            for p in patches:
                p.stop()


if __name__ == "__main__":
    unittest.main()
