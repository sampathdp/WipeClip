/** Multicam: several cameras of the same moment, cut between like a live
 * switcher. The main track is the main camera; each other camera (angle)
 * is synced to it by its sound (audioOffset), and the cuts - "from this
 * time, show angle k" - become full-frame video layers over the main track
 * (multicamLayers), rebuilt whenever the cuts change. The sound stays the
 * main camera's. Pure - see tests/desktop/multicam.test.ts. */
import type { Layout } from "./timeline.ts";
import type { Multicam, Overlay, Project } from "./types.ts";

/** Ids of the layers made from the cuts (replaced on every rebuild). */
export const MULTICAM_PREFIX = "mc";

/** Envelope rate for syncing: 100 values a second. */
export const SYNC_RATE = 100;

/** The sound's loudness changes, SYNC_RATE a second: frame energy, its
 * rises only (onsets line up across microphones better than levels). */
export function syncEnvelope(samples: Float32Array, rate: number): Float32Array {
  const hop = Math.max(1, Math.round(rate / SYNC_RATE));
  const n = Math.floor(samples.length / hop);
  const env = new Float32Array(n);
  let prev = 0;
  for (let i = 0; i < n; i++) {
    let e = 0;
    for (let j = i * hop; j < (i + 1) * hop; j++) e += samples[j] * samples[j];
    const level = Math.log10(1e-8 + e / hop);
    env[i] = Math.max(0, level - prev);
    prev = level;
  }
  // Zero mean, unit variance, so loud and quiet recordings compare.
  let mean = 0;
  for (const v of env) mean += v;
  mean /= Math.max(1, n);
  let sd = 0;
  for (const v of env) sd += (v - mean) ** 2;
  sd = Math.sqrt(sd / Math.max(1, n)) || 1;
  for (let i = 0; i < n; i++) env[i] = (env[i] - mean) / sd;
  return env;
}

function fft(re: Float64Array, im: Float64Array, invert: boolean): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((invert ? 2 : -2) * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let j = 0; j < len / 2; j++) {
        const ar = re[i + j];
        const ai = im[i + j];
        const br = re[i + j + len / 2] * cr - im[i + j + len / 2] * ci;
        const bi = re[i + j + len / 2] * ci + im[i + j + len / 2] * cr;
        re[i + j] = ar + br;
        im[i + j] = ai + bi;
        re[i + j + len / 2] = ar - br;
        im[i + j + len / 2] = ai - bi;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
  if (invert)
    for (let i = 0; i < n; i++) {
      re[i] /= n;
      im[i] /= n;
    }
}

/** How many seconds later the same sound happens in `b` than in `a`
 * (envelopes from syncEnvelope), within ±maxLag seconds, and how sure
 * (the peak's height over the next best, 1 = no better than chance). */
export function audioOffset(a: Float32Array, b: Float32Array, maxLag: number): { seconds: number; confidence: number } {
  let n = 1;
  while (n < a.length + b.length) n <<= 1;
  const ar = new Float64Array(n);
  const ai = new Float64Array(n);
  const br = new Float64Array(n);
  const bi = new Float64Array(n);
  ar.set(a);
  br.set(b);
  fft(ar, ai, false);
  fft(br, bi, false);
  // Cross-correlation: B times the conjugate of A; peak at lag = b - a.
  for (let i = 0; i < n; i++) {
    const r = br[i] * ar[i] + bi[i] * ai[i];
    const im = bi[i] * ar[i] - br[i] * ai[i];
    br[i] = r;
    bi[i] = im;
  }
  fft(br, bi, true);
  const lags = Math.min(Math.round(maxLag * SYNC_RATE), n / 2 - 1);
  let best = -Infinity;
  let bestLag = 0;
  const at = (lag: number) => br[(lag + n) % n];
  for (let lag = -lags; lag <= lags; lag++) {
    if (at(lag) > best) {
      best = at(lag);
      bestLag = lag;
    }
  }
  // The best value away from the peak (at least 0.3 s from it).
  let second = -Infinity;
  for (let lag = -lags; lag <= lags; lag++) if (Math.abs(lag - bestLag) > 0.3 * SYNC_RATE) second = Math.max(second, at(lag));
  const confidence = second > 0 ? best / second : best > 0 ? 10 : 0;
  return { seconds: bestLag / SYNC_RATE, confidence };
}

/** The angle shown from `t`: -1 the main camera, else an angle index. */
export function angleAt(mc: Multicam, t: number): number {
  let angle = -1;
  for (const c of mc.cuts) if (c.t <= t + 1e-6) angle = c.angle;
  return angle;
}

/** Cuts with one switching to `angle` at `t` (one at the same moment is
 * replaced; neighbours showing the same angle are merged). */
export function setCut(mc: Multicam, t: number, angle: number): Multicam {
  const cuts = [...mc.cuts.filter((c) => Math.abs(c.t - t) > 0.04), { t: Math.max(0, Math.round(t * 1000) / 1000), angle }].sort((a, b) => a.t - b.t);
  const merged = cuts.filter((c, i) => (i === 0 ? c.angle !== -1 : c.angle !== cuts[i - 1].angle));
  return { ...mc, cuts: merged };
}

/** The angle layers for the cuts: one full-frame, muted video layer per
 * stretch showing an angle, over the main-track clips of the synced
 * source, with the angle's own time (`delta` from the main source). */
export function multicamLayers(project: Project, lay: Layout, canvasAspect: number, aspectOf: (sourceId: string) => number, ids: (p: string) => string): Overlay[] {
  const mc = project.multicam;
  if (!mc || mc.angles.length === 0) return [];
  const out: Overlay[] = [];
  const bounds = [...mc.cuts.map((c) => c.t), lay.total].sort((a, b) => a - b);
  mc.cuts.forEach((cut) => {
    const angle = mc.angles[cut.angle];
    if (!angle) return;
    const from = cut.t;
    const to = Math.min(lay.total, bounds.find((b) => b > from + 1e-6) ?? lay.total);
    // Each main clip of the synced source under this stretch.
    for (const laid of lay.clips) {
      const c = laid.clip;
      if (c.sourceId !== mc.mainSourceId || c.freeze !== null || c.reverse || c.speed !== 1 || c.ramp) continue;
      const a = Math.max(from, laid.start);
      const b = Math.min(to, laid.start + laid.duration);
      if (b - a < 0.05) continue;
      const offset = c.start + (a - laid.start) + angle.delta;
      if (offset < 0) continue;
      out.push({
        id: ids(MULTICAM_PREFIX),
        kind: "video",
        name: angle.label,
        sourceId: angle.sourceId,
        offset,
        volume: 0,
        start: a,
        end: b,
        x: 0.5,
        y: 0.5,
        width: Math.max(1, aspectOf(angle.sourceId) / canvasAspect),
        rotation: 0,
        opacity: 1,
        animIn: "none",
        animOut: "none",
        hidden: false,
        locked: true,
      });
    }
  });
  return out;
}

/** The project with its angle layers rebuilt from the cuts. */
export function withMulticamLayers(project: Project, lay: Layout, canvasAspect: number, aspectOf: (sourceId: string) => number, ids: (p: string) => string): Project {
  const own = (id: string) => id.startsWith(`${MULTICAM_PREFIX}_`);
  return { ...project, overlays: [...project.overlays.filter((o) => !own(o.id)), ...multicamLayers(project, lay, canvasAspect, aspectOf, ids)] };
}
