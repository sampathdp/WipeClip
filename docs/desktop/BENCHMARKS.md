# GPU and hardware benchmarks

`backend/bench/gpu_bench.py` measures the desktop engine on the machine it runs on and writes the result, with the hardware, driver and model versions, to a JSON file (and a short Markdown summary). It runs the engine's own code, and **it never reports a number it did not measure**: a suite whose prerequisite is missing is written as `skipped` with the reason.

`export_bench.py` (real media, SSIM, audio/video sync) and `dub_bench.py` remain the tools for export quality and voice translation. This one covers the GPU questions.

## Run

From `backend/`, with the engine's Python environment:

```
python bench/gpu_bench.py ../docs/desktop/benchmarks --speech path\to\real-speech.m4a
```

Options: `--suites detect,whisper,...` (default all), `--language en`, `--speech-seconds 60`, `--long-minutes 10`, `--cycles 5`, `--encode-seconds 20`, `--download` (lets a suite fetch a missing model; otherwise it skips).

Close other GPU programs first and keep the machine on mains power: the numbers are only comparable between runs made under the same conditions. VRAM figures are for the whole card (Windows does not report per-process graphics memory), so they include whatever else was using it; each suite records its own baseline.

## Suites

| Suite | Measures |
|---|---|
| `detect` | GPUs, driver, compute capability; whether this is the target card (an RTX 2060 with 8 GB, reported as matched or not matched) |
| `whisper` | Speech recognition on GPU (int8_float16) and CPU (int8): model load, first and warm transcription, real-time factor, VRAM, model repo and revision |
| `ai-audio` | The neural noise remover (MossFormer2, ONNX): time, real-time factor, and which ONNX Runtime provider actually ran it |
| `vram` | How much graphics memory can be allocated before a safety cap (85% of the card, 256 MB left free), and how much is given back |
| `model-cycle` | Load and unload the Whisper model N times: load time and VRAM after each unload (growth means a leak) |
| `nvenc` | h264_nvenc (and hevc_nvenc) against libx264 on synthetic 1080p30 and 1440p60: wall time, frames per second, encoder use, size |
| `cpu-fallback` | The engine's real fallbacks: a failed GPU speech run retried on the CPU, and a failed hardware export going back to libx264 |
| `long-video` | A long synthetic video exported through `POST /api/video/export` with each encoder |

## Reading a result

- The first thing to check is `hardware_target.matched`. Numbers from a different card are valid for that card only, and the file says which card it was.
- "RTX 2060 8GB": the plain RTX 2060 was sold with 6 GB (and later 12 GB); an 8 GB Turing card with that name is normally the RTX 2060 SUPER. The check accepts a card whose name contains "2060" and reports 8 GB or more, and always prints the real name and memory so the match can be judged.
- Synthetic video (`testsrc2`) compresses far better than real footage. Compare encoders to each other from it; use `export_bench.py` for sizes and quality on real media.
- Speech timings need real speech (`--speech`). Noise or a tone says nothing about a speech model, so without a file the suites skip.

Committed results live in `docs/desktop/benchmarks/`. Add one per machine you care about, especially the RTX 2060.
