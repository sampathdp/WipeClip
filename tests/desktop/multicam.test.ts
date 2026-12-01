// Run with: npm run desktop:test:js
// Multicam sync and cuts (src/lib/editor/multicam.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { angleAt, audioOffset, multicamLayers, setCut, syncEnvelope } from "../../src/lib/editor/multicam.ts";
import { layout } from "../../src/lib/editor/timeline.ts";
import { DEFAULT_CANVAS, newClip, type Multicam, type Project } from "../../src/lib/editor/types.ts";

const RATE = 8000;

/** Random clicks and bursts: a recording of one event. */
function event(seconds: number, seed = 1): Float32Array {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const x = new Float32Array(seconds * RATE);
  for (let k = 0; k < seconds * 3; k++) {
    const at = Math.floor(rnd() * (x.length - RATE / 4));
    const len = Math.floor(RATE * (0.02 + rnd() * 0.2));
    const amp = 0.2 + rnd() * 0.8;
    for (let i = 0; i < len; i++) x[at + i] += amp * Math.sin(i * (0.05 + rnd() * 0.01)) * (1 - i / len);
  }
  return x;
}

test("finds how much later the second camera hears the same sound", () => {
  const room = event(60);
  const lag = 3.37; // the second camera started recording earlier
  const cam2 = new Float32Array(room.length);
  const shift = Math.round(lag * RATE);
  for (let i = 0; i + shift < cam2.length; i++) cam2[i + shift] = 0.5 * room[i] + 0.02 * Math.sin(i * 0.3);
  const res = audioOffset(syncEnvelope(room, RATE), syncEnvelope(cam2, RATE), 20);
  assert.ok(Math.abs(res.seconds - lag) <= 0.011, `${res.seconds}`);
  assert.ok(res.confidence > 1.5, `confidence ${res.confidence}`);
});

test("cuts: replaced at the same moment, merged when unchanged", () => {
  let mc: Multicam = { mainSourceId: "m", angles: [{ sourceId: "a", label: "Cam 2", delta: 2 }], cuts: [] };
  mc = setCut(mc, 2, 0);
  mc = setCut(mc, 5, -1);
  mc = setCut(mc, 5.01, 0);
  assert.deepEqual(mc.cuts, [{ t: 2, angle: 0 }, { t: 5.01, angle: 0 }].slice(0, 1));
  assert.equal(angleAt(mc, 1), -1);
  assert.equal(angleAt(mc, 3), 0);
  mc = setCut(mc, 6, -1);
  assert.equal(angleAt(mc, 7), -1);
});

test("layers show the angle at the synced time, only while it's cut to", () => {
  const p: Project = {
    clips: [newClip("c1", "m", 10, 20), newClip("c2", "other", 0, 5), newClip("c3", "m", 30, 35)],
    overlays: [],
    audio: [],
    effects: [],
    canvas: DEFAULT_CANVAS,
    multicam: { mainSourceId: "m", angles: [{ sourceId: "a", label: "Cam 2", delta: -4 }], cuts: [{ t: 6, angle: 0 }, { t: 18, angle: -1 }] },
  };
  let n = 0;
  const layers = multicamLayers(p, layout(p, 30), 16 / 9, () => 16 / 9, (x) => `${x}_${++n}`);
  // 6..10 over c1 (source 16..20), the "other" clip is skipped, 15..18 over c3.
  assert.equal(layers.length, 2);
  const [a, b] = layers;
  assert.ok(a.kind === "video" && b.kind === "video");
  if (a.kind !== "video" || b.kind !== "video") return;
  assert.equal(a.start, 6);
  assert.equal(a.end, 10);
  assert.equal(a.offset, 16 - 4);
  assert.equal(a.volume, 0);
  assert.equal(b.start, 15);
  assert.equal(b.end, 18);
  assert.equal(b.offset, 30 - 4);
});
