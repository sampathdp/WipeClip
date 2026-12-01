// Run with: npm run desktop:test:js
import assert from "node:assert/strict";
import { test } from "node:test";
import { layout } from "../../src/lib/editor/timeline.ts";
import { DEFAULT_CANVAS, newClip, type MediaSource, type Overlay, type Project } from "../../src/lib/editor/types.ts";
import { rankMoments, sampleStep, searchSamples, timesBySource, type SearchSample } from "../../src/lib/editor/visualSearch.ts";

const src = (id: string, duration = 60): MediaSource => ({ id, kind: "original", file: null, url: "", duration, width: 640, height: 360, fps: 30, hasAudio: false });
const sources = { a: src("a"), b: src("b") };
const project = (patch: Partial<Project> = {}): Project => ({ clips: [newClip("c1", "a", 10, 14), newClip("c2", "a", 30, 32)], overlays: [], audio: [], effects: [], canvas: DEFAULT_CANVAS, ...patch });

test("samples sit on each source's time grid and map to where they play", () => {
  const p = project();
  const lay = layout(p, 30);
  const s = searchSamples(lay, p, sources, 1);
  assert.equal(s.length, 6);
  assert.ok(s.every((x) => Number.isInteger(x.s)), "on the 1 s grid");
  assert.deepEqual(s.map((x) => x.t), [0.5, 1.5, 2.5, 3.5, 4.5, 5.5]);
  // The first clip plays source 10..14 at 0..4; the second 30..32 at 4..6.
  assert.ok(Math.abs(s[0].s - 10.5) <= 0.5 && Math.abs(s[4].s - 30.5) <= 0.5);
  // A trim keeps the grid, so embeddings already made are reused.
  const trimmed = project({ clips: [newClip("c1", "a", 10.3, 14), newClip("c2", "a", 30, 32)] });
  const s2 = searchSamples(layout(trimmed, 30), trimmed, sources, 1);
  assert.ok(s2.every((x) => Number.isInteger(x.s)));
});

test("video layers are searched too; freeze frames once", () => {
  const layer: Overlay = { id: "v", kind: "video", sourceId: "b", offset: 5, volume: 0, start: 1, end: 3, x: 0.5, y: 0.5, width: 0.4, rotation: 0, opacity: 1, animIn: "none", animOut: "none", hidden: false, locked: false };
  const frozen = { ...newClip("f", "a", 0, 3), freeze: 20 };
  const p = project({ clips: [frozen], overlays: [layer] });
  const s = searchSamples(layout(p, 30), p, sources, 1);
  assert.equal(s.filter((x) => x.sourceId === "a").length, 1);
  assert.deepEqual(s.filter((x) => x.sourceId === "b").map((x) => x.s), [6, 7]);
  assert.deepEqual([...timesBySource(s).keys()].sort(), ["a", "b"]);
});

test("sampleStep keeps long edits under the sample cap", () => {
  assert.equal(sampleStep(60), 1);
  assert.ok(3600 / sampleStep(3600) <= 900);
});

test("rankMoments joins neighbours that stand out and ranks by standout", () => {
  const dim = 4;
  const q = new Float32Array([1, 0, 0, 0]);
  const samples: SearchSample[] = Array.from({ length: 40 }, (_, i) => ({ sourceId: "a", s: i, t: i + 0.5 }));
  // A strong match at 10-12 s, a weaker one at 30 s.
  const strength = (t: number) => (t >= 10 && t < 13 ? 0.9 : t >= 30 && t < 31 ? 0.5 : 0.05 + (t % 3) * 0.01);
  const emb = (x: SearchSample) => {
    const v = new Float32Array(dim);
    v[0] = strength(x.s);
    v[1] = 1 - v[0];
    return v;
  };
  const r = rankMoments(samples, emb, q, 1, 40);
  assert.equal(r.length, 2);
  assert.equal(r[0].start, 10);
  assert.equal(r[0].end, 13);
  assert.equal(r[0].strength, "strong");
  assert.equal(r[1].peak, 30.5);
  assert.ok(r[0].standout > r[1].standout);
});

test("with nothing standing out, the closest frames come back as weak guesses", () => {
  const samples: SearchSample[] = Array.from({ length: 10 }, (_, i) => ({ sourceId: "a", s: i, t: i }));
  const r = rankMoments(samples, (x) => new Float32Array([x.s % 2 ? 0.2 : 0.1]), new Float32Array([1]), 1, 10);
  assert.ok(r.length >= 1 && r.length <= 3);
  assert.ok(r.every((x) => x.strength === "weak"));
  assert.deepEqual(rankMoments(samples, () => null, new Float32Array([1]), 1, 10), []);
});
