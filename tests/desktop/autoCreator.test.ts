// Run with: npm run desktop:test:js
// AI Auto Creator (src/lib/editor/autoCreator): analysis, the three editing
// styles, validation, project building, the job (cancel, failure, retry)
// and saving on an in-memory IndexedDB. The speech fixture and the caption
// layout are the real ones; only the speech model and picture are stand-ins.
import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { beforeEach, test } from "node:test";
import { IDBFactory } from "fake-indexeddb";
import { analyzeSource, RATE, type SourceInput } from "../../src/lib/editor/autoCreator/analysis.ts";
import { sentences, understand } from "../../src/lib/editor/autoCreator/content.ts";
import { analyzeFootage, generateVariations, originalProject, type Footage, type MediaDeps } from "../../src/lib/editor/autoCreator/job.ts";
import { buildPlan, buildPlans, defaultPreferences } from "../../src/lib/editor/autoCreator/plan.ts";
import { planToProject } from "../../src/lib/editor/autoCreator/project.ts";
import { mixCompanions, recordingFootage } from "../../src/lib/editor/autoCreator/recording.ts";
import { parseManifest } from "../../src/lib/recorder/format.ts";
import type { EditPlan, Preferences } from "../../src/lib/editor/autoCreator/types.ts";
import { validatePlan, validateProject } from "../../src/lib/editor/autoCreator/validate.ts";
import { allOptions, applyBrand, type ApplyDeps } from "../../src/lib/editor/brand/apply.ts";
import { newKit } from "../../src/lib/editor/brand/types.ts";
import { readProjectFile, createProjectFile } from "../../src/lib/editor/projectFile.ts";
import { DEFAULT_TEXT } from "../../src/lib/editor/textRaster.ts";
import { listProjects, loadProject, isProjectProblem, newProjectInfo, saveProject, saveSource } from "../../src/lib/editor/projectStore.ts";
import { rippleCut } from "../../src/lib/editor/ripple.ts";
import { layout, splitAt } from "../../src/lib/editor/timeline.ts";
import { migrateProject, newClip, type MediaSource, type Overlay, type TranscriptWord } from "../../src/lib/editor/types.ts";

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

/** Sentences as [start, text]; each word 0.3 s. */
function speak(lines: [number, string][]): TranscriptWord[] {
  return lines.flatMap(([at, text]) => text.split(" ").map((w, i) => ({ start: at + i * 0.3, end: at + i * 0.3 + 0.28, text: w })));
}

/** Sound: a tone where `words` are, silence elsewhere. */
function sound(duration: number, words: TranscriptWord[], level = 0.2): Float32Array {
  const out = new Float32Array(duration * RATE);
  for (const w of words) {
    for (let i = Math.floor(w.start * RATE); i < Math.min(out.length, w.end * RATE); i++) out[i] = level * Math.sin((2 * Math.PI * 220 * i) / RATE);
  }
  return out;
}

const TALK: [number, string][] = [
  [1, "Today we visit a small bakery in town."],
  [6, "um the oven was built long ago."],
  [13, "Here is the secret to the best bread you need to know."],
  [19, "And it takes 36 hours to prove the dough."],
  [26, "We we tasted the bread straight from the oven."],
  [32, "Thank you for watching and see you next time."],
];

function input(over: Partial<SourceInput> = {}, id = "src_a"): SourceInput {
  const words = speak(TALK);
  return { sourceId: id, name: "talk.mp4", duration: 40, width: 1920, height: 1080, fps: 30, hasAudio: true, samples: sound(40, words), words, language: "en", picture: null, ...over };
}

const analysisOf = (...list: SourceInput[]) => understand(list.map(analyzeSource));
const prefs = (over: Partial<Preferences> = {}): Preferences => ({ ...defaultPreferences(), ...over });
const source = (id = "src_a", duration = 40): MediaSource => {
  const file = new File([new Uint8Array(2000)], `${id}.mp4`, { type: "video/mp4" });
  return { id, kind: "original", file, url: "blob:test", duration, width: 1920, height: 1080, fps: 30, hasAudio: true };
};
const planned = (p: EditPlan) => validatePlan(p, [source("src_a", 40), source("src_b", 40)], 30);
const captions = (words: TranscriptWord[]): Overlay[] =>
  words.map((w, i) => ({ id: `cap${i}`, kind: "text", caption: true, start: w.start, end: w.end, x: 0.5, y: 0.8, width: 0.25, rotation: 0, opacity: 1, animIn: "none", animOut: "none", hidden: false, locked: false, text: { ...DEFAULT_TEXT, content: w.text } }));
const spoken = (p: EditPlan) => p.words.map((w) => w.text).join(" ");

test("transcript analysis: sentences, pauses and disfluencies with confidence", () => {
  assert.equal(sentences(speak(TALK)).length, 6);
  const s = analyzeSource(input());
  assert.ok(s.silences!.length >= 4, "pauses found");
  const kinds = s.disfluencies.map((d) => d.kind);
  assert.ok(kinds.includes("filler") && kinds.includes("repeat"), String(kinds));
  assert.ok(s.disfluencies.every((d) => ["low", "medium", "high"].includes(d.confidence) && d.end > d.start));
});

test("highlight selection: the cue sentence ranks first and every moment has times and confidence", () => {
  const a = analysisOf(input());
  assert.match(a.hooks[0].text, /secret/);
  assert.ok(a.hooks[0].why.length > 0);
  assert.ok(a.moments.every((m) => m.end > m.start && m.confidence && m.score >= 0 && m.score <= 1));
});

test("silence handling: pauses go, silent footage with movement stays", () => {
  const still = buildPlan("professional", analysisOf(input()), prefs(), { fps: 30 });
  assert.ok(still.duration < 30, `pauses removed, got ${still.duration}`);
  assert.ok(still.removed.some((r) => r.kind === "pause"));
  // Words from 1 s to 4 s; then silent but moving until 20 s.
  const words = speak([[1, "Look at this view from the hill."]]);
  const moving = input({ duration: 20, words, samples: sound(20, words), picture: Array.from({ length: 40 }, (_, i) => ({ t: i / 2, motion: 12, scene: 0 })) });
  const plan = buildPlan("professional", analysisOf(moving), prefs(), { fps: 30 });
  assert.ok(plan.duration > 17, `moving footage kept, got ${plan.duration}`);
  // A video without speech is never thinned on silence.
  const silent = buildPlan("professional", analysisOf(input({ words: [], samples: new Float32Array(40 * RATE) })), prefs(), { fps: 30 });
  assert.ok(silent.duration > 39, `got ${silent.duration}`);
});

test("no speech is lost in professional and story without a target length", () => {
  const a = analysisOf(input());
  for (const style of ["professional", "story"] as const) {
    const plan = buildPlan(style, a, prefs(), { fps: 30 });
    for (const line of ["bakery", "secret", "36", "tasted", "watching", "oven"]) assert.ok(spoken(plan).includes(line), `${style} lost ${line}`);
  }
});

test("the three styles differ", () => {
  const [hook, pro, story] = buildPlans(analysisOf(input()), prefs({ platform: "tiktok", aspect: "9:16", targetSeconds: 15 }), { fps: 30 });
  assert.match(hook.words.slice(0, 4).map((w) => w.text).join(" "), /Here is the secret/);
  assert.equal(hook.texts[0].role, "hook");
  assert.ok(hook.duration <= 16.5, `hook ${hook.duration}`);
  assert.ok(hook.clips.every((c) => !c.transition));
  assert.ok(pro.removed.some((r) => r.kind === "not-selected" && r.text), "dropped sentences are listed with their words");
  const [, proFull, storyFull] = buildPlans(analysisOf(input()), prefs(), { fps: 30 });
  assert.ok(!spoken(proFull).includes("um "), "clear filler removed");
  assert.ok(spoken(storyFull).includes("um "), "story keeps it as said");
  assert.ok(storyFull.duration > proFull.duration);
  assert.equal(story.style, "story");
});

test("story structure only when there's enough material", () => {
  const full = buildPlan("story", analysisOf(input()), prefs(), { fps: 30 });
  assert.equal(full.chapters.length, 0, "short result: nothing forced");
  assert.ok(full.warnings.some((w) => /beginning, middle and ending/.test(w)));
});

test("timeline and timestamps: valid plans, no footage twice, captions in sync", () => {
  const b = input({}, "src_b");
  const a = analysisOf(input(), b);
  for (const plan of buildPlans(a, prefs(), { fps: 30 })) {
    assert.deepEqual(planned(plan), [], plan.style);
    for (const word of plan.words) {
      const clip = plan.clips.find((c) => word.start >= c.at - 0.01 && word.start < c.at + (c.end - c.start) + 0.02)!;
      assert.ok(clip, `${plan.style}: a word outside every clip`);
    }
    // A word's timeline time maps back to where it was said in the file.
    const w = plan.words.find((x) => x.text === "secret")!;
    const c = plan.clips.find((x) => w.start >= x.at && w.start < x.at + x.end - x.start)!;
    assert.ok(Math.abs(c.start + (w.start - c.at) - (13 + 3 * 0.3)) < 0.05, `${plan.style}: audio and captions out of sync`);
  }
});

test("validation refuses bad plans", () => {
  const good = buildPlan("professional", analysisOf(input()), prefs(), { fps: 30 });
  const bad = (change: (p: EditPlan) => void) => {
    const p = structuredClone(good);
    change(p);
    return validatePlan(p, [source()], 30);
  };
  assert.ok(bad((p) => (p.clips[0].end = 99)).length);
  assert.ok(bad((p) => (p.clips[0].sourceId = "gone")).length);
  assert.ok(bad((p) => (p.clips[1].start = p.clips[0].start)).length);
  assert.ok(bad((p) => (p.clips[1].at += 3)).length);
  assert.ok(bad((p) => (p.clips[0].start = NaN)).length);
  assert.ok(bad((p) => (p.version = 2 as never)).length);
});

test("missing audio and empty footage don't break planning", () => {
  const noAudio = analysisOf(input({ hasAudio: false, samples: null, words: [] }));
  assert.ok(noAudio.warnings.some((w) => /no sound/.test(w)));
  for (const plan of buildPlans(noAudio, prefs({ music: { on: true, style: "auto" } }), { fps: 30 })) {
    assert.deepEqual(planned(plan), []);
    assert.equal(plan.words.length, 0);
  }
  const short = analysisOf(input({ duration: 6, words: [], samples: new Float32Array(6 * RATE) }));
  assert.ok(short.warnings.some((w) => /little footage/.test(w)));
});

test("a video without speech isn't dropped just because its picture wasn't measured", () => {
  const broll = input({ duration: 8, words: [], samples: null, hasAudio: false }, "src_b");
  for (const plan of buildPlans(analysisOf(input(), broll), prefs(), { fps: 30 })) {
    assert.ok(plan.clips.some((c) => c.sourceId === "src_b"), `${plan.style} dropped the b-roll`);
  }
  const still = input({ duration: 8, words: [], samples: null, hasAudio: false, picture: [{ t: 1, motion: 0, scene: 0 }] }, "src_b");
  const pro = buildPlan("professional", analysisOf(input(), still), prefs(), { fps: 30 });
  assert.ok(pro.removed.some((r) => r.sourceId === "src_b" && r.kind === "not-selected"));
});

test("long versions repeat a short piece of music to the end", () => {
  const plan = buildPlan("story", analysisOf(input()), prefs({ music: { on: true, style: "chill" } }), { fps: 30 });
  const project = planToProject(plan, { fps: 30, captionLayers: captions, music: { sourceId: "snd", duration: 8, label: "Music" } });
  const total = layout(project, 30).total;
  assert.ok(project.audio.length > 1);
  project.audio.forEach((a, i) => assert.ok(Math.abs(a.start - i * 8) < 1e-9 && a.duration > 0 && a.duration <= 8));
  const last = project.audio.at(-1)!;
  assert.ok(Math.abs(last.start + last.duration - total) < 1e-6);
});

test("a stray word is never offered as the hook or put on screen as a title", () => {
  const words = speak([[2, "I'm"], [9, "so"]]);
  const a = analysisOf(input({ duration: 30, words, samples: sound(30, words) }));
  for (const plan of buildPlans(a, prefs(), { fps: 30, name: "clip7" })) {
    assert.equal(plan.hook, "", plan.style);
    assert.deepEqual(plan.texts, [], plan.style);
  }
});

test("generated projects are ordinary projects: editable and reopened from a project file", async () => {
  const plan = buildPlan("story", analysisOf(input()), prefs(), { fps: 30 });
  const project = planToProject(plan, { fps: 30, captionLayers: captions });
  assert.deepEqual(validateProject(project, [source()], 30), []);
  assert.deepEqual(migrateProject(structuredClone(project)).clips, project.clips);
  // The editor's own operations work on it.
  const lay = layout(project, 30);
  const split = splitAt(project, lay, lay.clips[0].start + lay.clips[0].duration / 2)!;
  assert.equal(split.clips.length, project.clips.length + 1);
  const cut = rippleCut(project, lay, 0.5, 1.5);
  assert.ok(cut.ok);
  const file = await createProjectFile({ name: "x", createdAt: 0 }, project, [source()]);
  const opened = await readProjectFile(new File([file], "x.wipeclip"));
  assert.equal(opened.project.clips.length, project.clips.length);
  assert.equal(opened.project.overlays.length, project.overlays.length);
});

const footage = (): Footage[] => [{ source: source(), name: "talk.mp4" }];
const deps = (over: Partial<MediaDeps> = {}): MediaDeps => ({
  decode: async () => sound(40, speak(TALK)),
  transcribe: async () => ({ language: "en", words: speak(TALK) }),
  picture: async () => null,
  ...over,
});
const none = () => {};

test("original project preserved, three copies saved, media stored once", async () => {
  const src = source();
  await saveSource(src);
  const before = newProjectInfo("My own edit");
  const mine = { ...originalProject(footage()), clips: [newClip("mine", src.id, 2, 9)] };
  await saveProject(before, mine, [src], null);

  const result = await analyzeFootage(footage(), deps(), new AbortController().signal, none);
  const made = await generateVariations(footage(), result, prefs(), "talk", { captionLayers: captions }, new AbortController().signal, none);

  assert.equal(made.variations.length, 3);
  const kept = await loadProject(before.id);
  assert.ok(!isProjectProblem(kept));
  assert.deepEqual(kept.project.clips.map((c) => [c.id, c.start, c.end]), [["mine", 2, 9]]);
  assert.equal((await listProjects()).length, 5);
  for (const v of made.variations) {
    const opened = await loadProject(v.info.id);
    assert.ok(!isProjectProblem(opened));
    assert.deepEqual(opened.project.clips.map((c) => c.id), v.project.clips.map((c) => c.id));
  }
  const keys = await new Promise<IDBValidKey[]>((res) => {
    const open = indexedDB.open("wipeclip-editor");
    open.onsuccess = () => {
      const r = open.result.transaction("sources").objectStore("sources").getAllKeys();
      r.onsuccess = () => res(r.result);
    };
  });
  assert.deepEqual(keys, [src.id]);
});

test("a failed transcription is reported, the rest goes on, and a retry redoes it", async () => {
  const done = new Map();
  const signal = new AbortController().signal;
  const failed = await analyzeFootage(footage(), deps({ transcribe: async () => Promise.reject(new Error("model missing")) }), signal, none, done);
  assert.ok(failed.analysis.warnings.some((w) => /model missing/.test(w)));
  assert.equal(done.size, 0);
  const again = await analyzeFootage(footage(), deps(), signal, none, done);
  assert.ok(again.analysis.speechSeconds > 0);
  assert.equal(done.size, 1);
  // Finished sources aren't analyzed twice.
  await analyzeFootage(footage(), deps({ decode: async () => assert.fail("decoded again") }), signal, none, done);
});

test("cancelling stops the job and leaves no half-saved versions", async () => {
  const ctrl = new AbortController();
  await assert.rejects(
    analyzeFootage(footage(), deps({ transcribe: async () => (ctrl.abort(), { language: "en", words: [] }) }), ctrl.signal, none),
    { name: "AbortError" }
  );
  const result = await analyzeFootage(footage(), deps(), new AbortController().signal, none);
  const stop = new AbortController();
  await assert.rejects(
    generateVariations(footage(), result, prefs(), "talk", { captionLayers: captions }, stop.signal, (p) => p.stage === "save" && p.source === 2 && stop.abort()),
    { name: "AbortError" }
  );
  assert.equal((await listProjects()).length, 0);
});

test("real speech fixture: the sound analysis finds its pauses", () => {
  const bytes = readFileSync("tests/fixtures/speech-10s.wav");
  const at = bytes.indexOf("data") + 8;
  const samples = new Float32Array((bytes.length - at) >> 1);
  for (let i = 0; i < samples.length; i++) samples[i] = bytes.readInt16LE(at + i * 2) / 32768;
  const s = analyzeSource(input({ duration: samples.length / RATE, samples, words: [] }));
  assert.ok(s.speechDb !== null && s.speechDb > -45);
  assert.ok(s.secondDb.length >= 10);
  const plan = buildPlan("professional", understand([s]), prefs(), { fps: 30, samples: new Map([["src_a", samples]]) });
  assert.deepEqual(validatePlan(plan, [source("src_a", samples.length / RATE)], 30), []);
  assert.ok(plan.loudness && Number.isFinite(plan.loudness.gainDb));
});

// The app's caption layout (captions.ts) imports by path alias, which node
// needs help with.
test("real caption layers: timed inside the timeline, matching the transcript", async () => {
  const root = new URL("../../src/", import.meta.url);
  registerHooks({
    resolve(spec, context, next) {
      // The engine and platform clients aren't part of laying captions out.
      if (spec === "@/lib/toolsApi") return { url: "data:text/javascript,export const engineSpeechModel=0,engineTranscribe=0,engineAudio=0", shortCircuit: true };
      if (spec === "@/lib/platform") return { url: "data:text/javascript,export const memoryBudgetGb=0", shortCircuit: true };
      const at = spec.startsWith("@/") ? new URL(spec.slice(2), root).href : spec;
      try {
        return next(at, context);
      } catch (e) {
        if (!/^(\.|file:)/.test(at)) throw e;
        try {
          return next(`${at}.ts`, context);
        } catch {
          return next(`${at}/index.ts`, context);
        }
      }
    },
  });
  const { groupWords, captionOverlays } = await import("../../src/lib/editor/captions.ts");
  const plan = buildPlan("professional", analysisOf(input()), prefs(), { fps: 30 });
  const project = planToProject(plan, { fps: 30, captionLayers: (w, total) => captionOverlays(groupWords(w, 8, 36, total), "clean", 0.82) });
  const layers = project.overlays.filter((o) => o.caption);
  assert.ok(layers.length >= 6);
  const total = layout(project, 30).total;
  assert.ok(layers.every((o) => o.start >= 0 && o.end <= total + 0.001 && o.end > o.start));
  for (const o of layers) assert.ok(plan.words.some((w) => Math.abs(w.start - o.start) < 0.01), "a caption starts off the transcript");
});

/** A recording's screen video (silent) with its two sound files; the
 * microphone started 2 s late. */
function recording(duration = 40) {
  const manifest = parseManifest({
    format: "wipeclip.recording",
    version: 1,
    durationMs: duration * 1000,
    capture: { region: { x: 0.1, y: 0.2, width: 0.5, height: 0.5 } },
    tracks: ["screen", "microphone", "system-audio"].map((kind) => ({ kind, path: `${kind}.mp4`, bytes: 1, startOffsetMs: 0 })),
  });
  const part = (kind: "screen" | "microphone" | "system-audio", over: Partial<MediaSource>): MediaSource => ({
    ...source(`src_${kind}`, duration),
    recording: { trackKind: kind, folder: "C:/rec", manifest, events: [] },
    ...over,
  });
  const screen = part("screen", { hasAudio: false });
  const mic = part("microphone", { kind: "audio", duration: duration - 2 });
  const system = part("system-audio", { kind: "audio" });
  return { screen, mic, system, footage: recordingFootage(screen, [mic, system], "Recording") };
}

test("a recording's sound files are lined up and mixed on the video's time", async () => {
  const { footage } = recording();
  assert.deepEqual(footage.companions?.map((c) => [c.label, c.start]), [["Microphone", 2], ["System audio", 0]]);
  assert.deepEqual(footage.crop, { x: 0.1, y: 0.2, w: 0.5, h: 0.5 });
  const mix = await mixCompanions(footage.companions!, 40, async (s) => new Float32Array(s.duration * RATE).fill(0.25));
  assert.equal(mix!.length, 40 * RATE);
  assert.equal(mix![RATE], 0.25);
  assert.equal(mix![3 * RATE], 0.5);
});

test("recording footage: speech is found in the separate sound, cut with the clips and saved", async () => {
  const { footage, mic, system } = recording();
  const words = speak(TALK);
  // The words are on the video's time; the microphone file starts 2 s later.
  const spokenSound = sound(40, words).slice(2 * RATE);
  const deps: MediaDeps = {
    decode: async (s) => (s.id === mic.id ? spokenSound : new Float32Array(s.duration * RATE)),
    transcribe: async () => ({ language: "en", words }),
    picture: async () => null,
  };
  const signal = new AbortController().signal;
  const result = await analyzeFootage([footage], deps, signal, () => {});
  assert.equal(result.analysis.sources[0].hasAudio, true);
  assert.ok(result.analysis.speechSeconds > 0);
  const made = await generateVariations([footage], result, prefs(), "Recording", { captionLayers: captions }, signal, () => {});
  for (const v of made.variations) {
    for (const [i, c] of v.project.clips.entries()) {
      assert.deepEqual(c.crop, footage.crop);
      const planClip = v.plan.clips[i];
      const under = v.project.audio.find((a) => a.sourceId === system.id && Math.abs(a.start - planClip.at) < 1e-6);
      assert.ok(under, "system audio under every clip");
      assert.ok(Math.abs(under.offset - planClip.start) < 1e-6 && Math.abs(under.duration - (planClip.end - planClip.start)) < 1e-6);
    }
    for (const a of v.project.audio.filter((a) => a.sourceId === mic.id)) {
      // Clips overlap during a crossfade: one of those on screen must match.
      const inStep = v.plan.clips.some((c) => a.start >= c.at - 1e-6 && Math.abs(a.offset + 2 - (c.start + a.start - c.at)) < 1e-6);
      assert.ok(inStep, "microphone stays in step");
    }
    const saved = await loadProject(v.info.id);
    assert.ok(!isProjectProblem(saved));
    assert.ok(saved.sources.some((s) => s.id === mic.id && s.recording), "sound saved with the project");
  }
  const raw = await loadProject(made.original.id);
  assert.ok(!isProjectProblem(raw));
  assert.equal(raw.project.audio.length, 2);
});

test("the hook version never opens on silence, and no clip is shorter than a second", () => {
  // No speech: moving picture throughout, sound only from 12 s to 30 s.
  const samples = sound(40, [{ start: 12, end: 30, text: "tone" }]);
  const picture = Array.from({ length: 80 }, (_, i) => ({ t: i / 2, motion: i < 24 ? 12 : 4, scene: 0 }));
  const a = analysisOf(input({ words: [], samples, picture }));
  const plan = buildPlan("hook", a, prefs(), { fps: 30 });
  assert.ok(plan.clips[0].start >= 11 && plan.clips[0].start < 30, `opens on sound, got ${plan.clips[0].start}`);
  assert.ok(a.hooks.every((m) => m.end > 12 && m.start < 30), "silent footage isn't suggested as a hook");

  // A short word on its own between two sentences.
  const words = speak([[1, "Here is the secret to the best bread."], [8, "So"], [12, "The oven was built long ago by hand."]]);
  const talk = analysisOf(input({ words, samples: sound(40, words) }));
  for (const p of buildPlans(talk, prefs(), { fps: 30 })) {
    assert.ok(p.clips.every((c) => c.end - c.start >= 1 - 1e-6), `${p.style}: ${p.clips.map((c) => (c.end - c.start).toFixed(2))}`);
    assert.deepEqual(planned(p), []);
  }
});

test("generated versions take a brand kit: branded, valid, saved; the footage project isn't touched", async () => {
  const kit = { ...newKit("kit_b", 1, "Acme"), introId: "intro", outroId: "outro" };
  const stand = (id: string, kind: MediaSource["kind"]): MediaSource => ({ id, kind, file: new File(["x"], `${id}.png`), url: "", duration: 0, width: 640, height: 360, fps: 0, hasAudio: false });
  const brandDeps: ApplyDeps = { asset: async () => null, source: (_a, id) => stand(id, "image"), background: async (_c, _s, id) => stand(id, "image") };
  const src = source();
  await saveSource(src);
  const signal = new AbortController().signal;
  const result = await analyzeFootage(footage(), deps(), signal, none);
  const plain = await generateVariations(footage(), result, prefs(), "plain", { captionLayers: captions }, signal, none);
  const made = await generateVariations(footage(), result, prefs(), "talk", { captionLayers: captions, brand: (p, s, fps) => applyBrand(p, s, kit, allOptions(kit), brandDeps, fps) }, signal, none);
  for (const [i, v] of made.variations.entries()) {
    const fps = 30;
    const before = layout(plain.variations[i].project, fps).total;
    assert.ok(Math.abs(layout(v.project, fps).total - before - 6) < 0.1, "intro and outro of 3 s each are added");
    assert.ok(v.project.overlays.some((o) => o.name === "Brand intro: name"));
    assert.deepEqual(validateProject(v.project, v.sources, fps), []);
    const saved = await loadProject(v.info.id);
    assert.ok(!isProjectProblem(saved));
    const caption = v.project.overlays.find((o) => o.kind === "text" && o.caption);
    assert.equal(caption?.start, plain.variations[i].project.overlays.find((o) => o.kind === "text" && o.caption)!.start + 3, "captions move with the speech");
  }
  const original = await loadProject(made.original.id);
  assert.ok(!isProjectProblem(original));
  assert.equal(original.project.overlays.length, 0);
});

test("a brand kit that fails to apply leaves a warning, not a failed job", async () => {
  await saveSource(source());
  const signal = new AbortController().signal;
  const result = await analyzeFootage(footage(), deps(), signal, none);
  const made = await generateVariations(footage(), result, prefs(), "talk", { captionLayers: captions, brand: async () => Promise.reject(new Error("no storage")) }, signal, none);
  assert.ok(made.variations.every((v) => v.plan.warnings.some((w) => /brand kit couldn't be applied: no storage/.test(w))));
});
