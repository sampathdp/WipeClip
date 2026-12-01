/** Gaming Highlights Studio scoring: the engine's gameplay evidence
 * (backend/app/pipeline/gameplay.py) turned into ranked, explained moments
 * with clip boundaries. Pure - see tests/desktop/gameplay.test.ts.
 *
 * Signals, each judged against the video's own typical level (a game that
 * is loud or fast all the way through isn't exciting all the way through)
 * and gated by an absolute minimum (a still menu's noise isn't action):
 * - action: on-screen change left once the camera's own movement and the
 *   HUD are taken out;
 * - camera: how fast the whole picture moves;
 * - flash / fire: the picture suddenly brighter; more bright warm light;
 * - color: a colorful picture; cut: the picture changes to another;
 * - sound: the level jumps above the seconds before;
 * - boom: a loud sound mostly in the low band;
 * - bangs: several sharp attacks close together;
 * - siren: a clear tone gliding up and down (gameplay.py siren_score);
 * - lights: bright red and bright blue both flashing within a couple of
 *   seconds (emergency lights; neon stays lit, so it doesn't count);
 * - stop: fast movement that stops suddenly.
 *
 * Kinds of moment come from combinations of those (fast camera for a while
 * = driving; several bangs = combat; a siren-like sound, stronger while
 * moving fast = chase; boom with a flash = explosion; a
 * colorful steady shot = cinematic; a sudden burst after calm, or a sudden
 * stop = unexpected). Where no combination is clear the moment is "Other",
 * described only by what was measured. Nothing here knows what is on
 * screen: descriptions say what the signals showed, never what happened.
 *
 * Ranking: each kind's evidence x the profile's weight x the user's
 * priority for it, times how many independent signals agree.
 */
import { CATEGORY_LABELS, DURATION_PRESETS, MEASURED_CATEGORIES, gameProfile, ruleFor, type DurationPreset, type GameProfile, type MomentCategory } from "./gameProfiles.ts";
import type { HighlightSignal } from "./types.ts";

// --- the engine's result (gameplay.py analyze) -------------------------------

export interface GameplayAnalysis {
  version: number;
  duration: number;
  width: number;
  height: number;
  fps: number;
  picture: {
    times: number[];
    motion: number[];
    action: number[];
    camera: number[];
    flash: number[];
    fire: number[];
    /** Color change against about a second before (version 7 on). */
    cutSlow?: number[];
    /** Shares of bright red and blue pixels (version 4 on). */
    red?: number[];
    blue?: number[];
    color: number[];
    luma: number[];
    cut: number[];
    cx: number[];
    cy: number[];
    spread: number[];
  };
  hud: [number, number, number, number][];
  /** The picture inside black bars [x, y, w, h] (fractions); absent before version 3. */
  content?: [number, number, number, number];
  sound: { hop: number; db: number[]; low: number[]; flux: number[]; siren?: number[]; impulses: number[] } | null;
  stats: { scanSeconds: number; listenSeconds: number; samples: number };
}

// --- the result ---------------------------------------------------------------

export type ScoreKey = "action" | "visual" | "unusual" | "audio" | "significance" | "cinematic" | "entertainment";

export const SCORE_LABELS: Record<ScoreKey, string> = {
  action: "Action",
  visual: "Visual interest",
  unusual: "Unusual",
  audio: "Sound",
  significance: "Signals agreeing",
  cinematic: "Cinematic",
  entertainment: "Entertainment",
};

export interface GameMoment {
  /** Index of the video in the analyzed list. */
  video: number;
  /** Source seconds. */
  start: number;
  end: number;
  peak: number;
  category: MomentCategory;
  description: string;
  /** 0..1, for ranking. */
  score: number;
  confidence: "high" | "medium" | "low";
  scores: Record<ScoreKey, number>;
  /** Why it was picked, in plain words. */
  reasons: { signal: HighlightSignal; text: string }[];
}

export interface StudioSettings {
  profile: string;
  /** 0 (off) .. 2 per kind; missing = the profile's default. */
  priorities: Partial<Record<MomentCategory, number>>;
  duration: DurationPreset;
  /** 0..1: higher suggests more (weaker) moments. */
  sensitivity: number;
  /** Most moments per hour of footage (at least 5 per video). */
  perHour: number;
}

export const DEFAULT_STUDIO: StudioSettings = { profile: "open-world", priorities: {}, duration: "short", sensitivity: 0.5, perHour: 40 };

/** A hard cut: the picture's histogram changes this much (gameplay.py cut)
 * without getting brighter (a flash or an explosion also changes it). */
export const WALL_CUT = 0.6;
/** A gradual transition: the colors a second apart change this much (a
 * moving camera in one place stays well under 0.25). */
export const WALL_FADE = 0.5;

// --- helpers -------------------------------------------------------------------

export const BIN = 0.5;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const gate = (v: number, lo: number, hi: number) => clamp01((v - lo) / Math.max(1e-9, hi - lo));
const r2 = (v: number) => Math.round(v * 100) / 100;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

function quantile(values: ArrayLike<number>, q: number): number {
  const s = Array.from(values).filter(Number.isFinite).sort((a, b) => a - b);
  if (!s.length) return 0;
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * (s.length - 1))))];
}

/** Samples at `times` into BIN-second bins (max per bin); bins without a
 * sample take the last value before them. */
export function binned(times: number[], values: number[], bins: number): Float32Array {
  const out = new Float32Array(bins).fill(Number.NaN);
  for (let i = 0; i < times.length; i++) {
    const b = Math.floor(times[i] / BIN);
    if (b < 0 || b >= bins || !Number.isFinite(values[i])) continue;
    out[b] = Number.isNaN(out[b]) ? values[i] : Math.max(out[b], values[i]);
  }
  let last = 0;
  for (let b = 0; b < bins; b++) {
    if (Number.isNaN(out[b])) out[b] = last;
    else last = out[b];
  }
  return out;
}

/** 0..1 against the video's own levels: its median is 0, its `hiQ`
 * quantile (or `lo + span` when the video hardly varies) is 1. */
function relative(v: Float32Array, span: number, hiQ = 0.97): Float32Array {
  const lo = quantile(v, 0.5);
  const hi = Math.max(quantile(v, hiQ), lo + span);
  return v.map((x) => clamp01((x - lo) / (hi - lo)));
}

function mean(v: Float32Array, a: number, b: number): number {
  const lo = Math.max(0, a);
  const hi = Math.min(v.length, b);
  if (hi <= lo) return 0;
  let s = 0;
  for (let i = lo; i < hi; i++) s += v[i];
  return s / (hi - lo);
}

function maxIn(v: Float32Array, a: number, b: number): number {
  let m = 0;
  for (let i = Math.max(0, a); i < Math.min(v.length, b); i++) m = Math.max(m, v[i]);
  return m;
}

const secs = (s: number) => Math.round(s / BIN);

// --- signals --------------------------------------------------------------------

export interface Curves {
  bins: number;
  action: Float32Array;
  camera: Float32Array;
  /** Raw camera speed (frame widths a second), for descriptions. */
  cameraRaw: Float32Array;
  flash: Float32Array;
  fire: Float32Array;
  color: Float32Array;
  cut: Float32Array;
  sound: Float32Array;
  /** dB the sound rose above the seconds before. */
  jumpDb: Float32Array;
  loud: Float32Array;
  boom: Float32Array;
  bangs: Float32Array;
  /** Sharp attacks within +-1.5 s. */
  bangCount: Float32Array;
  siren: Float32Array;
  lights: Float32Array;
  stop: Float32Array;
  surprise: Float32Array;
  steady: Float32Array;
  /** Hard cuts (seconds): a clip never crosses one (a different shot, a
   * respawn, a cutscene, the next clip of a compilation). */
  walls: number[];
  hasSound: boolean;
}

export function signalCurves(a: GameplayAnalysis): Curves {
  const bins = Math.max(1, Math.ceil(a.duration / BIN));
  const p = a.picture;
  const raw = (k: Exclude<keyof GameplayAnalysis["picture"], "red" | "blue" | "cutSlow">) => binned(p.times, p[k], bins);
  const actionRaw = raw("action");
  const cameraRaw = raw("camera");
  const flashRaw = raw("flash");
  const fireRaw = raw("fire");
  const cutRaw = raw("cut");
  const colorRaw = raw("color");

  const action = relative(actionRaw, 0.01).map((v, i) => v * gate(actionRaw[i], 0.003, 0.015));
  const camera = relative(cameraRaw, 0.1).map((v, i) => v * gate(cameraRaw[i], 0.08, 0.35));
  const cut = cutRaw.map((v) => gate(v, 0.3, 0.7));
  const walls: number[] = [];
  // A flash or explosion brightens the picture for a moment and fades back;
  // a cut to a brighter shot stays bright. Brightness a second later tells them apart.
  const lumaAt = (t: number) => {
    let k = 0;
    while (k < p.times.length - 1 && p.times[k] < t) k++;
    return p.luma[k];
  };
  // Gradual transitions (fades): the picture a second apart differs as much
  // as across a cut, with the most change in the middle of the fade.
  const slow = p.cutSlow ?? [];
  const fade = (i: number) => {
    const v = slow[i] ?? 0;
    if (v < WALL_FADE) return false;
    for (let k = Math.max(0, i - 3); k <= Math.min(slow.length - 1, i + 3); k++) if ((slow[k] ?? 0) > v) return false;
    return true;
  };
  for (let i = 0; i < p.times.length; i++) {
    // A cut that changes both brightness and color moderately is a cut too.
    const hard = p.cut[i] >= WALL_CUT || (p.cut[i] >= 0.3 && p.cut[i] / WALL_CUT + (slow[i] ?? 0) / WALL_FADE >= 1.4);
    if ((!hard && !fade(i)) || (walls.length && p.times[i] - walls[walls.length - 1] <= 1.5)) continue;
    // A fade's middle is half a second after the second it compares with.
    const t = hard ? p.times[i] : Math.max(0, p.times[i] - 0.5);
    const lasting = p.flash[i] < 0.06 || lumaAt(t + 1) - lumaAt(t - 0.3) >= 0.6 * p.flash[i];
    if (lasting) walls.push(t);
  }
  const nearWall = (t: number, before: number, after: number) => walls.some((w) => w >= t - before && w <= t + after);
  // A cut also changes the brightness; that isn't a flash.
  const flash = flashRaw.map((v, i) => (cutRaw[i] > 0.5 && fireRaw[i] < 0.01 ? 0 : gate(v, 0.04, 0.15)));
  // More warm light than in the few seconds before.
  const fire = fireRaw.map((v, i) => gate(v - mean(fireRaw, i - secs(4), i - 1), 0.008, 0.05));
  const color = colorRaw.map((v) => gate(v, 0.25, 0.55));

  let sound: Float32Array = new Float32Array(bins);
  let jumpDb: Float32Array = new Float32Array(bins);
  let loud: Float32Array = new Float32Array(bins);
  let boom: Float32Array = new Float32Array(bins);
  const bangCount = new Float32Array(bins);
  let siren: Float32Array = new Float32Array(bins);
  const s = a.sound;
  if (s && s.db.length) {
    const st = s.db.map((_, i) => i * s.hop);
    const db = binned(st, s.db, bins);
    const low = binned(st, s.low, bins);
    const median = quantile(db, 0.5);
    jumpDb = db.map((v, i) => Math.max(0, v - Math.max(median, mean(db, i - secs(3), i - 1))));
    sound = jumpDb.map((v) => gate(v, 4, 14));
    loud = relative(db, 6, 0.98);
    boom = low.map((v, i) => gate(v, 0.45, 0.8) * Math.max(gate(jumpDb[i], 3, 10), gate(loud[i], 0.6, 0.95)));
    if (s.siren?.length) siren = binned(st, s.siren, bins).map((v) => gate(v, 0.25, 0.65));
    for (const t of s.impulses) {
      const b = Math.floor(t / BIN);
      for (let k = b - secs(1.5); k <= b + secs(1.5); k++) if (k >= 0 && k < bins) bangCount[k]++;
    }
  }
  const bangs = bangCount.map((n) => gate(n, 1, 4));

  // Fast movement (2 s before) that drops to a fraction of it (1 s after).
  const stop = new Float32Array(bins);
  for (let b = 0; b < bins; b++) {
    const before = mean(cameraRaw, b - secs(2), b);
    const after = mean(cameraRaw, b, b + secs(1));
    stop[b] = gate(before, 0.15, 0.4) * gate(before > 0 ? 1 - after / before : 0, 0.5, 0.85);
  }
  // A burst of on-screen action or sound after a calm stretch. Not the
  // camera: speeding up is the start of a drive, not a surprise.
  const intensity = new Float32Array(bins).map((_, i) => Math.max(action[i], loud[i] * 0.8));
  const surprise = new Float32Array(bins);
  for (let b = 0; b < bins; b++) {
    const calm = mean(intensity, b - secs(5), b - 1);
    // Calm on average and no strong moment in the last 3 s: a burst within a busy stretch is no surprise.
    // Nor is the first busy second after a cut: that's just the next shot.
    const quiet = calm < 0.3 && maxIn(intensity, b - secs(3), b - 1) < 0.5 && !nearWall((b + 0.5) * BIN, 1.5, 0.5);
    surprise[b] = quiet && b >= secs(3) ? gate(intensity[b] - calm, 0.35, 0.75) : 0;
  }
  // A steady shot: the camera still or moving evenly (little change in its speed).
  const steady = new Float32Array(bins);
  for (let b = 0; b < bins; b++) {
    const m = mean(cameraRaw, b - secs(2), b + secs(2));
    let dev = 0;
    let n = 0;
    for (let k = b - secs(2); k < b + secs(2); k++) {
      if (k < 0 || k >= bins) continue;
      dev += Math.abs(cameraRaw[k] - m);
      n++;
    }
    dev = n ? dev / n : 0;
    steady[b] = (1 - gate(dev, 0.02, 0.1)) * (1 - gate(m, 0.3, 0.6)) * (1 - gate(maxIn(cut, b - secs(2), b + secs(2)), 0.3, 0.8));
  }
  const lights = lightsCurve(p.times, p.red, p.blue, bins);
  return { bins, action, camera, cameraRaw, flash, fire, color, cut, sound, jumpDb, loud, boom, bangs, bangCount, siren, lights, stop, surprise, steady, walls, hasSound: !!s?.db.length };
}

/** Flashing emergency lights per bin: within +-1 s, bright red and bright
 * blue both show up (at least LIGHT_ON of the frame at their brightest,
 * a police car in the distance) and take turns - one on while the other is
 * off - judged on the samples themselves (a bin's maximum would hide the
 * flashing). Neon stays lit and tail lights don't alternate with blue, so
 * they don't count. */
const LIGHT_ON = 0.0003;
export function lightsCurve(times: number[], red: number[] | undefined, blue: number[] | undefined, bins: number): Float32Array {
  const out = new Float32Array(bins);
  if (!red?.length || !blue?.length) return out;
  let lo = 0;
  for (let b = 0; b < bins; b++) {
    const a = (b + 0.5) * BIN - 1;
    const z = (b + 0.5) * BIN + 1;
    while (lo < times.length && times[lo] < a) lo++;
    let hi = lo;
    let rMax = 0;
    let bMax = 0;
    for (; hi < times.length && times[hi] <= z; hi++) {
      rMax = Math.max(rMax, red[hi]);
      bMax = Math.max(bMax, blue[hi]);
    }
    if (rMax < LIGHT_ON || bMax < LIGHT_ON) continue;
    let lit = 0;
    let turns = 0;
    for (let i = lo; i < hi; i++) {
      const r = red[i] >= rMax / 2;
      const bl = blue[i] >= bMax / 2;
      if (r || bl) lit++;
      if (r !== bl) turns++;
    }
    out[b] = gate(Math.min(rMax, bMax), LIGHT_ON, LIGHT_ON * 5) * gate(lit ? turns / lit : 0, 0.5, 0.8);
  }
  return out;
}

/** Evidence (0..1) for each measured kind of moment at bin `b`. */
export function evidenceAt(c: Curves, b: number): Record<MomentCategory, number> {
  const drive = mean(c.camera, b - secs(3), b + secs(1)) * (1 - gate(maxIn(c.cut, b - secs(2), b + secs(1)), 0.4, 0.9));
  const crash = c.stop[b] * Math.max(c.sound[b], c.boom[b], 0.3);
  const light = Math.max(c.flash[b], c.fire[b]);
  // Gunfire needs the bangs; flashes alone could be anything.
  const combat = Math.max(c.bangs[b] * (0.7 + 0.3 * Math.max(light, c.action[b])), light * c.action[b] * 0.5);
  const explosion = Math.max(c.boom[b] * (0.5 + 0.5 * light), light * c.fire[b] * 0.8);
  const cinematic = mean(c.color, b - secs(2), b + secs(2)) * mean(c.steady, b - secs(2), b + secs(2)) * (1 - 0.7 * c.action[b]) * (1 - 0.4 * c.loud[b]);
  const unexpected = Math.max(c.surprise[b], crash);
  // A siren for a while; stronger while moving fast (a chase, not a siren in the distance).
  // Siren or flashing lights for a while, stronger while moving fast (a
  // chase, not a police car parked nearby); both together count most.
  const moving = 0.5 + 0.5 * Math.max(drive, c.camera[b]);
  const bySound = mean(c.siren, b - secs(2), b + secs(2)) * moving;
  const byLights = mean(c.lights, b - secs(2), b + secs(2)) * moving;
  const chase = 1 - (1 - bySound) * (1 - byLights);
  return {
    driving: clamp01(Math.max(drive, crash * 0.8)),
    combat: clamp01(combat),
    explosion: clamp01(explosion),
    cinematic: clamp01(cinematic),
    unexpected: clamp01(unexpected),
    chase: clamp01(chase),
    npc: 0,
    funny: 0,
    uncertain: clamp01(0.4 * c.action[b] + 0.3 * Math.max(c.loud[b], c.sound[b]) + 0.3 * c.camera[b]),
  };
}

/** The independent signals clearly present at `b`. */
function agreeing(c: Curves, b: number): HighlightSignal[] {
  const out: HighlightSignal[] = [];
  if (c.action[b] >= 0.4) out.push("action");
  if (c.camera[b] >= 0.4) out.push("camera");
  if (Math.max(c.flash[b], c.fire[b]) >= 0.4) out.push("flash");
  if (Math.max(c.sound[b], c.boom[b], c.bangs[b]) >= 0.4) out.push("sound");
  if (c.siren[b] >= 0.4) out.push("siren");
  if (c.lights[b] >= 0.4) out.push("lights");
  if (Math.max(c.stop[b], c.surprise[b]) >= 0.4) out.push("stop");
  return out;
}

function scoresAt(c: Curves, b: number, ev: Record<MomentCategory, number>, best: number): Record<ScoreKey, number> {
  const agree = agreeing(c, b).length;
  return {
    action: r3(Math.max(c.action[b], c.camera[b] * 0.8, c.flash[b])),
    visual: r3(Math.max(0.5 * c.color[b] + 0.5 * c.action[b], 0.6 * c.cut[b])),
    unusual: r3(Math.max(c.surprise[b], c.stop[b])),
    audio: r3(Math.max(c.sound[b], c.boom[b], c.bangs[b], c.siren[b])),
    significance: r3(Math.min(1, agree / 4)),
    cinematic: r3(ev.cinematic),
    entertainment: r3(clamp01(best * (0.6 + 0.4 * Math.min(1, agree / 3)))),
  };
}

function rankAt(c: Curves, b: number, profile: GameProfile, prio: Partial<Record<MomentCategory, number>>): { rank: number; category: MomentCategory; evidence: Record<MomentCategory, number> } {
  const ev = evidenceAt(c, b);
  let rank = 0;
  let category: MomentCategory = "uncertain";
  for (const k of profile.categories) {
    const p = prio[k] ?? profile.priorities[k] ?? 1;
    const v = ev[k] * (profile.weights[k] ?? 1) * p;
    if (v > rank) {
      rank = v;
      category = k;
    }
  }
  // A moment no kind explains still counts a little, when several signals agree.
  const agree = agreeing(c, b).length;
  const other = agree >= 2 ? ev.uncertain * 0.6 : 0;
  if (ev[category] < 0.35 && other > rank * 0.8) category = "uncertain";
  rank = Math.max(rank, other);
  return { rank: rank * (0.7 + 0.3 * Math.min(1, agree / 3)), category, evidence: ev };
}

// --- descriptions and reasons -------------------------------------------------------

function describe(category: MomentCategory, c: Curves, b: number, length: number): string {
  const bangs = Math.round(c.bangCount[b]);
  switch (category) {
    case "driving": {
      const crash = c.stop[b] >= 0.4;
      const loud = Math.max(c.boom[b], c.sound[b]) >= 0.5;
      return `Fast movement for about ${Math.max(1, Math.round(length))} s${crash ? ", then a sudden stop" : ""}${crash && loud ? " with a loud bang" : ""}`;
    }
    case "combat":
      return bangs >= 2 ? `${bangs} sharp bangs within 3 s${Math.max(c.flash[b], c.fire[b]) >= 0.4 ? ", with bright flashes" : ""}` : "Bright flashes while a lot moves on screen";
    case "explosion":
      return `${c.boom[b] >= 0.4 ? "A loud, low boom" : "A sudden bright flash"}${c.boom[b] >= 0.4 && c.flash[b] >= 0.4 ? " with a bright flash" : ""}${c.fire[b] >= 0.4 ? " and fire-colored light" : ""}`;
    case "chase": {
      const fast = c.camera[b] >= 0.4 || mean(c.camera, b - secs(3), b + secs(1)) >= 0.4;
      const sound = maxIn(c.siren, b - secs(2), b + secs(2) + 1) >= 0.4;
      const lit = maxIn(c.lights, b - secs(2), b + secs(2) + 1) >= 0.4;
      const what = sound && lit ? "Red and blue flashing lights and a siren-like sound" : lit ? "Red and blue flashing lights" : "A siren-like rising and falling sound";
      return `${what}${fast ? " while moving fast" : ""}`;
    }
    case "cinematic":
      return `A colorful, steady shot${c.cameraRaw[b] >= 0.03 ? " with a slow camera move" : ""}`;
    case "unexpected":
      if (c.stop[b] >= 0.4) return "Fast movement that stops suddenly";
      // Say which one spiked: the sound (often a shout or a crash) or the picture.
      return c.loud[b] * 0.8 > c.action[b] + 0.1
        ? "A sudden loud moment after a calm stretch"
        : c.action[b] > c.loud[b] * 0.8 + 0.1
          ? "Sudden movement on screen after a calm stretch"
          : "A sudden burst of sound and movement after a calm stretch";
    default: {
      const parts = [c.action[b] >= 0.4 && "movement on screen", Math.max(c.loud[b], c.sound[b]) >= 0.4 && "loud sound", c.camera[b] >= 0.4 && "a fast camera"].filter(Boolean);
      return parts.length ? `A busy moment: ${parts.join(", ")}` : "A visually busy moment";
    }
  }
}

function reasonsAt(c: Curves, b: number): GameMoment["reasons"] {
  const r: GameMoment["reasons"] = [];
  const near = (v: Float32Array) => maxIn(v, b - secs(1), b + secs(1) + 1);
  if (near(c.camera) >= 0.4) r.push({ signal: "camera", text: `The camera moves fast (about ${r2(maxIn(c.cameraRaw, b - 2, b + 3))} frame widths a second)` });
  if (near(c.action) >= 0.4) r.push({ signal: "action", text: "A lot moves on screen, besides the camera's own movement" });
  if (near(c.stop) >= 0.4) r.push({ signal: "stop", text: "Fast movement stops suddenly" });
  if (near(c.surprise) >= 0.4) r.push({ signal: "stop", text: "Much busier than the calm seconds before" });
  if (near(c.bangs) >= 0.4) r.push({ signal: "bangs", text: `${Math.round(near(c.bangCount))} sharp bangs within 3 seconds` });
  if (near(c.siren) >= 0.4) r.push({ signal: "siren", text: "A clear tone that glides up and down, like a siren" });
  if (near(c.lights) >= 0.4) r.push({ signal: "lights", text: "Bright red and blue lights flashing in turn" });
  if (near(c.boom) >= 0.4) r.push({ signal: "boom", text: "A loud sound, mostly low (like a crash or an explosion)" });
  if (near(c.sound) >= 0.4) r.push({ signal: "sound", text: `The sound jumps ${Math.round(near(c.jumpDb))} dB above the seconds before` });
  if (near(c.flash) >= 0.4) r.push({ signal: "flash", text: "The picture suddenly gets brighter" });
  if (near(c.fire) >= 0.4) r.push({ signal: "fire", text: "More bright, warm light than before" });
  if (near(c.color) >= 0.6 && near(c.steady) >= 0.5) r.push({ signal: "color", text: "A colorful picture and a steady camera" });
  if (near(c.cut) >= 0.5) r.push({ signal: "scene", text: "The picture cuts to something else" });
  return r;
}

// --- boundaries -----------------------------------------------------------------

/** Clip range around peak bin `b`: the event (while the rank stays above
 * 40% of the peak), then the kind's lead-up and outcome, longer while the
 * picture or sound is still busy, starting on a cut just before when there
 * is one, fitted to the duration preset. Source seconds. */
export function boundaries(
  c: Curves,
  ranks: Float32Array,
  b: number,
  category: MomentCategory,
  profile: GameProfile,
  preset: { min: number; max: number },
  duration: number
): { start: number; end: number } {
  const rule = ruleFor(profile, category);
  const floor = ranks[b] * 0.4;
  const reach = secs(preset.max);
  let lo = b;
  while (lo > 0 && b - lo < reach && ranks[lo - 1] >= floor) lo--;
  let hi = b;
  while (hi < c.bins - 1 && hi - b < reach && ranks[hi + 1] >= floor) hi++;
  let start = lo * BIN - rule.pre;
  let end = (hi + 1) * BIN + rule.post;
  // Outcome: carry on while the picture or the sound is still busy.
  const busy = (k: number) => Math.max(c.action[k], c.loud[k] * 0.9, c.boom[k], c.bangs[k]) >= 0.45;
  let k = Math.min(c.bins - 1, Math.floor(end / BIN));
  const until = Math.min(c.bins - 1, Math.floor((end + rule.settle) / BIN));
  while (k < until && busy(k)) k++;
  end = Math.max(end, k * BIN);
  // Start on a cut within the lead-up rather than the end of the previous shot.
  for (let j = Math.floor(start / BIN); j < lo; j++) {
    if (j >= 0 && c.cut[j] >= 0.6) {
      start = j * BIN;
      break;
    }
  }
  // Never across a hard cut: the clip stays in the peak's own shot.
  const peak = (b + 0.5) * BIN;
  const wallBefore = Math.max(0, ...c.walls.filter((w) => w <= peak - 0.25));
  const wallAfter = Math.min(duration, ...c.walls.filter((w) => w > peak + 0.25));
  // Fit the preset: too long keeps the part around the peak (more after it
  // than before); too short grows mostly after it.
  if (end - start > preset.max) {
    start = Math.max(start, peak - preset.max * 0.45);
    end = start + preset.max;
  } else if (end - start < preset.min) {
    const more = preset.min - (end - start);
    start -= more * 0.4;
    end += more * 0.6;
  }
  // Inside the video, keeping the length where it can.
  if (start < 0) {
    end = Math.min(duration, end - start);
    start = 0;
  }
  if (end > duration) {
    start = Math.max(0, start - (end - duration));
    end = duration;
  }
  // The shot may be shorter than the preset: then the clip is the shot,
  // kept a little inside it (a cut is measured to within a sample).
  start = Math.max(start, wallBefore > 0 ? wallBefore + 0.3 : 0);
  end = Math.min(end, wallAfter < duration ? wallAfter - 0.4 : duration);
  return { start: r2(start), end: r2(end) };
}

// --- the whole search ---------------------------------------------------------------

export interface StudioResult {
  moments: GameMoment[];
  notes: string[];
}

/** Everything a search of one video needs: its curves, the rank and kind
 * of every bin under the given settings. */
export interface Scored {
  c: Curves;
  ranks: Float32Array;
  cats: MomentCategory[];
  profile: GameProfile;
  preset: { min: number; max: number };
  duration: number;
}

export function scoreVideo(a: GameplayAnalysis, s: StudioSettings = DEFAULT_STUDIO): Scored {
  const profile = gameProfile(s.profile);
  const preset = DURATION_PRESETS[s.duration] ?? DURATION_PRESETS.short;
  const c = signalCurves(a);
  const ranks = new Float32Array(c.bins);
  const cats: MomentCategory[] = new Array(c.bins);
  for (let b = 0; b < c.bins; b++) {
    const r = rankAt(c, b, profile, s.priorities);
    // A cut itself (a transition's flash and whoosh, a respawn) is no highlight.
    const t = (b + 0.5) * BIN;
    ranks[b] = c.walls.some((w) => Math.abs(w - t) <= 0.75) ? 0 : r.rank;
    cats[b] = r.category;
  }
  return { c, ranks, cats, profile, preset, duration: a.duration };
}

/** The moment peaking at bin `b`. */
export function momentAt(x: Scored, b: number, video: number): GameMoment {
  const { c, ranks, cats, profile, preset } = x;
  const category = cats[b];
  const { start, end } = boundaries(c, ranks, b, category, profile, preset, x.duration);
  const ev = evidenceAt(c, b);
  const agree = agreeing(c, b).length;
  const best = ev[category];
  const confidence: GameMoment["confidence"] = category !== "uncertain" && agree >= 3 && best >= 0.6 ? "high" : agree >= 2 && best >= 0.4 ? "medium" : "low";
  let length = 0;
  for (let k = b; k < c.bins && c.camera[k] >= 0.3; k++) length += BIN;
  for (let k = b - 1; k >= 0 && c.camera[k] >= 0.3; k--) length += BIN;
  return {
    video,
    start,
    end,
    peak: r2((b + 0.5) * BIN),
    category,
    description: describe(category, c, b, length),
    // Ranks have no fixed top (priorities multiply them): squashed into 0..1, order kept.
    score: r3(1 - Math.exp(-0.9 * ranks[b])),
    confidence,
    scores: scoresAt(c, b, ev, best),
    reasons: reasonsAt(c, b),
  };
}

/** Ranked moments of one video. */
export function findMoments(a: GameplayAnalysis, video: number, s: StudioSettings = DEFAULT_STUDIO): StudioResult {
  const x = scoreVideo(a, s);
  const { c, ranks, profile, preset } = x;
  const notes: string[] = [];
  if (!c.hasSound) notes.push("This video has no sound, so only the picture was used: bangs, booms and sirens can't be found.");
  if (a.hud.length) notes.push(`${a.hud.length === 1 ? "A fixed on-screen panel was" : `${a.hud.length} fixed on-screen panels were`} left out when measuring movement.`);
  // Peaks: best bins first, at least the preset's shortest clip apart.
  const threshold = 0.42 - 0.3 * clamp01(s.sensitivity);
  const gap = secs(Math.max(4, preset.min * 0.8));
  const order = Array.from(ranks.keys())
    .filter((b) => ranks[b] >= threshold)
    .sort((p, q) => ranks[q] - ranks[p]);
  const peaks: number[] = [];
  const cap = Math.max(5, Math.ceil((s.perHour * a.duration) / 3600));
  for (const b of order) {
    if (peaks.some((p) => Math.abs(p - b) < gap)) continue;
    peaks.push(b);
    if (peaks.length >= cap * 2) break; // merging below removes some
  }
  let moments = mergeMoments(
    peaks.map((b) => momentAt(x, b, video)),
    preset.max,
    c.walls
  ).filter((m) => m.end - m.start >= 3);
  moments.sort((p, q) => q.score - p.score);
  moments = moments.slice(0, cap);
  if (!moments.length) notes.push("Nothing stood out from the rest of this video. Try a higher sensitivity, or a higher priority for the kinds you're after.");
  const unmeasured = profile.categories.filter((k) => !MEASURED_CATEGORIES.includes(k));
  if (unmeasured.length)
    notes.push(`Not searched yet: ${unmeasured.map((k) => CATEGORY_LABELS[k]).join(", ")}. These need image recognition, which isn't in this version yet.`);
  return { moments, notes };
}

/** One moment looked at again: the strongest bin within 3 s of its range,
 * scored with the current settings, whatever the sensitivity. Null when
 * nothing there counts at all. */
export function reanalyzeMoment(a: GameplayAnalysis, m: GameMoment, s: StudioSettings): GameMoment | null {
  const x = scoreVideo(a, s);
  const lo = Math.max(0, Math.floor((m.start - 3) / BIN));
  const hi = Math.min(x.c.bins - 1, Math.ceil((m.end + 3) / BIN));
  let best = -1;
  for (let b = lo; b <= hi; b++) if (best < 0 || x.ranks[b] > x.ranks[best]) best = b;
  if (best < 0 || x.ranks[best] < 0.02) return null;
  return momentAt(x, best, m.video);
}

/** A moment's range fitted to another clip length around its peak (more
 * after it than before), inside the video. */
export function refitMoment<T extends GameMoment>(m: T, preset: DurationPreset, duration: number): T {
  const { min, max } = DURATION_PRESETS[preset];
  let start = m.start;
  let end = m.end;
  if (end - start > max) {
    start = Math.max(start, m.peak - max * 0.45);
    end = start + max;
  } else if (end - start < min) {
    const more = min - (end - start);
    start -= more * 0.4;
    end += more * 0.6;
  }
  if (start < 0) {
    end = Math.min(duration, end - start);
    start = 0;
  }
  if (end > duration) {
    start = Math.max(0, start - (end - duration));
    end = duration;
  }
  return { ...m, start: r2(start), end: r2(end) };
}

/** Moments of the same video that overlap or nearly touch become one when
 * the result isn't longer than 1.25x the preset's longest clip; otherwise
 * the weaker one is trimmed to end where the stronger starts (or the other
 * way round), and dropped when too little is left. */
export function mergeMoments(moments: GameMoment[], maxLen: number, walls: number[] = []): GameMoment[] {
  const out: GameMoment[] = [];
  const byStart = [...moments].sort((x, y) => x.video - y.video || x.start - y.start);
  for (const m of byStart) {
    const prev = out[out.length - 1];
    // Separate shots stay separate, even when their clips touch.
    const cutBetween = !!prev && walls.some((w) => w > Math.min(prev.peak, m.peak) && w < Math.max(prev.peak, m.peak));
    if (!prev || prev.video !== m.video || m.start > prev.end + 1 || (cutBetween && m.start >= prev.end - 0.01)) {
      out.push(m);
      continue;
    }
    const start = Math.min(prev.start, m.start);
    const end = Math.max(prev.end, m.end);
    let strong = prev.score >= m.score ? prev : m;
    let weak = strong === prev ? m : prev;
    // One event: a specific kind (a chase, a firefight) nearly as strong as a
    // generic surprise or "other" names it - the surprise is often its start.
    const generic = (x: GameMoment) => x.category === "unexpected" || x.category === "uncertain";
    if (generic(strong) && !generic(weak) && weak.confidence !== "low" && weak.score >= 0.75 * strong.score) [strong, weak] = [{ ...weak, score: strong.score }, strong];
    if (end - start <= maxLen * 1.25) {
      const seen = new Set(strong.reasons.map((r) => r.text));
      out[out.length - 1] = {
        ...strong,
        start,
        end,
        reasons: [...strong.reasons, ...weak.reasons.filter((r) => !seen.has(r.text))],
        scores: Object.fromEntries(Object.entries(strong.scores).map(([k, v]) => [k, Math.max(v, weak.scores[k as ScoreKey])])) as Record<ScoreKey, number>,
      };
      continue;
    }
    // Too long together: no overlap, the stronger one keeps its range.
    const trimmed = weak === m ? { ...m, start: prev.end } : { ...prev, end: m.start };
    const keepWeak = trimmed.end - trimmed.start >= Math.min(4, (weak.end - weak.start) * 0.6) && trimmed.peak >= trimmed.start && trimmed.peak <= trimmed.end;
    if (weak === m) {
      if (keepWeak) out.push(trimmed);
    } else {
      out[out.length - 1] = m;
      if (keepWeak) out.splice(out.length - 1, 0, trimmed);
    }
  }
  return out;
}
