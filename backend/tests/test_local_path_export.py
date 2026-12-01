"""End to end through the HTTP endpoints, as the desktop app calls its
engine: one video named by path (it stays on disk), one uploaded, then a
real export render and a probe by path. Tickets are mocked; everything
else (probing, screening, rendering) runs for real.

Run from the backend folder:  python -m unittest tests.test_local_path_export
"""

from __future__ import annotations

import hashlib
import json
import os
import subprocess
import tempfile
import unittest
from unittest import mock

import numpy as np

from fastapi.testclient import TestClient

from app import main
from app.pipeline.video import get_ffmpeg_path


def make_video(path: str, color: str, seconds: float = 2.0) -> None:
    subprocess.run(
        [get_ffmpeg_path(), "-y", "-loglevel", "error", "-f", "lavfi", "-i", f"color={color}:s=320x180:r=30:d={seconds}",
         "-c:v", "libx264", "-pix_fmt", "yuv420p", path],
        check=True,
    )


def project(sources: int) -> dict:
    look = {"filter": "original", "intensity": 100, "adjust": {k: 0 for k in (
        "brightness", "contrast", "saturation", "exposure", "temperature", "tint", "highlights", "shadows", "sharpness", "blur")} | {"opacity": 100}}
    clip = {"start": 0, "end": 1, "freeze": None, "reverse": False, "crop": {"x": 0, "y": 0, "w": 1, "h": 1}, "transition": None,
            "speed": 1, "volume": 1, "transform": {"x": 0.5, "y": 0.5, "scale": 1, "rotation": 0}, "look": look}
    return {
        "canvas": {"aspect": "original", "fit": "fit", "background": {"type": "color", "color": "#000000", "color2": "#000000"}},
        "clips": [{**clip, "source": i} for i in range(sources)],
        "overlays": [], "audio": [], "effects": [],
    }


class LocalPathExportTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.dir = tempfile.TemporaryDirectory()
        cls.on_disk = os.path.join(cls.dir.name, "on disk.mp4")
        cls.uploaded = os.path.join(cls.dir.name, "uploaded.mp4")
        make_video(cls.on_disk, "red")
        make_video(cls.uploaded, "blue")

    @classmethod
    def tearDownClass(cls) -> None:
        cls.dir.cleanup()

    def setUp(self) -> None:
        self.patches = [
            mock.patch.object(main, "LOCAL_MODE", True),
            mock.patch.object(main.tickets, "claim", mock.AsyncMock()),
            mock.patch.object(main.tickets, "refund", mock.AsyncMock()),
        ]
        for p in self.patches:
            p.start()
        self.client = TestClient(main.app)

    def tearDown(self) -> None:
        for p in reversed(self.patches):
            p.stop()

    def export(self, data: dict, files: list, proj_data: dict | None = None, **ticket) -> object:
        proj = json.dumps(proj_data or project(2))
        job = {"projectHash": hashlib.sha256(proj.encode()).hexdigest(), "resolution": "720p", "branding": False, "compact": False, **ticket}
        with mock.patch.object(main.tickets, "verify", return_value=job):
            return self.client.post("/api/video/export", data={"ticket": "t", "project": proj, **data}, files=files)

    def test_export_mixes_paths_and_uploads_in_order(self) -> None:
        with open(self.uploaded, "rb") as up:
            res = self.export({"source_paths": json.dumps([self.on_disk, None])}, [("sources", ("uploaded.mp4", up, "video/mp4"))])
        self.assertEqual(res.status_code, 200, res.text[:300])
        out = os.path.join(self.dir.name, "out.mp4")
        with open(out, "wb") as f:
            f.write(res.content)
        # Two 1 s clips: about 2 s of video, first red (the path), then blue.
        frame = lambda t: subprocess.run(  # noqa: E731
            [get_ffmpeg_path(), "-loglevel", "error", "-ss", str(t), "-i", out, "-frames:v", "1", "-vf", "scale=1:1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
            capture_output=True, check=True,
        ).stdout
        r, _, b = frame(0.5)
        self.assertGreater(r, 150)
        self.assertLess(b, 80)
        r, _, b = frame(1.5)
        self.assertLess(r, 80)
        self.assertGreater(b, 150)
        self.assertTrue(os.path.exists(self.on_disk), "the file on disk is left in place")

    def test_a_size_above_the_video_is_scaled_up(self) -> None:
        # A 320x180 video exported at 1080p comes out 1920x1080, not 320x180:
        # the size the user picks is the size they get.
        res = self.export({"source_paths": json.dumps([self.on_disk])}, [], project(1), resolution="1080p")
        self.assertEqual(res.status_code, 200, res.text[:300])
        out = os.path.join(self.dir.name, "up.mp4")
        with open(out, "wb") as f:
            f.write(res.content)
        info = subprocess.run([get_ffmpeg_path(), "-hide_banner", "-i", out], capture_output=True, text=True).stderr
        self.assertIn("1920x1080", info)

    def test_hdr_video_exports_tone_mapped(self) -> None:
        # A phone's default video (10-bit HEVC, HLG) read as is comes out
        # grey and flat; the export reads the tone mapped copy the editor
        # plays instead, so both show the same colors.
        src = os.path.join(self.dir.name, "phone.mov")
        subprocess.run(
            [get_ffmpeg_path(), "-y", "-loglevel", "error", "-f", "lavfi", "-i", "color=0xC08040:s=320x180:r=30:d=1",
             "-vf", "format=yuv420p10le", "-c:v", "libx265", "-preset", "ultrafast",
             "-x265-params", "log-level=error:colorprim=bt2020:transfer=arib-std-b67:colormatrix=bt2020nc", "-tag:v", "hvc1", src],
            check=True,
        )  # fmt: skip

        def pixel(path: str) -> np.ndarray:
            raw = subprocess.run(
                [get_ffmpeg_path(), "-loglevel", "error", "-ss", "0.5", "-i", path, "-frames:v", "1", "-vf", "scale=1:1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
                capture_output=True, check=True,
            ).stdout  # fmt: skip
            return np.frombuffer(raw, np.uint8).astype(int)

        with mock.patch.dict(os.environ, {"WIPECLIP_MATTE_DIR": os.path.join(self.dir.name, "cache")}):
            res = self.export({"source_paths": json.dumps([src])}, [], project(1))
            self.assertEqual(res.status_code, 200, res.text[:300])
            out = os.path.join(self.dir.name, "hdr.mp4")
            with open(out, "wb") as f:
                f.write(res.content)
            copy = main.proxy.playable_path(src)
            self.assertTrue(copy.is_file(), "the export made the playable copy")
            self.assertLess(np.abs(pixel(out) - pixel(str(copy))).max(), 8)
            self.assertGreater(np.abs(pixel(out) - pixel(src)).max(), 15, "not read as is")

    def test_export_rejects_mismatched_lists(self) -> None:
        res = self.export({"source_paths": json.dumps([self.on_disk, None])}, [])
        self.assertEqual(res.status_code, 400)

    def test_a_file_cut_into_many_parts_exports(self) -> None:
        # One voice note cut into 15 pieces (pauses removed) failed with
        # "Invalid project data": parts were capped like files, at 12.
        wav = os.path.join(self.dir.name, "voice note.wav")
        subprocess.run(
            [get_ffmpeg_path(), "-y", "-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=44100:duration=4", wav],
            check=True,
        )
        parts = [{"audio": 0, "start": i * 0.06, "offset": i * 0.2, "duration": 0.05, "volume": 1, "fadeIn": 0.01, "fadeOut": 0.01} for i in range(15)]
        with open(wav, "rb") as f:
            res = self.export({"source_paths": json.dumps([self.on_disk])}, [("audios", ("voice note.wav", f, "audio/wav"))], project(1) | {"audio": parts})
        self.assertEqual(res.status_code, 200, res.text[:300])

    def test_a_list_over_its_limit_says_so(self) -> None:
        proj = project(1) | {"effects": [{"type": "shake", "start": 0, "end": 0.5}] * 31}
        res = self.export({"source_paths": json.dumps([self.on_disk])}, [], proj)
        self.assertEqual(res.status_code, 400)
        self.assertIn("This project has 31 effects; up to 30 can be exported together.", res.text)

    def test_export_rejects_missing_path(self) -> None:
        res = self.export({"source_paths": json.dumps([self.on_disk, os.path.join(self.dir.name, "gone.mp4")])}, [])
        self.assertEqual(res.status_code, 400)
        self.assertIn("moved or deleted", res.text)

    def test_export_takes_audio_over_the_cloud_cap(self) -> None:
        # Voice translation's WAVs run past the cloud's 50 MB per-audio cap
        # after five minutes; the engine has to take them (cap shrunk here so
        # the test file stays small).
        wav = os.path.join(self.dir.name, "English voice.wav")
        subprocess.run(
            [get_ffmpeg_path(), "-y", "-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=44100:duration=2",
             "-ac", "2", wav],
            check=True,
        )
        proj = project(1) | {"audio": [{"audio": 0, "start": 0, "offset": 0, "duration": 1, "volume": 1, "fadeIn": 0, "fadeOut": 0}]}
        with mock.patch.object(main, "EDITOR_MAX_AUDIO_BYTES", 1024), open(wav, "rb") as f:
            res = self.export(
                {"source_paths": json.dumps([self.on_disk])}, [("audios", ("English voice.wav", f, "audio/wav"))], proj
            )
        self.assertEqual(res.status_code, 200, res.text[:300])

    def test_layers_keep_standard_colour_range(self) -> None:
        # ffmpeg 9 tagged exports with a text layer as full range with an RGB
        # matrix, which players that trust the tag show in the wrong colours.
        png = os.path.join(self.dir.name, "layer.png")
        subprocess.run([get_ffmpeg_path(), "-y", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=white:s=200x40,format=rgba", "-frames:v", "1", png], check=True)
        proj = project(2) | {"overlays": [{"image": 0, "start": 0.2, "end": 1.8, "x": 0.5, "y": 0.8, "width": 0.4, "rotation": 0, "opacity": 1, "animIn": "none", "animOut": "none"}]}
        with open(png, "rb") as f:
            res = self.export({"source_paths": json.dumps([self.on_disk, self.on_disk])}, [("overlays", ("layer.png", f, "image/png"))], proj)
        self.assertEqual(res.status_code, 200, res.text[:300])
        out = os.path.join(self.dir.name, "layered.mp4")
        with open(out, "wb") as f:
            f.write(res.content)
        info = subprocess.run([get_ffmpeg_path(), "-hide_banner", "-i", out], capture_output=True, text=True).stderr
        video = next(line for line in info.splitlines() if "Video:" in line)
        self.assertIn("yuv420p(progressive)", video)

    def test_project_sent_as_a_file(self) -> None:
        # Over the upload parser's 1 MB cap on form fields, which a long
        # project can pass; as a file part it has no such cap.
        proj = project(2) | {"padding": "x" * (1100 * 1024)}
        text = json.dumps(proj)
        job = {"projectHash": hashlib.sha256(text.encode()).hexdigest(), "resolution": "720p", "branding": False, "compact": False}
        data = {"ticket": "t", "source_paths": json.dumps([self.on_disk, self.on_disk])}
        with mock.patch.object(main.tickets, "verify", return_value=job):
            res = self.client.post("/api/video/export", data=data, files=[("project_file", ("project.json", text.encode(), "application/json"))])
            self.assertEqual(res.status_code, 200, res.text[:300])
            self.assertEqual(self.client.post("/api/video/export", data=data).status_code, 400)

    def test_plan_length_from_the_ticket(self) -> None:
        paths = {"source_paths": json.dumps([self.on_disk, self.on_disk])}
        # Free plan: 1 s allowed, the 2 s edit is refused with an upgrade.
        res = self.export(paths, [], maxSeconds=1)
        self.assertEqual(res.status_code, 403, res.text[:300])
        self.assertEqual(res.json()["detail"]["code"], "plan_required")
        # Paid plan: no limit, past the old 10-minute cap.
        with mock.patch.object(main, "MAX_VIDEO_DURATION_SECONDS", 1.0):
            self.assertEqual(self.export(paths, [], maxSeconds=None).status_code, 200)
            # A ticket from before plans set a length keeps the old cap.
            self.assertEqual(self.export(paths, []).status_code, 403)

    def test_keep_output_leaves_the_file_on_disk(self) -> None:
        folder = os.path.join(self.dir.name, "exports")
        with mock.patch.dict(os.environ, {"WIPECLIP_EXPORTS_DIR": folder}):
            res = self.export({"source_paths": json.dumps([self.on_disk, self.on_disk]), "keep_output": "true"}, [])
        self.assertEqual(res.status_code, 200, res.text[:300])
        body = res.json()
        self.assertEqual(os.path.dirname(body["path"]), folder)
        self.assertEqual(os.path.getsize(body["path"]), body["size"])
        self.assertEqual(body["type"], "video/mp4")

    def test_unchanged_files_are_checked_once(self) -> None:
        main._local_checks.clear()
        paths = {"source_paths": json.dumps([self.on_disk, self.on_disk])}
        with mock.patch.object(main.moderation, "screen_video", wraps=main.moderation.screen_video) as screen:
            self.assertEqual(self.export(paths, []).status_code, 200)
            self.assertEqual(self.export(paths, []).status_code, 200)
        self.assertEqual(screen.call_count, 1)

    def test_sound_decoded_from_disk(self) -> None:
        wav = os.path.join(self.dir.name, "tone.wav")
        subprocess.run(
            [get_ffmpeg_path(), "-y", "-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=44100:duration=2", "-ac", "2", wav],
            check=True,
        )
        res = self.client.post("/api/audio/decode", data={"path": wav, "rate": "16000", "channels": "2"})
        self.assertEqual(res.status_code, 200, res.text[:300])
        self.assertAlmostEqual(len(res.content) / 4 / 2 / 16000, 2.0, delta=0.05)
        res = self.client.post("/api/audio/peaks", data={"path": wav})
        self.assertEqual(res.status_code, 200, res.text[:300])
        peaks = np.frombuffer(res.content, np.float32)
        self.assertAlmostEqual(len(peaks), 100, delta=2)
        self.assertGreater(float(peaks.min()), 0.05)
        # A video without sound has nothing to decode.
        self.assertEqual(self.client.post("/api/audio/decode", data={"path": self.on_disk}).status_code, 400)
        self.assertEqual(self.client.post("/api/audio/decode", data={"path": wav, "rate": "12345"}).status_code, 400)

    def test_probe_by_path(self) -> None:
        res = self.client.post("/api/video/probe", data={"path": self.on_disk})
        self.assertEqual(res.status_code, 200, res.text[:300])
        self.assertEqual(res.headers["X-Video-Width"], "320")


if __name__ == "__main__":
    unittest.main()
