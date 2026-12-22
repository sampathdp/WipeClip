# WipeClip Desktop: Feature Gap Analysis

Audit date: 21 December 2026. App version 1.1.4, HEAD `2ab8763`. Read with [WIPECLIP_PRODUCT_AUDIT.md](WIPECLIP_PRODUCT_AUDIT.md).

## Classification rules

A feature is **Already implemented** only if code for it exists, is reachable from the UI, and has automated tests that exercise its logic. A feature is **Implemented but unverified** if that is true but real-world quality has not been measured (the docs say so, or no result file exists). **Partially implemented** means useful building blocks exist but the feature as named in the brief does not. **Missing** means nothing found. A documentation mention alone never counts.

No test in this audit exercised the UI by hand. "Tested" below means the repository's own automated tests, of which I ran the JS suite (522 of 522 pass) and the backend suite (361 pass, 2 fail, 2 skipped) [run]. The Rust tests and the headless-browser scripts were not run.

## Summary

| # | Feature in the brief | Classification | One-line reason |
|---|---|---|---|
| 1 | AI Auto Creator | **Partially implemented** | Draft (screen recordings) and the Gaming Studio auto-build edits; nothing does it for ordinary footage, and the conversational route needs the cloud |
| 2 | Multiple AI editing variations | **Missing** | Seven gameplay reel templates are the only "same footage, different cut" mechanism |
| 3 | AI Hook Generator | **Missing** | No hook concept anywhere in the code |
| 4 | AI Brand Kit | **Missing** | No saved brand colours, fonts, logo or caption style set |
| 5 | Smart B-roll | **Partially implemented** | Manual stock browser and visual search of your own footage; no matching to the script |
| 6 | Content Repurposing | **Partially implemented** | Vertical and square presets, gameplay action-follow reframing, batch export of highlights; no long-to-shorts for speech |
| 7 | AI Thumbnail Designer | **Missing** | Only frame grabbing exists |
| 8 | AI Audio Studio | **Implemented but unverified** | Broad, tested logic; real-microphone quality is listed as manual and not verified here |
| 9 | Improved AI Reframing | **Partially implemented** | Follows gameplay action and recorded activity; centres everything else; no face or person awareness |
| 10 | Agency workflows | **Missing** | Single-user app, no client projects, review, roles or bulk |
| 11 | Template marketplace | **Missing** | Fixed templates compiled into the app |

## Detail

### 1. AI Auto Creator: Partially implemented

What exists:
- **Draft** for screen recordings: proposes zooms, cuts, chapters, annotations (named clicked buttons and terminal commands), and privacy masks; nothing applies until accepted; applied as one undo step [code, `draft.ts`, `sceneAnalysis.ts`]. Tests: `draft.test.ts`, `scenes.test.ts`, `tutorial.test.ts`.
- **Gaming Highlights Studio**: analyses gameplay and proposes moments with explainable signals, categories and scores [code, `gameplay.ts`]. Recall and precision on real footage are **not measured**: the plan says numbers are reported only once measured, and an evaluation script (`scripts/highlights-eval.ts`) exists but no results are in the repository [code].
- **Templates**: eight project templates (Vlog, Product promo, How-to, Cinematic, Vertical short, Gaming, Travel, Podcast clip) that set look, transitions, title and effects [code].
- **Assistant**: natural-language edits with a tool set (cut, remove pauses and fillers, captions, text, aspect, look, transitions, speed, music, cut to beat, switch cameras, markers, search footage) [code]. It calls the cloud and needs a sign-in.

What is missing: one entry point that takes arbitrary footage (talking head, vlog, interview) and produces a first cut with captions, music, aspect and look in one step, locally.

Building blocks to combine: transcript, filler and pause removal (`speechEdits.ts`), highlight scoring, music generation (`musicGen.ts`), captions, canvas presets and templates. A local planner is mostly orchestration over existing pure functions.

### 2. Multiple AI editing variations: Missing

Nothing generates two or three alternative cuts of the same footage. The nearest mechanism is seven gameplay reel templates (Best moments, Crazy driving, Best shootouts, Chase, Cinematic, Unexpected, Funny characters) [code, `reelTemplates.ts`], which re-rank moments, not whole edits.

Because a project is plain JSON and cheap to copy (`highlightProject` already makes a copy per highlight for batch export), variants are feasible as "N project copies with different parameters, shown as cards".

### 3. AI Hook Generator: Missing

No code. Inputs that would feed it already exist: the word-timed transcript, speech and audio energy peaks, and highlight scores.

### 4. AI Brand Kit: Missing

No saved palette, logo, font set or caption style. Pieces: caption presets, text styles, custom fonts (Pro-gated), image layers for logos, canvas backgrounds. Templates do not capture user branding.

### 5. Smart B-roll: Partially implemented

- **Stock library** in Elements: free photos and videos, credited, fetched by id through the website [code]. It needs a provider key configured on the server; I did not verify that it is. It depends on the website and internet.
- **Find in your video**: SigLIP text to image search over your own footage, local [code, `visualSearch.ts`, tests pass].

Missing: reading the transcript, picking moments that need cover, and proposing clips from the user's own library or stock. Find already supplies the "match a phrase to footage" half locally.

### 6. Content Repurposing: Partially implemented

- Creator presets (Landscape, Vertical, Square, Software tutorial) set the canvas and reframe each clip around recorded activity [code].
- Batch export writes each highlight as its own file in project, vertical or square form [code, `BatchExportDialog.tsx`].
- Missing: turning a long talk, podcast or tutorial into several short, captioned clips with hooks and titles; per-platform export packs; scheduling.

### 7. AI Thumbnail Designer: Missing

Frame thumbnails inside the editor are for navigation. The website's frame grabber is out of scope. No layout, text, face cut-out or export for a thumbnail. Building blocks: webcam background removal (a person cut-out), text overlays, canvas backgrounds, still export of a frame.

### 8. AI Audio Studio: Implemented but unverified

Present and tested at the logic level:
- Clean up audio: noise, echo, background removal, clipping repair, mouth sounds, wind, breaths, hesitations, fillers; Enhance voice; Restore voice; Remove voice [code, release notes 1.0.1, 1.0.2, 1.1.4].
- Tone presets and EQ, de-esser, compressor, volume curves, ducking, loudness (-14, -16, -23 LUFS) with a limiter, mixer with meters, solo and mute [code].
- Music generation on the computer in several styles, matched to the video length, with beats [code].
- Script to speech and voice translation between English, French, German, Spanish and Italian [code].

Why "unverified": the docs list real noisy-microphone recordings and loudness of a real export against a meter as manual checks still required, and I found no result. Loudness is documented as reading up to about 1.5 LU low on wide-stereo content. Noise reduction needs a 277 MB model and, on the CPU, runs at about 1.5 times real time for Restore voice [doc].

### 9. Improved AI Reframing: Partially implemented

- Gameplay: the crop follows the action like a slow camera operator (dead zone, speed limit, smoothed path), with steady and fit-with-blur fallbacks; it reports when it could not follow [code, `reframe.ts`, tests pass].
- Recordings: centred on recorded clicks, typing and pointer.
- Everything else: centred, with a note to check it [code, `creatorPresets.ts`].
- Layer motion tracking exists (`motionTrack.ts`) for attaching text or masks to something that moves.

Missing: person and face aware crops for talking-head video, multi-speaker handling, a visible track the user can correct. Feasibility: a person segmenter (MediaPipe selfie model) already ships and is run on a CPU for webcam matting; a centroid per frame would give a first-pass subject track. That is a design inference, not tested.

### 10. Agency workflows: Missing

Single account, single user, local projects. No client or brand workspaces, shared template library, review link, comments, approval, roles, bulk export queues or usage reporting. The website has referrals and an admin panel, which are not workflow tools. Project files (`projectFile.ts`) let projects be shared by hand.

### 11. Template marketplace: Missing

Templates are TypeScript constants (`projectTemplates.ts`, `reelTemplates.ts`) shipped in the app. A template is already almost a project file without media, so a marketplace would need a template package format, signing, a catalogue API and payment. See the monetization strategy.

## Other implemented features that matter for the roadmap

| Feature | Status | Note |
|---|---|---|
| Captions with local Whisper, 24 languages, SRT/VTT | Implemented, tested | Sinhala and Indic accuracy work is in the notes; Europe is the market focus now |
| European captions and voice translation (fr, de, es, it, en) | Implemented, tested on a benchmark | 1.1.0 and 2.0 measurements in `DUB.md`. Not measured: a 30-minute recording or a low-end machine |
| Smart Zoom 2 and cursor for recordings | Implemented, tested; subjective review on real recordings listed as manual | |
| Webcam background removal | Implemented, tested with real ffmpeg; real webcam recording through the UI listed as manual | |
| Multicam, split screen, keyframes, masks, LUTs, curves, scopes | Implemented, tested at logic level | |
| macOS | Not built or run | Do not market |
