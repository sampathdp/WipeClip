"""Repeating layer motions (editor.LOOPS): the export moves, scales and
turns a layer the way overlayFrame() in src/lib/editor/timeline.ts does."""

from __future__ import annotations

import math
import os
import subprocess
import tempfile
import unittest

import numpy as np
from PIL import Image

from app.pipeline import editor
from app.pipeline.video import get_ffmpeg_path
from tests.test_focus_export import FPS, H, W, base_plan, frame_at, render


class OverlayLoopTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.tmp = tempfile.mkdtemp(prefix="loop-test-")
        cls.black = os.path.join(cls.tmp, "black.mp4")
        subprocess.run(
            [get_ffmpeg_path(), "-y", "-loglevel", "error", "-f", "lavfi", "-i", f"color=black:s={W}x{H}:r={FPS}:d=3", "-c:v", "libx264", "-pix_fmt", "yuv420p", cls.black],
            check=True,
        )
        cls.square = os.path.join(cls.tmp, "square.png")
        Image.new("RGBA", (40, 40), (255, 255, 255, 255)).save(cls.square)

    def box(self, loop: str, t: float) -> tuple[float, float, int]:
        """The white square's center (x, y) and width at `t`."""
        plan = base_plan(self.black)
        plan.overlays.append(
            editor.PlanOverlay(image_path=self.square, image_width=40, image_height=40, start=0.0, end=3.0, x=0.5, y=0.5, width=0.25, rotation=0.0, loop=loop)
        )
        out = os.path.join(self.tmp, f"{loop}.mp4")
        if not os.path.exists(out):
            render(plan, out)
        lum = frame_at(out, t).mean(axis=2)
        ys, xs = np.nonzero(lum > 128)
        return float(xs.mean()), float(ys.mean()), int(xs.max() - xs.min() + 1)

    def test_float_moves_up_and_down(self) -> None:
        period, amount = editor.LOOPS["float"]
        _, y_up, _ = self.box("float", period / 4)  # sin = 1: highest
        _, y_down, _ = self.box("float", 3 * period / 4)
        self.assertAlmostEqual(y_down - y_up, 2 * amount * H, delta=2.5)

    def test_pulse_grows_and_shrinks(self) -> None:
        period, amount = editor.LOOPS["pulse"]
        _, _, big = self.box("pulse", period / 4)
        _, _, small = self.box("pulse", 3 * period / 4)
        base = 0.25 * W
        self.assertAlmostEqual(big, base * (1 + amount), delta=3)
        self.assertAlmostEqual(small, base * (1 - amount), delta=3)

    def test_spin_keeps_its_place(self) -> None:
        x, y, _ = self.box("spin", 0.4)
        self.assertAlmostEqual(x, W / 2, delta=2)
        self.assertAlmostEqual(y, H / 2, delta=2)

    def test_heartbeat_matches_preview_curve(self) -> None:
        period, amount = editor.LOOPS["heartbeat"]
        _, _, peak = self.box("heartbeat", 0.1 * period)
        _, _, rest = self.box("heartbeat", 0.7 * period)
        base = 0.25 * W
        self.assertAlmostEqual(peak, base * (1 + amount), delta=3)
        self.assertAlmostEqual(rest, base, delta=3)


if __name__ == "__main__":
    unittest.main()
