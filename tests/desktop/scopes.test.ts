// Run with: npm run desktop:test:js
// Grading scopes (src/lib/editor/scopes.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { VECTOR_SIZE, computeScopes, gradePixelFn } from "../../src/lib/editor/scopes.ts";
import { DEFAULT_LOOK } from "../../src/lib/editor/types.ts";

/** Left half black, right half pure red. */
function frame(w = 8, h = 4): Uint8ClampedArray {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      d[i] = x >= w / 2 ? 255 : 0;
      d[i + 3] = 255;
    }
  return d;
}

test("neutral look leaves pixels alone", () => {
  const g = gradePixelFn(DEFAULT_LOOK);
  const out = g([0.2, 0.5, 0.8]);
  out.forEach((v, i) => assert.ok(Math.abs(v - [0.2, 0.5, 0.8][i]) < 0.01));
});

test("histogram, waveform and vectorscope place the pixels", () => {
  const s = computeScopes(frame(), 8, 4, null, 2);
  assert.equal(s.histogram[0][255], 16, "red full on the right half");
  assert.equal(s.histogram[0][0], 16);
  assert.equal(s.waveform[0 * 256 + 0], 16, "left column all black");
  const redLuma = Math.round(0.2126 * 255);
  assert.equal(s.waveform[1 * 256 + redLuma], 16);
  const mid = Math.round(0.5 * (VECTOR_SIZE - 1));
  assert.equal(s.vector[mid * VECTOR_SIZE + mid], 16, "black sits at the center");
  const redAt = s.vector.findIndex((v, i) => v === 16 && i !== mid * VECTOR_SIZE + mid);
  assert.ok(redAt >= 0 && Math.floor(redAt / VECTOR_SIZE) < mid, "red above the center (Cr up)");
});

test("the look is applied: black and white removes the color spread", () => {
  const s = computeScopes(frame(), 8, 4, { ...DEFAULT_LOOK, filter: "bw", intensity: 100 }, 2);
  const mid = Math.round(0.5 * (VECTOR_SIZE - 1));
  const nearCenter = s.vector.reduce((n, v, i) => n + (Math.abs((i % VECTOR_SIZE) - mid) <= 3 && Math.abs(Math.floor(i / VECTOR_SIZE) - mid) <= 3 ? v : 0), 0);
  assert.equal(nearCenter, 32);
});
