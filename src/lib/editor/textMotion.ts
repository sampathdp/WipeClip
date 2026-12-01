/** Letter animations for text layers (pop, rise, drop and bounce, wave,
 * jitter): each letter's pose per frame, drawn by textRaster.ts into the
 * animated text's sprite sheet (textAnim.ts). Pure, so it's tested without
 * a browser. */
import type { GlyphPose, TextState } from "./textRaster.ts";

/** The part of the layer a reveal may take (textAnim.ts REVEAL_SHARE). */
const REVEAL_SHARE = 0.8;

/** Times a looping animation may switch cells (the export's limit,
 * EDITOR_MAX_SPRITE_TIMES); after that the last pose stays. */
export const MAX_SPRITE_TIMES = 600;
/** Frames per second of the letter animations. */
const MOTION_FPS = 20;
const MAX_MOTION_STATES = 40;

const easeOutBack = (p: number) => 1 + 2.70158 * Math.pow(p - 1, 3) + 1.70158 * Math.pow(p - 1, 2);
const easeOutCubic = (p: number) => 1 - Math.pow(1 - p, 3);
function easeOutBounce(p: number): number {
  const n = 7.5625;
  const d = 2.75;
  if (p < 1 / d) return n * p * p;
  if (p < 2 / d) return n * (p -= 1.5 / d) * p + 0.75;
  if (p < 2.5 / d) return n * (p -= 2.25 / d) * p + 0.9375;
  return n * (p -= 2.625 / d) * p + 0.984375;
}

/** Letter animations: every letter's pose per frame, and the cell each
 * time shows (`cells`, for the loops). Reveals (pop, rise, bounce) run
 * letter after letter, then hold; loops (wave, jitter) repeat a few cells
 * for the layer's whole length. */
export function motionStates(anim: string, letters: number, dur: number): { states: TextState[]; times: number[]; cells?: number[] } {
  const n = Math.max(1, letters);
  if (anim === "wave" || anim === "jitter") {
    const loop = anim === "wave" ? 10 : 6;
    const period = anim === "wave" ? 1.0 : 0.5;
    const states: TextState[] = [];
    for (let k = 0; k < loop; k++) {
      const glyphs: GlyphPose[] = [];
      for (let i = 0; i < n; i++) {
        if (anim === "wave") glyphs.push({ dy: 0.14 * Math.sin(2 * Math.PI * (k / loop) - i * 0.55) });
        else {
          // Fixed pseudo-random offsets, the same every time it's drawn.
          const r = (a: number) => Math.sin((i + 1) * 12.9898 + (k + 1) * 78.233 + a) * 43758.5453;
          const f = (a: number) => r(a) - Math.floor(r(a)) - 0.5;
          glyphs.push({ dx: 0.06 * f(1), dy: 0.08 * f(2) });
        }
      }
      states.push({ glyphs });
    }
    const step = period / loop;
    const count = Math.min(MAX_SPRITE_TIMES, Math.max(1, Math.ceil(dur / step)));
    const times = Array.from({ length: count }, (_, j) => j * step);
    return { states, times, cells: times.map((_, j) => j % loop) };
  }
  // Reveals: letter i starts at i * stagger and takes `each` seconds.
  const each = anim === "pop" ? 0.22 : anim === "rise" ? 0.35 : 0.5;
  const reveal = Math.min(dur * REVEAL_SHARE, Math.max(0.3, n / 16));
  const stagger = n > 1 ? Math.max(0, reveal - each) / (n - 1) : 0;
  const total = Math.min(dur, stagger * (n - 1) + each);
  const frames = Math.max(2, Math.min(MAX_MOTION_STATES, Math.ceil(total * MOTION_FPS) + 1));
  const states: TextState[] = [];
  const times: number[] = [];
  for (let f = 0; f < frames; f++) {
    const t = (f / (frames - 1)) * total;
    const glyphs: GlyphPose[] = [];
    for (let i = 0; i < n; i++) {
      const p = Math.max(0, Math.min(1, (t - i * stagger) / each));
      if (anim === "pop") glyphs.push(p <= 0 ? { alpha: 0 } : { scale: Math.max(0.01, easeOutBack(p)), alpha: Math.min(1, p * 4) });
      else if (anim === "rise") glyphs.push({ alpha: easeOutCubic(p), dy: 0.45 * (1 - easeOutCubic(p)) });
      else glyphs.push(p <= 0 ? { alpha: 0 } : { dy: -0.9 * (1 - easeOutBounce(p)), alpha: Math.min(1, p * 5) });
    }
    states.push({ glyphs });
    times.push(t);
  }
  return { states, times };
}
