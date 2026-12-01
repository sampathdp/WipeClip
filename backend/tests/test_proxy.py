"""Preview proxies (app/pipeline/proxy.py): a big video's 720p copy, made
once and cached; small videos need none."""

from __future__ import annotations

import asyncio
import os
import subprocess
import tempfile
import unittest
from unittest import mock

from app.pipeline import editor, proxy
from app.pipeline.video import get_ffmpeg_path


class ProxyTest(unittest.TestCase):
    def test_big_video_gets_a_cached_720p_copy(self) -> None:
        with tempfile.TemporaryDirectory() as d, mock.patch.dict(os.environ, {"WIPECLIP_MATTE_DIR": os.path.join(d, "cache")}):
            src = os.path.join(d, "big.mp4")
            subprocess.run(
                [get_ffmpeg_path(), "-y", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=2560x1440:rate=30:duration=2", "-f", "lavfi", "-i", "sine=duration=2",
                 "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", "-shortest", src],
                check=True,
            )  # fmt: skip
            out = asyncio.run(proxy.make_proxy(src, 30))
            info = editor.probe_media(str(out))
            self.assertEqual((info.width, info.height), (1280, 720))
            self.assertAlmostEqual(info.duration, 2.0, delta=0.15)
            self.assertTrue(out.name.startswith("proxy-") and "big" not in out.name)
            mtime = out.stat().st_mtime_ns
            again = asyncio.run(proxy.make_proxy(src, 30))
            self.assertEqual(again, out)
            self.assertGreaterEqual(out.stat().st_mtime_ns, mtime)
            self.assertFalse(any(p.name.endswith(".part") for p in out.parent.iterdir()))

    def test_small_videos_play_as_they_are(self) -> None:
        self.assertFalse(proxy.needs_proxy(1920, 1080))
        self.assertTrue(proxy.needs_proxy(3840, 2160))


if __name__ == "__main__":
    unittest.main()
