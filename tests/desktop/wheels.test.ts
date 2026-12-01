// Run with: npm run desktop:test:js
// Color wheels folded into the look's tables (src/lib/editor/wheels.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { CURVE_SAMPLES, IDENTITY_CURVE } from "../../src/lib/editor/curves.ts";
import { NEUTRAL_WHEELS, lookTables, wheelHue, wheelsActive } from "../../src/lib/editor/wheels.ts";

test("neutral wheels and curves change nothing", () => {
  assert.equal(wheelsActive(NEUTRAL_WHEELS), false);
  assert.equal(lookTables({ wheels: NEUTRAL_WHEELS }), null);
});

test("hue: red at the top, clockwise", () => {
  assert.equal(Math.round(wheelHue(0, -1)), 0);
  assert.equal(Math.round(wheelHue(1, 0)), 90);
  assert.equal(Math.round(wheelHue(0, 1)), 180);
});

test("a red push in the shadows warms the dark end, barely the bright end", () => {
  const t = lookTables({ wheels: { ...NEUTRAL_WHEELS, shadows: { x: 0, y: -1, lum: 0 } } })!;
  const at = (c: number, v: number) => t[c][Math.round(v * (CURVE_SAMPLES - 1))];
  assert.ok(at(0, 0.1) > 0.1 + 0.1, "red up in the shadows");
  assert.ok(at(1, 0.1) < 0.1, "green down");
  assert.ok(Math.abs(at(0, 0.95) - 0.95) < 0.01, "highlights almost unchanged");
});

test("highlight brightness lifts bright values; curves apply after the wheels", () => {
  const t = lookTables({ wheels: { ...NEUTRAL_WHEELS, highlights: { x: 0, y: 0, lum: 0.5 } } })!;
  assert.ok(t[0][Math.round(0.6 * (CURVE_SAMPLES - 1))] > 0.6 + 0.05);
  assert.equal(t[0][CURVE_SAMPLES - 1], 1, "clamped");
  const flat: [number, number][] = [
    [0, 0.5],
    [1, 0.5],
  ];
  const both = lookTables({ wheels: { ...NEUTRAL_WHEELS, highlights: { x: 0, y: 0, lum: 0.5 } }, curves: { rgb: flat, r: IDENTITY_CURVE, g: IDENTITY_CURVE, b: IDENTITY_CURVE } })!;
  assert.ok(both[0].every((v) => Math.abs(v - 0.5) < 1e-3), "a flat curve wins");
});
