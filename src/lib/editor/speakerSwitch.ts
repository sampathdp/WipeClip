/** Multicam switching by who's speaking: each camera's own microphone hears
 * its person loudest, so the camera whose sound rises furthest above its
 * own background is the one to show. Like a live director, it switches
 * only once a new speaker has held the floor for a moment, keeps every
 * shot at least a couple of seconds, and (optionally) goes to the wide
 * main camera when people talk over each other or nobody speaks.
 *
 * Cameras that all share one microphone can't tell speakers apart this
 * way; that's detected and reported instead of guessing. Pure - see
 * tests/desktop/speakerSwitch.test.ts. */
import { locate, type Layout } from "./timeline.ts";
import type { Multicam } from "./types.ts";

/** Level values a second. */
export const LEVEL_RATE = 20;

export interface SwitchOptions {
  /** Shortest shot, seconds. */
  minShot: number;
  /** How long a new speaker must lead before the cut, seconds. */
  hold: number;
  /** How far (dB) the speaker's camera must be above every other one. */
  margin: number;
  /** The main camera is a wide shot: shown when nobody leads for `wideAfter` seconds. */
  wide: boolean;
  wideAfter: number;
  /** The cut comes this much before the speaker starts, seconds. */
  lead: number;
}

export const DEFAULT_SWITCH: SwitchOptions = { minShot: 2, hold: 0.6, margin: 4, wide: true, wideAfter: 2.5, lead: 0.2 };

/** Loudness (dB of RMS) LEVEL_RATE times a second. */
export function levelEnvelope(samples: Float32Array, rate: number): Float32Array {
  const hop = Math.max(1, Math.round(rate / LEVEL_RATE));
  const n = Math.floor(samples.length / hop);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let e = 0;
    for (let j = i * hop; j < (i + 1) * hop; j++) e += samples[j] * samples[j];
    out[i] = 10 * Math.log10(1e-10 + e / hop);
  }
  return out;
}

/** One camera's sound: angle -1 is the main camera; `delta` is its source
 * time minus the main source's at the same moment (Multicam angles). */
export interface CameraSound {
  angle: number;
  levels: Float32Array;
  delta: number;
}

export interface SwitchResult {
  cuts: { t: number; angle: number }[];
  /** The cameras' sound is too alike to tell who speaks (one shared mic). */
  shared: boolean;
  /** Share of the analysed time someone clearly led. */
  covered: number;
}

function percentile(values: number[], p: number): number {
  if (!values.length) return -100;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
}

function correlation(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  if (n < 2) return 0;
  const ma = a.reduce((x, y) => x + y, 0) / n;
  const mb = b.reduce((x, y) => x + y, 0) / n;
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < n; i++) {
    ab += (a[i] - ma) * (b[i] - mb);
    aa += (a[i] - ma) ** 2;
    bb += (b[i] - mb) ** 2;
  }
  return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
}

/** Cuts for the timeline where the main camera plays (timeline seconds). */
export function speakerCuts(lay: Layout, mc: Multicam, cams: CameraSound[], opts: SwitchOptions = DEFAULT_SWITCH): SwitchResult {
  const dt = 1 / LEVEL_RATE;
  const candidates = cams.filter((c) => !(opts.wide && c.angle === -1 && cams.length > 2));
  // Each camera's level along the timeline (NaN where it has no sound).
  const times: number[] = [];
  const rows: number[][] = candidates.map(() => []);
  for (let t = 0; t < lay.total; t += dt) {
    const loc = locate(lay, t);
    if (!loc) continue;
    const clip = lay.clips[loc.primary.index].clip;
    if (clip.sourceId !== mc.mainSourceId || clip.freeze !== null) continue;
    times.push(t);
    candidates.forEach((c, k) => {
      const i = Math.round((loc.primary.sourceTime + c.delta) * LEVEL_RATE);
      rows[k].push(i >= 0 && i < c.levels.length ? c.levels[i] : NaN);
    });
  }
  if (times.length === 0 || candidates.length < 2) return { cuts: [], shared: false, covered: 0 };

  // How far each camera is above its own background (its quiet 20%).
  const floors = rows.map((r) => percentile(r.filter(Number.isFinite), 0.2));
  const act = rows.map((r, k) => r.map((v) => (Number.isFinite(v) ? v - floors[k] : -100)));

  // One shared microphone: the cameras rise and fall together.
  let corr = 0;
  let pairs = 0;
  for (let a = 0; a < act.length; a++)
    for (let b = a + 1; b < act.length; b++) {
      corr += correlation(act[a], act[b]);
      pairs++;
    }
  const shared = pairs > 0 && corr / pairs > 0.92;

  // Who leads at each moment (-2: nobody).
  const leader: number[] = times.map((_, i) => {
    let best = -1;
    let second = -Infinity;
    let top = -Infinity;
    act.forEach((r, k) => {
      if (r[i] > top) {
        second = top;
        top = r[i];
        best = k;
      } else if (r[i] > second) second = r[i];
    });
    return top >= 6 && top - second >= opts.margin ? candidates[best].angle : -2;
  });
  // Smoothed over a quarter second, so a syllable doesn't flip it.
  const win = Math.max(1, Math.round(0.25 * LEVEL_RATE));
  const smooth = leader.map((_, i) => {
    const counts = new Map<number, number>();
    for (let j = Math.max(0, i - win); j <= Math.min(leader.length - 1, i + win); j++) counts.set(leader[j], (counts.get(leader[j]) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1])[0][0];
  });
  const covered = smooth.filter((v) => v !== -2).length / smooth.length;
  if (shared) return { cuts: [], shared, covered };

  const holdN = Math.round(opts.hold * LEVEL_RATE);
  const wideN = Math.round(opts.wideAfter * LEVEL_RATE);
  const cuts: { t: number; angle: number }[] = [];
  let current = smooth.find((v) => v !== -2) ?? -1;
  if (opts.wide && cams.some((c) => c.angle === -1) && smooth[0] === -2) current = -1;
  cuts.push({ t: 0, angle: current });
  let lastCut = 0;
  let runAngle = smooth[0];
  let runStart = 0;
  for (let i = 1; i <= smooth.length; i++) {
    if (i < smooth.length && smooth[i] === runAngle) continue;
    // A run of `runAngle` from runStart to i.
    const len = i - runStart;
    const t0 = times[runStart];
    const target = runAngle === -2 ? (opts.wide && len >= wideN ? -1 : null) : len >= holdN ? runAngle : null;
    if (target !== null && target !== current && times[i - 1] >= lastCut + opts.minShot) {
      const at = Math.max(lastCut + opts.minShot, t0 - (runAngle === -2 ? 0 : opts.lead));
      cuts.push({ t: Math.round(at * 1000) / 1000, angle: target });
      current = target;
      lastCut = at;
    }
    if (i < smooth.length) {
      runAngle = smooth[i];
      runStart = i;
    }
  }
  return { cuts: cuts.filter((c, i) => i === 0 || c.angle !== cuts[i - 1].angle), shared, covered };
}
