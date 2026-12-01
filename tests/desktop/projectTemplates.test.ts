// Run with: npm run desktop:test:js
// Video templates (src/lib/editor/projectTemplates.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { PROJECT_TEMPLATES, TEMPLATE_PREFIX, applyTemplate } from "../../src/lib/editor/projectTemplates.ts";
import { STICKERS } from "../../src/lib/editor/stickers.ts";
import { DEFAULT_CANVAS, newClip, type Project } from "../../src/lib/editor/types.ts";

let n = 0;
const ids = (p: string) => `${p}_${++n}`;
const project = (): Project => ({
  clips: [newClip("c1", "s1", 0, 6), newClip("c2", "s1", 6, 14), newClip("c3", "s1", 14, 20)],
  overlays: [{ id: "mine", start: 1, end: 2, x: 0.5, y: 0.5, width: 0.2, rotation: 0, opacity: 1, animIn: "none", animOut: "none", hidden: false, locked: false, kind: "sticker", stickerId: "shape-star" }],
  audio: [],
  effects: [],
  canvas: DEFAULT_CANVAS,
});

test("every template applies: looks, transitions between clips, layers inside the video", () => {
  for (const t of PROJECT_TEMPLATES) {
    const out = applyTemplate(project(), 20, t, ids);
    assert.ok(out.clips.every((c) => c.look.filter === t.filter), t.id);
    assert.equal(out.clips[2].transition, null, "no transition after the last clip");
    if (t.transition) assert.equal(out.clips[0].transition?.type, t.transition);
    assert.ok(out.overlays.some((o) => o.id === "mine"), "the user's own layers stay");
    for (const o of out.overlays) assert.ok(o.start >= 0 && o.end <= 20 && o.end > o.start, `${t.id} ${o.id}`);
    for (const e of out.effects) assert.ok(e.start >= 0 && e.end <= 20 && e.end > e.start);
    for (const o of out.overlays) if (o.kind === "sticker") assert.ok(STICKERS.some((s) => s.id === o.stickerId), o.stickerId);
    if (t.aspect) assert.equal(out.canvas.aspect, t.aspect);
  }
});

test("another template replaces the first one's layers and effects", () => {
  const [a, b] = [PROJECT_TEMPLATES.find((t) => t.id === "cinematic")!, PROJECT_TEMPLATES.find((t) => t.id === "vlog")!];
  const once = applyTemplate(project(), 20, a, ids);
  assert.ok(once.effects.length > 0);
  const twice = applyTemplate(once, 20, b, ids);
  assert.equal(twice.effects.length, 0);
  const own = twice.overlays.filter((o) => o.id.startsWith(`${TEMPLATE_PREFIX}_`));
  assert.ok(own.every((o) => o.kind !== "text" || !/JOURNEY|THE END/.test(o.text.content)));
  assert.equal(twice.overlays.filter((o) => o.id === "mine").length, 1);
});

test("a short video gets a title but no crowded ending", () => {
  const out = applyTemplate({ ...project(), clips: [newClip("c1", "s1", 0, 3)] }, 3, PROJECT_TEMPLATES[0], ids);
  assert.equal(out.overlays.filter((o) => o.id.startsWith(`${TEMPLATE_PREFIX}_`)).length, 1);
});
