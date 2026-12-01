// Run with: npm run desktop:test:js
import assert from "node:assert/strict";
import { test } from "node:test";
import { CameraCache } from "../../src/lib/editor/camera.ts";
import { canvasToFrame, frameToCanvas, maskRect, pathAt, placeClip } from "../../src/lib/editor/masks.ts";
import { subjectBox, thinKeyframes, trackPath, trackTarget, trackedLayerKeyframes, trackedMask } from "../../src/lib/editor/motionTrack.ts";
import { PointerCache } from "../../src/lib/editor/pointer.ts";
import { overlayValues } from "../../src/lib/editor/keyframes.ts";
import { layout } from "../../src/lib/editor/timeline.ts";
import { DEFAULT_CANVAS, newClip, type Keyframe, type MediaSource, type Overlay, type PrivacyMask, type Project } from "../../src/lib/editor/types.ts";

const canvas = { width: 1920, height: 1080 };
const src: MediaSource = { id: "s", kind: "original", file: null, url: "", duration: 20, width: 1920, height: 1080, fps: 30, hasAudio: false };
const sources = { s: src };

function project(patch: Partial<Project> = {}): Project {
  return { clips: [newClip("c1", "s", 2, 12)], overlays: [], audio: [], effects: [], canvas: DEFAULT_CANVAS, ...patch };
}

const close = (a: number, b: number, eps = 1e-3) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test("frameToCanvas and canvasToFrame are inverses, also cropped, scaled and turned", () => {
  const p = project();
  p.clips[0] = { ...p.clips[0], crop: { x: 0.1, y: 0.2, w: 0.6, h: 0.5 }, transform: { x: 0.4, y: 0.55, scale: 0.7, rotation: 25 } };
  const lay = layout(p, 30);
  const g = placeClip(lay.clips[0], src, 1, p, canvas, new CameraCache());
  for (const [x, y] of [[0.3, 0.4], [0.1, 0.2], [0.7, 0.7]]) {
    const c = frameToCanvas(g, canvas, x, y);
    const back = canvasToFrame(g, canvas, c.x, c.y);
    close(back.x, x);
    close(back.y, y);
  }
});

test("pathAt interpolates and holds at the ends", () => {
  const path = [{ t: 1, x: 0.2, y: 0.2 }, { t: 2, x: 0.4, y: 0.6 }];
  assert.deepEqual(pathAt(path, 0), { x: 0.2, y: 0.2 });
  assert.deepEqual(pathAt(path, 3), { x: 0.4, y: 0.6 });
  close(pathAt(path, 1.5).x, 0.3);
  close(pathAt(path, 1.5).y, 0.4);
});

test("trackPath holds lost samples and refuses a mostly lost subject", () => {
  const path = trackPath({ times: [0, 1, 2, 3], cx: [0.5, 0.1, 0.6, 0.5], cy: [0.5, 0.1, 0.6, 0.5], ok: [false, true, true, false], tracked: 0.5 });
  assert.deepEqual(path, [
    { t: 0, x: 0.1, y: 0.1 },
    { t: 1, x: 0.1, y: 0.1 },
    { t: 2, x: 0.6, y: 0.6 },
    { t: 3, x: 0.6, y: 0.6 },
  ]);
  assert.equal(trackPath({ times: [0, 1], cx: [0.5, 0.5], cy: [0.5, 0.5], ok: [true, false], tracked: 0.2 }), null);
});

test("trackTarget finds the clip under the layer and its source range", () => {
  const p = project({ clips: [newClip("c1", "s", 2, 6), newClip("c2", "s", 10, 14)] });
  const lay = layout(p, 30);
  const t = trackTarget(lay, { start: 3, end: 6 }, 5, sources);
  assert.ok(t.ok);
  close(t.from, 4);
  close(t.to, 6);
  close(t.srcStart, 10);
  assert.ok(t.srcEnd > 11.9 && t.srcEnd < 12.1);
  const frozen = project();
  frozen.clips[0] = { ...frozen.clips[0], freeze: 3 };
  const f = trackTarget(layout(frozen, 30), { start: 0, end: 2 }, 1, sources);
  assert.equal(f.ok, false);
});

test("a tracked layer moves with the subject, keeping its offset, with few keyframes", () => {
  const p = project();
  const lay = layout(p, 30);
  const o: Overlay = { id: "o", kind: "sticker", stickerId: "x", start: 0, end: 10, x: 0.3, y: 0.25, width: 0.1, rotation: 0, opacity: 1, animIn: "none", animOut: "none", hidden: false, locked: false };
  // The subject moves right at constant speed over source 2..12.
  const path = [{ t: 2, x: 0.2, y: 0.3 }, { t: 12, x: 0.8, y: 0.3 }];
  const kfs = trackedLayerKeyframes(o, lay.clips[0], 0, 10, path, 0, p, sources, canvas);
  assert.ok(kfs.length <= 3, `straight motion needs few keyframes, got ${kfs.length}`);
  const moved = { ...o, keyframes: kfs };
  // Offset at t=0: layer (0.3, 0.25) vs subject (0.2, 0.3) -> (+0.1, -0.05).
  close(overlayValues(moved, 0).x, 0.3);
  close(overlayValues(moved, 5).x, 0.6, 2e-3);
  close(overlayValues(moved, 5).y, 0.25);
  close(overlayValues(moved, 9.99).x, 0.9, 3e-3);
});

test("tracking keeps a layer's own opacity animation", () => {
  const p = project();
  const lay = layout(p, 30);
  const base: Keyframe = { t: 0, x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 0, ease: "linear" };
  const o: Overlay = {
    id: "o", kind: "sticker", stickerId: "x", start: 0, end: 10, x: 0.5, y: 0.5, width: 0.1, rotation: 0, opacity: 1, animIn: "none", animOut: "none", hidden: false, locked: false,
    keyframes: [base, { ...base, t: 2, opacity: 1 }],
  };
  const path = [{ t: 2, x: 0.5, y: 0.5 }, { t: 12, x: 0.5, y: 0.5 }];
  const kfs = trackedLayerKeyframes(o, lay.clips[0], 0, 10, path, 0, p, sources, canvas);
  const moved = { ...o, keyframes: kfs };
  close(overlayValues(moved, 0).opacity, 0);
  close(overlayValues(moved, 1).opacity, 0.5);
  close(overlayValues(moved, 5).opacity, 1);
});

test("thinKeyframes keeps corners and drops points on a line", () => {
  const k = (t: number, x: number): Keyframe => ({ t, x, y: 0.5, scale: 1, rotation: 0, opacity: 1, ease: "linear" });
  const out = thinKeyframes([k(0, 0), k(1, 0.1), k(2, 0.2), k(3, 0.1), k(4, 0)]);
  assert.deepEqual(out.map((f) => f.t), [0, 2, 4]);
});

test("a tracked mask is moved into video space and follows the subject", () => {
  const p = project();
  const lay = layout(p, 30);
  const m: PrivacyMask = { id: "m", start: 0, end: 10, mode: "blur", strength: 60, color: "#000", x: 0.1, y: 0.2, w: 0.1, h: 0.1, space: "canvas", follow: "none", enabled: true };
  const path = [{ t: 2, x: 0.15, y: 0.25 }, { t: 12, x: 0.65, y: 0.25 }];
  const tracked = trackedMask(m, lay.clips[0], path, 0, p, sources, canvas, { x: m.x, y: m.y, w: m.w, h: m.h });
  assert.equal(tracked.space, "video");
  assert.equal(tracked.follow, "track");
  const caches = { camera: new CameraCache(), pointer: new PointerCache() };
  const r0 = maskRect(tracked, 0, lay, { ...p, masks: [tracked] }, sources, canvas, caches)!;
  close(r0.x, 0.1);
  const r5 = maskRect(tracked, 5, lay, { ...p, masks: [tracked] }, sources, canvas, caches)!;
  close(r5.x, 0.35);
  close(r5.y, 0.2);
});

test("subjectBox maps a canvas rectangle onto a cropped picture", () => {
  const p = project();
  p.clips[0] = { ...p.clips[0], crop: { x: 0.5, y: 0, w: 0.5, h: 1 } };
  p.canvas = { ...DEFAULT_CANVAS, fit: "fill" };
  const lay = layout(p, 30);
  // The right half of the frame fills the 16:9 canvas (scaled 2x, cut top and bottom).
  const [x, , w] = subjectBox({ x: 0.4, y: 0.4, w: 0.2, h: 0.2 }, lay.clips[0], src, 0, p, canvas);
  close(x, 0.7);
  close(w, 0.1);
});
