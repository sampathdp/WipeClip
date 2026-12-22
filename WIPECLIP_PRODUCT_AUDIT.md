# WipeClip Desktop: Product Audit

Audit date: 21 December 2026. App version audited: 1.1.4 (`package.json`), repository HEAD `2ab8763` on `master`.
Scope: the desktop app (Tauri shell, `src/components/editor`, local Python engine). Website behaviour is out of scope except where the app depends on it (accounts, plan checks).

Companion documents: [WIPECLIP_FEATURE_GAP_ANALYSIS.md](WIPECLIP_FEATURE_GAP_ANALYSIS.md), [WIPECLIP_TECHNICAL_ROADMAP.md](WIPECLIP_TECHNICAL_ROADMAP.md), [WIPECLIP_MONETIZATION_STRATEGY.md](WIPECLIP_MONETIZATION_STRATEGY.md), [WIPECLIP_TEST_COVERAGE_REPORT.md](WIPECLIP_TEST_COVERAGE_REPORT.md).

## How to read this audit

Every claim is tagged with how it was established:

- **[code]** read in the source in this audit.
- **[run]** a command was executed in this audit and its result observed.
- **[doc]** stated in the repository's own documentation and not re-checked. Several docs are dated October and November 2026 and some are stale (examples below).
- **[not measured]** no evidence exists in the repository or was produced here.

No application code, entitlements or pricing were changed. The only files created are the five audit documents.

## Headline findings

1. **The editor is broad and well tested at the logic level.** About 20 tools, a non-destructive project model, shared preview and export math, and 522 passing JS tests [run]. Most of what the brief calls "AI features" for screen recordings and gameplay already exists in some form.
2. **Plan enforcement on the desktop is advisory, not enforced.** The local engine skips ticket signature checks when `INTERNAL_API_SECRET` is not set, and the app's launcher deliberately removes it from the engine's environment (`engine.rs:172`), so the engine never checks signatures [code]. I read this code; I did not forge a ticket to prove it. A user who edits their own install can export at any resolution with any premium tool. This was known (`P1-1` in the docs) and is still open. Offline use is also not supported for export (the app asks the website for a ticket first). See the monetization strategy.
3. **Two backend tests fail at HEAD** [run]: `test_cropped_framed_layer_renders` and `test_stretched_layer_renders` in `backend/tests/test_layer_compose.py`. They check that a cropped, framed or stretched video layer renders in the right place through the export endpoint. **Diagnosed afterwards: the tests are stale, the export is correct.** The tests probe pixels at 320x180 coordinates, but export now scales up to the requested 720p (commit `fea995f`), so the frame is 1280x720. At scaled coordinates every assertion holds. The fix is two lines in the test (see the test coverage report). The real lesson is that CI would have caught this the day after it broke.
4. **CI does not run the test suites.** `ci.yml` runs lint, `tsc` and a Python compile and import check only. The comment in it still says no test suite exists. JS tests run only in the release workflow, and backend tests are not run in any workflow [code].
5. **The local AI runs mostly on the CPU.** Only Whisper (through the engine's CTranslate2) uses the NVIDIA GPU, and only after a 553 MB cuBLAS download. Every ONNX session I found asks for the CPU provider, and the packaged `onnxruntime` is the CPU build [code]. On the target machine (RTX 2060, 16 GB), voice translation, OCR, visual search, background matting and voice cleanup leave the GPU idle.
6. **Two optional features call a cloud model**: the Assistant (Haiku 5.5 through the website, sign-in required) and the Gaming Studio's cloud review (opt-in, small frames) [code]. Neither is required for the core editor. The brief's rule of "no mandatory cloud AI dependency" is met today and should be kept.
7. **No Simple, Creator or Professional mode exists.** Onboarding is a folded three-line "Getting started" list on the start screen [code].
8. **Most of the brief's feature list is missing** (hook generator, brand kit, smart B-roll, thumbnail designer, marketplace, agency workflows, multiple variations). See the gap analysis.

## 1. Existing architecture

### Layers

| Layer | What it is | Size / notes |
|---|---|---|
| Shell | Tauri 2, Rust (`src-tauri/src`): window, deep links, secure storage (Credential Manager / Keychain), updater, recorder capture (Windows), global hotkeys, engine launcher, log redaction | Windows tested; macOS never built [doc] |
| UI | Next.js static export (`desktop/`) rendering the shared editor in `src/components/editor` | `VideoEditor.tsx` 6,548 lines; `Panels.tsx` 4,073; `Timeline.tsx` 1,445; ~23.8k lines across the editor components |
| Editor model | Pure TypeScript in `src/lib/editor` (108 files, ~23.5k lines). One `Project` JSON (clips, overlays, audio, effects, canvas, zooms, masks, transcript, highlights, master audio, multicam, script) | Plain JSON, kept in undo history and IndexedDB [code] |
| Engine | FastAPI in `backend/`, packaged with PyInstaller, started on first use on `127.0.0.1` with a per-launch token, exits after 5 idle minutes [code] | `main.py` and `pipeline/` ~14.7k lines; ffmpeg from `imageio-ffmpeg==0.8.0` |
| AI models | Whisper (faster-whisper / CTranslate2), a European speech model (Parakeet, ONNX), a translator and voice cloning (ONNX, 5 GB total), a voice separator and noise model (ONNX, 277 MB), SigLIP image and text encoders, PaddleOCR, MediaPipe selfie segmenter, a moderation classifier | All run locally; downloaded on first use with consent |
| Website | Next.js routes for accounts, plan tickets, checkout, credits, referrals, stock search, the Assistant | The app depends on it for sign-in and export tickets |

### The editing model and its dependencies

- Non-destructive: sources are never modified; the project describes which ranges play, how they look and what is drawn over them [code, `types.ts` header].
- Undo and redo are built on whole-project snapshots (`history.ts`). The Assistant makes each request one undo step [doc, `useAssistant.tsx` header].
- Preview and export are two implementations of the same math: canvas, DOM and WebAudio in the preview, ffmpeg filter graphs in `backend/app/pipeline/editor.py` (2,525 lines). This is the largest structural risk. It is mitigated by shared pure modules (`camera.ts`, `shapeMask.ts`, `mix.ts` and others) and by tests that render with real ffmpeg. The two failing tests above are exactly this kind of preview and export agreement test.

### Duplicated functionality and technical debt

| Item | Evidence | Impact |
|---|---|---|
| Three speech paths | A WebGPU/WASM Whisper worker in the page (`captions.worker.ts`), faster-whisper in the engine (with optional CUDA), and Parakeet for European languages [code] | Three model download paths, three sets of bugs, different accuracy per machine. Consolidating on the engine would remove the in-page worker. |
| `VideoEditor.tsx` is one 6.5k-line component | 305 hook calls in one file [code] | Slow to change safely, large re-render surface. It works; do not rewrite (brief rule). Extract by feature behind the existing props instead. |
| `Panels.tsx` holds 56 panel functions in 4k lines | [code] | Same. |
| Stale docs | `BETA-READINESS.md` lists B2 (40-cut export at 8.3 GB) as open; `WINDOWS-STABILITY.md` says it is fixed by segmented rendering (5.5 GB to 1.6 GB). `ci.yml` says no tests exist. | Readers cannot trust the status docs. |
| Release-note and doc claims of verification | Several docs list "manual tests still required" for features since shipped | Unknown real-world state. See the test report. |
| Rust tests cannot run here | `cargo test` needs `rustc`; the docs say Avast deletes rustc 1.99 on the author's machine | Rust unit tests were **not run** in this audit. |

### Performance bottlenecks (from code and docs, not new measurements)

- Export speed is CPU-bound for everything except H.264 on NVENC. HEVC (`libx265`), WebM (`libvpx-vp9`) and ProRes (`prores_ks`) have no hardware path [code].
- Models are loaded per feature with per-feature locks and no shared memory budget (see the technical roadmap).
- The first engine start can take about 30 s after install while antivirus scans it [doc].
- Preview of 4K sources relies on optional proxy copies ("Smooth 4K preview") [code].

## 2. Local AI performance audit (target: Windows 11, 16 GB, RTX 2060 8 GB)

**No measurement exists for this machine.** Every benchmark in the repository was taken on an i7-9750H with a GTX 1650 (4 GB) and 15.9 GB RAM [doc]. The RTX 2060 is the same Turing generation (compute 7.5) with twice the VRAM, so CUDA compatibility is likely, but that is an inference, not a test.

| Area | What the code does | Status |
|---|---|---|
| GPU detection | Engine: `ctranslate2.get_cuda_device_count() > 0`, Windows only, disabled for the session after one GPU failure [code]. Page: a WebGPU adapter request, with the dedicated GPU preferred on Windows (`lib.rs`) [code]. | Works as designed; no NVML query, so free VRAM is never read |
| CUDA compatibility | Needs CUDA 12 cuBLAS. The two DLLs (770 MB) are fetched on request from a pinned PyPI wheel with HTTP range requests and CRC checks [code]. | Requires internet at that moment; a driver too old fails and falls back to the CPU. Not tested on an RTX 2060 |
| Whisper inference | `WhisperModel(device="cuda", compute_type="int8_float16")`, otherwise CPU int8. One model resident at a time; a failure on the GPU reruns on the CPU [code]. Measured on the GTX 1650: 2-minute Sinhala test in 8 s on the GPU versus 84 s on a 6-core CPU [doc]. | Reasonable. Not measured on the target |
| Ollama integration | **None.** No reference to it anywhere in `src`, `backend` or `src-tauri` [code]. There is no local text model for the Assistant, hooks or titles. | Missing |
| VRAM consumption | Never measured or logged. No `nvidia-smi` or NVML call. Whisper turbo in int8 is described as about 1 GB of weights [code comment]; an RTX 2060 should hold it comfortably, but nothing guards a second GPU consumer [inference]. | Not measured |
| Model loading and unloading | Whisper: one model at a time, cleared on switch. Voice translation sessions: kept for 300 s if at least 4 GB of RAM is free, otherwise freed. The engine exits after 300 s idle and gives all memory back [code]. | Good RAM hygiene. No GPU memory hygiene |
| FFmpeg NVENC | H.264 only. Probed once by encoding a 1-second test clip; if a real export then fails, it re-renders with `libx264` and stops using NVENC for the session. Quality offset tuned to match SSIM [code]. | Good. HEVC/AV1 NVENC not used (see roadmap) |
| CPU fallback | Present for speech, export and every ONNX model [code]. | Good |
| Concurrent model execution | Per-feature locks (`_speech_lock`, `_scene_lock`, `_gameplay_lock`, `_recognize_lock`) plus a global job semaphore. Different features can run at once, so Whisper on the GPU and an ONNX model on the CPU can overlap. There is no scheduler tracking RAM or VRAM across them [code]. | Risk on a 16 GB machine when voice translation (about 2.2 GB of kept sessions plus a translator) overlaps with a long export |
| Long-video memory | Exports of 13 or more clips render in pieces. A 40-cut timeline went from 5.5 GB to 1.6 GB peak [doc]. Overlay frame queueing fixed, 11.7 GB to 2.2 GB on a 2-minute project [doc]. Proxy copies for 4K preview. | Improved. Nothing measured above 10 minutes of source |

Test evidence for this section: backend tests for encoders and segmented export pass [run] (they run real ffmpeg, so they confirm the CPU path and the fallback logic on this machine, not NVENC throughput on an RTX 2060).

## 3. User experience audit

| Area | Finding |
|---|---|
| First-time onboarding | A collapsible "Getting started" with three bullets and a shortcut list on the start screen [code]. No guided first project, no sample video, no goal question. The Assistant (Clappy) is the nearest thing to guidance, and it needs a sign-in and the cloud. |
| Dashboard | A start card (open a video, record the screen) and a Recent projects list [code]. No templates gallery on the start screen, although Templates exist as a tool. |
| Panel navigation | The 1.1.1 redesign put all 20 tools in a left rail in five coloured sections with hints; panels fold into sections [code]. A clear improvement over the earlier grouped tabs. Twenty buttons is still a lot for a beginner, and the rail has no search. |
| Editing workflow | Keyboard coverage is strong (J/K/L, I/O, Q/W, Alt-drag slip and roll, groups, markers) [code]. This is what a professional expects. |
| AI discoverability | The AI tools are spread over Smart (Assistant, Focus, Highlights, Find, Tutorial), Text (Captions, Transcript), Media (Audio, Script) and the header (AI Cleanup, Music). There is no single "make this video for me" entry. |
| Export experience | Resolution tiers with plan badges, format, quality and fps options, progress with named stages, save dialog with a temp-file-then-rename write, cancel, output validation, disk-space check, and the "unlock with credits" path [code]. Strong. Premium choices are marked "Premium" rather than hidden, which is clear but can feel like a wall. |
| Error messages | Many specific messages (disk space, memory, damaged download, unsupported language, which step failed) [doc/code]. The two export failures above would likely surface as a wrong picture, not an error. There is no "send diagnostics" bundle (B3 in the docs; no code found) [code]. |
| Beginner accessibility | 23 `aria-label` or `role` uses in the 6.5k-line editor file [code]. Dialogs trap focus (fixed in October) [doc]. A keyboard and screen-reader pass is listed as not done [doc]. |
| Professional workflow | Scopes, wheels, curves, LUTs, keyframes with easing, adjustment layers, ProRes export, multicam. No timeline nesting, no proxy-based multi-track audio editing beyond what exists, no project interchange export (XML/EDL) [code]. |

### Simple, Creator and Professional modes without duplicating the engine

The editor already centralises tool availability in one list (`TOOL_GROUPS` in `VideoEditor.tsx`) and keeps every setting in the one `Project` object. A mode can therefore be a **view preference, not a second editor**:

- Store `mode: "simple" | "creator" | "pro"` in app preferences (not in the project, so a project opens identically in every mode).
- **Simple:** rail shows Captions, Audio (Clean up, Enhance voice, Music), Templates, Canvas (aspect), Assistant. Timeline collapsed to clips and one caption row. Export shows one "Best for…" choice (landscape, vertical, square) and hides format, quality, fps.
- **Creator (default):** today's layout, plus a "Make a video" start entry (below).
- **Professional:** today's layout with scopes, curves, keyframe lanes, markers and the Layers list open by default; export shows all options.
- Implementation is filtering `TOOL_GROUPS`, choosing panel section defaults, and swapping the export dialog's default view. No change to the project model, the preview, the export or undo.
- Risk: panels deep-link to each other (for example, Transcript opens Captions). Hidden tools must stay reachable from those links. Test with the existing headless scripts.

## 4. What to do first

See the technical roadmap for the full list. In order:

1. Triage the two failing layer-compose tests (could be a real export bug).
2. Run the existing suites in CI (Node tests and backend tests on a Windows runner or a Linux runner with ffmpeg).
3. Decide the offline and enforcement policy for licences (needs your approval; the monetization strategy lays out options).
4. Measure the editor on the actual target machine (RTX 2060): VRAM, Whisper, NVENC, a 30-minute export.
5. Then the quick wins and the AI features in the gap analysis.
