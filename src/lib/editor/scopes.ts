/** Video scopes for grading: a histogram (per channel), a waveform (luma
 * across the picture) and a vectorscope (hue and saturation), from a small
 * copy of the frame with the clip's look applied the way the preview's SVG
 * filter does (look.ts stages, then the curve/wheel tables). Pure - see
 * tests/desktop/scopes.test.ts. */
import { applyTransfer, gradeOf } from "./look.ts";
import type { Look } from "./types.ts";
import { lookTables } from "./wheels.ts";

export type ScopeKind = "histogram" | "waveform" | "vectorscope";

/** Rec. 709 luma of 0..1 RGB. */
export const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** The look as a function of an RGB pixel (0..1 in, 0..1 out). */
export function gradePixelFn(look: Look): (rgb: [number, number, number]) => [number, number, number] {
  const g = gradeOf(look);
  // Transfers are per channel: 256-entry tables, as 8-bit input allows.
  const stages = g.stages.map((st) => ({
    t: [0, 1, 2].map((c) => Float32Array.from({ length: 256 }, (_, i) => applyTransfer(st.t, i / 255, c))),
    m: st.m,
  }));
  const tables = lookTables(look);
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  const lerp = (t: number[], v: number) => {
    const p = clamp(v) * (t.length - 1);
    const i = Math.min(t.length - 2, Math.floor(p));
    return t[i] + (t[i + 1] - t[i]) * (p - i);
  };
  return ([r, g0, b]) => {
    let v: [number, number, number] = [r, g0, b];
    for (const st of stages) {
      const a = v.map((x, c) => st.t[c][Math.round(clamp(x) * 255)]);
      const m = st.m;
      v = [clamp(m[0] * a[0] + m[1] * a[1] + m[2] * a[2]), clamp(m[3] * a[0] + m[4] * a[1] + m[5] * a[2]), clamp(m[6] * a[0] + m[7] * a[1] + m[8] * a[2])];
    }
    return tables ? [lerp(tables[0], v[0]), lerp(tables[1], v[1]), lerp(tables[2], v[2])] : v;
  };
}

export interface ScopeData {
  /** 256 bins per channel (r, g, b, luma), counts. */
  histogram: [Uint32Array, Uint32Array, Uint32Array, Uint32Array];
  /** `columns` x 256 counts: luma by picture column (row 255 = white). */
  waveform: Uint32Array;
  columns: number;
  /** 128 x 128 counts over Cb (x) and Cr (y), center = gray. */
  vector: Uint32Array;
}

export const VECTOR_SIZE = 128;

/** The scopes of RGBA pixels `data` (`width` x `height`), graded by `look`. */
export function computeScopes(data: Uint8ClampedArray | Uint8Array, width: number, height: number, look: Look | null, columns = 128): ScopeData {
  const grade = look ? gradePixelFn(look) : null;
  const hist = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)] as ScopeData["histogram"];
  const wave = new Uint32Array(columns * 256);
  const vec = new Uint32Array(VECTOR_SIZE * VECTOR_SIZE);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      let rgb: [number, number, number] = [data[i] / 255, data[i + 1] / 255, data[i + 2] / 255];
      if (grade) rgb = grade(rgb);
      const [r, g, b] = rgb;
      const yv = luma(r, g, b);
      hist[0][Math.round(r * 255)]++;
      hist[1][Math.round(g * 255)]++;
      hist[2][Math.round(b * 255)]++;
      hist[3][Math.round(yv * 255)]++;
      const col = Math.min(columns - 1, Math.floor((x / width) * columns));
      wave[col * 256 + Math.round(yv * 255)]++;
      // Rec. 709 color difference, each -0.5..0.5.
      const cb = (b - yv) / 1.8556;
      const cr = (r - yv) / 1.5748;
      const vx = Math.max(0, Math.min(VECTOR_SIZE - 1, Math.round((cb + 0.5) * (VECTOR_SIZE - 1))));
      const vy = Math.max(0, Math.min(VECTOR_SIZE - 1, Math.round((0.5 - cr) * (VECTOR_SIZE - 1))));
      vec[vy * VECTOR_SIZE + vx]++;
    }
  }
  return { histogram: hist, waveform: wave, columns, vector: vec };
}
