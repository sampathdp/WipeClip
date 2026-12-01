/** Visual search: finding the moments of the edit that show what the user
 * describes ("a dog on the beach", "someone laughing", "a red car").
 *
 * Frames are sampled on each source's own time grid (so a trim or a move
 * keeps every embedding the engine already made and cached), embedded by
 * the engine's image encoder, and compared with the description's
 * embedding from its text encoder (backend/app/pipeline/recognize.py,
 * SigLIP, on this machine). SigLIP's raw scores mean little on their own,
 * so moments are ranked by how far they stand out from the rest of this
 * edit, and neighbouring samples that stand out join into one range.
 * Pure - see tests/desktop/visualSearch.test.ts. */
import { decode } from "./recognition.ts";
import { sourceTimeAt, type Layout } from "./timeline.ts";
import type { MediaSource, Project } from "./types.ts";

/** SigLIP's zero-shot wording. */
export const QUERY_PREFIX = "a photo of ";
/** Most frames sampled for one search. */
export const MAX_SAMPLES = 900;
/** How far above the edit's average a moment must score (standard deviations). */
export const MIN_STANDOUT = 1.2;
export const MAX_RESULTS = 8;

/** One sampled frame: its source and source time, and where it plays. */
export interface SearchSample {
  sourceId: string;
  s: number;
  t: number;
}

export interface SearchResult {
  /** Timeline range of the moment. */
  start: number;
  end: number;
  /** Its best frame. */
  peak: number;
  sourceId: string;
  peakSource: number;
  /** Standard deviations above the edit's average (higher = clearer). */
  standout: number;
  /** "strong" from 2.5, "good" from MIN_STANDOUT, else "weak" (best guesses). */
  strength: "strong" | "good" | "weak";
}

/** Seconds between samples: one a second, fewer for long edits. */
export function sampleStep(total: number): number {
  return Math.max(1, Math.ceil((total / MAX_SAMPLES) * 2) / 2);
}

const grid = (v: number, step: number) => Math.round(v / step) * step;
const r2 = (v: number) => Math.round(v * 100) / 100;

/** The timeline's frames to look at: the main track's clips (freeze frames
 * once) and video layers, each on its source's time grid. */
export function searchSamples(lay: Layout, project: Project, sources: Record<string, MediaSource>, step = sampleStep(lay.total)): SearchSample[] {
  const out: SearchSample[] = [];
  const seen = new Set<string>();
  const push = (sourceId: string, s: number, t: number) => {
    const key = `${sourceId}|${r2(s)}|${Math.round(t * 10)}`;
    if (seen.has(key) || t < 0 || t > lay.total + 1e-6) return;
    seen.add(key);
    out.push({ sourceId, s: r2(s), t });
  };
  for (const c of lay.clips) {
    const src = sources[c.clip.sourceId];
    if (!src || !src.duration || src.kind === "image" || src.kind === "audio") continue;
    if (c.clip.freeze !== null) {
      push(c.clip.sourceId, c.clip.freeze, c.start + c.duration / 2);
      continue;
    }
    // Timeline steps, each snapped to the source's grid.
    for (let t = c.start + step / 2; t < c.start + c.duration; t += step) {
      push(c.clip.sourceId, Math.min(src.duration - 0.05, grid(sourceTimeAt(c, t), step)), t);
    }
  }
  for (const o of project.overlays) {
    if (o.kind !== "video" || o.hidden) continue;
    const src = sources[o.sourceId];
    if (!src || !src.duration) continue;
    for (let t = o.start + step / 2; t < Math.min(o.end, lay.total); t += step) {
      push(o.sourceId, Math.min(src.duration - 0.05, grid(o.offset + (t - o.start), step)), t);
    }
  }
  return out.sort((a, b) => a.t - b.t);
}

/** Source times to embed, per source (unique, sorted). */
export function timesBySource(samples: SearchSample[]): Map<string, number[]> {
  const m = new Map<string, Set<number>>();
  for (const x of samples) {
    if (!m.has(x.sourceId)) m.set(x.sourceId, new Set());
    m.get(x.sourceId)!.add(x.s);
  }
  return new Map([...m].map(([k, v]) => [k, [...v].sort((a, b) => a - b)]));
}

/** Embeddings the engine already made, by source and time (this session). */
const cache = new Map<string, Float32Array | null>();
export const cacheKey = (sourceId: string, s: number) => `${sourceId}|${r2(s).toFixed(2)}`;
export function cachedEmbedding(sourceId: string, s: number): Float32Array | null | undefined {
  return cache.get(cacheKey(sourceId, s));
}
export function storeEmbedding(sourceId: string, s: number, packed: string | null) {
  cache.set(cacheKey(sourceId, s), packed ? decode(packed) : null);
}

/** The moments that match `query` (a normalized text embedding) best. */
export function rankMoments(samples: SearchSample[], embeddingOf: (x: SearchSample) => Float32Array | null | undefined, query: Float32Array, step: number, total: number): SearchResult[] {
  const scored: { x: SearchSample; score: number }[] = [];
  for (const x of samples) {
    const e = embeddingOf(x);
    if (!e) continue;
    let d = 0;
    for (let i = 0; i < e.length && i < query.length; i++) d += e[i] * query[i];
    scored.push({ x, score: d });
  }
  if (scored.length === 0) return [];
  const mean = scored.reduce((a, b) => a + b.score, 0) / scored.length;
  const sd = Math.sqrt(scored.reduce((a, b) => a + (b.score - mean) ** 2, 0) / scored.length) || 1e-6;
  const z = scored.map((v) => ({ ...v, z: (v.score - mean) / sd }));

  // Runs of neighbouring samples that stand out.
  const runs: (typeof z)[] = [];
  for (const v of z) {
    if (v.z < MIN_STANDOUT) continue;
    const last = runs[runs.length - 1];
    const prev = last?.[last.length - 1];
    if (prev && v.x.t - prev.x.t <= step * 1.6) last.push(v);
    else runs.push([v]);
  }
  const toResult = (run: typeof z): SearchResult => {
    const best = run.reduce((a, b) => (b.z > a.z ? b : a));
    return {
      start: Math.max(0, run[0].x.t - step / 2),
      end: Math.min(total, run[run.length - 1].x.t + step / 2),
      peak: best.x.t,
      sourceId: best.x.sourceId,
      peakSource: best.x.s,
      standout: Math.round(best.z * 100) / 100,
      strength: best.z >= 2.5 ? "strong" : best.z >= MIN_STANDOUT ? "good" : "weak",
    };
  };
  let results = runs.map(toResult).sort((a, b) => b.standout - a.standout);
  if (results.length === 0) {
    // Nothing stands out: the three closest frames, as best guesses.
    results = [...z].sort((a, b) => b.z - a.z).slice(0, 3).map((v) => toResult([v]));
  }
  return results.slice(0, MAX_RESULTS);
}
