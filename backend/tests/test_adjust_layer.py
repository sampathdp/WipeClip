"""Adjustment layers (effect "adjust"): the look applies to the whole
picture, only inside the layer's time, at its intensity."""

from __future__ import annotations

import os
import subprocess
import tempfile
import unittest

from app.pipeline import editor
from app.pipeline.video import get_ffmpeg_path
from tests.test_focus_export import FPS, H, W, base_plan, frame_at, render


class AdjustLayerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.tmp = tempfile.mkdtemp(prefix="adjust-test-")
        cls.src = os.path.join(cls.tmp, "red.mp4")
        subprocess.run(
            [get_ffmpeg_path(), "-y", "-loglevel", "error", "-f", "lavfi", "-i", f"color=0xc03020:s={W}x{H}:r={FPS}:d=3", "-c:v", "libx264", "-pix_fmt", "yuv420p", cls.src],
            check=True,
        )

    def saturation(self, out: str, t: float) -> int:
        b, g, r = (int(v) for v in frame_at(out, t)[H // 2, W // 2])
        return max(r, g, b) - min(r, g, b)

    def test_black_and_white_between_its_times(self) -> None:
        plan = base_plan(self.src)
        plan.effects.append(editor.PlanEffect(type="adjust", start=1.0, end=2.0, intensity=100, filter="bw", look_intensity=100))
        out = os.path.join(self.tmp, "bw.mp4")
        render(plan, out)
        self.assertGreater(self.saturation(out, 0.5), 80)
        self.assertLess(self.saturation(out, 1.5), 12)
        self.assertGreater(self.saturation(out, 2.5), 80)

    def test_intensity_blends_with_the_picture(self) -> None:
        plan = base_plan(self.src)
        plan.effects.append(editor.PlanEffect(type="adjust", start=0.0, end=3.0, intensity=50, filter="bw", look_intensity=100))
        out = os.path.join(self.tmp, "half.mp4")
        render(plan, out)
        full = self.saturation(out, 0.1)
        self.assertTrue(30 < self.saturation(out, 1.5) < 130, full)

    def test_mix(self) -> None:
        e = editor.PlanEffect(type="adjust", start=0, end=2, intensity=50)
        self.assertEqual(editor.adjust_mix(e), [(0, 0.5), (2, 0.5)])
        e.mix = [(0, 1.0), (2, 0.0)]
        self.assertEqual(editor.adjust_mix(e), [(0, 0.5), (2, 0.0)])
        e.intensity, e.mix = 100, []
        self.assertEqual(editor.adjust_mix(e), [])


if __name__ == "__main__":
    unittest.main()
