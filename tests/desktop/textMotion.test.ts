// Run with: npm run desktop:test:js
// Letter animations for text layers (src/lib/editor/textMotion.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_SPRITE_TIMES, motionStates } from "../../src/lib/editor/textMotion.ts";

test("reveals start hidden and end with every letter in place", () => {
  for (const anim of ["pop", "rise", "bounce"]) {
    const { states, times, cells } = motionStates(anim, 5, 3);
    assert.equal(cells, undefined);
    assert.equal(states.length, times.length);
    assert.ok(states.length <= 40);
    assert.equal(times[0], 0);
    for (let i = 1; i < times.length; i++) assert.ok(times[i] > times[i - 1]);
    // The last letter hasn't started in the first frame.
    assert.equal(states[0].glyphs![4].alpha, 0, anim);
    const end = states[states.length - 1].glyphs!;
    assert.equal(end.length, 5);
    for (const g of end) {
      assert.ok(Math.abs((g.dy ?? 0)) < 1e-6, `${anim} rests in place`);
      assert.ok(Math.abs((g.scale ?? 1) - 1) < 1e-6);
      assert.equal(g.alpha ?? 1, 1);
    }
  }
});

test("loops reuse a few cells over the whole layer", () => {
  const { states, times, cells } = motionStates("wave", 8, 4);
  assert.equal(states.length, 10);
  assert.equal(cells!.length, times.length);
  assert.ok(times[times.length - 1] >= 3.8);
  assert.ok(cells!.every((c) => c >= 0 && c < states.length));
  // A long layer stops switching at the export's limit.
  const long = motionStates("jitter", 3, 3600);
  assert.equal(long.times.length, MAX_SPRITE_TIMES);
  assert.equal(long.states.length, 6);
});
