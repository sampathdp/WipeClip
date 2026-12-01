"""Video links (app/pipeline/fetch.py): which links are refused before any
request, where redirects may go, what counts as a video file, and that
nothing partial is left behind. No network: responses are made up.

Run from the backend folder:  python -m unittest tests.test_fetch
"""

from __future__ import annotations

import email.message
import io
import os
import tempfile
import unittest
import urllib.error
from unittest import mock

from app import progress
from app.pipeline import fetch


class Response(io.BytesIO):
    def __init__(self, body: bytes, url: str, ctype: str, length: bool = True) -> None:
        super().__init__(body)
        self.headers = email.message.Message()
        self.headers["Content-Type"] = ctype
        if length:
            self.headers["Content-Length"] = str(len(body))
        self._url = url

    def geturl(self) -> str:
        return self._url


def redirect(url: str, to: str) -> urllib.error.HTTPError:
    h = email.message.Message()
    h["Location"] = to
    return urllib.error.HTTPError(url, 302, "Found", h, None)


def status(url: str, code: int) -> urllib.error.HTTPError:
    return urllib.error.HTTPError(url, code, "x", email.message.Message(), None)


class CheckTest(unittest.TestCase):
    def test_refused_before_any_request(self) -> None:
        for url, code in [
            ("http://example.com/a.mp4", "invalid"),
            ("ftp://example.com/a.mp4", "invalid"),
            ("example.com/a.mp4", "invalid"),
            ("https://user:pw@example.com/a.mp4", "invalid"),
            ("https://www.youtube.com/watch?v=abc", "video_site"),
            ("https://youtu.be/abc", "video_site"),
            ("https://m.twitch.tv/videos/1", "video_site"),
            ("https://clips.twitch.tv/x", "video_site"),
        ]:
            with self.assertRaises(fetch.FetchError) as ctx:
                fetch.check_url(url)
            self.assertEqual(ctx.exception.code, code, url)
        # A look-alike isn't a video site.
        self.assertEqual(fetch.check_url("https://notyoutube.com/a.mp4").hostname, "notyoutube.com")

    def test_private_addresses(self) -> None:
        for host in ("127.0.0.1", "localhost", "10.0.0.5", "192.168.1.2", "169.254.1.1", "::1"):
            with self.assertRaises(fetch.FetchError) as ctx:
                fetch.public_host(host, 443)
            self.assertEqual(ctx.exception.code, "private", host)
        with mock.patch.object(fetch.socket, "getaddrinfo", return_value=[(2, 1, 6, "", ("93.184.215.14", 443))]):
            fetch.public_host("example.com", 443)  # public: fine

    def test_names(self) -> None:
        self.assertEqual(fetch._suffix("/v/My%20Clip.MP4", ""), ".mp4")
        self.assertEqual(fetch._suffix("/download", "video/webm"), ".webm")
        self.assertIsNone(fetch._suffix("/download", "text/plain"))
        self.assertEqual(fetch._name("/v/../../evil:name?.mp4", ".mp4"), "evilname.mp4")
        self.assertEqual(fetch._name("/", ".mkv"), "video.mkv")


class FetchTest(unittest.TestCase):
    def setUp(self) -> None:
        self.dir = tempfile.TemporaryDirectory()
        for p in (mock.patch.dict(os.environ, {"WIPECLIP_DOWNLOADS_DIR": self.dir.name}), mock.patch.object(fetch, "public_host", lambda h, p: None)):
            p.start()
            self.addCleanup(p.stop)
        self.addCleanup(self.dir.cleanup)
        self.seen: list[tuple[int, int | None]] = []

    def run_fetch(self, url: str, ok: bool = True) -> dict:
        return fetch.fetch(url, lambda d, t: self.seen.append((d, t)), lambda path: ok)

    def files(self) -> list[str]:
        return sorted(os.listdir(self.dir.name))

    def test_downloads_a_video_file(self) -> None:
        body = b"\0" * (3 * fetch.CHUNK + 5)
        with mock.patch.object(fetch, "_open", return_value=Response(body, "https://cdn.example.com/clips/run.mp4", "video/mp4")):
            out = self.run_fetch("https://cdn.example.com/clips/run.mp4")
        self.assertEqual(out["name"], "run.mp4")
        self.assertEqual(out["size"], len(body))
        self.assertTrue(os.path.isfile(out["path"]))
        self.assertEqual(os.path.dirname(out["path"]), self.dir.name)
        self.assertEqual(self.seen[-1], (len(body), len(body)))

    def test_follows_redirects_but_checks_each(self) -> None:
        calls = iter([redirect("https://a.example/x", "https://b.example/v.webm"), Response(b"data", "https://b.example/v.webm", "video/webm")])

        def opened(url: str):
            item = next(calls)
            if isinstance(item, Exception):
                raise item
            return item

        with mock.patch.object(fetch, "_open", side_effect=opened):
            self.assertEqual(self.run_fetch("https://a.example/x")["name"], "v.webm")
        for to, code in (("http://b.example/v.mp4", "invalid"), ("https://www.youtube.com/v", "video_site")):
            with mock.patch.object(fetch, "_open", side_effect=redirect("https://a.example/x", to)), self.assertRaises(fetch.FetchError) as ctx:
                self.run_fetch("https://a.example/x")
            self.assertEqual(ctx.exception.code, code)
        with mock.patch.object(fetch, "_open", side_effect=redirect("https://a.example/x", "https://a.example/x")), self.assertRaises(fetch.FetchError):
            self.run_fetch("https://a.example/x")  # a loop

    def test_refuses_what_isnt_a_video_file(self) -> None:
        for resp, code in [
            (Response(b"<html>", "https://e.example/watch", "text/html"), "page"),
            (Response(b"#EXTM3U", "https://e.example/live.m3u8", "application/vnd.apple.mpegurl"), "stream"),
            (Response(b"x", "https://e.example/a.zip", "application/zip"), "not_video"),
        ]:
            with mock.patch.object(fetch, "_open", return_value=resp), self.assertRaises(fetch.FetchError) as ctx:
                self.run_fetch("https://e.example/a")
            self.assertEqual(ctx.exception.code, code)
        for code_in, code in ((403, "needs_access"), (401, "needs_access"), (404, "not_found"), (500, "unreachable")):
            with mock.patch.object(fetch, "_open", side_effect=status("https://e.example/a.mp4", code_in)), self.assertRaises(fetch.FetchError) as ctx:
                self.run_fetch("https://e.example/a.mp4")
            self.assertEqual(ctx.exception.code, code)
        self.assertEqual(self.files(), [])

    def test_nothing_left_behind(self) -> None:
        url = "https://e.example/a.mp4"
        with mock.patch.object(fetch, "_open", return_value=Response(b"not a video", url, "video/mp4")), self.assertRaises(fetch.FetchError) as ctx:
            self.run_fetch(url, ok=False)
        self.assertEqual(ctx.exception.code, "not_video")
        big = Response(b"x", url, "video/mp4")
        big.headers.replace_header("Content-Length", str(fetch.MAX_BYTES + 1))
        with mock.patch.object(fetch, "_open", return_value=big), self.assertRaises(fetch.FetchError) as ctx:
            self.run_fetch(url)
        self.assertEqual(ctx.exception.code, "too_large")

        def cancel(done: int, total: int | None) -> None:
            if done > 0:
                raise progress.Cancelled()

        with mock.patch.object(fetch, "_open", return_value=Response(b"\0" * (2 * fetch.CHUNK), url, "video/mp4")), self.assertRaises(progress.Cancelled):
            fetch.fetch(url, cancel, lambda p: True)
        self.assertEqual(self.files(), [])


if __name__ == "__main__":
    unittest.main()
