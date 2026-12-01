// Run with: npm run desktop:test:js
// Moving footage between the main track and layer rows (src/lib/editor/tracks.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { layout } from "../../src/lib/editor/timeline.ts";
import { dropLayerToMain, liftClipToLayer } from "../../src/lib/editor/tracks.ts";
import { DEFAULT_CANVAS, newClip, type Project } from "../../src/lib/editor/types.ts";

const FPS = 30;
const project = (): Project => ({
  clips: [newClip("a", "s1", 0, 4), newClip("b", "s2", 10, 13), newClip("c", "s1", 4, 8)],
  overlays: [],
  audio: [],
  effects: [],
  canvas: DEFAULT_CANVAS,
});

test("a lifted clip keeps its time on a layer; the main track closes up", () => {
  const p = project();
  const res = liftClipToLayer(p, layout(p, FPS), "b", 16 / 9, 16 / 9);
  assert.ok(res.ok);
  if (!res.ok) return;
  assert.deepEqual(res.project.clips.map((c) => c.id), ["a", "c"]);
  const o = res.project.overlays[0];
  assert.equal(o.kind, "video");
  if (o.kind !== "video") return;
  assert.equal(o.start, 4);
  assert.equal(o.end, 7);
  assert.equal(o.offset, 10);
  assert.equal(o.width, 1);
});

test("slowed, reversed or lone clips stay on the main track", () => {
  const p = project();
  p.clips[1] = { ...p.clips[1], speed: 2 };
  assert.equal(liftClipToLayer(p, layout(p, FPS), "b", 1, 1).ok, false);
  const one: Project = { ...project(), clips: [newClip("a", "s1", 0, 4)] };
  assert.equal(liftClipToLayer(one, layout(one, FPS), "a", 1, 1).ok, false);
});

test("a dropped layer cuts the main track at its start and goes in there", () => {
  const p = project();
  p.overlays.push({ id: "v", kind: "video", sourceId: "s3", offset: 2, volume: 1, start: 2, end: 5, x: 0.5, y: 0.5, width: 0.4, rotation: 0, opacity: 1, animIn: "none", animOut: "none", hidden: false, locked: false });
  const res = dropLayerToMain(p, FPS, "v");
  assert.ok(res.ok);
  if (!res.ok) return;
  const lay = layout(res.project, FPS);
  assert.equal(res.project.overlays.length, 0);
  assert.equal(res.project.clips.length, 5, "a cut in two, the layer between");
  const mine = lay.clips.find((c) => c.clip.sourceId === "s3")!;
  assert.ok(Math.abs(mine.start - 2) < 0.05);
  assert.ok(Math.abs(mine.duration - 3) < 0.05);
  assert.ok(Math.abs(lay.total - 14) < 0.1);
});

test("a layer after the end goes last", () => {
  const p = project();
  p.overlays.push({ id: "v", kind: "video", sourceId: "s3", offset: 0, volume: 1, start: 20, end: 22, x: 0.5, y: 0.5, width: 0.4, rotation: 0, opacity: 1, animIn: "none", animOut: "none", hidden: false, locked: false });
  const res = dropLayerToMain(p, FPS, "v");
  assert.ok(res.ok && res.project.clips[res.project.clips.length - 1].sourceId === "s3");
});
