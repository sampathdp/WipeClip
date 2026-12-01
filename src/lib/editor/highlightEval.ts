/** Measuring the Gaming Highlights Studio against moments a person marked
 * by hand in a recording they may use (scripts/highlights-eval.ts). Pure -
 * see tests/desktop/gameplay.test.ts.
 *
 * A suggestion matches a marked moment when its peak falls inside it or
 * they overlap by at least 30% of the shorter one; each marked moment is
 * matched at most once, best suggestions first. From that:
 * - recall: share of marked moments that were suggested;
 * - precision: share of suggestions that match a marked moment;
 * - false suggestions per hour of footage;
 * - kind: share of matches with the marked kind (when one was marked);
 * - boundaries: how far each matched clip starts and ends from the marked
 *   moment (median, seconds), and how much of the marked moment it covers.
 */
import type { MomentCategory } from "./gameProfiles.ts";
import type { GameMoment } from "./gameplay.ts";

export interface MarkedMoment {
  start: number;
  end: number;
  category?: MomentCategory;
}

export interface EvalResult {
  marked: number;
  suggested: number;
  matched: number;
  recall: number;
  precision: number;
  f1: number;
  falsePerHour: number;
  /** Of matches whose marked moment has a kind. */
  kindRight: number | null;
  startError: number | null;
  endError: number | null;
  coverage: number | null;
  byCategory: Record<string, { marked: number; found: number }>;
  misses: MarkedMoment[];
  falses: GameMoment[];
}

const overlap = (a: { start: number; end: number }, b: { start: number; end: number }) => Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start));

function median(v: number[]): number | null {
  if (!v.length) return null;
  const s = [...v].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function matches(m: GameMoment, l: MarkedMoment): boolean {
  if (m.peak >= l.start && m.peak <= l.end) return true;
  return overlap(m, l) >= 0.3 * Math.min(m.end - m.start, l.end - l.start);
}

export function evaluate(moments: GameMoment[], marked: MarkedMoment[], duration: number): EvalResult {
  const free = new Set(marked.map((_, i) => i));
  const pairs: { m: GameMoment; l: MarkedMoment }[] = [];
  const falses: GameMoment[] = [];
  for (const m of [...moments].sort((a, b) => b.score - a.score)) {
    let best = -1;
    let bestOverlap = -1;
    for (const i of free) {
      if (!matches(m, marked[i])) continue;
      const o = overlap(m, marked[i]);
      if (o > bestOverlap) {
        best = i;
        bestOverlap = o;
      }
    }
    if (best < 0) falses.push(m);
    else {
      free.delete(best);
      pairs.push({ m, l: marked[best] });
    }
  }
  const recall = marked.length ? pairs.length / marked.length : 0;
  const precision = moments.length ? pairs.length / moments.length : 0;
  const kinded = pairs.filter((p) => p.l.category);
  const byCategory: EvalResult["byCategory"] = {};
  for (const l of marked) {
    const k = l.category ?? "any";
    byCategory[k] ??= { marked: 0, found: 0 };
    byCategory[k].marked++;
    if (pairs.some((p) => p.l === l)) byCategory[k].found++;
  }
  const r3 = (v: number | null) => (v === null ? null : Math.round(v * 1000) / 1000);
  return {
    marked: marked.length,
    suggested: moments.length,
    matched: pairs.length,
    recall: r3(recall)!,
    precision: r3(precision)!,
    f1: r3(recall + precision ? (2 * recall * precision) / (recall + precision) : 0)!,
    falsePerHour: r3(duration > 0 ? (falses.length * 3600) / duration : 0)!,
    kindRight: r3(kinded.length ? kinded.filter((p) => p.m.category === p.l.category).length / kinded.length : null),
    startError: r3(median(pairs.map((p) => Math.abs(p.m.start - p.l.start)))),
    endError: r3(median(pairs.map((p) => Math.abs(p.m.end - p.l.end)))),
    coverage: r3(pairs.length ? pairs.reduce((s, p) => s + overlap(p.m, p.l) / Math.max(1e-6, p.l.end - p.l.start), 0) / pairs.length : null),
    byCategory,
    misses: marked.filter((_, i) => free.has(i)),
    falses,
  };
}
