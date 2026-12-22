# WipeClip Desktop: Test Coverage Report

Audit date: 21 December 2026. Machine: Windows 11 Pro 10.0.26300. HEAD `2ab8763`. The working tree had unrelated uncommitted files (a `sweepwise` page and SEO files); the audit did not touch them.

This report separates what was run in this audit from what the repository claims.

## What was run

| Command | Result | Notes |
|---|---|---|
| `npm run desktop:test:js` (Node test runner over `tests/desktop/*.test.*`) | **522 passed, 0 failed, 0 skipped**, 16.5 s | Includes the two `.mjs` tests (`check-bundle`, `notices`); the notices test needed `rustc` in the October docs but passed here |
| Backend `pytest tests` in `backend/.venv` | **361 passed, 2 failed, 2 skipped**, 20 subtests passed, 188 s | Real ffmpeg is used; see failures below |
| `tsc --noEmit -p desktop` | No output (no type errors) | The root-project `tsc` and ESLint were not run |
| `cargo test` | **Not run** | Needs a working `rustc`; not attempted |
| Headless-browser scripts in `tests/desktop/manual/` | **Not run** | Need a built app and a running browser harness |
| Any manual UI testing | **Not done** | |

### The two failures

Both are in `backend/tests/test_layer_compose.py`, class `LayerApiTest`. They reproduce on a second run, so they are not flaky.

1. `test_cropped_framed_layer_renders`: a blue video layer, cropped to its middle half and placed over the right half of the canvas, with a border. The pixel at the layer's centre came out **red** (the main video) instead of **blue**. The layer did not appear where expected.
2. `test_stretched_layer_renders`: a full-width layer stretched to a wide box covering the top half. The bottom half should show the main (red) video; it came out **blue**. The layer filled more than its box.

**Diagnosis (done after the first audit pass): the tests are stale; the export is correct.** The tests build 320x180 source videos and read pixels at 320x180 coordinates, e.g. `f[90, 240]`. But the request asks for `"resolution": "720p"`, and commit `fea995f` (17 Nov, "offer every resolution the plan includes, scaling up past the source") made the export honour that, so the output is now 1280x720. The test, written one day earlier in `7a9854b`, still samples as if the frame were 320x180, so every probe lands in the wrong place (for example `f[90, 240]` is now in the top-left of the main video, which is red).

Proof: I re-ran the same two exports in a scratch script and sampled the same points scaled by 4 (1280/320). Results: stretched layer top = blue, bottom = red; cropped and framed layer: main video left = red, layer right = blue, border inside its left edge = orange, nothing past its edge = red. All four assertions of both tests hold at the scaled positions. The renderer and the API path are correct.

Fix (not applied, tests were not changed): either make the test request a resolution equal to the source (a 180p tier does not exist), or scale the probe coordinates by `frame.shape[1] / 320`. The second is a two-line change in `test_layer_compose.py`.

Latest commits touching these files: `66f60fe` (HDR/HEVC open and no length limits), `8db0713`, `7a9854b` (multilayer composition).

## Inventory

| Suite | Files | Cases (static count) | Runs in CI? |
|---|---|---|---|
| Desktop JS (`tests/desktop`) | 68 files | about 517 `test()`/`it()` calls; runner reports 522 | Only inside the desktop release workflow (on push and when "tests" is ticked); **not** in `ci.yml` |
| Backend (`backend/tests`) | 41 files | about 365 `def test_` | **No workflow runs them.** `ci.yml` only does `compileall` and `import app.main` and says no test suite exists |
| Rust (`src-tauri`) | inline unit tests | 33 passed, 6 ignored in the October docs | Release workflow, optional input |
| Headless browser scripts | 15 files in `tests/desktop/manual` | Manual, need a built app | No |
| React components | 0 test files | none | No |

## What the tests cover well

The editor's **pure logic** is tested heavily: timeline math, ripple edits, keyframes, masks, colour wheels, scopes, focus and smart zoom, camera and pointer maths, captions editing, transcript editing, voice tone, audio mixing and loudness, beats, multicam, layouts, templates, highlights and gameplay scoring, reframing, visual search ranking, entitlements, subscription plan changes, CORS and the bundle secret scan.

The **export pipeline** is tested against real ffmpeg: encoders and fallback, segmented export, progress, formats, local-path export, privacy masks, layer composition, focus export, text and sticker loops, audio mix, voice removal, dubbing, tone, enhance, and the webcam matte.

## Gaps

| Gap | Why it matters |
|---|---|
| Backend and Node tests are not in the pull-request workflow | The two failing tests above went unnoticed. CI can stay green while the export breaks |
| No component or UI tests | `VideoEditor.tsx` (6.5k lines) and `Panels.tsx` (4k lines) are covered only by pure-function tests and by manual headless scripts, which were last reported flaky (sleep-based steps) |
| Preview versus export agreement is tested for many features, not all | The failing tests are one example. A systematic pixel-comparison harness for every layer type would catch more |
| No GPU test path | NVENC is tested on a GTX 1650 by the author; CI has no GPU. On an RTX 2060 nothing was run |
| No test on the target hardware | All benchmarks use an i7-9750H and a GTX 1650. No 16 GB, RTX 2060 numbers exist |
| No licence or entitlement end-to-end test of the desktop path | `entitlements.test.ts` and `subscriptionPlans.test.ts` test the rules; nothing tests that the local engine rejects a forged or expired ticket (it does not: see monetization) |
| Real-recording quality is manual | Smart Zoom on real recordings, webcam matte through the UI, noisy microphones, Gaming Studio recall and precision are all "manual tests still required" in the docs; no results are recorded |
| macOS | Never built or run |
| Accessibility | No automated or manual screen-reader pass |
| Doc claims versus code | Docs report their own test counts (for example 214, 259, 93) that are now out of date. Use the current numbers above |

## Recommended test work (in order)

1. Diagnose and fix or correct the two failing tests.
2. Add a CI job that runs `npm run desktop:test:js` and `pytest backend/tests` (Windows runner or a Linux runner with ffmpeg) on every pull request. Update the stale comment in `ci.yml`.
3. Make the headless scripts wait on conditions rather than sleeping, then run them in CI against a production build (this was already the recommended next step in the October notes).
4. Add a single "export golden" test per layer type that renders through the HTTP endpoint and compares pixels.
5. Run the benchmark scripts (`backend/bench/export_bench.py`, `dub_bench.py`) on the RTX 2060 machine and record the results in the repository.
6. Add an engine test that a ticket with a bad signature or a missing one is refused when a secret is configured.
