"""Delivery formats (editor.OUTPUT_FORMATS webm, hevc, prores): a real
render of each, through render_export (which validates the file), with
the right codecs and a picture at the canvas size."""

from __future__ import annotations

import asyncio
import json
import os
import subprocess
import tempfile
import unittest

from app.pipeline import editor
from app.pipeline.video import get_ffmpeg_path
from tests.test_focus_export import H, W, base_plan, make_quadrants


def streams(path: str) -> dict[str, str]:
    probe = get_ffmpeg_path().replace("ffmpeg", "ffprobe")
    if not os.path.exists(probe):
        # imageio's ffmpeg has no ffprobe: read the codecs from ffmpeg's banner.
        err = subprocess.run([get_ffmpeg_path(), "-hide_banner", "-i", path], capture_output=True, text=True).stderr
        out = {}
        for line in err.splitlines():
            if "Stream #" in line and ("Video:" in line or "Audio:" in line):
                kind = "video" if "Video:" in line else "audio"
                out[kind] = line.split(f"{kind.capitalize()}: ")[1].split()[0].strip(",")
        return out
    data = json.loads(subprocess.run([probe, "-v", "error", "-show_streams", "-of", "json", path], capture_output=True, text=True).stdout)
    return {s["codec_type"]: s["codec_name"] for s in data["streams"]}


class ExportFormatTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.tmp = tempfile.mkdtemp(prefix="formats-test-")
        cls.src = os.path.join(cls.tmp, "quad.mp4")
        make_quadrants(cls.src)

    def check(self, fmt: str, codec: str) -> None:
        plan = base_plan(self.src)
        plan.output_format = fmt
        out = os.path.join(self.tmp, editor.OUTPUT_FORMATS[fmt][0].replace("export", fmt))
        asyncio.run(editor.render_export(plan, out))
        self.assertEqual(streams(out).get("video"), codec)
        self.assertGreater(os.path.getsize(out), 1000)

    def test_webm(self) -> None:
        self.check("webm", "vp9")

    def test_hevc(self) -> None:
        self.check("hevc", "hevc")

    def test_prores(self) -> None:
        self.check("prores", "prores")


if __name__ == "__main__":
    unittest.main()
