/** Color wheels: shift the color and brightness of the shadows, midtones
 * and highlights separately (lift / gamma / gain style). Each wheel is a
 * point in a disc - its angle the hue pushed toward, its distance how far -
 * and a brightness. They're folded into the look's per-channel tables with
 * the curves (lookTables), which the preview's SVG filter and the export's
 * 3D LUT (look.py) already apply, so both show the same.
 * Pure - see tests/desktop/wheels.test.ts. */
import { curveTables, curvesActive, CURVE_SAMPLES } from "./curves.ts";
import type { ColorWheel, ColorWheels, Look } from "./types.ts";

export const NEUTRAL_WHEEL: ColorWheel = { x: 0, y: 0, lum: 0 };
export const NEUTRAL_WHEELS: ColorWheels = { shadows: NEUTRAL_WHEEL, midtones: NEUTRAL_WHEEL, highlights: NEUTRAL_WHEEL };
export const WHEEL_KEYS = ["shadows", "midtones", "highlights"] as const;
export const WHEEL_LABELS: Record<(typeof WHEEL_KEYS)[number], string> = { shadows: "Shadows", midtones: "Midtones", highlights: "Highlights" };

/** Strongest color push (at the disc's edge) and brightness change. */
const COLOR_RANGE = 0.3;
const LUM_RANGE = 0.3;

const neutral = (w: ColorWheel) => Math.abs(w.x) < 1e-4 && Math.abs(w.y) < 1e-4 && Math.abs(w.lum) < 1e-4;

export function wheelsActive(w: ColorWheels | undefined): w is ColorWheels {
  return !!w && !WHEEL_KEYS.every((k) => neutral(w[k]));
}

/** Hue in degrees for a point of the disc (x right, y down, -1..1): 0 at
 * the top (red), clockwise - as the wheel is drawn (a CSS conic gradient). */
export function wheelHue(x: number, y: number): number {
  return ((Math.atan2(x, -y) * 180) / Math.PI + 360) % 360;
}

/** Fully saturated RGB (0..1) of `hue` degrees. */
function hueRgb(hue: number): [number, number, number] {
  const f = (n: number) => {
    const k = (n + hue / 60) % 6;
    return 1 - Math.max(0, Math.min(k, 4 - k, 1));
  };
  return [f(5), f(3), f(1)];
}

/** The per-channel offset a wheel adds at full weight: its hue minus gray
 * (so it changes color, not brightness), scaled by its distance, plus its
 * brightness. */
export function wheelOffset(w: ColorWheel): [number, number, number] {
  const amount = Math.min(1, Math.hypot(w.x, w.y));
  const rgb = hueRgb(wheelHue(w.x, w.y));
  const mean = (rgb[0] + rgb[1] + rgb[2]) / 3;
  return rgb.map((c) => (c - mean) * amount * COLOR_RANGE + w.lum * LUM_RANGE) as [number, number, number];
}

/** How much each range covers a value (0..1): shadows fade out toward
 * white, highlights in, midtones peak in the middle. */
export function wheelWeights(v: number): [number, number, number] {
  return [(1 - v) * (1 - v), 4 * v * (1 - v), v * v];
}

/** The wheels as a function of a value and its channel (0 r, 1 g, 2 b). */
export function wheelFn(w: ColorWheels): (v: number, c: number) => number {
  const offs = WHEEL_KEYS.map((k) => wheelOffset(w[k]));
  return (v, c) => {
    const ws = wheelWeights(v);
    return Math.max(0, Math.min(1, v + ws[0] * offs[0][c] + ws[1] * offs[1][c] + ws[2] * offs[2][c]));
  };
}

/** The look's per-channel tables: the wheels, then the curves. Null when
 * neither changes anything. */
export function lookTables(look: Pick<Look, "curves" | "wheels">): [number[], number[], number[]] | null {
  const curves = curvesActive(look.curves) ? curveTables(look.curves) : null;
  const wheels = wheelsActive(look.wheels) ? wheelFn(look.wheels) : null;
  if (!curves && !wheels) return null;
  const n = CURVE_SAMPLES;
  const sample = (table: number[], v: number) => {
    const p = Math.max(0, Math.min(1, v)) * (table.length - 1);
    const i = Math.min(table.length - 2, Math.floor(p));
    return table[i] + (table[i + 1] - table[i]) * (p - i);
  };
  return [0, 1, 2].map((c) =>
    Array.from({ length: n }, (_, i) => {
      const x = i / (n - 1);
      const w = wheels ? wheels(x, c) : x;
      return Math.round((curves ? sample(curves[c], w) : w) * 10000) / 10000;
    })
  ) as [number[], number[], number[]];
}
