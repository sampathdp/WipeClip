// Run with: npm run desktop:test:js
import assert from "node:assert/strict";
import { test } from "node:test";
import { projectSummary, transcriptText } from "../../src/lib/assistant/context.ts";
import { addText, addTransitions, applyLook, cutRanges, placeMarker, removeFillers, removePauses, setAspect, setSpeed } from "../../src/lib/assistant/edits.ts";
import {
  emptyProfile,
  forgetFact,
  observe,
  parseProfile,
  profileSummary,
  recordFeedback,
  recordUndo,
  recordUse,
  rememberFact,
  MAX_FACTS,
} from "../../src/lib/assistant/memory.ts";
import { ASSISTANT_TOOLS } from "../../src/lib/assistant/tools.ts";
import { layout } from "../../src/lib/editor/timeline.ts";
import { DEFAULT_CANVAS, newClip, type MediaSource, type Project, type TranscriptWord } from "../../src/lib/editor/types.ts";

const src: MediaSource = { id: "s", kind: "original", file: null, url: "", duration: 60, width: 1920, height: 1080, fps: 30, hasAudio: true };
const sources = { s: src };
const close = (a: number, b: number, eps = 1 / 30 + 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

/** 20 s of one clip; words at 1-2 ("hello"), 2-2.5 ("um"), 6-7 ("world"). */
function project(): Project {
  const words: TranscriptWord[] = [
    { start: 1, end: 2, text: "hello" },
    { start: 2, end: 2.5, text: "um" },
    { start: 6, end: 7, text: "world" },
  ];
  return { clips: [newClip("c", "s", 0, 20)], overlays: [], audio: [], effects: [], canvas: DEFAULT_CANVAS, transcript: { language: "en", words, total: 20 } };
}
const total = (p: Project) => layout(p, 30).total;

test("tools: strict schemas with every property required", () => {
  const names = new Set<string>();
  for (const t of ASSISTANT_TOOLS) {
    assert.ok(!names.has(t.name), t.name);
    names.add(t.name);
    const s = t.input_schema as { type: string; properties: Record<string, unknown>; required: string[]; additionalProperties: boolean };
    assert.equal(s.type, "object");
    assert.equal(s.additionalProperties, false);
    assert.deepEqual([...s.required].sort(), Object.keys(s.properties).sort(), t.name);
    assert.ok(t.description.length > 20);
  }
});

test("cutRanges merges overlaps and cuts last first", () => {
  const r = cutRanges(project(), 30, [{ start: 10, end: 12 }, { start: 11, end: 13 }, { start: 3, end: 4 }]);
  assert.ok(r.ok);
  close(total(r.project), 20 - 3 - 1);
  assert.equal(cutRanges(project(), 30, [{ start: 30, end: 40 }]).ok, false);
});

test("removePauses keeps a short gap and moves the transcript with the cuts", () => {
  const r = removePauses(project(), 30, 0.7);
  assert.ok(r.ok);
  // Lead-in 0-1 (keeps 0.15), 2.5-6 (keeps 0.3), tail 7-20 (keeps 0.15).
  close(total(r.project), 20 - (1 - 0.15) - (3.5 - 0.3) - (13 - 0.15), 2 / 30);
  const w = r.project.transcript!.words;
  close(w[2].start - w[1].end, 0.3, 2 / 30);
  assert.equal(removePauses({ ...project(), transcript: undefined }, 30, 0.7).ok, false);
});

test("removeFillers cuts the filler words", () => {
  const r = removeFillers(project(), 30);
  assert.ok(r.ok);
  assert.deepEqual(r.project.transcript!.words.map((w) => w.text), ["hello", "world"]);
});

test("other edits", () => {
  const p = project();
  const t = addText(p, 30, { text: " Subscribe! ", start: 18, end: 99, position: "bottom", size: "large" });
  assert.ok(t.ok);
  const o = t.project.overlays[0];
  assert.equal(o.kind === "text" && o.text.content, "Subscribe!");
  assert.equal(o.end, 20);
  assert.equal(setAspect(p, "9:16").ok && setAspect(p, "9:16").project.canvas.aspect, "9:16");
  const l = applyLook(p, "warm", 150);
  assert.ok(l.ok && l.project.clips[0].look.intensity === 100 && l.project.clips[0].look.filter === "warm");
  assert.equal(addTransitions(p, "fade", 1).ok, false, "one clip");
  const two = { ...p, clips: [newClip("a", "s", 0, 5), newClip("b", "s", 5, 10)] };
  const tr = addTransitions(two, "crossfade", 5);
  assert.ok(tr.ok && tr.project.clips[0].transition?.duration === 2 && tr.project.clips[1].transition === null);
  const sp = setSpeed(two, 2, 50);
  assert.ok(sp.ok && sp.project.clips[1].speed === 10 && sp.project.clips[0].speed === 1);
  assert.equal(setSpeed(two, 3, 2).ok, false);
  const m = placeMarker(p, 30, 5, "Best bit");
  assert.ok(m.ok && m.project.markers![0].label === "Best bit");
});

test("summary and transcript text", () => {
  const p = project();
  const s = projectSummary(p, layout(p, 30), sources, { width: 1920, height: 1080 }, { playhead: 3, selection: null });
  assert.match(s, /Length 20\.0s/);
  assert.match(s, /1\. 0\.0s-20\.0s/);
  assert.match(s, /Transcript: 3 words/);
  assert.doesNotMatch(s, /OUT OF DATE/);
  const cut = cutRanges(p, 30, [{ start: 10, end: 11 }]);
  assert.ok(cut.ok);
  const words = transcriptText(p.transcript!.words, null, null);
  assert.equal(words, "[1.0s-2.5s] hello um\n[6.0s-7.0s] world");
  assert.equal(transcriptText(p.transcript!.words, 5, null), "[6.0s-7.0s] world");
});

test("memory: told preferences, habits, outcomes and lessons", () => {
  let p = emptyProfile();
  p = rememberFact(p, "Prefers captions in yellow", "told", 1).profile;
  p = rememberFact(p, "prefers captions in YELLOW!", "told", 2).profile;
  assert.equal(p.facts.length, 1, "the same preference isn't stored twice");
  for (let i = 0; i < 4; i++) p = observe(p, "aspect", "9:16");
  p = observe(p, "aspect", "16:9");
  p = observe(p, "unknown-key", "x");
  p = recordUse(p, ["remove_pauses"]);
  p = recordUse(p, ["remove_pauses"]);
  p = recordUndo(p, ["remove_pauses"]);
  p = recordFeedback(p, ["add_text"], false, "text too big", 3);
  const s = profileSummary(p);
  assert.match(s, /\[f1\] Prefers captions in yellow/);
  assert.match(s, /canvas shape: usually 9:16 \(4 of 5 times\)/);
  assert.match(s, /remove_pauses: undone 1 of 2 times/);
  assert.match(s, /Didn't like: text too big/);
  assert.equal(forgetFact(p, "f1").profile.facts.some((f) => f.id === "f1"), false);

  // Learning off: no habits or outcomes, told preferences still used.
  const off = { ...p, learning: false };
  assert.equal(observe(off, "aspect", "1:1"), off);
  assert.doesNotMatch(profileSummary(off), /canvas shape/);
  assert.match(profileSummary(off), /captions in yellow/);
});

test("memory: capped, and a stored profile is checked", () => {
  let p = emptyProfile();
  for (let i = 0; i < MAX_FACTS + 5; i++) p = rememberFact(p, `Preference ${i}`).profile;
  assert.equal(p.facts.length, MAX_FACTS);
  const back = parseProfile(JSON.parse(JSON.stringify(p)));
  assert.equal(back.facts.length, MAX_FACTS);
  assert.ok(back.nextId > MAX_FACTS);
  const bad = parseProfile({ version: 1, facts: [{ id: 3 }, { id: "f9", text: "ok", source: "told", at: 1 }], habits: [{ key: "evil", value: "x", count: 1, at: 1 }], tools: { x: { used: "a" } } });
  assert.deepEqual(bad.facts.map((f) => f.id), ["f9"]);
  assert.deepEqual(bad.habits, []);
  assert.deepEqual(bad.tools, {});
  assert.equal(parseProfile(null).facts.length, 0);
});
