/** Cloud AI review for the Gaming Highlights Studio (opt-in): a large vision
 * model looks at still frames of the best candidates - a wider set than the
 * fast analysis would show, so fewer good moments are missed - says what
 * actually happens, which kind of moment it is, whether it's worth a clip
 * (rejecting the dull ones), and where it starts and ends. Pure, shared by
 * the Studio and the website route (src/app/api/highlights/review). See
 * tests/desktop/gameplay.test.ts.
 *
 * Only small JPEG frames and the measured signals are sent, never the video
 * or its sound, and only after the user agreed (the Studio asks once).
 */
import type { GameMoment } from "./gameplay.ts";
import type { MomentCategory } from "./gameProfiles.ts";

/** Candidates reviewed per video at most, and per request. */
export const MAX_REVIEW = 40;
export const REVIEW_BATCH = 5;
/** Frames per candidate, and seconds shown around it (lead-up, outcome). */
export const REVIEW_FRAMES = 10;
export const REVIEW_MARGIN = 4;
/** Frame width sent (px): enough to read the action, small to send. */
export const REVIEW_WIDTH = 512;

export const REVIEW_KINDS = ["driving", "combat", "explosion", "chase", "npc", "funny", "cinematic", "unexpected", "uncertain"] as const satisfies readonly MomentCategory[];

/** What the Studio sends for one candidate. */
export interface ReviewCandidate {
  id: string;
  /** Source seconds of the frames, in order (the window around the moment). */
  times: number[];
  /** What the fast analysis measured: its kind, description and reasons. */
  measured: { kind: string; description: string; reasons: string[]; start: number; end: number };
}

/** What the model says about one candidate. */
export interface ReviewResult {
  id: string;
  /** Worth a clip at all. */
  keep: boolean;
  /** 1 (dull) .. 10 (must-see). */
  interest: number;
  kind: (typeof REVIEW_KINDS)[number];
  /** A short title (a few words) and what happens, from the frames. */
  title: string;
  description: string;
  /** Where the clip should start and end (source seconds, within the frames shown). */
  start: number;
  end: number;
  confidence: "low" | "medium" | "high";
  /** Why it's worth (or not worth) a clip, in one sentence. */
  why: string;
}

/** The window shown for a moment and its frame times (evenly spaced). */
export function reviewTimes(m: { start: number; end: number }, duration: number): number[] {
  const a = Math.max(0, m.start - REVIEW_MARGIN);
  const b = Math.min(duration, m.end + REVIEW_MARGIN);
  const step = (b - a) / (REVIEW_FRAMES - 1);
  return Array.from({ length: REVIEW_FRAMES }, (_, i) => Math.round((a + i * step) * 100) / 100);
}

/** The candidates to review: the best of a wider search, at most MAX_REVIEW. */
export function pickCandidates<T extends GameMoment>(moments: T[]): T[] {
  return [...moments].sort((x, y) => y.score - x.score).slice(0, MAX_REVIEW);
}

/** A moment with the review applied: the model's kind, words and range; a
 * score mostly from its interest rating (the measurements still count for a
 * third); a dull moment flagged rather than dropped - the user decides. */
export function applyReview<T extends GameMoment & { dull?: boolean }>(m: T, r: ReviewResult, duration: number): T {
  const lo = Math.max(0, m.start - REVIEW_MARGIN - 1);
  const hi = Math.min(duration, m.end + REVIEW_MARGIN + 1);
  let start = Math.min(Math.max(r.start, lo), hi);
  let end = Math.min(Math.max(r.end, lo), hi);
  if (!(end - start >= 2)) {
    start = m.start;
    end = m.end;
  }
  const interest = Math.min(10, Math.max(1, r.interest)) / 10;
  const round = (v: number) => Math.round(v * 1000) / 1000;
  return {
    ...m,
    start: Math.round(start * 100) / 100,
    end: Math.round(end * 100) / 100,
    peak: Math.round(Math.min(end, Math.max(start, m.peak)) * 100) / 100,
    category: r.kind,
    description: r.title ? `${r.title}: ${r.description}` : r.description,
    confidence: r.keep ? r.confidence : "low",
    score: round(r.keep ? 0.7 * interest + 0.3 * m.score : 0.15 * m.score),
    scores: { ...m.scores, entertainment: round(interest) },
    reasons: [{ signal: "picture" as const, text: `Cloud AI: ${r.why}` }, ...m.reasons],
    dull: !r.keep,
  };
}
