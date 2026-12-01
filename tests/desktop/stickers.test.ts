// Run with: npm run desktop:test:js
// The sticker library (src/lib/editor/stickers.ts): ids are unique, and
// every animated sticker is built from a real one and has a known motion.
import assert from "node:assert/strict";
import { test } from "node:test";
import { STICKER_CATEGORIES, STICKERS } from "../../src/lib/editor/stickers.ts";
import { LOOPS } from "../../src/lib/editor/timeline.ts";

test("sticker ids are unique and every category has stickers", () => {
  const ids = STICKERS.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const c of STICKER_CATEGORIES) assert.ok(STICKERS.some((s) => s.category === c.key), c.key);
});

test("animated stickers come with a known loop", () => {
  const animated = STICKERS.filter((s) => s.category === "animated");
  assert.ok(animated.length >= 20);
  for (const s of animated) assert.ok(s.loop && s.loop in LOOPS, s.id);
  assert.ok(STICKERS.filter((s) => s.category !== "animated").every((s) => !s.loop));
});
