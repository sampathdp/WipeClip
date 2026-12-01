// Run with: npm run desktop:test:js
// Gameplay reframing (src/lib/editor/reframe.ts) and finished videos from
// studio moments (src/lib/editor/reel.ts), on made-up action tracks.
import assert from "node:assert/strict";
import { test } from "node:test";
import { centerOn } from "../../src/lib/editor/creatorPresets.ts";
import { timelineKey } from "../../src/lib/editor/draft.ts";
import { cropPath, frameClip, type ActionTrack } from "../../src/lib/editor/reframe.ts";
import { DEFAULT_REEL, composeReel, pickForLength, type ReelVideo } from "../../src/lib/editor/reel.ts";
import type { StudioMoment } from "../../src/lib/editor/studio.ts";
import { canvasSize, layout } from "../../src/lib/editor/timeline.ts";
import { DEFAULT_CANVAS, migrateProject, newClip, validHighlights } from "../../src/lib/editor/types.ts";

const SRC = { width: 1920, height: 1080 };
const VERTICAL = canvasSize("9:16", 1920, 1080);
const W = 16 / 9 / (9 / 16); // the clip's width in canvas widths when filling 9:16
const VISIBLE = 1 / W;

/** 4 samples a second of action at `pos(t)` (or none where it's null). */
function track(seconds: number, pos: (t: number) => number | null, spread = 0.08): ActionTrack {
  const t: ActionTrack = { times: [], action: [], cx: [], cy: [], spread: [] };
  for (let s = 0; s < seconds; s += 0.25) {
    const p = pos(s);
    t.times.push(s);
    t.action.push(p === null ? 0 : 0.02);
    t.cx.push(p ?? 0.5);
    t.cy.push(0.5);
    t.spread.push(spread);
  }
  return t;
}

/** The source position at the crop's center for a clip x. */
const shownAt = (x: number) => 0.5 - (x - 0.5) / W;

test("the crop follows action that moves across the picture, inside the frame", () => {
  const clip = newClip("c", "s", 0, 20);
  const f = frameClip(clip, SRC, VERTICAL, track(20, (t) => 0.15 + (0.7 * t) / 20), "follow");
  assert.equal(f.mode, "follow");
  assert.ok(f.keyframes && f.keyframes.length >= 2);
  const kf = f.keyframes;
  assert.equal(kf[0].t, 0);
  assert.equal(kf[kf.length - 1].t, 20);
  for (let i = 1; i < kf.length; i++) {
    assert.ok(kf[i].t - kf[i - 1].t >= 0.5 - 1e-9, "keyframes at least half a second apart");
    assert.ok(shownAt(kf[i].x) >= shownAt(kf[i - 1].x) - 1e-3, "pans one way only");
  }
  for (const k of kf) {
    const u = shownAt(k.x);
    assert.ok(u >= VISIBLE / 2 - 1e-3 && u <= 1 - VISIBLE / 2 + 1e-3, "never past the picture's edges");
  }
  // Late in the clip the action (0.82) is inside the crop.
  const end = shownAt(kf[kf.length - 1].x);
  assert.ok(Math.abs(end - 0.85) < VISIBLE / 2);
});

test("small wobbles don't move the crop (dead zone)", () => {
  const clip = newClip("c", "s", 0, 15);
  const f = frameClip(clip, SRC, VERTICAL, track(15, (t) => 0.4 + 0.03 * Math.sin(t * 3)), "follow");
  assert.equal(f.mode, "steady");
  assert.equal(f.keyframes, undefined);
  assert.ok(Math.abs(shownAt(f.x) - 0.4) < 0.05);
});

test("pans are limited in speed", () => {
  const ts = Array.from({ length: 80 }, (_, i) => i * 0.25);
  const path = cropPath(
    ts,
    ts.map((t) => (t < 10 ? 0.2 : 0.8)),
    VISIBLE
  );
  for (let i = 1; i < path.length; i++) assert.ok(Math.abs(path[i] - path[i - 1]) <= 0.6 * VISIBLE * 0.25 + 1e-9);
  assert.ok(Math.abs(path[path.length - 1] - 0.8) <= VISIBLE * 0.13, "it gets there (to the edge of its dead zone)");
});

test("no action: centered; action wider than the crop: steady on most of it", () => {
  const clip = newClip("c", "s", 0, 10);
  assert.equal(frameClip(clip, SRC, VERTICAL, track(10, () => null), "follow").mode, "center");
  assert.equal(frameClip(clip, SRC, VERTICAL, null, "follow").mode, "center");
  const wide = frameClip(clip, SRC, VERTICAL, track(10, () => 0.3, 0.4), "follow");
  assert.equal(wide.mode, "wide");
  assert.equal(wide.keyframes, undefined);
});

test("steady framing: one crop on where the action mostly was", () => {
  const clip = newClip("c", "s", 0, 10);
  const f = frameClip(clip, SRC, VERTICAL, track(10, (t) => (t < 8 ? 0.7 : 0.2)), "steady");
  assert.equal(f.mode, "steady");
  assert.ok(Math.abs(shownAt(f.x) - 0.7) < 0.02);
  assert.equal(f.x, centerOn(0.7, W));
});

test("only the clip's own part of the track counts", () => {
  const clip = newClip("c", "s", 30, 40);
  const f = frameClip(clip, SRC, VERTICAL, track(60, (t) => (t >= 30 && t < 40 ? 0.8 : 0.2)), "steady");
  assert.ok(Math.abs(shownAt(f.x) - 0.8) < 0.02);
});

test("whole picture framings and same-shape canvases don't crop", () => {
  const clip = newClip("c", "s", 0, 10);
  assert.equal(frameClip(clip, SRC, VERTICAL, track(10, () => 0.8), "fit-blur").mode, "whole");
  assert.equal(frameClip(clip, SRC, canvasSize("16:9", 1920, 1080), track(10, () => 0.8), "follow").mode, "whole");
});

test("a portrait video on a landscape canvas is followed up and down", () => {
  const clip = newClip("c", "s", 0, 20);
  const t = track(20, () => 0.5);
  t.cy = t.times.map((s) => 0.15 + (0.7 * s) / 20);
  const f = frameClip(clip, { width: 1080, height: 1920 }, canvasSize("16:9", 1080, 1920), t, "follow");
  assert.equal(f.mode, "follow");
  const ys = f.keyframes!.map((k) => k.y);
  assert.ok(Math.max(...ys) - Math.min(...ys) > 0.3);
  assert.ok(f.keyframes!.every((k) => k.x === 0.5));
});

// --- finished videos ------------------------------------------------------------

function moment(id: string, video: number, start: number, end: number, score: number): StudioMoment {
  return {
    id,
    status: "kept",
    video,
    start,
    end,
    peak: (start + end) / 2,
    category: "driving",
    description: "Fast movement",
    score,
    confidence: "medium",
    scores: { action: 0.5, visual: 0.2, unusual: 0, audio: 0.3, significance: 0.5, cinematic: 0, entertainment: 0.5 },
    reasons: [{ signal: "camera", text: "The camera moves fast" }],
  };
}

const videos: ReelVideo[] = [
  { sourceId: "s1", ...SRC, duration: 300, track: track(300, (t) => 0.15 + (0.7 * (t % 20)) / 20) },
  { sourceId: "s2", ...SRC, duration: 120, track: null },
];
const base = migrateProject({ clips: [], overlays: [], audio: [], effects: [], canvas: DEFAULT_CANVAS });
let n = 0;
const ids = (p: string) => `${p}-${++n}`;

test("a montage: the moments in order, reframed, with transitions, each a kept highlight", () => {
  const ms = [moment("b", 1, 10, 22, 0.6), moment("a", 0, 40, 55, 0.9), moment("c", 0, 100, 112, 0.7)];
  const { project, notes } = composeReel(base, videos, ms, DEFAULT_REEL, 30, ids);
  assert.deepEqual(
    project.clips.map((c) => [c.sourceId, c.start, c.end]),
    [
      ["s2", 10, 22],
      ["s1", 40, 55],
      ["s1", 100, 112],
    ]
  );
  assert.equal(project.canvas.aspect, "9:16");
  assert.equal(project.canvas.fit, "fill");
  assert.ok(project.clips[0].transition && project.clips[1].transition && !project.clips[2].transition);
  assert.ok(project.clips[1].keyframes?.length, "a clip with action follows it");
  assert.equal(project.clips[0].keyframes, undefined, "a video without a track stays centered");
  assert.ok(notes.some((x) => /follow the action/.test(x)) && notes.some((x) => /centered/.test(x)));
  const h = project.highlights!;
  assert.ok(validHighlights(h));
  assert.deepEqual(h.items.map((i) => i.id), ["b", "a", "c"]);
  assert.ok(h.items.every((i) => i.status === "kept"));
  assert.equal(h.timelineKey, timelineKey(layout(project, 30)));
  // Each highlight covers its own clip on the timeline.
  const lay = layout(project, 30);
  h.items.forEach((i, k) => assert.ok(Math.abs(i.start - lay.clips[k].start) < 0.01));
});

test("separate videos: no transitions; whole-picture framing sets the canvas", () => {
  const ms = [moment("a", 0, 40, 55, 0.9), moment("c", 0, 100, 112, 0.7)];
  const { project } = composeReel(base, videos, ms, { ...DEFAULT_REEL, mode: "separate", framing: "fit-blur", aspect: "1:1" }, 30, ids);
  assert.ok(project.clips.every((c) => !c.transition));
  assert.equal(project.canvas.fit, "fit");
  assert.deepEqual(project.canvas.background, { type: "blur" });
  assert.ok(project.clips.every((c) => !c.keyframes));
});

test("best moments for a length: by score, the last one trimmed, in the user's order", () => {
  const ms = [moment("x", 0, 0, 12, 0.5), moment("y", 0, 20, 32, 0.95), moment("z", 0, 50, 62, 0.8), moment("w", 0, 80, 92, 0.2)];
  const picked = pickForLength(ms, 30);
  assert.deepEqual(picked.map((m) => m.id), ["x", "y", "z"]);
  const total = picked.reduce((s, m) => s + m.end - m.start, 0);
  assert.ok(total <= 30 + 1e-6);
  const x = picked[0];
  assert.equal(Math.round((x.end - x.start) * 100) / 100, 6);
  assert.ok(x.peak >= x.start && x.peak <= x.end);
  const { project } = composeReel(base, videos, ms, { ...DEFAULT_REEL, mode: "fit", targetLength: 30, transition: "none" }, 30, ids);
  assert.ok(layout(project, 30).total <= 30 + 0.05);
});

test("a template adds editable titles, a look, a zoom and slow motion on the peaks; music dips at them", async () => {
  const { REEL_TEMPLATES, choiceFrom, slowRamp } = await import("../../src/lib/editor/reelTemplates.ts");
  const t = REEL_TEMPLATES.find((x) => x.id === "crazy-driving")!;
  const choice = { ...choiceFrom(t), label: "My game", nameMoments: true };
  const ms = [moment("a", 0, 40, 55, 0.9), moment("c", 0, 100, 112, 0.7)];
  const { project, notes } = composeReel(base, videos, ms, { ...DEFAULT_REEL, ...t.reel }, 30, ids, new Date(), {
    template: choice,
    music: { sourceId: "music", duration: 200 },
    logo: { sourceId: "logo" },
  });
  const lay = layout(project, 30);
  const texts = project.overlays.filter((o) => o.kind === "text").map((o) => (o.kind === "text" ? o.text.content : ""));
  assert.ok(texts.includes("CRAZY DRIVING"));
  assert.ok(texts.includes(t.outro));
  assert.ok(texts.includes("My game"));
  assert.ok(texts.filter((x) => x === "FULL SPEED").length === 2, "each moment named");
  assert.ok(project.overlays.some((o) => o.kind === "image" && o.sourceId === "logo"));
  for (const o of project.overlays) assert.ok(o.start >= 0 && o.end <= lay.total + 1e-6 && o.end > o.start);
  for (const c of project.clips) {
    assert.equal(c.look.filter, "vibrant");
    assert.ok(c.ramp && Math.min(...c.ramp) < 0.6, "slow motion around the peak");
    assert.ok(c.keyframes!.some((k) => k.scale > 1.1), "zoom on the peak");
    assert.ok(c.keyframes!.every((k) => k.t >= c.start - 1e-6 && k.t <= c.end + 1e-6));
  }
  assert.ok(lay.total > 27, "slow motion makes the video longer than its footage");
  const music = project.audio.find((a) => a.sourceId === "music")!;
  assert.ok(music.volume > 0 && music.volume < 1);
  assert.ok(Math.abs(music.duration - lay.total) < 0.01);
  const h = project.highlights!;
  assert.equal(music.duck!.regions.length, 2);
  h.items.forEach((i, k) => {
    assert.ok(i.peak >= i.start && i.peak <= i.end);
    assert.ok(music.duck!.regions[k][0] <= i.peak && music.duck!.regions[k][1] >= i.peak);
  });
  assert.ok(notes.some((x) => /rights/.test(x)));
  // The ramp eases to half speed at the peak and stays normal away from it.
  const ramp = slowRamp(0.5, 12);
  assert.equal(ramp[6], 0.5);
  assert.ok(ramp[0] > 0.95 && ramp[12] > 0.95);
});

test("a picked subject is followed; a corner map is kept as an inset", async () => {
  const { cornerPanel, subjectAsTrack } = await import("../../src/lib/editor/reframe.ts");
  // The subject drives left to right; the action track says the middle.
  const subject = { times: [] as number[], cx: [] as number[], cy: [] as number[], ok: [] as boolean[] };
  for (let t = 40; t <= 55; t += 0.125) {
    subject.times.push(t);
    subject.cx.push(0.2 + (0.6 * (t - 40)) / 15);
    subject.cy.push(0.5);
    subject.ok.push(t < 53);
  }
  assert.equal(subjectAsTrack(subject).action.filter((v) => v > 0).length, subject.ok.filter(Boolean).length);
  const hud: [number, number, number, number][] = [
    [0.02, 0.7, 0.2, 0.26], // a map, bottom left
    [0.4, 0.02, 0.2, 0.05], // a bar along the top middle: not a corner
  ];
  assert.deepEqual(cornerPanel(hud), { x: 0.005, y: 0.685, w: 0.23, h: 0.29 });
  assert.equal(cornerPanel([[0.4, 0.4, 0.2, 0.2]]), null);
  assert.equal(cornerPanel(undefined), null);

  const vids: ReelVideo[] = [{ sourceId: "s1", ...SRC, duration: 300, track: track(300, () => 0.5), hud }];
  const ms = [{ ...moment("a", 0, 40, 55, 0.9), subject }, moment("c", 0, 100, 112, 0.7)];
  const { project, notes } = composeReel(base, vids, ms, { ...DEFAULT_REEL, transition: "none" }, 30, ids);
  const kfs = project.clips[0].keyframes!;
  const shown = kfs.map((k) => 0.5 - (k.x - 0.5) / W);
  assert.ok(shown[shown.length - 1] - shown[0] > 0.3, "the crop moves with the subject, not the middle");
  assert.ok(notes.some((x) => /subject you picked/.test(x)));
  const insets = project.overlays.filter((o) => o.kind === "video");
  assert.equal(insets.length, 2);
  const lay = layout(project, 30);
  insets.forEach((o, i) => {
    if (o.kind !== "video") return;
    assert.equal(o.sourceId, "s1");
    assert.equal(o.offset, project.clips[i].start, "the inset plays the same moment");
    assert.equal(o.volume, 0);
    assert.deepEqual(o.crop, cornerPanel(hud));
    assert.ok(Math.abs(o.start - lay.clips[i].start) < 0.01 && Math.abs(o.end - (lay.clips[i].start + lay.clips[i].duration)) < 0.01);
    assert.ok(o.x < 0.5 && o.y > 0.5, "bottom left, like in the game");
  });
  assert.ok(notes.some((x) => /map is kept as an inset/.test(x)));
  // Not when the whole picture is shown, nor when turned off.
  assert.ok(!composeReel(base, vids, ms, { ...DEFAULT_REEL, framing: "fit-blur" }, 30, ids).project.overlays.some((o) => o.kind === "video"));
  assert.ok(!composeReel(base, vids, ms, { ...DEFAULT_REEL, inset: false }, 30, ids).project.overlays.some((o) => o.kind === "video"));
});
