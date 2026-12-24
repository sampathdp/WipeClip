# AI Auto Creator (desktop)

Footage in, three editable versions out: Hook-Forward, Professional, Storytelling. Everything runs on the computer; no cloud AI, no credits.

Open it from the start screen ("AI Auto Creator") or the editor's "More" menu.

## How it works

| Step | Code | Reuses |
|---|---|---|
| Open videos | `autoCreator/media.ts`, `recording.ts` | import probe, `playable.ts`, recorder import and track alignment; or the videos of a saved project |
| Sound | `analysis.ts` | `audioAnalysis.ts` (pauses, clipping), `hesitations.ts`, `speechEdits.ts` |
| Speech | `media.ts` | `captions.ts` `transcribe` (the engine's Whisper) |
| Picture | `media.ts` | engine `/api/video/motion` (movement, scene changes) |
| Moments and scores | `content.ts` | |
| Edit plans (version 1) | `plan.ts`, `types.ts` | `timeline.ts` layout, `loudness.ts` |
| Checks | `validate.ts` | |
| Project | `project.ts` | caption layers, `musicGen.ts`, ordinary clips, text and audio |
| Jobs, saving | `job.ts` | `projectStore.ts` |
| Screens | `components/autoCreator/` | |

Changes outside these folders: `VideoEditor.tsx` (two start buttons; opens a saved project when asked), `desktop/app/page.tsx` (mounts the screen), `speech.py` (`gpu_status` also reports graphics memory).

No new dependencies. No change to the project format or database: the results are ordinary projects. Four are saved per run (the three versions and the untouched footage); video files are stored once and shared. Existing projects are never written to.

### The three styles

| | Hook-Forward | Professional | Storytelling |
|---|---|---|---|
| Order | best opening line first, then as filmed | as filmed | as filmed |
| Fillers and restarts cut (medium intensity) | clear and likely | clear only | none |
| Length without a target | 60 to 90 s, by platform | everything spoken | everything |
| Cuts | tight, punch-ins | gentle, fade between files | wide, crossfades |
| Adds | hook text | | title; beginning/middle/ending markers when there's enough material |

Pieces under 1 s are left out. Hook-Forward doesn't open on silence when any footage can be heard. Every stretch left out is listed with its words. The removed footage is still in the file, so trimming a clip outwards brings it back.

## Limitations

- **No language model.** Importance, hooks, titles and content type come from rules: cue phrases (English, French, German, Spanish, Italian), numbers, questions, repeated words, loudness, movement. It doesn't understand meaning. Titles and hooks are the speaker's own words, shortened.
- **Highlights and hooks are suggestions** with a confidence, not judgments of quality.
- **Content type** only changes which music style is suggested. It doesn't change the cuts.
- **Footage quality isn't judged** (blur, exposure, shake). Clipped audio and the noise floor are measured but not shown or repaired.
- **Not face aware.** "Crop the centre" crops the centre.
- **Dropped-in files have no picture analysis** (the engine needs a path). Use "Add video". Without it, a silent stretch in a talking video is treated as a pause even if something happens on screen.
- **Filler words** are an English list. Held sounds ("aaa", "mmm") are found from audio in any language.
- **Versions open with an empty undo history.** To go back, open the "original footage" project.
- **Recordings** need "Add recording" (or a project made from one): the recorder saves microphone and system audio beside the video. They are mixed for analysis and cut with the clips, as separate audio tracks. They aren't linked to the clips, so moving or trimming a clip in the editor doesn't move its sound. The webcam picture isn't added.
- **Speech** is transcribed only when a voice detector hears someone (the same check as captions): Whisper invents words over music and takes minutes doing it. Singing hasn't been tested.
- **Music** is a 32 s piece generated on the device, repeated to the length of the edit, at a fixed low level. Automatic ducking is a paid editor tool and is left to the user.
- **Previews** show cuts, captions and titles only.
- **Using a project's videos** takes its original files, not its edits.
- **Memory:** the 16 kHz sound of every video is held while the screen is open, about 230 MB per hour of footage.
- Running "Generate" again saves four more projects.

## Measurements

i7-9750H, GTX 1650 (4 GB). No RTX 2060 was available.

| What | Time |
|---|---|
| Transcribing 132 s of speech, processor | 54 to 59 s |
| Same, graphics card, first run | 17 s |
| Same, graphics card, model loaded | 6.3 s (about 1 GB of graphics memory) |
| Analyzing 33 s of footage in the app, processor | 43 to 70 s |
| Generating three versions with music, 3:49 of 1080p60 footage | 21 s (545 s before the music was looped) |
| Exporting the 27 s Professional version, 720p | 38 s |
| Exporting the 1:02 Hook-Forward version, 720p60 | about 2 minutes |

## Tests

- `npm run desktop:test:js`: `tests/desktop/autoCreator.test.ts` covers analysis, selection, silence handling, style differences, timestamps and caption sync, validation, missing audio, project files, saving, original preservation, failure and cancellation.
- `backend/tests/test_gpu_status.py`.
- `tests/desktop/manual/preview-autocreator.mjs`: headless Chrome with the real engine and speech model. Imports two videos, analyzes, generates, opens all three, splits and undoes, checks music and picture, exports one. Only Tauri's bridge and the website's export ticket are stand-ins. Set `WIPECLIP_PREVIEW_TMP` to a drive with space.

The engine's processor fallback after a graphics card failure is the engine's existing behaviour and isn't re-tested here.

## Manual testing still needed

In the installed app:

1. "Add video" with real camera footage: a talking head, a two-person interview, a travel clip, a long (20+ minute) recording.
2. Cancel during transcription and during the picture check, then analyze again.
3. Open each version, play it through, listen at every cut, export.
4. A 9:16 version from 16:9 footage with both shape options.
5. French, German, Spanish or Italian speech.
6. A moved source file, then "use a project's videos".

Also untested: macOS, and the built engine (`engine.exe`), which needs rebuilding to report graphics memory.
