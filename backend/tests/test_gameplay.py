"""Gameplay analysis (app/pipeline/gameplay.py): the level-1 evidence the
Gaming Highlights Studio scores. Synthetic pictures and sound only - no
game footage.

Run from the backend folder:  python -m unittest tests.test_gameplay
"""

from __future__ import annotations

import os
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import numpy as np

from app import progress
from app.pipeline import gameplay
from app.pipeline.video import get_ffmpeg_path


def make_clip(path: str, seconds: float = 8.0) -> None:
    """320x180 at 30 fps: a still gray picture with a fixed white "HUD"
    box in the top-left, and a yellow square that starts moving across it at
    4 s; silence, then three short loud bursts from 5 s."""
    ffmpeg = get_ffmpeg_path()
    burst = "if(between(t,5,5.06)+between(t,5.4,5.46)+between(t,5.8,5.86),0.9*sin(2*PI*900*t),0)"
    subprocess.run(
        [ffmpeg, "-v", "error", "-y",
         "-f", "lavfi", "-i", f"color=c=0x505050:s=320x180:r=30:d={seconds}",
         "-f", "lavfi", "-i", f"color=c=yellow:s=40x40:r=30:d={seconds}",
         "-f", "lavfi", "-i", f"aevalsrc='{burst}':s=48000:d={seconds}",
         "-filter_complex",
         "[0]drawbox=x=8:y=8:w=48:h=20:color=white:t=fill[bg];"
         "[bg][1]overlay=x='if(lt(t,4),140,140+(t-4)*40*sin((t-4)*3))':y='70+if(lt(t,4),0,(t-4)*8)'[v]",
         "-map", "[v]", "-map", "2", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", path],
        check=True, stdin=subprocess.DEVNULL,
    )  # fmt: skip


class SoundTest(unittest.TestCase):
    def test_streaming_matches_one_block(self) -> None:
        rng = np.random.default_rng(1)
        samples = (rng.standard_normal(gameplay.AUDIO_RATE * 3) * 0.1).astype(np.float32)
        whole = gameplay.sound_frames(samples)
        f = gameplay.SoundFrames()
        for i in range(0, len(samples), 1234):  # blocks that don't line up with the steps
            f.feed(samples[i : i + 1234])
        parts = f.result()
        for a, b in zip(whole, parts):
            np.testing.assert_allclose(a, b, rtol=1e-5, atol=1e-5)

    def test_low_band_share(self) -> None:
        t = np.arange(gameplay.AUDIO_RATE) / gameplay.AUDIO_RATE
        _, low_boom, _ = gameplay.sound_frames((0.5 * np.sin(2 * np.pi * 80 * t)).astype(np.float32))
        _, low_hiss, _ = gameplay.sound_frames((0.5 * np.sin(2 * np.pi * 3000 * t)).astype(np.float32))
        self.assertGreater(float(np.median(low_boom)), 0.8)
        self.assertLess(float(np.median(low_hiss)), 0.1)

    def test_impulses_need_a_sharp_rise_above_the_floor(self) -> None:
        db = np.full(100, -60.0)
        db[[20, 21, 22]] = -10  # one attack (the next two steps are the same sound)
        db[50] = -10
        db[52] = -10  # 100 ms later, from a quiet step: a second attack
        db[80:90] = np.linspace(-60, -10, 10)  # a slow swell: no attack
        self.assertEqual(gameplay.impulses(db), [1.0, 2.5, 2.6])

    def siren(self, samples: np.ndarray) -> float:
        f = gameplay.SoundFrames()
        f.feed(samples.astype(np.float32))
        db, _, _ = f.result()
        freq, share = f.tones()
        return float(np.median(gameplay.siren_score(freq, share, db)[40:-40]))

    def test_siren_like_glide(self) -> None:
        rate = gameplay.AUDIO_RATE
        t = np.arange(rate * 8) / rate
        rng = np.random.default_rng(2)
        # A wail: 650-1550 Hz and back every 2.5 s, over street noise.
        f = 1100 + 450 * np.sin(2 * np.pi * 0.4 * t)
        wail = 0.4 * np.sin(2 * np.pi * np.cumsum(f) / rate) + 0.03 * rng.standard_normal(len(t))
        self.assertGreater(self.siren(wail), 0.6)
        # A steady tone, a tune of separate notes and noise are not sirens.
        steady = 0.4 * np.sin(2 * np.pi * 1000 * t)
        notes = np.repeat([523, 659, 784, 988, 784, 659], rate // 4)
        notes = np.resize(notes, len(t))
        tune = 0.4 * np.sin(2 * np.pi * np.cumsum(notes) / rate)
        hiss = 0.3 * rng.standard_normal(len(t))
        for name, x in (("steady", steady), ("tune", tune), ("hiss", hiss)):
            self.assertLess(self.siren(x), 0.2, name)

    def test_no_impulses_in_steady_sound(self) -> None:
        self.assertEqual(gameplay.impulses(np.full(200, -20.0)), [])


class PictureTest(unittest.TestCase):
    def test_colorfulness(self) -> None:
        gray = np.full((90, 160, 3), 120, np.uint8)
        vivid = np.zeros((90, 160, 3), np.uint8)
        vivid[:, :80] = (0, 0, 255)
        vivid[:, 80:] = (255, 128, 0)
        self.assertLess(gameplay.colorfulness(gray), 0.01)
        self.assertGreater(gameplay.colorfulness(vivid), 0.6)

    def test_fire_share(self) -> None:
        img = np.full((90, 160, 3), 40, np.uint8)
        img[:45] = (0, 160, 255)  # bright orange (BGR)
        self.assertAlmostEqual(gameplay.fire_share(img), 0.5, places=2)

    def test_camera_shift_is_found_and_taken_out(self) -> None:
        rng = np.random.default_rng(3)
        base = cv2_blur((rng.random((108, 192)) * 255).astype(np.float32))
        moved = np.roll(base, 6, axis=1)
        dx, dy, response = gameplay.camera_shift(base, moved)
        self.assertAlmostEqual(dx, 6, delta=0.5)
        self.assertAlmostEqual(dy, 0, delta=0.5)
        self.assertGreater(response, 0.2)
        left = gameplay.residual_cells(base, moved, dx, dy)
        raw = gameplay.residual_cells(base, moved, 0, 0)
        self.assertLess(float(left.mean()), float(raw.mean()) * 0.3)

    def test_hud_cells_are_the_ones_that_never_change(self) -> None:
        rng = np.random.default_rng(5)
        cells = []
        for _ in range(40):
            c = (rng.random((gameplay.GRID_H, gameplay.GRID_W)) * 40 + 10).astype(np.float32)
            c[0:2, 0:3] = 0.5  # a fixed panel in the corner
            cells.append(c)
        mask = gameplay.hud_mask(cells)
        self.assertTrue(mask[0:2, 0:3].all())
        self.assertEqual(int(mask.sum()), 6)
        self.assertEqual(gameplay.hud_boxes(mask), [[0.0, 0.0, round(3 / 16, 4), round(2 / 9, 4)]])

    def test_a_minimap_that_keeps_changing_a_little_is_hud(self) -> None:
        rng = np.random.default_rng(6)
        cells = []
        for _ in range(40):
            c = (rng.random((gameplay.GRID_H, gameplay.GRID_W)) * 30 + 30).astype(np.float32)  # the world scrolling
            c[6:9, 0:3] = rng.random((3, 3)) * 8  # a map: a dot moving, a few levels of change
            cells.append(c)
        mask = gameplay.hud_mask(cells)
        self.assertTrue(mask[6:9, 0:3].all())
        self.assertEqual(int(mask.sum()), 9)

    def test_no_hud_in_a_mostly_still_picture(self) -> None:
        cells = [np.zeros((gameplay.GRID_H, gameplay.GRID_W), np.float32) for _ in range(40)]
        for c in cells:
            c[4, 8] = 50  # one small busy patch
        self.assertFalse(gameplay.hud_mask(cells).any())

    def test_black_bars_are_found(self) -> None:
        rows = np.full(108, 120.0)
        rows[:12] = 5
        rows[-12:] = 10
        cols = np.full(192, 120.0)
        x, y, w, h = gameplay.content_box(rows, cols)
        self.assertEqual((x, w), (0.0, 1.0))
        self.assertAlmostEqual(y, 12 / 108, places=3)
        self.assertAlmostEqual(h, 84 / 108, places=3)
        self.assertEqual(gameplay.content_box(np.full(108, 120.0), cols), [0.0, 0.0, 1.0, 1.0])
        thin = rows.copy()
        thin[:12], thin[:2] = 120, 5  # a 2-row line isn't a bar
        self.assertEqual(gameplay.content_box(thin, cols)[1], 0.0)
        dark = np.full(108, 5.0)  # a black video isn't all bars
        self.assertEqual(gameplay.content_box(dark, cols), [0.0, 0.0, 1.0, 1.0])
        # Bars aren't HUD panels.
        mask = np.zeros((gameplay.GRID_H, gameplay.GRID_W), bool)
        mask[0, :] = True
        mask[4, 2] = True
        kept = gameplay.in_content(mask, [0.0, 0.12, 1.0, 0.76])
        self.assertFalse(kept[0].any())
        self.assertTrue(kept[4, 2])

    def test_action_centre_follows_the_change(self) -> None:
        c = np.zeros((gameplay.GRID_H, gameplay.GRID_W), np.float32)
        c[6, 12] = 80
        action, cx, cy, spread = gameplay.action_track([c], np.zeros_like(c, bool))
        self.assertAlmostEqual(cx[0], 12.5 / 16, places=3)
        self.assertAlmostEqual(cy[0], 6.5 / 9, places=3)
        self.assertLess(spread[0], 0.01)
        self.assertGreater(action[0], 0)


def cv2_blur(a: np.ndarray) -> np.ndarray:
    import cv2

    return cv2.GaussianBlur(a, (0, 0), 2.0)


class AnalyzeTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.tmp = tempfile.TemporaryDirectory()
        cls.clip = os.path.join(cls.tmp.name, "clip.mp4")
        make_clip(cls.clip)

    @classmethod
    def tearDownClass(cls) -> None:
        cls.tmp.cleanup()

    def setUp(self) -> None:
        self.cache = tempfile.TemporaryDirectory()
        env = mock.patch.dict(os.environ, {"WIPECLIP_GAMEPLAY_DIR": self.cache.name})
        env.start()
        self.addCleanup(env.stop)
        self.addCleanup(self.cache.cleanup)

    def test_evidence_over_time(self) -> None:
        stages: set[str] = set()
        r = gameplay.analyze(self.clip, 320, 180, 8.0, lambda s, v: stages.add(s))
        self.assertEqual(stages, {"scan", "listen"})
        p = r["picture"]
        n = len(p["times"])
        self.assertGreaterEqual(n, 28)  # 4 per second
        for k in ("motion", "action", "camera", "flash", "fire", "color", "luma", "cut", "cx", "cy", "spread"):
            self.assertEqual(len(p[k]), n, k)
        early = [a for t, a in zip(p["times"], p["action"]) if 1 <= t < 3.8]
        late = [a for t, a in zip(p["times"], p["action"]) if 4.5 <= t < 8]
        self.assertLess(max(early), 0.002)
        self.assertGreater(float(np.mean(late)), 0.005)
        # The moving square is right of the frame's left third; the HUD box is not where the action is.
        late_cx = [x for t, x in zip(p["times"], p["cx"]) if 4.5 <= t < 8]
        self.assertGreater(float(np.median(late_cx)), 0.35)
        s = r["sound"]
        self.assertIsNotNone(s)
        self.assertEqual(len([t for t in s["impulses"] if 4.9 <= t <= 6.0]), 3)
        self.assertFalse([t for t in s["impulses"] if t < 4.9])

    def test_cached(self) -> None:
        first = gameplay.analyze(self.clip, 320, 180, 8.0, lambda s, v: None)
        with mock.patch.object(gameplay, "scan_picture", side_effect=AssertionError("measured again")):
            self.assertEqual(gameplay.analyze(self.clip, 320, 180, 8.0, lambda s, v: None), first)

    def test_cancel_stops_decoding(self) -> None:
        def report(stage: str, value: float) -> None:
            raise progress.Cancelled()

        with self.assertRaises(progress.Cancelled):
            gameplay.analyze(self.clip, 320, 180, 8.0, report)
        self.assertFalse(any(os.scandir(self.cache.name)))  # nothing cached from a cancelled run

    def test_thumbnails(self) -> None:
        thumbs = gameplay.thumbnails(self.clip, [5.5, 1, 99])
        self.assertEqual(len(thumbs), 3)
        self.assertTrue(all(v.startswith("data:image/jpeg;base64,") for v in thumbs[:2]))
        self.assertIsNone(thumbs[2])  # past the end



class RoutesTest(unittest.TestCase):
    """POST /api/gameplay/analyze and /api/gameplay/thumbnails."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.tmp = tempfile.TemporaryDirectory()
        cls.clip = os.path.join(cls.tmp.name, "clip.mp4")
        make_clip(cls.clip, 4.0)

    @classmethod
    def tearDownClass(cls) -> None:
        cls.tmp.cleanup()

    def setUp(self) -> None:
        from fastapi.testclient import TestClient

        from app import main

        self.main = main
        self.cache = tempfile.TemporaryDirectory()
        for p in (mock.patch.object(main, "LOCAL_MODE", True), mock.patch.dict(os.environ, {"WIPECLIP_GAMEPLAY_DIR": self.cache.name})):
            p.start()
            self.addCleanup(p.stop)
        self.addCleanup(self.cache.cleanup)
        self.client = TestClient(main.app)

    def test_analyze_a_file_on_disk(self) -> None:
        res = self.client.post("/api/gameplay/analyze", data={"path": self.clip})
        self.assertEqual(res.status_code, 200, res.text[:300])
        body = res.json()
        self.assertEqual(body["version"], gameplay.VERSION)
        self.assertGreater(len(body["picture"]["times"]), 10)

    def test_refuses_what_isnt_a_video_file(self) -> None:
        for path in ("relative.mp4", os.path.join(self.tmp.name, "missing.mp4"), __file__):
            res = self.client.post("/api/gameplay/analyze", data={"path": path})
            self.assertEqual(res.status_code, 400, path)

    def test_not_on_the_cloud_backend(self) -> None:
        with mock.patch.object(self.main, "LOCAL_MODE", False):
            self.assertEqual(self.client.post("/api/gameplay/analyze", data={"path": self.clip}).status_code, 404)
            self.assertEqual(self.client.post("/api/gameplay/thumbnails", data={"path": self.clip, "times": "[1]"}).status_code, 404)

    def test_thumbnails_validate_times(self) -> None:
        ok = self.client.post("/api/gameplay/thumbnails", data={"path": self.clip, "times": "[0.5, 2]"})
        self.assertEqual(ok.status_code, 200, ok.text[:300])
        self.assertEqual(len(ok.json()["thumbs"]), 2)
        for bad in ("[]", "[-1]", '["x"]', json_list(gameplay.MAX_THUMBS + 1)):
            self.assertEqual(self.client.post("/api/gameplay/thumbnails", data={"path": self.clip, "times": bad}).status_code, 400, bad)


def json_list(n: int) -> str:
    return "[" + ",".join("1" for _ in range(n)) + "]"


class StudioVideoExportTest(unittest.TestCase):
    """A video the Gaming Highlights Studio makes (src/lib/editor/reel.ts),
    as the export plan the editor sends: a vertical canvas filled edge to
    edge, a crop that pans with clip keyframes (reframe.ts), a crossfade,
    slow motion as a speed ramp, a look and a zoom on the peak
    (reelTemplates.ts) - rendered with the real ffmpeg and checked."""

    def test_reframed_vertical_video_exports_and_validates(self) -> None:
        from app.pipeline import editor, encoders
        from tests.test_editor_layers import kf
        from tests.test_focus_export import FPS, H, W, frame_at, make_quadrants, render

        tmp = tempfile.mkdtemp(prefix="studio-export-")
        src = os.path.join(tmp, "quad.mp4")
        make_quadrants(src, seconds=4.0)
        cw, ch = 180, 320  # 9:16
        width = (W / H) / (cw / ch)  # the clip's width in canvas widths

        def x_for(u: float) -> float:  # reframe.ts centerOn: source fraction u at the canvas center
            return 0.5 + width * (0.5 - u)

        pan = editor.PlanClip(
            source_path=src, source_has_audio=False, source_width=W, source_height=H, start=0.0, duration=2.0,
            keyframes=[kf(0.0, x=x_for(0.2)), kf(2.0, x=x_for(0.8))], transition="fade", transition_duration=0.3,
        )  # fmt: skip
        slow = editor.PlanClip(
            source_path=src, source_has_audio=False, source_width=W, source_height=H, start=2.0, duration=2.0,
            ramp=[1.0] * 8 + [0.5] * 8 + [1.0] * 8, filter="vibrant", intensity=70.0,
            keyframes=[kf(0.0, x=x_for(0.25)), kf(1.0, x=x_for(0.25), scale=1.12), kf(2.0, x=x_for(0.25))],
        )  # fmt: skip
        plan = editor.ExportPlan(width=cw, height=ch, fps=FPS, with_audio=False, clips=[pan, slow], fit="fill")
        out = os.path.join(tmp, "studio.mp4")
        render(plan, out)
        expected = editor.timeline_duration(plan)
        self.assertGreater(expected, 4.0 - 0.3 + 0.3)  # slow motion outlasts the crossfade
        info = encoders.validate_output(out, duration=expected, width=cw, height=ch, video=True, audio=False, fps=FPS)
        self.assertEqual(info["video"][1:], (cw, ch))

        def top(t: float) -> str:
            b, g, r = (int(v) for v in frame_at(out, t)[ch // 4, cw // 2])
            return "red" if r > 150 and g < 100 else "green" if g > 150 and r < 100 else f"{r},{g},{b}"

        self.assertEqual(top(0.1), "red", "the crop starts on the left of the picture")
        self.assertEqual(top(1.6), "green", "and has panned to the right")



def make_scene(path: str, seconds: float = 8.0) -> None:
    """A synthetic game scene: a textured still background, a fixed map
    panel in the bottom-left corner, a yellow "car" driving left to right,
    and red and blue lights flashing in turn from 4 s."""
    ffmpeg = get_ffmpeg_path()
    graph = (
        f"nullsrc=s=320x180:r=30:d={seconds},geq=lum='128+60*sin(X/7)*cos(Y/5)':cb=128:cr=128,format=yuv420p[bg];"
        f"color=c=0x203040:s=64x48:r=30:d={seconds}[map];"
        f"color=c=yellow:s=24x16:r=30:d={seconds}[car];"
        f"color=c=red:s=12x8:r=30:d={seconds}[red];color=c=blue:s=12x8:r=30:d={seconds}[blue];"
        "[bg][map]overlay=x=6:y=126[a];"
        "[a][car]overlay=x='40+t*28':y=90[b];"
        "[b][red]overlay=x=250:y=20:enable='gte(t,4)*lt(mod(t,0.5),0.25)'[c];"
        "[c][blue]overlay=x=264:y=20:enable='gte(t,4)*gte(mod(t,0.5),0.25)'[v]"
    )
    subprocess.run(
        [ffmpeg, "-v", "error", "-y", "-filter_complex", graph, "-map", "[v]", "-c:v", "libx264", "-crf", "12", "-pix_fmt", "yuv420p", path],
        check=True, stdin=subprocess.DEVNULL,
    )  # fmt: skip


class SceneTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.tmp = tempfile.TemporaryDirectory()
        cls.clip = os.path.join(cls.tmp.name, "scene.mp4")
        make_scene(cls.clip)

    @classmethod
    def tearDownClass(cls) -> None:
        cls.tmp.cleanup()

    def test_light_shares(self) -> None:
        img = np.zeros((100, 100, 3), np.uint8)
        img[:10] = (0, 0, 255)  # red (BGR)
        img[10:30] = (255, 0, 0)  # blue
        img[30:35] = (0, 160, 255)  # orange
        fire, red, blue = gameplay.light_shares(img)
        self.assertAlmostEqual(red, 0.10, places=2)
        self.assertAlmostEqual(blue, 0.20, places=2)
        self.assertAlmostEqual(fire, 0.05, places=2)

    def test_lights_flash_in_the_analysis(self) -> None:
        with tempfile.TemporaryDirectory() as cache, mock.patch.dict(os.environ, {"WIPECLIP_GAMEPLAY_DIR": cache}):
            p = gameplay.analyze(self.clip, 320, 180, 8.0, lambda s, v: None)["picture"]
        before = [max(r, b) for t, r, b in zip(p["times"], p["red"], p["blue"]) if t < 3.8]
        after_r = [r for t, r in zip(p["times"], p["red"]) if t >= 4.2]
        after_b = [b for t, b in zip(p["times"], p["blue"]) if t >= 4.2]
        self.assertEqual(max(before), 0.0)
        self.assertGreater(max(after_r), 0.001)
        self.assertGreater(max(after_b), 0.001)
        self.assertLess(min(after_r), max(after_r) / 2, "red flashes, it isn't on all the time")

    def test_follows_a_subject_both_ways(self) -> None:
        from app.pipeline import track

        # The car at 4 s: x = 40 + 4 * 28 = 152 .. 176 of 320, y 90 .. 106 of 180.
        out = track.track(self.clip, 320, 180, 1.0, 7.0, 4.0, [152 / 320, 90 / 180, 24 / 320, 16 / 180], lambda s, v: None)
        self.assertGreater(out["tracked"], 0.9)
        pairs = [(t, x) for t, x, ok in zip(out["times"], out["cx"], out["ok"]) if ok]
        for t, x in pairs:
            expected = (40 + t * 28 + 12) / 320
            self.assertAlmostEqual(x, expected, delta=0.05, msg=f"at {t}")
        self.assertLess(pairs[0][0], 1.3, "followed backwards to the start")
        self.assertGreater(pairs[-1][0], 6.7, "and forwards to the end")

    def test_track_route_validates(self) -> None:
        from fastapi.testclient import TestClient

        from app import main

        with mock.patch.object(main, "LOCAL_MODE", True):
            client = TestClient(main.app)
            ok = client.post("/api/gameplay/track", data={"path": self.clip, "start": 1, "end": 3, "at": 2, "box": "[0.4, 0.5, 0.08, 0.09]"})
            self.assertEqual(ok.status_code, 200, ok.text[:300])
            for box in ("[0.9, 0.5, 0.2, 0.1]", "[0, 0, 0, 0.1]", "[1]", "x"):
                bad = client.post("/api/gameplay/track", data={"path": self.clip, "start": 1, "end": 3, "at": 2, "box": box})
                self.assertEqual(bad.status_code, 400, box)

    def test_track_route_takes_an_in_memory_video(self) -> None:
        """The editor's motion tracking: a video held in memory is named by
        key, and sent once when the engine asks for it."""
        import tempfile

        from fastapi.testclient import TestClient

        from app import main

        key = "ab" * 16
        form = {"key": key, "start": 1, "end": 3, "at": 2, "box": "[0.4, 0.5, 0.08, 0.09]"}
        with tempfile.TemporaryDirectory() as cache, mock.patch.object(main, "LOCAL_MODE", True):
            stored: dict[str, Path] = {}

            def store(k: str, suffix: str, read) -> Path:
                p = Path(cache) / f"{k}{suffix}"
                p.write_bytes(read())
                stored[k] = p
                return p

            with mock.patch.object(main.matte, "stored_source", lambda k: stored.get(k)), mock.patch.object(main.matte, "store_source", store):
                client = TestClient(main.app)
                first = client.post("/api/gameplay/track", data=form)
                self.assertEqual(first.status_code, 409)
                self.assertEqual(first.json()["detail"]["code"], "need_file")
                with open(self.clip, "rb") as f:
                    sent = client.post("/api/gameplay/track", data=form, files={"file": ("clip.mp4", f, "video/mp4")})
                self.assertEqual(sent.status_code, 200, sent.text[:300])
                again = client.post("/api/gameplay/track", data=form)
                self.assertEqual(again.status_code, 200, "kept after the first hand-over")


if __name__ == "__main__":
    unittest.main()
