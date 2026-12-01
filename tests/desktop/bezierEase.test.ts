// Run with: npm run desktop:test:js
// Custom keyframe curves (src/lib/editor/keyframes.ts cubicBezier,
// expandCustomEases).
import assert from "node:assert/strict";
import { test } from "node:test";
import { CUSTOM_EASE_STEPS, cubicBezier, expandCustomEases, sampleKeyframes } from "../../src/lib/editor/keyframes.ts";
import type { Keyframe } from "../../src/lib/editor/types.ts";

const near = (a: number, b: number, eps = 1e-3) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`);

test("cubic-bezier matches known points", () => {
  near(cubicBezier([0, 0, 1, 1], 0.3), 0.3, 1e-4);
  near(cubicBezier([0.42, 0, 0.58, 1], 0.5), 0.5);
  // CSS "ease" (0.25, 0.1, 0.25, 1) at 0.5 is about 0.8024.
  near(cubicBezier([0.25, 0.1, 0.25, 1], 0.5), 0.8024, 2e-3);
  assert.equal(cubicBezier([0.3, 2, 0.6, -1], 0), 0);
  assert.equal(cubicBezier([0.3, 2, 0.6, -1], 1), 1);
  assert.ok(cubicBezier([0.2, 1.8, 0.4, 1.5], 0.3) > 1, "overshoot allowed");
});

const kf = (t: number, x: number, ease: Keyframe["ease"], bezier?: Keyframe["bezier"]): Keyframe => ({ t, x, y: 0.5, scale: 1, rotation: 0, opacity: 1, ease, ...(bezier ? { bezier } : {}) });

test("the export's linear pieces follow the preview's curve", () => {
  const kfs = [kf(0, 0, "custom", [0.7, 0, 0.3, 1]), kf(2, 1, "smooth"), kf(3, 0.5, "linear")];
  const out = expandCustomEases(kfs);
  assert.equal(out.length, CUSTOM_EASE_STEPS + 2);
  assert.ok(out.every((k) => k.ease !== "custom" && k.bezier === undefined));
  assert.equal(out[CUSTOM_EASE_STEPS].ease, "smooth", "later keyframes keep their ease");
  for (const t of [0.13, 0.5, 1.1, 1.77, 2.4]) near(sampleKeyframes(out, t).x, sampleKeyframes(kfs, t).x, 0.02);
});

test("no custom curves: unchanged", () => {
  const kfs = [kf(0, 0, "in"), kf(1, 1, "out")];
  assert.equal(expandCustomEases(kfs), kfs);
});
