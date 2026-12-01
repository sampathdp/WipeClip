// Run with: npm run desktop:test:js
// Repeating layer motions in the preview (src/lib/editor/timeline.ts
// overlayFrame); backend/tests/test_overlay_loops.py checks the export
// against the same numbers.
import assert from "node:assert/strict";
import { test } from "node:test";
import { LOOPS, heartbeat, overlayFrame } from "../../src/lib/editor/timeline.ts";
import type { LoopAnim } from "../../src/lib/editor/types.ts";

const layer = (loop: LoopAnim) => ({ start: 1, end: 5, animIn: "none" as const, animOut: "none" as const, opacity: 1, loop });

test("loops follow their period and size", () => {
  const f = (loop: LoopAnim, e: number) => overlayFrame(layer(loop), 1 + e)!;
  assert.ok(Math.abs(f("pulse", LOOPS.pulse.period / 4).scale - (1 + LOOPS.pulse.amount)) < 1e-9);
  assert.ok(Math.abs(f("float", LOOPS.float.period / 4).dy + LOOPS.float.amount) < 1e-9);
  assert.ok(Math.abs(f("swing", LOOPS.swing.period / 4).rotate - LOOPS.swing.amount) < 1e-9);
  assert.ok(Math.abs(f("spin", LOOPS.spin.period).rotate - 360) < 1e-9);
  assert.equal(f("none", 0.3).scale, 1);
});

test("heartbeat: two beats, then rest", () => {
  assert.equal(heartbeat(0.1), 1);
  assert.ok(Math.abs(heartbeat(0.32) - 0.6) < 1e-9);
  assert.equal(heartbeat(0.7), 0);
  assert.ok(Math.abs(heartbeat(1.1) - 1) < 1e-9);
});
