"""Visual search's text side (app/pipeline/recognize.py embed_text and
/api/search/*). The model test runs when the text encoder and tokenizer are
in the models folder (downloaded by the app on first use, or by
`python -c "from app.pipeline import recognize; recognize._get_text(print)"`)
and is skipped otherwise.

Run from the backend folder:  python -m unittest tests.test_visual_search
"""

from __future__ import annotations

import base64
import json
import unittest
from pathlib import Path
from unittest import mock

import numpy as np

from app.pipeline import recognize

PROMPTS = Path(__file__).resolve().parents[2] / "src" / "lib" / "editor" / "promptEmbeddings.json"


def unpack(b64: str) -> np.ndarray:
    v = np.frombuffer(base64.b64decode(b64), dtype=np.int8).astype(np.float32) / 127
    return v / np.linalg.norm(v)


class TextIdsTest(unittest.TestCase):
    def test_lower_cased_and_padded_to_64(self) -> None:
        class Tok:
            def encode(self, text: str):
                self.seen = text
                return mock.Mock(ids=list(range(5, 5 + len(text.split()))))

        tok = Tok()
        ids = recognize.text_ids(tok, "  A  Dog   on a BEACH ")
        self.assertEqual(tok.seen, "a dog on a beach")
        self.assertEqual(len(ids), recognize.TEXT_LEN)
        self.assertEqual(ids[:5], [5, 6, 7, 8, 9])
        self.assertTrue(all(i == recognize.PAD_ID for i in ids[5:]))
        long = recognize.text_ids(tok, "word " * 100)
        self.assertEqual(len(long), recognize.TEXT_LEN)


@unittest.skipUnless(recognize.text_ready(), "visual search's text model isn't downloaded")
class TextEmbeddingTest(unittest.TestCase):
    def test_matches_the_build_time_prompt_table(self) -> None:
        """The engine's text side agrees with the table the Studio ships
        (made with the same export's full-precision text model): each
        prompt's embedding is nearest to its own entry for almost all."""
        table = json.loads(PROMPTS.read_text("utf-8"))
        names = list(table["prompts"])
        refs = np.stack([unpack(table["prompts"][n]) for n in names])
        got = np.stack([unpack(b) for b in recognize.embed_text([table["prefix"] + n for n in names])])
        top1 = int(np.sum(np.argmax(got @ refs.T, axis=1) == np.arange(len(names))))
        self.assertGreaterEqual(top1 / len(names), 0.9, f"{top1}/{len(names)}")
        self.assertGreater(float(np.mean(np.sum(got * refs, axis=1))), 0.9)


class SearchApiTest(unittest.TestCase):
    def test_validates_and_answers(self) -> None:
        from fastapi.testclient import TestClient

        from app import main

        with mock.patch.object(main, "LOCAL_MODE", True):
            client = TestClient(main.app)
            status = client.get("/api/search/status").json()
            self.assertIn("ready", status)
            self.assertIn("sizeMb", status)
            for bad in ("x", "[]", json.dumps(["a"] * 9), json.dumps([""]), json.dumps(["x" * 201]), json.dumps([3])):
                self.assertEqual(client.post("/api/search/text", data={"texts": bad}).status_code, 400, bad)
            with mock.patch.object(recognize, "embed_text", lambda texts, progress: ["AA=="] * len(texts)):
                ok = client.post("/api/search/text", data={"texts": json.dumps([" a dog "])})
            self.assertEqual(ok.status_code, 200, ok.text[:200])
            self.assertEqual(ok.json()["embeddings"], ["AA=="])


if __name__ == "__main__":
    unittest.main()
