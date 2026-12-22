# WipeClip Desktop: Technical Roadmap

Audit date: 21 December 2026. App version 1.1.4, HEAD `2ab8763`. Based on the repository as it is, not assumptions. Evidence for each item is in [WIPECLIP_PRODUCT_AUDIT.md](WIPECLIP_PRODUCT_AUDIT.md), [WIPECLIP_FEATURE_GAP_ANALYSIS.md](WIPECLIP_FEATURE_GAP_ANALYSIS.md), [WIPECLIP_MONETIZATION_STRATEGY.md](WIPECLIP_MONETIZATION_STRATEGY.md) and [WIPECLIP_TEST_COVERAGE_REPORT.md](WIPECLIP_TEST_COVERAGE_REPORT.md).

## Ground rules applied

- Do not rewrite the editor. Add features as new panels, new pure modules in `src/lib/editor` and new engine endpoints, behind the existing `Project` model.
- Do not delete existing functionality. Do not change entitlements or pricing without approval (items that would are marked **needs approval**).
- No mandatory cloud AI. Cloud features stay optional and consented, as the Assistant and the Studio review are today.
- Keep non-destructive editing and undo. New automation **proposes**, the user accepts, and acceptance is one undo step. The existing Draft and Highlights flows already work this way and are the pattern to copy.
- Focus markets: Europe first (French, German, Spanish, Italian), desktop app only.
- Estimates: complexity S (days), M (one to three weeks), L (a month or more). User and commercial value: High, Medium, Low. These are judgements from reading the code, not measured effort.

## 1. Critical bugs and reliability

| ID | Item | Complexity | Depends on | User value | Commercial value |
|---|---|---|---|---|---|
| C1 | Fix the two failing `LayerApiTest` tests. **Diagnosed: the tests are stale, the export is correct** (they probe 320x180 coordinates but the export is now 1280x720 since `fea995f`). Scale the probe coordinates by the frame width / 320. | S | none | Low (no user bug) | Low |
| C2 | Run the existing suites on every pull request: Node tests and backend `pytest`. Fix the stale comment in `ci.yml`. | S | C1 (so it starts green) | Medium | Medium |
| C3 | Local ticket trust (P1-1): the engine does not verify ticket signatures. Fix with asymmetric signing, or a licence file. **Needs approval** (changes how plans are enforced). | M | decision in the monetization strategy | Low | High |
| C4 | Diagnostics bundle (B3): a button that zips redacted logs. No code exists. Needed to support Europe-wide users you cannot reach by hand. | M | log redaction already exists (`redact.rs`) | Medium | Medium |
| C5 | Reconcile stale docs (B2 status, test counts, CI comment, release-validation) so the next reader can trust them. | S | none | Low | Low |
| C6 | Confirm release hygiene: installer signing state and a clean-machine install, upgrade and uninstall run. The docs call the installer unsigned; I did not check the current state. | S to M | certificate purchase if unsigned | High | High (SmartScreen warnings cost downloads) |
| C7 | GPU and RAM guard: before loading a heavy model, check free RAM and VRAM and refuse or serialise instead of failing mid-job. Today there are per-feature locks but no shared budget. | M | C8 | Medium | Medium |
| C8 | Log the GPU name, driver and free VRAM into the engine log and the diagnostics bundle (an NVML or `nvidia-smi` read). | S | none | Low | Medium (makes support possible) |

## 2. Quick wins

| ID | Item | Complexity | Depends on | User value | Commercial value |
|---|---|---|---|---|---|
| Q1 | **Simple / Creator / Professional view preference** that filters `TOOL_GROUPS` and chooses panel and export defaults. Stored as an app preference, never in the project. See the audit for the design. | M | none | High | High |
| Q2 | First-run: a short goal question ("record a tutorial", "edit a video", "make a short"), a bundled sample clip, and a checklist that ticks as the user does things. Replaces the three-line "Getting started". | S to M | Q1 | High | High |
| Q3 | Export "Best for…" presets (landscape, vertical, square) with format, quality, fps hidden unless Professional. | S | Q1 | Medium | Medium |
| Q4 | Brand Kit v1: a local file of logo, colours, font and caption style; one click applies it to captions, titles and a logo layer, as one undo step. Premium hook (custom fonts are already Pro). **Needs approval** if gated. | M | none | High | High |
| Q5 | Template export and import as a file: a project with media replaced by named slots. Prerequisite for any marketplace or agency pack. | M | project file format (`projectFile.ts`) | Medium | High |
| Q6 | HEVC on NVENC: `hevc_nvenc` for the HEVC option when the encoder works (the RTX 2060 supports it). First verify the bundled ffmpeg includes it. | S | ffmpeg build check | Medium | Low |
| Q7 | Tool search: a quick-find box over the 20 tools and their sections. | S | none | Medium | Low |
| Q8 | A local rule-based fallback for the Assistant's top ten commands (remove pauses, add captions, set aspect, apply look) so it works offline and without sign-in. The edit functions in `src/lib/assistant/edits.ts` are already local. | M | Q1 | Medium | Medium |
| Q9 | Show a "this needs the internet" reason and the offline state on Export before the user waits. | S | none | Medium | Low |

## 3. High-value AI features (local first)

All of these propose changes for review. None needs a cloud model.

| ID | Item | Complexity | Depends on | User value | Commercial value |
|---|---|---|---|---|---|
| A1 | **Auto Creator v1 for speech footage**: transcript, pause and filler removal, captions, music, aspect, look, shown as a reviewable Draft. No new model; it orchestrates existing pure modules (`speechEdits.ts`, `draft.ts`, `musicGen.ts`, `templates`). | L | C1, Q1 | High | High |
| A2 | **Hook Generator**: pick the strongest 3 to 10 seconds from transcript and audio energy (and highlight scores), propose moving it to the front, with a caption. Text rewriting is optional (see A8); the first version is extractive, so it needs no language model. | M | A1 | High | High |
| A3 | **Variations**: N project copies (different pacing, caption style, music, aspect) shown as cards; pick one. A project is JSON, so copies are cheap. | M | A1 | Medium | High |
| A4 | **Person-aware reframing**: a first-pass subject track from a face or person detector, written as position keyframes (the same mechanism `reframe.ts` uses), editable by hand, with a "check this clip" flag when confidence is low. Needs a small detector model; a selfie segmenter already ships. | M to L | none | High | High |
| A5 | **Smart B-roll**: from the transcript pick moments that name things; search the user's own footage with the existing visual search, plus optional stock; place accepted clips as video layers. | L | A1, Find (exists) | High | High |
| A6 | **Content repurposing**: long recording to several short clips (highlight signals for speech, hook, captions, vertical reframing), using the existing batch export. | L | A2, A4 | High | High |
| A7 | **Thumbnail designer**: choose frames (Find, face detection), cut the person out (webcam matte), add text from a template and brand kit, export a PNG. | M | Q4, A4 | Medium | Medium |
| A8 | **Optional local language model** for hook wording, titles and chapter names. Prefer detecting a user-installed local model server and treating it as an opt-in (nothing is bundled and nothing is required), or shipping a small quantised model through the engine's existing ONNX runtime. Both are optional; evaluate quality and RAM on 16 GB first. | L | measure on the target machine | Medium | Medium |
| A9 | European language depth: French, German, Spanish and Italian filler lists and hesitation tuning (fillers are English only today), and caption quality checks. | M | none | High (market) | High |

## 4. UI and UX improvements

| ID | Item | Complexity | Depends on | User value | Commercial value |
|---|---|---|---|---|---|
| U1 | A "Make a video" start entry that leads to Auto Creator, templates or recording, instead of a bare dropzone. | M | A1, Q1 | High | High |
| U2 | Keyboard and screen-reader accessibility pass; the October notes list it as not done. | M | none | Medium | Medium |
| U3 | Extract features out of `VideoEditor.tsx` and `Panels.tsx` into per-feature hooks and files, one feature at a time, without behaviour change. This is maintenance, not a rewrite. | L (ongoing) | C2 first, so tests guard each move | Low | Medium (speeds every later item) |
| U4 | Show plan-gated tools as "included from Starter" with a one-click "try it" that exports a watermark-free preview, instead of failing at export. **Needs approval.** | M | none | Medium | High |
| U5 | Replace the sleep-based headless scripts with condition waits and run them in CI. | M | C2 | Low | Medium |

## 5. Monetization improvements

All **need approval**. Details in the monetization strategy.

| ID | Item | Complexity | Depends on | User value | Commercial value |
|---|---|---|---|---|---|
| M1 | Signed licence file with offline grace (Ed25519, public key in the app and engine). | M | C3 decision | Medium | High |
| M2 | Device activations and seat counts. | M | M1 | Low | High (agency, lifetime) |
| M3 | Lifetime plan, local features only. | S after M1 | M1 | Medium | Medium to High |
| M4 | Agency plan: seats plus shared brand kit and template pack. | M | M2, Q4, Q5 | Medium | High |
| M5 | Template marketplace (first-party, then third-party sellers). | L | Q5, payments check | Medium | Medium |
| M6 | Review whether credits and daily export limits still serve desktop users. | S | analytics | Low | Medium |

## 6. Performance improvements

| ID | Item | Complexity | Depends on | User value | Commercial value |
|---|---|---|---|---|---|
| P1 | **Measure the target machine first** (RTX 2060, 16 GB, Windows 11): Whisper on GPU and CPU, voice translation, noise removal, visual search, a 30-minute export, VRAM and RAM peaks. Put the results in the repository. Everything below is guesswork without this. | S | the machine | n/a | n/a |
| P2 | Try a GPU execution provider for the ONNX models (a DirectML build works on any Windows GPU without a CUDA install). Candidates: visual search, OCR, European speech, voice cleanup. Measure each, because the existing note says the GPU was slower for the matte model. | M | P1 | High if faster | Medium |
| P3 | Consolidate speech to one stack (the engine), retiring the in-page WebGPU worker once the engine path is proven, to remove a second model download and code path. | M | P1, C2 | Medium | Low |
| P4 | A small model scheduler: serialise or evict by RAM and VRAM budget when voice translation, noise removal and an export overlap. | M | C7, C8 | Medium | Medium |
| P5 | Hardware paths for formats that use the CPU today (HEVC on NVENC, see Q6). | S | Q6 | Medium | Low |
| P6 | Audio pass split for export speed (listed as non-blocking in the October notes). | M | none | Medium | Low |
| P7 | Re-measure 30-minute and 1-hour exports and a low-end 8 GB machine; the docs say these are not measured. | S | machines | Medium | Medium |

## 7. Long-term opportunities

| ID | Item | Complexity | Depends on | User value | Commercial value |
|---|---|---|---|---|---|
| L1 | macOS: the design exists (`MACOS.md`), nothing has been built or run. Needs a Mac or a CI macOS build. | L | hardware | High for the segment | High |
| L2 | Project interchange (XML or EDL) so professionals can move work to and from other editors. | M | none | Medium | Medium |
| L3 | Optional review links and team comments for agencies (a cloud service, strictly optional). | L | M4 | Medium | High |
| L4 | A plugin or script surface for templates and presets. | L | Q5, M5 | Low | Medium |
| L5 | Multi-speaker diarisation for translation (overlapping speakers are not detected today). | L | none | Medium | Medium |
| L6 | A vision-language model for scene understanding (not done today). Only after A8 and P1 show it fits 16 GB. | L | A8 | Medium | Medium |

## Suggested sequence

1. **Weeks 1 to 2:** C1, C2, C5, C8, P1. Make the test suite trustworthy and measure the real target.
2. **Weeks 2 to 4:** Q1, Q2, Q3 (modes and onboarding), Q6, C4. The cheapest improvements to first-run experience and support.
3. **Month 2:** decide C3 and M1, then A9, Q4, Q5 and A1.
4. **Month 3:** A2, A3, A4, then P2 once P1 has numbers.
5. **Later:** A5, A6, A7, M4, M5 and L1.

## What I would not do

- Rewrite `VideoEditor.tsx` or the export pipeline.
- Make the Assistant or any feature require the cloud.
- Add a language model as a hard dependency.
- Ship features to Europe before the French, German, Spanish and Italian paths are checked end to end.
- Change prices or tiers inside a feature release.
