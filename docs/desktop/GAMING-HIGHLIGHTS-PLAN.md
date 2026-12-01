# Gaming Highlights Studio: architecture audit and plan

Status (2026-11-22): **steps 1-9 built** and run end to end (link,
analysis, recognition, review, composition, export, validation). Accuracy on
real gameplay is not measured yet: it needs labelled footage you may use
(section 9). See "Built so far" at the end.

Goal: from a long gameplay recording, find the moments worth a clip, let the
user review them, and turn the chosen ones into editable vertical (and other
shape) videos with little manual work.

Naming note: product copy, profile names, template names and export presets
stay free of third-party game titles and platform names (merchant review
rules). Profiles are named by genre ("Open-world action and driving"),
exports by shape and size ("Vertical 1080 x 1920"). See "Decisions needed".

---

## 1. Audit: what exists today

| # | Area | What exists | Where | Reuse for the Studio |
|---|------|-------------|-------|----------------------|
| 1 | Video import, assets | Desktop: OS picker, files stay on disk, approved-path list, streamed through the asset protocol. Multiple sources per project (`MediaSource`, `Clip.sourceId`). Video layers, images, audio, fonts, LUTs. | `src-tauri/src/media.rs`, `src/lib/platform/media.ts`, `VideoEditor.tsx` | Yes, as is. Multi-file import = several sources. |
| 2 | URL import | **None.** Only signed GCS uploads for the website. | `backend/app/uploads.py` | New, small (Rust side). |
| 3 | Metadata | `probe_video` / `probe_media` (width, height, duration, fps, audio). | `pipeline/video.py`, `pipeline/editor.py`, `POST /api/video/probe` | Yes. |
| 4 | Activity / motion | `motion_profile`: per-frame mean frame difference + `scdet` scene score at fixed fps over 60 s chunks; `freezedetect` still spans. | `pipeline/activity.py`, `/api/video/motion`, `/api/video/activity` | Yes, Level 1 core. |
| 5 | Scene understanding | Screen-recording scan: one ffmpeg pass at 1-4 fps, 160 px gray; still/active/scroll segments, cuts, **where the change was (box)**, frames picked where the picture settles, OCR on them, cached per file. Editor turns it into events/scenes/chapters. | `pipeline/scenes.py`, `src/lib/editor/sceneAnalysis.ts` | Scan loop, frame grabbing, caching and job plumbing are reusable; the OCR/"describe" step is screen-specific and doesn't apply to games. Extend, don't fork. |
| 6 | OCR / visual recognition | PP-OCRv3 English det+rec (ONNX, Apache-2.0), CPU. NSFW ViT-Tiny in numpy. Selfie segmenter (matte). **No general image-understanding model.** | `pipeline/ocr.py`, `nsfw_classifier.py`, `matte.py` | OCR optional for HUD text (e.g. "WASTED"-style banners, kill feed) at low budget. Semantic model is a real gap. |
| 7 | Audio analysis | 20 ms levels (dB), peaks, loudness, beat detection, breaths, speech detection from levels. **No sound-event classification.** | `src/lib/editor/audioAnalysis.ts`, `beats.ts`, `loudness.ts`, `speechDetect.ts` | Levels yes. Gunfire/explosion/siren needs a model (gap). |
| 8 | Highlight detection | Full system already: signals sound jump / picture change / scene cut / input bursts / markers / speech, per-workflow weights incl. a **"gameplay" workflow**, agreement rule, pre/post roll, cut and quiet-point boundary snapping, confidence, plain-language reasons, kept/rejected/edited state, anchors to source time that survive edits, persisted in the project, single and batch export of a highlight as a project copy. | `src/lib/editor/highlights.ts`, `useHighlights.tsx`, `HighlightsPanel.tsx`, `BatchExportDialog.tsx`, `types.ts` (`Highlight`, `HighlightSet`), tests `highlights.test.ts` | **The Studio's scoring core.** Extend with new signals, categories and per-signal scores instead of writing a second detector. |
| 9 | Transcript / speech | faster-whisper + Parakeet (fr/de/es/it), word timings, captions, text editing. | `pipeline/speech.py`, `parakeet.py`, `captions.ts` | Yes: commentary captions; speech as a weak signal (streamer reactions). |
| 10 | Timeline / clip model | Main row clips (trim, speed 0.5-2, ramps, freeze, reverse, transitions), overlays (text, image, sticker, video layers), audio clips, effects, keyframes on transform, groups, markers, ripple edits, linked layers, undo history. | `types.ts`, `timeline.ts`, `ripple.ts`, `follow.ts`, `keyframes.ts`, `history.ts` | Yes. A Reel is an ordinary `Project`. |
| 11 | Multilayer | Video layers, split-screen / PiP layouts that keep each screen its own layer, layer crop and frames. | `layouts.ts`, `layerGeometry.ts`, `layerFrame.ts`, `LayerPanels.tsx` | Yes: e.g. minimap / facecam kept as a PiP layer. |
| 12 | Crop / reframing | Canvas aspects original/16:9/9:16/1:1/4:5/4:3, fit/fill, blur or color/gradient background, per-clip crop and position. Creator presets reframe recordings from recorded clicks; **other videos are just centered** with a note. | `creatorPresets.ts`, `timeline.ts canvasSize/videoBox` | Output side yes. Content-aware framing for gameplay is a gap. |
| 13 | Tracking | Focus zooms / camera paths from recorded input events (not pixels). Pan/zoom path rendering and easing exist. **No pixel-based object/face tracking.** | `focus.ts`, `camera.ts` | Camera-path smoothing and keyframe output reusable; the tracker itself is new (OpenCV, no model). |
| 14 | Preview / export | Canvas preview; export renders the project in the engine with ffmpeg; NVENC when it passes a test encode, libx264 fallback and automatic re-render on failure; output checks; disk-space checks; every resolution the plan allows. | `PreviewPlayer.tsx`, `exportProject.ts`, `pipeline/editor.py`, `encoders.py`, `src-tauri/src/export.rs` | Yes, unchanged. |
| 15 | Background jobs / cancel | `progress.start(job_id)`, phase + fraction polling, `/api/jobs/{id}/cancel`, `Cancelled`; per-feature locks so one heavy job runs at a time. | `app/progress.py`, `main.py` | Yes. |
| 16 | Persistence | IndexedDB project library, disk sources kept by path, `.wipeclip` project files, migrations, highlights saved with the project. | `projectStore.ts`, `projectFile.ts`, `types.ts migrateProject` | Yes; add Studio session state to the project. |
| 17 | Model download / cache | Bundled-or-downloaded model files pinned by URL + SHA-256 (`matte.model_file`), analysis results cached per file (`scenes.cache_path`). | `matte.py`, `ocr.py`, `scenes.py` | Yes for every new model. |
| 18 | Hardware acceleration | NVENC for export only. Every ONNX model runs on `CPUExecutionProvider`. | `encoders.py`, `ocr.py`, `dub.py` | Analysis stays CPU-first; GPU inference is an optional later step. |

Also present and reusable for the creative phase: text styles and animated
titles (`textAnim.ts`), stickers, sound effects library (`sfx.ts`), music
ducking (`ducking.ts`), mix bus and loudness normalization (`mix.ts`,
`loudness.ts`), crossfades (`xfade.ts`), speed and slow motion (`speed.ts`),
color filters and LUTs (`look.ts`, `lut.ts`), batch export.

### Gaps (what really has to be built)

1. Direct-URL import with validation and progress.
2. Gameplay-oriented visual signals: action area (where motion is, minus HUD and camera pan), flashes/fire (bright warm bursts), camera speed (flow), shot stability.
3. Semantic frame understanding (what kind of moment this looks like): needs one local model.
4. Sound events (gunfire, explosion, siren, tyre screech, crash): needs one small local model.
5. Game profiles: categories, prompts, weights, boundary rules, templates, as data.
6. Per-signal scores, categories and descriptions on `Highlight`; merge rules for same-event candidates; category-aware boundaries.
7. Studio workspace (import, game choice, analysis progress, review grid, compose).
8. Content-aware reframing for non-recorded footage, with confidence and fallbacks.
9. Reel composition (individual / montage / several / target length) into ordinary projects, and editable templates.

---

## 2. Architecture

```
            Studio workspace (new, desktop overlay like the recorder)
  import ─▶ game profile ─▶ analyze ─▶ review grid ─▶ compose ─▶ editor / batch export
                              │                          │
                              ▼                          ▼
                 POST /api/gameplay/analyze      reel.ts builds a Project
                 (engine, job + cancel)           (existing clips, overlays,
                              │                   audio, keyframes, canvas)
   Level 1  scan: one ffmpeg pass (reuse scenes.py scan + activity profile)
            motion, scene cuts, action box, flow/camera speed, flashes,
            HUD mask (pixels that never change), audio levels, thumbnails
   Level 2  on candidate windows only: sound events (audio model),
            frame embeddings (image model) at 1-3 frames per candidate
   Level 3  zero-shot scoring of embeddings against the profile's positive
            and negative prompts → category + confidence; description built
            from the evidence that passed thresholds (no free text invented)
                              │
                              ▼
   highlights.ts (extended): per-signal curves → candidates → merge →
   profile weights × user priorities → score, confidence, reasons, category
```

Key choices:
- **One engine.** New `pipeline/gameplay.py` reuses `scenes.scan`-style decoding, `activity` profiles, `matte.model_file`, `progress` and the scene cache layout. No second scene engine.
- **One scorer.** `highlights.ts` gains signals (`action`, `flash`, `camera`, `audio-event`, `visual`) and a `profile` workflow input. The existing gameplay workflow becomes the generic profile, so nothing about today's Highlights panel changes for other users.
- **Profiles are data** (`src/lib/editor/gameProfiles.ts` + prompt list shipped with the engine): categories, positive/negative prompts, relevant sound classes, weights, boundary rules (pre/post roll per category, "keep the outcome after a crash"), suggested templates. A generic profile is the fallback.
- **Descriptions come from evidence only**: e.g. "Fast driving, sharp sound burst, then a sudden stop" from signals that passed. Low semantic confidence gives "Visually busy moment" / "Uncertain", never a mission or story.
- **Reels are plain projects.** Composition writes clips with source ranges, canvas, reframe keyframes, transitions, title overlays and audio settings: everything stays editable; nothing is flattened. Export is the existing export and batch export.
- **Privacy**: local by default, nothing uploaded, file names not logged (existing `redact.rs` / `log_name`), sources never modified.

### Reframing (gameplay)

1. Per sampled frame: motion magnitude map, minus pixels that are static for most of the clip (HUD, minimap, health bars), minus global camera motion (optical flow median, OpenCV Farneback on a 160-320 px copy).
2. Action center = weighted centroid of what is left; confidence = how concentrated it is and how stable over time.
3. Camera path: heavy smoothing, max pan speed, dead zone, safe margins; output as clip transform keyframes (existing model), so the user can drag any of them.
4. Fallbacks, chosen per clip and stated in notes: low confidence → steady crop at the frame center (third-person games keep the player near the center); action wider than the crop → fit with blurred background; optional minimap/facecam kept as a PiP layer via `layouts.ts`.
5. No claim of tracking specific characters or vehicles in phase 1; object detection is a possible later improvement.

---

## 3. Models (candidates, to measure before choosing)

Nothing is chosen blindly: each candidate gets a measurement on the
reference laptop (i7-9750H, CPU) and on labelled clips before it ships.
Licenses below are what the publishers state; they are re-checked at
integration, and weights are pinned by URL + SHA-256 like the OCR models.

| Need | Candidate | License | Size (approx.) | Notes |
|------|-----------|---------|----------------|-------|
| Image understanding (zero-shot) | SigLIP base patch16-224 | Apache-2.0 | ~370 MB fp32 vision tower, less quantized | Text prompts embedded once at build time, so only the vision tower ships. Preferred. |
| | CLIP ViT-B/32 | MIT | ~350 MB fp32 vision | Fallback; weaker but faster. |
| Sound events | YAMNet (AudioSet, 521 classes: gunshot, explosion, siren, skidding, crash...) | Apache-2.0 | ~15 MB | Published as TF/TFLite; needs an ONNX conversion we verify. |
| | PANNs CNN14 | MIT | ~80 MB | Exports cleanly from PyTorch; slower. |
| Object detection (later, optional) | YOLOX / RT-DETR | Apache-2.0 | 20-80 MB | Ultralytics YOLO is AGPL-3.0: **not usable** in a closed app. |
| Action recognition | none in phase 1 | | | Kinetics-trained models are trained on real footage and transfer poorly to games; motion + flow + embedding change over time covers "intense sequence". |
| Optional description model | SmolVLM (256M/500M) | Apache-2.0 | 0.5-2 GB | Opt-in download, off by default, only on top candidates. Later phase. |

Runtime: onnxruntime CPU (already bundled). GPU inference (DirectML/CUDA
providers) is a separate, optional step; it adds a large dependency and needs
its own fallback testing.

Budget target (to verify): Level 1 at 5x+ real time on the reference laptop
(the motion profile already runs ~7x on 1080p); Level 2-3 on at most
~6 frames and ~10 s of audio per candidate, capped per hour of footage.

---

## 4. Import and URLs

- Local: the existing picker plus drag and drop and multi-select; same
  extension list as the engine (`mp4 mov m4v webm mkv avi`), probed before
  use.
- URL, direct media files only: https only, no credentials or cookies sent,
  redirects limited and re-checked, private/loopback addresses refused (the
  local engine listens on localhost), media content type and size checked,
  downloaded to the app's data folder, probed and approved like a picked
  file, progress and cancel. Implemented in Rust next to `media.rs`.
- Platform page links (video sites, streaming sites): **not downloaded**.
  The app recognises them and says to download your own video with the
  site's own creator tools, then import the file. No scraping, no
  third-party downloader, no DRM or login workarounds.

---

## 5. Implementation order (each step ships and is tested on its own)

| Step | Delivers | Main files |
|------|----------|-----------|
| 1 | Studio shell: overlay window from the editor, local import (picker, drop, multiple files), probe, game profile picker, "open in editor" hand-off | `src/components/studio/*`, `desktop/app/page.tsx`, `VideoEditor.tsx` (entry button) |
| 2 | `pipeline/gameplay.py` Level 1 + `/api/gameplay/analyze` (job, cancel, cache), thumbnails | `pipeline/gameplay.py`, `main.py`, `toolsApi.ts` |
| 3 | `highlights.ts` extension: new signals, per-signal scores, categories, merge, profile weights + user priorities, category boundary rules; generic and open-world profiles | `highlights.ts`, `gameProfiles.ts`, `types.ts` (+ migration), tests |
| 4 | Review grid: preview, sort, filter, search, accept/reject, trim, duration presets, reorder, reanalyze one | `src/components/studio/Review*.tsx` |
| 5 | Reframing tracker + composition (individual / montage / several / target length), shapes 9:16, 16:9, 1:1, 4:5 | `pipeline/gameplay.py` (track), `reel.ts`, `creatorPresets.ts` |
| 6 | Level 2-3: sound-event model, image model, zero-shot categories, evidence-based descriptions | `pipeline/gameplay.py`, model files |
| 7 | Templates (editable presets: intro/outro titles, captions, music bed with ducking, transitions, labels), audio defaults (game audio kept) | `reelTemplates.ts` |
| 8 | Export presets by shape and size, batch export, validation; direct-URL import | `ExportDialog`/`BatchExportDialog`, `src-tauri/src/media.rs` |
| 9 | Evaluation harness and report against labelled footage | `backend/bench/highlights_eval.py`, docs |

Steps 1-5 give a working product with explainable, non-AI signals; 6 adds
the models; 7-9 finish it.

---

## 6. Testing and evaluation

- Unit tests (no footage): scoring, merging, boundaries, profile weights,
  reel composition, reframe path smoothing, URL validation. Synthetic clips
  made with ffmpeg (`lavfi`: moving shapes, flashes, static HUD boxes, noise
  and tone bursts) for the engine tests: loud-but-static, quiet-but-busy,
  long static stretch, overlapping events, duplicates.
- Detection quality (accuracy, false positives, boundary error, reframe
  quality) can only be measured on **gameplay footage we may legally use,
  labelled by hand**. None is in the repo. The harness takes a video plus a
  JSON of reviewed moments and reports precision/recall per category and
  boundary error in seconds. Numbers are reported only once measured.
- Integration: Studio → editor hand-off, project save/reopen, batch export
  with output checks (duration, size, frame rate, audio sync), cancel and
  rerun.

---

## 7. Risks and limits (known now)

- Zero-shot image models recognise "car", "explosion", "night city", "crowd"
  reasonably; "funny", "unusual NPC behaviour" and "near miss" are hard for
  any model without training data. Those categories will be low-confidence
  suggestions ranked by signal agreement, and labelled as such.
- Recognising a specific game title from pixels is unreliable without
  training on it; automatic detection will be genre-level at best, with a
  manual choice always available.
- Model downloads add several hundred MB on first use of the semantic
  level; Level 1 works without them.
- Footage rights, music rights and platform terms are the user's
  responsibility; the app states this at import and when adding music.

---

## 8. Built so far

| Part | Files | Tests |
|------|-------|-------|
| Engine, level 1: one picture pass (motion, camera speed by phase correlation, action outside the HUD on a 16x9 grid, flash, fire-colored light, colorfulness, cuts, action center) and one streamed sound pass (level, low-band share, flux, sharp attacks); HUD found afterwards from cells that stay still while the rest is busy; cached per file; progress, cancel; thumbnails | `backend/app/pipeline/gameplay.py`, `POST /api/gameplay/analyze`, `POST /api/gameplay/thumbnails` (`main.py`) | `backend/tests/test_gameplay.py` (18, synthetic clips) |
| Profiles as data: 7 genre profiles, kinds of moment, default priorities, weights, boundary rules, prompts and sound classes for the later recognition step (unused today), duration presets | `src/lib/editor/gameProfiles.ts` | in `tests/desktop/gameplay.test.ts` |
| Scoring: per-signal curves against the video's own levels with absolute gates; evidence per kind; profile weight x user priority x agreement; peaks; boundaries (event extent, lead-up, outcome, settle while still busy, cut snapping, preset fit); merge without overlaps; 7 scores per moment; reasons and descriptions from measured evidence only | `src/lib/editor/gameplay.ts` | `tests/desktop/gameplay.test.ts` (11) |
| Studio workspace: add/drop several videos, probe, type of game, priorities, clip length, sensitivity, analyze with progress and cancel, moment cards (thumbnail, kind, time, length, score, confidence, description, why + scores), filter by kind, sort, keep/reject, preview | `src/components/studio/HighlightsStudio.tsx`, `desktop/app/page.tsx` | typecheck, lint |
| Hand-off: videos become one project (one clip each), non-rejected moments become anchored highlights; the editor opens its Highlights panel (preview, trim, single and batch export, vertical/square) | `src/lib/editor/studio.ts`, `VideoEditor.tsx` (entry buttons, `importStudio`), `HighlightsPanel.tsx` (description) | in `gameplay.test.ts` |

Measured: a synthetic 3-minute 1080p30 clip analyzed in 9.6 s (about 19x
real time) on a 12-thread desktop CPU, almost all of it decoding. Real
gameplay (higher bitrates, 60 fps) decodes slower; to be measured on real
recordings.

### Steps 4-5 (review, reframing, finished videos)

| Part | Files | Tests |
|------|-------|-------|
| Chases: siren-like sound (a clear tone gliding up and down over a wide range, 450-1900 Hz) from the sound pass, stronger with fast movement | `gameplay.py` `siren_score`, `gameplay.ts` | `test_gameplay.py` (wail vs steady tone, tune, hiss), `gameplay.test.ts` |
| Review: search, filter, sort, select (all shown), bulk keep/reject, compare 2-3 side by side (looping, score table), edit in/out (+-1 s, typed, from the preview position), fit to a clip length, look again (rescore that part); hand-set ranges and kept moments survive new searches | `StudioMomentCard.tsx`, `StudioCompare.tsx`, `HighlightsStudio.tsx`, `gameplay.ts` (`reanalyzeMoment`, `refitMoment`), `studio.ts` | `gameplay.test.ts` |
| Order and create: kept moments in order (move, take out); one video of all, one per moment, or best moments for a length; 9:16, 16:9, 1:1, 4:5; transition between moments; game sound unchanged | `StudioCreate.tsx`, `reel.ts` | `reframe.test.ts` |
| Reframing: crop follows the action track (dead zone, smoothed path, limited pan speed, inside the frame) as clip keyframes; steady crop; whole picture on blur or color; falls back to steady/centered and says which clips to check | `reframe.ts` | `reframe.test.ts` (11) |
| Editor: Studio videos open composed and reframed, each moment a kept highlight; batch export keeps a Studio video's framing; "Find" keeps Studio suggestions | `VideoEditor.tsx`, `highlights.ts` | `gameplay.test.ts` |

### Steps 6-9 (recognition, templates and audio, links and export, evaluation)

| Part | Files | Tests |
|------|-------|-------|
| Image recognition: SigLIP base (Apache-2.0), 8-bit ONNX vision encoder (99.5 MB, pinned revision and SHA-256, downloaded on first use, CPU); 3 frames per moment (lead-up, peak, outcome), cached; prompts per kind (profile or generic) embedded once at build time; raises agreeing kinds, adds characters/funny (low confidence only), marks down menus/loading/maps, adds "Looks like ..." only on a clear reading | `pipeline/recognize.py`, `/api/gameplay/recognize`, `/api/gameplay/recognition`, `recognition.ts`, `promptEmbeddings.json`, `scripts/build-prompt-embeddings.ts`, Studio toggle | `gameplay.test.ts` (recognition), checked on Sintel frames (title and credit cards read as not gameplay, desert as cinematic) |
| Templates: best moments, crazy driving, best shootouts, chase, cinematic, unexpected, funny characters - title, ending, game name label, look, zoom on the peak, slow motion around it, moment names; music under the game sound with fades and dips at the peaks (ducking); the user's logo; all ordinary editable layers | `reelTemplates.ts`, `reel.ts`, `StudioCreate.tsx`, `VideoEditor.tsx` | `reframe.test.ts` |
| Links: direct https video files only, public hosts only (rechecked per redirect), no sign-in, video-site pages and streaming playlists refused with a reason, 8 GB cap, checked to be a readable video, saved in the app's downloads folder and approved by the desktop app only from there | `pipeline/fetch.py`, `/api/media/download`, `src-tauri/src/media.rs` `download_open`, Studio link field | `test_fetch.py` (7), Rust `downloads_only_videos_directly_in_the_folder` |
| Export: the existing export (sizes per shape such as 720x1280 or 1080x1920 from the canvas, frame rate kept, NVENC with libx264 fallback, `validate_output`); Studio videos keep their framing in batch export; black bars cropped off | `encoders.py` (existing), `reframe.ts` `barsCrop`, `gameplay.py` `content_box` | `test_gameplay.py` `StudioVideoExportTest`, black bar tests |
| Evaluation: precision, recall, false suggestions per hour, right kind, start/end error, coverage, per kind; a CLI over a labels file | `highlightEval.ts`, `scripts/highlights-eval.ts`, `python -m app.pipeline.gameplay` | `gameplay.test.ts` |
| End to end: link refused (video site) and downloaded (direct file), probe, analysis, moments, thumbnails, recognition, review, template montage with music and logo, single video, both exported and validated | `backend/bench/studio_e2e.py`, `scripts/studio-e2e.ts` | run on 2026-11-22, below |

End-to-end run (2026-11-22, Sintel trailer 480p, 52 s, CC BY, on a 12-thread
desktop CPU): the video-site link was refused with its reason; the direct
file downloaded (4.4 MB, 2.7 s); analysis 1.1 s (about 49x real time; the
480p file decodes fast); 4 moments; recognition of 12 frames 3.5 s with the
model already downloaded (first download about 33 s); title and credit
cards marked down as not gameplay; a 3-moment vertical montage (42.8 s,
720x1280, crazy-driving template, music, logo, black bars cropped) rendered
in 42 s with libx264 and validated; a single-moment video (13.1 s) in 13 s.
Text layers in this run are drawn by the test (PIL) instead of the app's
browser canvas.

### Limit fixes (2026-11-22)

| Limit | Fix | Tests |
|-------|-----|-------|
| Chases needed a siren | Flashing emergency lights: bright red and blue taking turns (engine `red`/`blue` shares, `lightsCurve`); image recognition's chase reading turns fast driving into a chase; a merged event takes the specific kind over a generic surprise | `gameplay.test.ts`, scene end to end (chase found with no siren) |
| Framing followed movement only | Follow a subject: click a car or character in a moment's frame; OpenCV CSRT follows it both ways through the clip (`track.py`, `/api/gameplay/track`); the crop follows it, holding where it was lost | `test_gameplay.py` (both directions), `reframe.test.ts`, scene end to end (100% followed) |
| No map inset | HUD panels found by how little they change while the picture is busy (so a scrolling minimap counts); a corner panel is kept as a video inset layer playing the same moment (not on slowed clips) | `test_gameplay.py`, `reframe.test.ts`, scene end to end (the map's color in the exported inset) |
| Recognition mistakes | Learning from choices: moments to review that look like the kept ones rise, like the rejected ones fall (session only) | `gameplay.test.ts` |
| No accuracy numbers | The eval script reads markers from a WipeClip recording folder (each marker = the 7 s before it and 2 s after; its label can name the kind) | scene end to end |

Known limits of what's built:
- No accuracy numbers on real gameplay yet. Record your own gameplay with
  WipeClip's recorder, press the marker key right after each good moment
  (label it "chase", "crash", "funny"... if you like), then run
  `node --experimental-strip-types --no-warnings scripts/highlights-eval.ts "<recording folder>"`.
  Footage from other people's videos can't be used for this.
- Image recognition is zero-shot and never trained on games; learning from
  choices helps within a session but isn't remembered between sessions.
  Characters and funny moments stay low confidence.
- Emergency lights must take turns (red, then blue); light bars that flash
  both at once, or only one color, aren't counted.
- Subject following works from one click per moment and can lose the
  subject behind objects or in fast cuts (the crop then holds); nothing
  recognizes "the player's car" automatically.
- The map inset needs the map to be a fixed corner panel; it's skipped on
  slow-motion clips. Its rounded frame was drawn by the app, not checked in
  the engine-only test.
- Links: only direct video files. Video-site pages are refused by design.
- Recognition runs on the CPU; the export already uses NVENC when it works.
- The flows have been run through the engine and the app's own code, not
  clicked through in the desktop window.
