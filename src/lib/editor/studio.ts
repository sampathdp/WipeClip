/** Gaming Highlights Studio to editor: the analyzed videos become one
 * project (one clip per video, in order) and the moments the user didn't
 * reject become its highlight set, so the editor's Highlights panel takes
 * over (preview, trim, keep, export one or several, vertical or square).
 * Pure - see tests/desktop/gameplay.test.ts.
 *
 * Each highlight is anchored to its video's own time (Highlight.anchor), so
 * it follows its footage through later trims and moves like any other.
 * Kept moments stay kept; the rest come in as suggestions to review.
 */
import { CATEGORY_LABELS, type MomentCategory } from "./gameProfiles.ts";
import type { GameMoment } from "./gameplay.ts";
import { timelineKey } from "./draft.ts";
import type { ActionTrack, SubjectTrack } from "./reframe.ts";
import type { ReelOptions } from "./reel.ts";
import type { TemplateChoice } from "./reelTemplates.ts";
import { formatTime, layout } from "./timeline.ts";
import { HIGHLIGHTS_VERSION, newClip, type DiskMedia, type Highlight, type HighlightSet, type Project } from "./types.ts";

export type MomentStatus = "pending" | "kept" | "rejected";

export interface StudioMoment extends GameMoment {
  id: string;
  status: MomentStatus;
  /** Its range was set by hand: a new search keeps it. */
  edited?: boolean;
  /** The cloud AI review found it not worth a clip (cloudReview.ts). */
  dull?: boolean;
  /** A subject the user picked to follow when reframing (track.py). */
  subject?: SubjectTrack;
}

/** What the Studio hands the editor: the videos, in order, and the moments
 * the user didn't reject. `key` tells one hand-over from the next. With
 * `reel`, the moments (in that order) are made into finished videos
 * (reel.ts composeReel), reframed from each video's action `track`;
 * without, the whole videos open with the moments as highlights. */
export interface StudioHandoff {
  key: number;
  videos: { input: DiskMedia | File; name: string; track?: ActionTrack | null; content?: [number, number, number, number]; hud?: [number, number, number, number][] }[];
  moments: StudioMoment[];
  reel?: ReelOptions;
  /** With `reel`: the template the user set up, music to go under the
   * game's sound, and their logo image. */
  template?: TemplateChoice | null;
  music?: File | null;
  logo?: File | null;
}

/** Choices carried over to a new search: a new moment inherits the id and
 * status of an old one of the same video that covers most of it - and its
 * range when that was set by hand - so choices survive changing priorities
 * or the clip length. */
export function carryStatuses(prev: StudioMoment[], next: GameMoment[], ids: () => string): StudioMoment[] {
  const used = new Set<string>();
  return next.map((m) => {
    const old = prev.find(
      (o) => !used.has(o.id) && o.video === m.video && Math.min(o.end, m.end) - Math.max(o.start, m.start) > 0.5 * Math.min(o.end - o.start, m.end - m.start)
    );
    if (!old) return { ...m, id: ids(), status: "pending" };
    used.add(old.id);
    const keep = { id: old.id, status: old.status, ...(old.subject ? { subject: old.subject } : {}) };
    return old.edited ? { ...m, ...keep, start: old.start, end: old.end, peak: Math.min(old.end, Math.max(old.start, m.peak)), edited: true } : { ...m, ...keep };
  });
}

export function studioProject(
  base: Project,
  videos: { sourceId: string; duration: number }[],
  moments: StudioMoment[],
  fps: number,
  ids: (prefix: string) => string,
  now = new Date()
): { project: Project; highlights: HighlightSet } {
  const clips = videos.map((v) => newClip(ids("clip"), v.sourceId, 0, v.duration));
  const project: Project = { ...base, clips };
  const lay = layout(project, fps);
  const items: Highlight[] = moments
    .filter((m) => m.status !== "rejected" && videos[m.video])
    .map((m) => {
      const laid = lay.clips[m.video];
      const r = (v: number) => Math.round(v * 100) / 100;
      return {
        id: m.id,
        start: r(laid.start + m.start),
        end: r(laid.start + m.end),
        peak: r(laid.start + m.peak),
        score: m.score,
        confidence: m.confidence,
        reasons: m.reasons,
        status: m.status,
        title: `${CATEGORY_LABELS[m.category as MomentCategory] ?? "Moment"} at ${formatTime(m.peak)}${videos.length > 1 ? ` (video ${m.video + 1})` : ""}`,
        category: m.category,
        description: m.description,
        scores: m.scores,
        anchor: { sourceId: videos[m.video].sourceId, start: r(m.start), end: r(m.end) },
      };
    })
    .sort((a, b) => a.start - b.start);
  const kept = items.filter((h) => h.status === "kept").length;
  const highlights: HighlightSet = {
    version: HIGHLIGHTS_VERSION,
    createdAt: now.toISOString(),
    timelineKey: timelineKey(lay),
    inputsKey: "studio",
    items,
    notes: [],
    stats: { suggested: items.length, kept, rejected: moments.length - items.length, edited: 0, exported: 0 },
  };
  return { project: { ...project, highlights }, highlights };
}
