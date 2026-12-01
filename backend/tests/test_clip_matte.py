"""Background removal on a main-track clip (editor.py _clip_video_chain with
a matted file; src/lib/editor/matte.ts): the clip's own picture with the
mask from its matted file, rendered with the real ffmpeg and checked pixel
by pixel. Uses a synthetic matted file (no model needed).

Run from the backend folder:  python -m unittest tests.test_clip_matte
"""

from __future__ import annotations

import os
import tempfile
import unittest

from app.pipeline import editor
from tests.test_focus_export import FPS, H, W, base_plan, frame_at, make_quadrants, render
from tests.test_matte import _ffmpeg, make_matted, near, rgb

YELLOW = (255, 255, 0)
RED = (255, 0, 0)
LIME = (0, 255, 0)


def make_matted_until(path: str, until: float, seconds: float = 3.0) -> None:
    """A matted file whose whole frame is the person until `until`, then
    all background - to see that the mask keeps the clip's timing."""
    graph = (
        f"color=magenta:s={W}x{H}:r={FPS}:d={seconds}[p];"
        f"color=white:s={W}x{H}:r={FPS}:d={until}[a];color=black:s={W}x{H}:r={FPS}:d={seconds - until}[b];"
        "[a][b]concat=n=2:v=1:a=0[m];[p][m]vstack,format=yuv420p[v]"
    )
    _ffmpeg("-filter_complex", graph, "-map", "[v]", "-c:v", "libx264", "-crf", "1", "-color_range", "tv", path)


class ClipMatteExportTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.tmp = tempfile.mkdtemp(prefix="clip-matte-test-")
        cls.base = os.path.join(cls.tmp, "quad.mp4")
        make_quadrants(cls.base)
        # The person is the left half of the frame.
        cls.matted = os.path.join(cls.tmp, "matted.mp4")
        make_matted(cls.matted)
        cls.timed = os.path.join(cls.tmp, "timed.mp4")
        make_matted_until(cls.timed, 1.5)

    def frame(self, name: str, t: float = 1.0, plan_kw: dict | None = None, **clip_kw) -> "object":
        plan = base_plan(self.base, **clip_kw)
        plan.background, plan.color = "color", "#ffff00"
        for k, v in (plan_kw or {}).items():
            setattr(plan, k, v)
        out = os.path.join(self.tmp, name)
        render(plan, out)
        return frame_at(out, t)

    def test_remove_shows_the_canvas_behind_the_person(self) -> None:
        f = self.frame("remove.mp4", matte=editor.PlanMatte(path=self.matted, mode="remove"))
        # The clip's own picture (not the matted file's magenta) on the person side.
        self.assertTrue(near(rgb(f, 20, 20), RED), f"person side should be the clip, got {rgb(f, 20, 20)}")
        self.assertTrue(near(rgb(f, W - 20, 20), YELLOW), f"background should be the canvas, got {rgb(f, W - 20, 20)}")
        self.assertTrue(near(rgb(f, W - 20, H - 20), YELLOW), f"background should be the canvas, got {rgb(f, W - 20, H - 20)}")

    def test_blur_keeps_the_clip_opaque(self) -> None:
        f = self.frame("blur.mp4", matte=editor.PlanMatte(path=self.matted, mode="blur", blur=30))
        self.assertTrue(near(rgb(f, 20, 20), RED))
        # The clip's own picture, blurred: lime far from the quadrant edges.
        self.assertTrue(near(rgb(f, W - 20, 20), LIME, 70), f"background should be the blurred clip, got {rgb(f, W - 20, 20)}")

    def test_mask_follows_the_clip_speed(self) -> None:
        m = editor.PlanMatte(path=self.timed, mode="remove")
        # 1x: source 1.0 s (person) at 1.0 s.
        self.assertTrue(near(rgb(self.frame("t1.mp4", matte=m), 20, 20), RED))
        # 2x: source 2.0 s (background) at 1.0 s of the timeline.
        f = self.frame("t2.mp4", matte=m, speed=2.0)
        self.assertTrue(near(rgb(f, 20, 20), YELLOW), f"the mask should play at the clip's speed, got {rgb(f, 20, 20)}")

    def test_with_rounded_frame_both_masks_apply(self) -> None:
        f = self.frame("frame.mp4", matte=editor.PlanMatte(path=self.matted, mode="remove"), plan_kw={"frame_radius": 0.1})
        self.assertTrue(near(rgb(f, 1, 1), YELLOW), f"rounded corner should be cut, got {rgb(f, 1, 1)}")
        self.assertTrue(near(rgb(f, 60, H // 2 - 20), RED))
        self.assertTrue(near(rgb(f, W - 60, H // 2 - 20), YELLOW))

    def test_off_on_zoomed_or_unanalysed_stabilized_clips(self) -> None:
        m = editor.PlanMatte(path=self.matted, mode="remove")
        self.assertFalse(editor.clip_matte_on(editor.PlanClip(source_path="x", source_has_audio=False, source_width=W, source_height=H, start=0, duration=1, matte=m, camera=[(0, 0, 0, 1)])))
        self.assertFalse(editor.clip_matte_on(editor.PlanClip(source_path="x", source_has_audio=False, source_width=W, source_height=H, start=0, duration=1, matte=m, stabilize=50)))
        self.assertTrue(editor.clip_matte_on(editor.PlanClip(source_path="x", source_has_audio=False, source_width=W, source_height=H, start=0, duration=1, matte=m)))

    def test_plan_round_trips_through_json(self) -> None:
        plan = base_plan(self.base, matte=editor.PlanMatte(path=self.matted, mode="blur", blur=40))
        back = editor.plan_from_json(editor.plan_to_json(plan))
        self.assertEqual(back.clips[0].matte, plan.clips[0].matte)


if __name__ == "__main__":
    unittest.main()
