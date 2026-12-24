"""The graphics card's memory as the editor is told it (speech.py)."""

import subprocess
import unittest
from unittest import mock

from app.pipeline import speech


class GpuMemory(unittest.TestCase):
    def test_reads_the_first_card(self):
        result = subprocess.CompletedProcess([], 0, stdout="6144, 5800\n8192, 100\n")
        with mock.patch.object(speech.subprocess, "run", return_value=result):
            self.assertEqual(speech.gpu_memory(), {"vramMb": 6144, "freeMb": 5800})

    def test_no_driver_or_odd_output_says_nothing(self):
        with mock.patch.object(speech.subprocess, "run", side_effect=FileNotFoundError):
            self.assertEqual(speech.gpu_memory(), {})
        for out in ("", "[N/A], [N/A]\n"):
            with mock.patch.object(speech.subprocess, "run", return_value=subprocess.CompletedProcess([], 0, stdout=out)):
                self.assertEqual(speech.gpu_memory(), {})


if __name__ == "__main__":
    unittest.main()
