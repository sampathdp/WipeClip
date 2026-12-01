/** Image recognition for the Gaming Highlights Studio (levels 2 and 3):
 * frames of the promising moments, embedded by the engine's image model
 * (backend/app/pipeline/recognize.py, SigLIP), compared with the game
 * profile's prompts (gameProfiles.ts, embedded once at build time by
 * scripts/build-prompt-embeddings.ts into promptEmbeddings.json). Pure -
 * see tests/desktop/gameplay.test.ts.
 *
 * Per frame and kind of moment, the evidence is how much closer the frame
 * is to the kind's "looks like" prompts than to its "easily confused with"
 * ones and to the frame's typical prompt, gated so a tiny margin counts as
 * nothing. Across a moment's frames (lead-up, peak, outcome) the strongest
 * frame counts. Then:
 * - a kind the measurements already found and the picture agrees with is
 *   raised, and gains a reason ("The picture looks like ...");
 * - characters and funny moments - which nothing else measures - can only
 *   come from the picture, so they stay low confidence;
 * - a moment that looks like a menu, loading or map screen is marked down;
 * - the description gains what the closest prompt says, as "Looks like",
 *   never as a statement of what happened.
 * A zero-shot model wasn't trained on any game, and the thresholds are set
 * conservatively; measure them on labelled footage (highlightEval.ts).
 */
import table from "./promptEmbeddings.json" with { type: "json" };
import { CATEGORY_LABELS, NEUTRAL_PROMPTS, NOT_GAMEPLAY, promptsFor, type GameProfile, type MomentCategory } from "./gameProfiles.ts";
import type { GameMoment } from "./gameplay.ts";

export type Kind = Exclude<MomentCategory, "uncertain">;
const KINDS: Kind[] = ["driving", "combat", "explosion", "chase", "npc", "funny", "cinematic", "unexpected"];
/** Kinds only the picture can find. */
export const PICTURE_ONLY: Kind[] = ["npc", "funny"];

export function decode(b64: string): Float32Array {
  const bin = typeof atob === "function" ? atob(b64) : Buffer.from(b64, "base64").toString("binary");
  const out = new Float32Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    const b = bin.charCodeAt(i);
    out[i] = (b > 127 ? b - 256 : b) / 127;
  }
  return out;
}

let prompts: Map<string, Float32Array> | null = null;
function promptTable(): Map<string, Float32Array> {
  prompts ??= new Map(Object.entries((table as { prompts: Record<string, string> }).prompts).map(([k, v]) => [k, decode(v)]));
  return prompts;
}

/** Whether every prompt the app can use has an embedding. */
export function missingPrompts(all: string[]): string[] {
  const t = promptTable();
  return all.filter((p) => !t.has(p));
}

function dot(a: Float32Array, b: Float32Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

const gate = (v: number, lo: number, hi: number) => Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
/** How much closer than its rivals a frame must be for any evidence, and
 * for full evidence (cosine units). */
export const MARGIN_LO = 0.01;
export const MARGIN_HI = 0.05;

export interface FrameReading {
  /** 0..1 per kind. */
  kinds: Record<Kind, number>;
  /** 0..1: looks like a menu, loading or map screen. */
  notGameplay: number;
  /** The closest "looks like" prompt and its kind. */
  best: { prompt: string; kind: Kind; evidence: number } | null;
}

export function readFrame(frame: Float32Array, profile: GameProfile): FrameReading {
  const t = promptTable();
  const sim = (p: string) => {
    const e = t.get(p);
    return e ? dot(frame, e) : Number.NaN;
  };
  const all = [...t.keys()].map(sim).filter(Number.isFinite).sort((a, b) => a - b);
  const typical = all.length ? all[Math.floor(all.length / 2)] : 0;
  // What an ordinary frame looks like: the bar every kind has to clear.
  const ordinary = Math.max(typical, ...NEUTRAL_PROMPTS.map(sim).filter(Number.isFinite));
  const kinds = {} as Record<Kind, number>;
  let best: FrameReading["best"] = null;
  let bestMargin = -Infinity;
  for (const k of KINDS) {
    const { positive, negative } = promptsFor(profile, k);
    let top = -1;
    let topPrompt = "";
    for (const p of positive) {
      const s = sim(p);
      if (s > top) {
        top = s;
        topPrompt = p;
      }
    }
    const rival = Math.max(ordinary, ...negative.map(sim).filter(Number.isFinite));
    kinds[k] = gate(top - rival, MARGIN_LO, MARGIN_HI);
    // The clearest kind by its margin (the evidence itself tops out at 1).
    if (kinds[k] > 0 && top - rival > bestMargin) {
      bestMargin = top - rival;
      best = { prompt: topPrompt, kind: k, evidence: kinds[k] };
    }
  }
  const menu = Math.max(...NOT_GAMEPLAY.map(sim).filter(Number.isFinite));
  const bestPositive = Math.max(...KINDS.map((k) => Math.max(...promptsFor(profile, k).positive.map(sim).filter(Number.isFinite))));
  return { kinds, notGameplay: gate(menu - Math.max(typical, bestPositive), 0, MARGIN_HI), best };
}

export interface MomentReading {
  kinds: Record<Kind, number>;
  notGameplay: number;
  best: FrameReading["best"];
  /** The closest prompt at the start and end when they differ (a sequence). */
  sequence: string[];
}

/** A moment's frames (in time order) read together: each kind's strongest
 * frame, the menu check from most of them. */
export function readMoment(frames: Float32Array[], profile: GameProfile): MomentReading | null {
  const reads = frames.map((f) => readFrame(f, profile));
  if (!reads.length) return null;
  const kinds = {} as Record<Kind, number>;
  for (const k of KINDS) kinds[k] = Math.max(...reads.map((r) => r.kinds[k]));
  const menus = reads.map((r) => r.notGameplay).sort((a, b) => a - b);
  const best = reads.reduce<FrameReading["best"]>((b, r) => (r.best && (!b || r.best.evidence > b.evidence) ? r.best : b), null);
  const sequence = reads.map((r) => (r.best && r.best.evidence >= 0.7 ? r.best.prompt : null)).filter((p, i, a): p is string => !!p && a.indexOf(p) === i);
  return { kinds, notGameplay: menus[Math.floor(menus.length / 2)], best, sequence };
}

/** Source times read for a moment: its lead-up, peak and outcome. */
export function momentTimes(m: GameMoment): number[] {
  const r = (v: number) => Math.round(v * 100) / 100;
  const len = m.end - m.start;
  return [r(m.start + len * 0.2), r(m.peak), r(m.end - len * 0.2)];
}

const UP: Record<GameMoment["confidence"], GameMoment["confidence"]> = { low: "medium", medium: "high", high: "high" };

/** The moment with what its picture looks like taken into account (see the
 * file comment). `priorities`: the user's, 0 = off. */
export function applyReading<T extends GameMoment>(m: T, r: MomentReading, priorities: Partial<Record<MomentCategory, number>>): T {
  let out: T = { ...m, reasons: [...m.reasons], scores: { ...m.scores } };
  const prio = (k: MomentCategory) => priorities[k] ?? 1;
  // Fast driving that looks like a chase is one, siren or not.
  if (m.category === "driving" && r.kinds.chase >= 0.6 && prio("chase") > 0) {
    out.category = "chase";
    out.description = m.description.replace(/^Fast movement/, "Fast movement in what looks like a chase");
  }
  if (out.category !== "uncertain" && (r.kinds as Record<string, number>)[out.category] >= 0.5) {
    const v = (r.kinds as Record<string, number>)[out.category];
    out.score = Math.round(Math.min(1, m.score * (1 + 0.3 * v)) * 1000) / 1000;
    out.confidence = UP[m.confidence];
    out.scores.visual = Math.max(out.scores.visual, Math.round(v * 1000) / 1000);
  } else {
    // A kind only the picture can show, or a clearer kind for an unexplained moment.
    const candidates = [...PICTURE_ONLY, ...(m.category === "uncertain" ? (["driving", "combat", "explosion", "chase", "cinematic"] as Kind[]) : [])];
    let pick: Kind | null = null;
    const need = (k: Kind) => (PICTURE_ONLY.includes(k) ? 0.7 : 0.6);
    for (const k of candidates) if (prio(k) > 0 && r.kinds[k] >= need(k) && (!pick || r.kinds[k] * prio(k) > r.kinds[pick] * prio(pick))) pick = k;
    if (pick) {
      out.category = pick;
      out.confidence = "low";
      out.score = Math.round(Math.min(1, Math.max(m.score, 0.3 * r.kinds[pick] * prio(pick))) * 1000) / 1000;
      if (pick === "funny" || pick === "npc") out.scores.unusual = Math.max(out.scores.unusual, Math.round(r.kinds[pick] * 1000) / 1000);
      if (pick === "cinematic") out.scores.cinematic = Math.max(out.scores.cinematic, Math.round(r.kinds[pick] * 1000) / 1000);
    }
  }
  if (r.notGameplay >= 0.5) {
    out.score = Math.round(out.score * 0.4 * 1000) / 1000;
    out.confidence = "low";
    out.reasons.push({ signal: "scene", text: "Parts of it look like a menu, map or loading screen" });
  }
  // Only a clear reading describes the picture (a zero-shot model is often
  // close between prompts that don't fit at all).
  if (r.best && r.best.evidence >= 0.7) {
    out.reasons.push({ signal: "picture", text: `The picture looks like ${r.best.prompt} (${CATEGORY_LABELS[r.best.kind].toLowerCase()})` });
    const looks = r.sequence.length > 1 ? r.sequence.slice(0, 2).join(", then ") : r.best.prompt;
    if (!out.description.includes("Looks like")) out = { ...out, description: `${out.description}. Looks like ${looks}` };
  }
  return out;
}

/** Learning from the user's choices (this session): the average look of the
 * moments they kept and of those they rejected. A moment still to review
 * that looks more like the kept ones is raised, more like the rejected ones
 * lowered, by up to PREFERENCE. Needs at least two choices on a side. */
export const PREFERENCE = 0.25;

export function centroid(vecs: Float32Array[]): Float32Array | null {
  if (vecs.length < 2) return null;
  const out = new Float32Array(vecs[0].length);
  for (const v of vecs) for (let i = 0; i < out.length; i++) out[i] += v[i];
  let n = 0;
  for (const x of out) n += x * x;
  n = Math.sqrt(n) || 1;
  return out.map((x) => x / n);
}

/** -1..1: how much more the frames look like what was kept than what was
 * rejected (or than all moments, when nothing was rejected yet). */
export function preference(frames: Float32Array[], kept: Float32Array | null, rejected: Float32Array | null, all: Float32Array | null): number {
  const other = rejected ?? all;
  if (!frames.length || !kept || !other) return 0;
  let d = 0;
  for (const f of frames) d += dot(f, kept) - dot(f, other);
  d /= frames.length;
  return Math.sign(d) * gate(Math.abs(d), 0.01, 0.05);
}

export function applyPreference<T extends GameMoment>(m: T, shift: number): T {
  if (Math.abs(shift) < 0.2) return m;
  const score = Math.round(Math.min(1, Math.max(0, m.score * (1 + PREFERENCE * shift))) * 1000) / 1000;
  const text = shift > 0 ? "Looks like the moments you kept" : "Looks like the moments you rejected";
  return { ...m, score, reasons: [...m.reasons, { signal: "picture", text }] };
}
