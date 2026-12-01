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


def _hlg_hevc(path: str, size: str = "640x360", seconds: int = 1) -> None:
    """A 10-bit HEVC HLG clip like many phones' default video."""
    subprocess.run(
        [get_ffmpeg_path(), "-y", "-loglevel", "error", "-f", "lavfi", "-i", f"testsrc2=size={size}:rate=30:duration={seconds}",
         "-f", "lavfi", "-i", f"sine=duration={seconds}",
         "-vf", "format=yuv420p10le", "-c:v", "libx265", "-preset", "ultrafast", "-x265-params", "log-level=error:colorprim=bt2020:transfer=arib-std-b67:colormatrix=bt2020nc",
         "-color_primaries", "bt2020", "-color_trc", "arib-std-b67", "-colorspace", "bt2020nc", "-tag:v", "hvc1",
         "-c:a", "aac", "-shortest", path],
        check=True,
    )  # fmt: skip


class PlayableTest(unittest.TestCase):
    def test_probe_reads_colors(self) -> None:
        with tempfile.TemporaryDirectory() as d:
            src = os.path.join(d, "phone.mov")
            _hlg_hevc(src)
            info = editor.probe_media(src)
            self.assertEqual((info.transfer, info.primaries, info.matrix), ("arib-std-b67", "bt2020", "bt2020nc"))
            self.assertTrue(info.hdr)
            self.assertEqual((info.width, info.height), (640, 360))

    def test_color_line_forms(self) -> None:
        def colors(line: str) -> tuple:
            m = editor._COLOR_RE.search(line)
            return m.groups() if m else None

        self.assertEqual(colors("Video: h264 (High), yuv420p(tv, bt709, progressive), 1920x1080"), ("bt709", None, None))
        self.assertEqual(colors("Video: hevc (Main 10), yuv420p10le(tv, bt2020nc/bt2020/smpte2084), 3840x2160"), ("bt2020nc", "bt2020", "smpte2084"))
        self.assertEqual(colors("Video: h264, yuv420p(tv, bt470bg/bt470bg/smpte170m, progressive), 640x480"), ("bt470bg", "bt470bg", "smpte170m"))
        self.assertIsNone(colors("Video: vp9, yuv420p(tv), 640x480"))

    def test_hdr_video_gets_a_tone_mapped_h264_copy(self) -> None:
        with tempfile.TemporaryDirectory() as d, mock.patch.dict(os.environ, {"WIPECLIP_MATTE_DIR": os.path.join(d, "cache")}):
            src = os.path.join(d, "phone.mov")
            _hlg_hevc(src)
            info = editor.probe_media(src)
            out = asyncio.run(proxy.make_playable(src, info))
            self.assertTrue(out.name.startswith("playable-") and "phone" not in out.name)
            text = editor._ffmpeg_info(str(out))
            self.assertIn("Video: h264", text)
            copy = editor.probe_media(str(out))
            self.assertFalse(copy.hdr)
            self.assertEqual(copy.transfer, "bt709")
            self.assertEqual((copy.width, copy.height), (640, 360))  # full size
            self.assertTrue(copy.has_audio)
            self.assertAlmostEqual(copy.duration, info.duration, delta=0.15)
            # Cached, and what the export reads for the HDR original.
            self.assertEqual(asyncio.run(proxy.make_playable(src, info)), out)
            self.assertEqual(asyncio.run(proxy.sdr_source(src, info)), str(out))

    def test_sdr_video_exports_as_it_is(self) -> None:
        info = editor.MediaInfo(width=1920, height=1080, fps=30, duration=1, has_audio=True, transfer="bt709", primaries="bt709", matrix="bt709")
        self.assertEqual(proxy.sdr_filters(info), [])
        self.assertEqual(asyncio.run(proxy.sdr_source("x.mp4", info)), "x.mp4")


if __name__ == "__main__":
    unittest.main()
