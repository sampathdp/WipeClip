// Run with: npm run desktop:test:js
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_SWITCH, LEVEL_RATE, levelEnvelope, speakerCuts, type CameraSound } from "../../src/lib/editor/speakerSwitch.ts";
import { layout } from "../../src/lib/editor/timeline.ts";
import { DEFAULT_CANVAS, newClip, type Multicam, type Project } from "../../src/lib/editor/types.ts";

const project: Project = { clips: [newClip("c", "main", 0, 30)], overlays: [], audio: [], effects: [], canvas: DEFAULT_CANVAS };
const lay = layout(project, 30);

/** A level track (dB) for `seconds`: loud (-20) where `on`, else quiet (-60). */
function levels(seconds: number, on: (t: number) => boolean): Float32Array {
  const n = Math.round(seconds * LEVEL_RATE);
  return Float32Array.from({ length: n }, (_, i) => (on(i / LEVEL_RATE) ? -20 : -60 + (i % 7) * 0.5));
}

test("levelEnvelope: dB of RMS at LEVEL_RATE", () => {
  const rate = 8000;
  const s = Float32Array.from({ length: rate }, (_, i) => (i < rate / 2 ? 0.5 : 0));
  const env = levelEnvelope(s, rate);
  assert.equal(env.length, LEVEL_RATE);
  assert.ok(Math.abs(env[0] - 20 * Math.log10(0.5)) < 0.1);
  assert.ok(env[LEVEL_RATE - 1] < -90);
});

test("two people, a camera each: cuts follow the speaker after holding the floor", () => {
  const mc: Multicam = { mainSourceId: "main", angles: [{ sourceId: "b", label: "B", delta: 2 }], cuts: [] };
  // A speaks 0-8 and 18-30; B speaks 8-18 (B's source runs 2 s ahead).
  const a = (t: number) => t < 8 || t >= 18;
  const cams: CameraSound[] = [
    { angle: -1, delta: 0, levels: levels(30, a) },
    { angle: 0, delta: 2, levels: levels(32, (s) => !a(s - 2)) },
  ];
  const r = speakerCuts(lay, mc, cams, { ...DEFAULT_SWITCH, wide: false });
  assert.equal(r.shared, false);
  assert.deepEqual(r.cuts.map((c) => c.angle), [-1, 0, -1]);
  assert.ok(Math.abs(r.cuts[1].t - (8 - DEFAULT_SWITCH.lead)) < 0.15, `${r.cuts[1].t}`);
  assert.ok(Math.abs(r.cuts[2].t - (18 - DEFAULT_SWITCH.lead)) < 0.15, `${r.cuts[2].t}`);
  assert.ok(r.covered > 0.9);
});

test("a short interjection doesn't cut; shots last at least minShot", () => {
  const mc: Multicam = { mainSourceId: "main", angles: [{ sourceId: "b", label: "B", delta: 0 }], cuts: [] };
  const a = (t: number) => !(t >= 10 && t < 10.3) && !(t >= 20 && t < 30);
  const cams: CameraSound[] = [
    { angle: -1, delta: 0, levels: levels(30, a) },
    { angle: 0, delta: 0, levels: levels(30, (t) => !a(t)) },
  ];
  const r = speakerCuts(lay, mc, cams, { ...DEFAULT_SWITCH, wide: false });
  assert.deepEqual(r.cuts.map((c) => c.angle), [-1, 0]);
  for (let i = 1; i < r.cuts.length; i++) assert.ok(r.cuts[i].t - r.cuts[i - 1].t >= DEFAULT_SWITCH.minShot - 1e-6);
});

test("wide main camera: shown when nobody leads; close-ups for each speaker", () => {
  const mc: Multicam = { mainSourceId: "main", angles: [{ sourceId: "a", label: "A", delta: 0 }, { sourceId: "b", label: "B", delta: 0 }], cuts: [] };
  // A 0-10, silence 10-15, B 15-30. The wide camera hears both a little.
  const cams: CameraSound[] = [
    { angle: -1, delta: 0, levels: levels(30, (t) => t < 10 || t >= 15) },
    { angle: 0, delta: 0, levels: levels(30, (t) => t < 10) },
    { angle: 1, delta: 0, levels: levels(30, (t) => t >= 15) },
  ];
  const r = speakerCuts(lay, mc, cams);
  assert.deepEqual(r.cuts.map((c) => c.angle), [0, -1, 1]);
});

test("one shared microphone is detected instead of guessed", () => {
  const mc: Multicam = { mainSourceId: "main", angles: [{ sourceId: "b", label: "B", delta: 0 }], cuts: [] };
  const on = (t: number) => Math.floor(t / 3) % 2 === 0;
  const cams: CameraSound[] = [
    { angle: -1, delta: 0, levels: levels(30, on) },
    { angle: 0, delta: 0, levels: levels(30, on) },
  ];
  const r = speakerCuts(lay, mc, cams, { ...DEFAULT_SWITCH, wide: false });
  assert.equal(r.shared, true);
  assert.deepEqual(r.cuts, []);
});
