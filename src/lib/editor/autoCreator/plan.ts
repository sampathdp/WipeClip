/** Editing decisions: the three styles choose moments from the analysis and
 * turn them into a versioned EditPlan. Nothing is applied here; validate.ts
 * checks the plan and project.ts builds a project from it. Pure. */
import { measureLoudness, normalizationGain } from "../loudness.ts";
import { MAX_MUSIC_SECONDS, type MusicStyle } from "../musicGen.ts";
import { layout, newId } from "../timeline.ts";
import { newClip, type CanvasAspect, type Project, type TranscriptWord } from "../types.ts";
import { RATE } from "./analysis.ts";
import { audible, meaningful, MOVING, motionIn } from "./content.ts";
import {
  PLAN_VERSION,
  type Analysis,
  type Confidence,
  type ContentType,
  type EditPlan,
  type Intensity,
  type Moment,
  type Platform,
  type PlanClip,
  type PlanText,
  type Preferences,
  type Range,
  type Removed,
  type SourceAnalysis,
  type StyleId,
} from "./types.ts";

export const PLATFORMS: Record<Platform, { label: string; aspect: CanvasAspect; shortSeconds: number | null }> = {
  youtube: { label: "YouTube", aspect: "16:9", shortSeconds: null },
  tiktok: { label: "TikTok", aspect: "9:16", shortSeconds: 60 },
  reels: { label: "Reels", aspect: "9:16", shortSeconds: 60 },
  shorts: { label: "Shorts", aspect: "9:16", shortSeconds: 60 },
  square: { label: "Square social", aspect: "1:1", shortSeconds: 90 },
  portrait: { label: "Portrait social", aspect: "4:5", shortSeconds: 90 },
  classic: { label: "Standard 4:3", aspect: "4:3", shortSeconds: null },
};

export const STYLE_LABELS: Record<StyleId, string> = { hook: "Hook-Forward", professional: "Professional", story: "Storytelling" };
export const STYLES: StyleId[] = ["hook", "professional", "story"];

export function defaultPreferences(platform: Platform = "youtube"): Preferences {
  return {
    contentType: "auto",
    platform,
    aspect: PLATFORMS[platform].aspect,
    targetSeconds: null,
    captions: { on: true, style: "clean", y: 0.82 },
    music: { on: false, style: "auto" },
    intensity: "medium",
    fit: "fit",
  };
}

/** Shorter pieces flash by; they're left out. */
const MIN_CLIP = 1;

interface Rules {
  /** Air kept before and after speech, seconds. */
  pad: number;
  /** Kept moments closer than this play as one clip. */
  join: number;
  /** Which filler and restart findings are cut. */
  cut: Confidence[];
  visuals: "moving" | "all";
}

function rulesFor(style: StyleId, intensity: Intensity): Rules {
  const i = intensity === "light" ? 0 : intensity === "medium" ? 1 : 2;
  if (style === "hook") return { pad: [0.2, 0.12, 0.08][i], join: [0.6, 0.35, 0.25][i], cut: i === 0 ? ["high"] : ["high", "medium"], visuals: "moving" };
  if (style === "professional") return { pad: [0.4, 0.3, 0.22][i], join: [1.2, 0.8, 0.6][i], cut: i === 2 ? ["high", "medium"] : ["high"], visuals: "moving" };
  return { pad: [0.6, 0.5, 0.35][i], join: [1.8, 1.4, 1][i], cut: i === 2 ? ["high"] : [], visuals: "all" };
}

const length = (m: Range) => m.end - m.start;
const sum = (list: Range[]) => list.reduce((t, m) => t + length(m), 0);
const chronological = (a: Moment, b: Moment) => a.order - b.order || a.start - b.start;

/** Highest-ranked moments that fit in `target` seconds, `first` always in. */
function fill(pool: Moment[], target: number, first: Moment[], rank: (m: Moment) => number): Moment[] {
  const out = [...first];
  let used = sum(out);
  for (const m of [...pool].sort((a, b) => rank(b) - rank(a))) {
    if (out.includes(m) || used + length(m) > target * 1.05) continue;
    out.push(m);
    used += length(m);
  }
  if (!out.length && pool.length) out.push([...pool].sort((a, b) => rank(b) - rank(a))[0]);
  return out;
}

interface Selection {
  /** In the order they play. */
  moments: Moment[];
  hook: Moment | null;
  warnings: string[];
}

function select(style: StyleId, a: Analysis, prefs: Preferences): Selection {
  const rules = rulesFor(style, prefs.intensity);
  const bySource = new Map(a.sources.map((s) => [s.sourceId, s]));
  const speech = a.moments.filter((m) => m.kind === "speech");
  const visual = a.moments.filter((m) => {
    if (m.kind !== "visual") return false;
    if (!speech.length || rules.visuals === "all") return true;
    const source = bySource.get(m.sourceId)!;
    const motion = motionIn(source, m);
    // A video with no speech is footage in its own right: it's only left out
    // when its picture was measured and doesn't move.
    return motion === null ? !source.words.length : motion >= MOVING;
  });
  const pool = [...speech, ...visual].sort(chronological);
  const warnings: string[] = [];
  const platform = PLATFORMS[prefs.platform];
  const target = prefs.targetSeconds ?? (style === "hook" ? (platform.shortSeconds ?? 60) : null);
  if (prefs.targetSeconds && sum(pool) < prefs.targetSeconds * 0.9) {
    warnings.push(`There's only about ${Math.round(sum(pool))} s of usable footage, less than the ${prefs.targetSeconds} s you asked for.`);
  }
  if (!pool.length) return { moments: [], hook: null, warnings };

  if (style === "hook") {
    // Never open on silence or on a piece too short to keep, if avoidable.
    const heard = pool.filter((m) => length(m) >= MIN_CLIP && audible(bySource.get(m.sourceId)!, m));
    const lines = heard.filter((m) => m.kind === "visual" || meaningful(m.text));
    const openers = lines.length ? lines : heard.length ? heard : pool;
    const hook = a.hooks.find((m) => openers.includes(m)) ?? [...openers].sort((x, y) => y.hookScore - x.hookScore)[0];
    const chosen = target && sum(pool) > target ? fill(pool, target, [hook], (m) => m.score + (m.kind === "speech" ? 0.1 : 0)) : [...pool];
    return { moments: [hook, ...chosen.filter((m) => m !== hook).sort(chronological)], hook, warnings };
  }

  if (!target || sum(pool) <= target) return { moments: pool, hook: null, warnings };

  if (style === "professional") {
    warnings.push("Shortened to your target length: the sentences ranked lowest were left out. They are listed under what was removed.");
    return { moments: fill(speech.length ? speech : pool, target, [], (m) => m.score).sort(chronological), hook: null, warnings };
  }
  // Story: the opening and the ending stay, the middle is chosen by rank.
  const spoken = speech.length ? speech : pool;
  const ends = spoken.length > 1 ? [spoken[0], spoken[spoken.length - 1]] : [spoken[0]];
  warnings.push("Shortened to your target length, keeping the opening and the ending.");
  return { moments: fill(pool, target, ends, (m) => m.score + (m.kind === "speech" ? 0.2 : 0)).sort(chronological), hook: null, warnings };
}

interface Piece extends Range {
  sourceId: string;
  momentIds: string[];
  reason: string;
  confidence: Confidence;
}

const rank: Record<Confidence, number> = { low: 0, medium: 1, high: 2 };
const worst = (a: Confidence, b: Confidence) => (rank[a] <= rank[b] ? a : b);

/** Source ranges of the chosen moments: padded without reaching into a
 * neighbouring moment that was left out, joined when they nearly touch, and
 * never overlapping (so no footage plays twice). */
function pieces(chosen: Moment[], all: Moment[], sources: Map<string, SourceAnalysis>, rules: Rules, hook: Moment | null): Piece[] {
  const set = new Set(chosen);
  const padded = chosen.map((m) => {
    const s = sources.get(m.sourceId)!;
    const pad = m.kind === "speech" ? rules.pad : 0;
    const near = all.filter((o) => o.sourceId === m.sourceId && o !== m);
    // Neighbouring speech limits the padding; two neighbours share the gap.
    const before = Math.max(0, ...near.filter((o) => o.end <= m.start + 1e-6).map((o) => (set.has(o) ? (o.end + m.start) / 2 : o.end)));
    const after = Math.min(s.duration, ...near.filter((o) => o.start >= m.end - 1e-6).map((o) => (set.has(o) ? (o.start + m.end) / 2 : o.start)));
    const start = m.kind === "speech" ? Math.max(before, m.start - pad) : m.start;
    const end = m.kind === "speech" ? Math.min(after, m.end + pad) : m.end;
    return { m, start: Math.max(0, start), end: Math.min(s.duration, end) };
  });
  const out: Piece[] = [];
  let lastMoment: Moment | null = null;
  for (const p of padded) {
    const last = out[out.length - 1];
    const skippedBetween =
      last && all.some((o) => !set.has(o) && o.sourceId === p.m.sourceId && o.kind === "speech" && o.start >= last.end - 1e-6 && o.end <= p.start + 1e-6);
    if (last && lastMoment !== hook && last.sourceId === p.m.sourceId && p.start >= last.start && p.start - last.end <= rules.join && !skippedBetween) {
      last.end = Math.max(last.end, p.end);
      last.momentIds.push(p.m.id);
      last.confidence = worst(last.confidence, p.m.confidence);
    } else {
      out.push({
        sourceId: p.m.sourceId,
        start: p.start,
        end: p.end,
        momentIds: [p.m.id],
        reason:
          p.m === hook
            ? `Opening: ${p.m.why.join(", ") || "ranked best to open with"}`
            : p.m.why.join(", ") || (p.m.kind === "speech" ? "speech" : "footage without speech"),
        confidence: p.m.confidence,
      });
    }
    lastMoment = p.m;
  }
  return out;
}

/** The pieces with the given stretches cut out; slivers are dropped. */
function subtract(list: Piece[], cuts: (Range & { sourceId: string })[]): Piece[] {
  return list.flatMap((p) => {
    let parts: Range[] = [p];
    for (const c of cuts) {
      if (c.sourceId !== p.sourceId) continue;
      parts = parts.flatMap((r) =>
        c.end <= r.start || c.start >= r.end
          ? [r]
          : [
              { start: r.start, end: c.start },
              { start: c.end, end: r.end },
            ].filter((x) => x.end - x.start > 0)
      );
    }
    return parts.filter((r) => r.end - r.start >= 0.3).map((r) => ({ ...p, start: r.start, end: r.end }));
  });
}

/** Everything of the footage that doesn't play, with why. */
function removedRanges(a: Analysis, kept: Piece[], cuts: (Removed & { sourceId: string })[]): Removed[] {
  const out: Removed[] = [];
  for (const s of a.sources) {
    let at = 0;
    const mine = kept.filter((p) => p.sourceId === s.sourceId).sort((x, y) => x.start - y.start);
    for (const p of [...mine, { start: s.duration, end: s.duration }]) {
      if (p.start - at >= 0.3) {
        const gap = { start: at, end: p.start };
        const cut = cuts.find((c) => c.sourceId === s.sourceId && c.start < gap.end && c.end > gap.start && c.end - c.start >= (gap.end - gap.start) * 0.6);
        if (cut) out.push(cut);
        else {
          const lost = s.words.filter((w) => (w.start + w.end) / 2 >= gap.start && (w.start + w.end) / 2 < gap.end);
          out.push({
            sourceId: s.sourceId,
            ...gap,
            kind: lost.length || !s.words.length ? "not-selected" : "pause",
            confidence: lost.length || s.picture ? "medium" : "low",
            text: lost.map((w) => w.text).join(" "),
          });
        }
      }
      at = Math.max(at, p.end);
    }
  }
  return out;
}

const stripEnd = (t: string) => t.replace(/[\s.,;:!?。！？]+$/, "");
const shorten = (t: string, max: number) => (t.length <= max ? t : `${t.slice(0, max).replace(/\s+\S*$/, "")}…`);

/** A title made of the speaker's own words; never invents a claim. */
export function suggestTitle(a: Analysis, fallback: string): string {
  const best = a.hooks.find((m) => m.kind === "speech" && meaningful(m.text));
  if (!best) return fallback;
  const text = stripEnd(best.text);
  return shorten(text.charAt(0).toUpperCase() + text.slice(1), 60);
}

/** The words that play, moved to timeline time. */
export function timelineWords(clips: PlanClip[], sources: Map<string, SourceAnalysis>, total: number): TranscriptWord[] {
  const out: TranscriptWord[] = [];
  for (const c of clips) {
    for (const w of sources.get(c.sourceId)!.words) {
      const mid = (w.start + w.end) / 2;
      if (mid < c.start || mid >= c.end) continue;
      const start = c.at + Math.max(0, w.start - c.start);
      const end = Math.min(total, c.at + Math.min(c.end, w.end) - c.start);
      if (end > start) out.push({ start, end, text: w.text });
    }
  }
  return out.sort((x, y) => x.start - y.start);
}

function musicFor(style: StyleId, type: ContentType): MusicStyle {
  if (style === "hook") return type === "product" ? "hiphop" : "upbeat";
  if (style === "professional") return type === "tutorial" || type === "interview" || type === "talking-head" ? "ambient" : "corporate";
  return type === "vlog" ? "chill" : "cinematic";
}

/** Gain for the chosen footage's sound to reach the target loudness. */
function loudnessFor(style: StyleId, clips: PlanClip[], samples: Map<string, Float32Array>): EditPlan["loudness"] {
  const parts = clips.map((c) => {
    const s = samples.get(c.sourceId);
    if (!s) return new Float32Array(0);
    const part = s.slice(Math.floor(c.start * RATE), Math.ceil(c.end * RATE));
    if (c.volume !== 1) for (let i = 0; i < part.length; i++) part[i] *= c.volume;
    return part;
  });
  const all = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  if (all.length < RATE) return null;
  const target = style === "hook" ? "online" : "voice";
  const gain = normalizationGain(measureLoudness(all, RATE), target === "online" ? -14 : -16);
  return gain ? { target, gainDb: gain.gainDb } : null;
}

/** Per-source volume bringing the voices of different files level. */
function volumes(a: Analysis): Map<string, number> {
  const levels = a.sources.map((s) => s.speechDb).filter((v): v is number => v !== null).sort((x, y) => x - y);
  const median = levels[Math.floor(levels.length / 2)];
  return new Map(a.sources.map((s) => [s.sourceId, s.speechDb === null || median === undefined ? 1 : Math.min(2, Math.max(0.5, Math.pow(10, (median - s.speechDb) / 20)))]));
}

export interface PlanOptions {
  /** Frame rate of the project (the first source's). */
  fps: number;
  /** 16 kHz mono sound per source, for loudness; absent = leave levels. */
  samples?: Map<string, Float32Array>;
  name?: string;
}

export function buildPlan(style: StyleId, a: Analysis, prefs: Preferences, opts: PlanOptions): EditPlan {
  const rules = rulesFor(style, prefs.intensity);
  const sources = new Map(a.sources.map((s) => [s.sourceId, s]));
  const selection = select(style, a, prefs);
  const cuts: (Removed & { sourceId: string })[] = a.sources.flatMap((s) =>
    s.disfluencies
      .filter((d) => rules.cut.includes(d.confidence))
      .map((d) => ({
        sourceId: s.sourceId,
        start: d.start,
        end: d.end,
        kind: d.kind,
        confidence: d.confidence,
        text: s.words.filter((w) => (w.start + w.end) / 2 >= d.start && (w.start + w.end) / 2 < d.end).map((w) => w.text).join(" "),
      }))
  );
  const parts = subtract(pieces(selection.moments, a.moments, sources, rules, selection.hook), cuts);
  const long = parts.filter((p) => length(p) >= MIN_CLIP - 1e-6);
  // Footage made only of short pieces keeps them rather than nothing.
  const kept = long.length ? long : parts;
  const warnings = [...selection.warnings];
  if (!kept.length) warnings.push("Nothing usable was found in this footage.");

  const level = volumes(a);
  const type = prefs.contentType === "auto" ? a.contentType : prefs.contentType;
  const punch = style === "hook" && prefs.intensity !== "light" ? (prefs.intensity === "high" ? 1.18 : 1.1) : 1;
  let punched = false;
  const clips: PlanClip[] = kept.map((p, i) => {
    const prev = kept[i - 1];
    // Punch in on every other cut within one file, so jump cuts read as cuts.
    punched = !!prev && prev.sourceId === p.sourceId && !punched;
    const next = kept[i + 1];
    const changes = !!next && next.sourceId !== p.sourceId;
    const transition: PlanClip["transition"] =
      !next || style === "hook" || (!changes && !(style === "story" && next.start - p.end > 4))
        ? null
        : { type: style === "story" ? "crossfade" : "fade", duration: 0.5 };
    return {
      id: newId("clip"),
      sourceId: p.sourceId,
      start: p.start,
      end: p.end,
      momentIds: p.momentIds,
      at: 0,
      reason: p.reason,
      confidence: p.confidence,
      transition,
      volume: Math.round(level.get(p.sourceId)! * 100) / 100,
      zoom: punched ? punch : 1,
    };
  });

  // Positions come from the editor's own layout, so words stay in sync.
  const shell: Project = {
    clips: clips.map((c) => ({ ...newClip(c.id, c.sourceId, c.start, c.end), transition: c.transition })),
    overlays: [],
    audio: [],
    effects: [],
    canvas: { aspect: prefs.aspect, fit: prefs.fit, background: { type: "blur" } },
  };
  const lay = layout(shell, opts.fps);
  lay.clips.forEach((l, i) => (clips[i].at = l.start));
  const duration = lay.total;

  const words = timelineWords(clips, sources, duration);
  const title = suggestTitle(a, opts.name ?? "Untitled video");
  const hookMoment = selection.hook ?? a.hooks[0] ?? null;
  const hook = hookMoment?.kind === "speech" && meaningful(hookMoment.text) ? shorten(stripEnd(hookMoment.text), 70) : "";

  const texts: PlanText[] = [];
  if (style === "hook" && hook && duration >= 3) texts.push({ role: "hook", text: shorten(hook, 44), start: 0, end: Math.min(3, duration) });
  if (style === "story" && duration >= 8 && a.hooks.some((m) => m.kind === "speech" && meaningful(m.text))) texts.push({ role: "title", text: shorten(title, 44), start: 0, end: 3 });

  const chapters: EditPlan["chapters"] = [];
  if (style === "story") {
    const spoken = clips.filter((c) => sources.get(c.sourceId)!.words.length);
    if (spoken.length >= 3 && duration >= 30) {
      chapters.push({ t: 0, title: "Beginning" });
      for (const [share, name] of [[1 / 4, "Middle"], [3 / 4, "Ending"]] as const) {
        const c = clips.find((x) => x.at >= duration * share);
        if (c && c.at > chapters[chapters.length - 1].t + 1) chapters.push({ t: c.at, title: name });
      }
    } else warnings.push("Not enough material for a clear beginning, middle and ending, so none was forced.");
  }

  let music: EditPlan["music"] = null;
  if (prefs.music.on && duration >= 2) {
    music = {
      style: prefs.music.style === "auto" ? musicFor(style, type) : prefs.music.style,
      seconds: Math.min(MAX_MUSIC_SECONDS, duration),
      // Low under speech; there's no auto-ducking here (a paid editor tool).
      volume: words.length ? 0.14 : 0.5,
    };
    if (duration > MAX_MUSIC_SECONDS) warnings.push("Music covers the first 10 minutes only.");
  }

  const cropped = prefs.fit === "fill" && prefs.aspect !== "original" && clips.some((c) => Math.abs(sources.get(c.sourceId)!.width / sources.get(c.sourceId)!.height - ratio(prefs.aspect)) > 0.05);
  if (cropped) warnings.push("The picture is cropped from the centre. It doesn't follow faces, so check that no one is cut off.");

  return {
    version: PLAN_VERSION,
    style,
    name: `${opts.name ?? "Video"} (${STYLE_LABELS[style]})`,
    aspect: prefs.aspect,
    fit: prefs.fit,
    clips,
    words,
    language: a.sources.find((s) => s.words.length)?.language ?? "en",
    captions: prefs.captions,
    texts,
    music,
    loudness: opts.samples ? loudnessFor(style, clips, opts.samples) : null,
    title,
    hook,
    chapters,
    removed: removedRanges(a, kept, cuts),
    warnings,
    duration,
  };
}

function ratio(aspect: CanvasAspect): number {
  const [w, h] = aspect.split(":").map(Number);
  return w / h;
}

export const buildPlans = (a: Analysis, prefs: Preferences, opts: PlanOptions): EditPlan[] => STYLES.map((s) => buildPlan(s, a, prefs, opts));
