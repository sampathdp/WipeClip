/** Gaming Highlights Studio: finished videos from the chosen moments, as an
 * ordinary editable project (nothing flattened). Pure - see
 * tests/desktop/reframe.test.ts.
 *
 * - montage: the moments one after the other, in the user's order, with an
 *   optional transition between them;
 * - separate: the same row without transitions, each moment its own kept
 *   highlight, so "Export kept highlights" makes one file per moment;
 * - fit: the best moments (by score) that fit a target length, the last
 *   one trimmed around its peak to fit, then in the user's order.
 *
 * Every clip is reframed for the chosen shape (reframe.ts) and each moment
 * stays a kept highlight anchored to its footage, so it can be previewed,
 * trimmed and exported on its own afterwards. A template (reelTemplates.ts)
 * adds titles, a look, a zoom and slow motion on the peaks; music, when the
 * user adds some, goes under the game's sound, which is never replaced.
 */
import { CATEGORY_LABELS, type MomentCategory } from "./gameProfiles.ts";
import { timelineTimeOf } from "./camera.ts";
import { timelineKey } from "./draft.ts";
import { musicTrack, styleClip, templateLayers, type TemplateChoice } from "./reelTemplates.ts";
import { barsCrop, cornerPanel, frameClip, subjectAsTrack, type ActionTrack, type Framing } from "./reframe.ts";
import type { StudioMoment } from "./studio.ts";
import { canvasSize, formatTime, layout } from "./timeline.ts";
import { HIGHLIGHTS_VERSION, newClip, type Canvas, type Clip, type Highlight, type Overlay, type Project, type TransitionType } from "./types.ts";

export type ReelMode = "montage" | "separate" | "fit";
export type ReelAspect = "9:16" | "16:9" | "1:1" | "4:5";

export const REEL_MODES: Record<ReelMode, { label: string; hint: string }> = {
  montage: { label: "One video of all of them", hint: "The moments one after the other, in your order" },
  separate: { label: "One video per moment", hint: "Each moment its own file (export the kept highlights)" },
  fit: { label: "Best moments for a length", hint: "As many of the best moments as fit, in your order" },
};

export const REEL_ASPECTS: { id: ReelAspect; label: string }[] = [
  { id: "9:16", label: "Vertical 9:16" },
  { id: "16:9", label: "Landscape 16:9" },
  { id: "1:1", label: "Square 1:1" },
  { id: "4:5", label: "Portrait 4:5" },
];

export interface ReelOptions {
  mode: ReelMode;
  aspect: ReelAspect;
  framing: Framing;
  /** fit-color's background. */
  color: string;
  transition: "none" | Extract<TransitionType, "fade" | "dipblack" | "slideleft">;
  /** Keep a fixed corner panel (a map) visible as an inset when the
   * framing crops it away. */
  inset: boolean;
  /** fit: seconds the video should last at most. */
  targetLength: number;
}

export const DEFAULT_REEL: ReelOptions = { mode: "montage", aspect: "9:16", framing: "follow", color: "#000000", transition: "fade", targetLength: 60, inset: true };

const TRANSITION_SECONDS = 0.4;
/** fit: a moment trimmed shorter than this isn't worth including. */
const MIN_PART = 3;

/** The best moments (by score) that fit in `target` seconds, the last one
 * trimmed around its peak when at least MIN_PART of it fits; in the order
 * given. */
export function pickForLength<T extends StudioMoment>(moments: T[], target: number): T[] {
  let left = target;
  const chosen = new Map<string, T>();
  for (const m of [...moments].sort((a, b) => b.score - a.score)) {
    const len = m.end - m.start;
    if (len <= left + 1e-6) {
      chosen.set(m.id, m);
      left -= len;
    } else if (left >= MIN_PART) {
      const start = Math.max(m.start, Math.min(m.peak - left * 0.45, m.end - left));
      chosen.set(m.id, { ...m, start: Math.round(start * 100) / 100, end: Math.round((start + left) * 100) / 100 });
      left = 0;
    }
    if (left < MIN_PART) break;
  }
  return moments.filter((m) => chosen.has(m.id)).map((m) => chosen.get(m.id)!);
}

/** Short names for moments named on screen (templates' "name each moment"). */
const MOMENT_NAMES: Record<MomentCategory, string> = {
  driving: "Full speed",
  combat: "Firefight",
  explosion: "Boom",
  chase: "The chase",
  npc: "Characters",
  funny: "Funny",
  cinematic: "The view",
  unexpected: "Plot twist",
  uncertain: "Moment",
};

/** Optional additions: a template, music the user picked, their logo. */
export interface ReelExtras {
  template?: TemplateChoice | null;
  music?: { sourceId: string; duration: number } | null;
  logo?: { sourceId: string } | null;
}

export interface ReelVideo {
  sourceId: string;
  width: number;
  height: number;
  duration: number;
  track: ActionTrack | null;
  /** The picture inside black bars (gameplay.py content); cropped to it. */
  content?: [number, number, number, number];
  /** Fixed panels (gameplay.py hud), for the inset. */
  hud?: [number, number, number, number][];
}

export function composeReel(
  base: Project,
  videos: ReelVideo[],
  ordered: StudioMoment[],
  opts: ReelOptions,
  fps: number,
  ids: (prefix: string) => string,
  now = new Date(),
  extras: ReelExtras = {}
): { project: Project; notes: string[] } {
  const template = extras.template ?? null;
  const notes: string[] = [];
  const usable = ordered.filter((m) => m.status !== "rejected" && videos[m.video]);
  const moments = opts.mode === "fit" ? pickForLength(usable, opts.targetLength) : usable;
  if (opts.mode === "fit" && moments.length < usable.length) notes.push(`${moments.length} of ${usable.length} moments fit in ${formatTime(opts.targetLength)}.`);
  const first = videos[moments[0]?.video ?? 0];
  const canvasPx = canvasSize(opts.aspect, first?.width || 1920, first?.height || 1080);
  const whole = opts.framing === "fit-blur" || opts.framing === "fit-color";
  const canvas: Canvas = {
    ...base.canvas,
    aspect: opts.aspect,
    fit: whole ? "fit" : "fill",
    frame: undefined,
    background: opts.framing === "fit-blur" ? { type: "blur" } : opts.framing === "fit-color" ? { type: "color", color: opts.color } : base.canvas.background,
  };
  const modes = { follow: 0, steady: 0, wide: 0, center: 0, whole: 0 };
  let subjects = 0;
  const shortest = Math.min(...moments.map((m) => m.end - m.start));
  const clips: Clip[] = moments.map((m, i) => {
    const v = videos[m.video];
    let clip = newClip(ids("clip"), v.sourceId, m.start, m.end);
    const bars = barsCrop(v.content);
    if (bars) clip = { ...clip, crop: bars };
    // A subject the user picked is followed, whatever the framing (unless whole).
    const subject = m.subject && !whole ? subjectAsTrack(m.subject) : null;
    const f = frameClip(clip, v, canvasPx, subject ?? v.track, subject ? "follow" : opts.framing);
    if (subject && f.mode === "follow") subjects++;
    modes[f.mode]++;
    clip = { ...clip, transform: { ...clip.transform, x: f.x, y: f.y }, ...(f.keyframes ? { keyframes: f.keyframes } : {}) };
    if (template) clip = styleClip(clip, m.peak, template);
    if (opts.mode !== "separate" && opts.transition !== "none" && i < moments.length - 1) {
      clip = { ...clip, transition: { type: opts.transition, duration: Math.min(TRANSITION_SECONDS, shortest / 4) } };
    }
    return clip;
  });
  if (moments.some((m) => barsCrop(videos[m.video]?.content))) notes.push("Black bars around the picture are cropped off.");
  if (!whole) {
    const n = (k: keyof typeof modes, one: string, many: string) => (modes[k] ? `${modes[k]} ${modes[k] === 1 ? one : many}` : null);
    const parts = [
      n("follow", "clip follows the action", "clips follow the action"),
      subjects ? `${subjects} of them the subject you picked` : null,
      n("steady", "clip has a steady crop on the action", "clips have a steady crop on the action"),
      n("wide", "clip's action is wider than the crop (steady on most of it)", "clips' action is wider than the crop (steady on most of it)"),
      n("center", "clip had too little movement to follow and is centered", "clips had too little movement to follow and are centered"),
    ].filter(Boolean);
    if (parts.length) notes.push(`${parts.join("; ")}.`);
    if (modes.wide || modes.center) notes.push("Check those clips: drag the video in the preview to move the crop, or choose a whole-picture framing.");
  }
  let project: Project = { ...base, canvas, clips };
  const lay = layout(project, fps);
  const peakOn = (i: number) => {
    const lc = lay.clips[i];
    return timelineTimeOf(lc, moments[i].peak) ?? lc.start;
  };
  if (template || extras.logo) {
    const layers = templateLayers(
      template ?? { id: "", title: "", outro: "", label: "", nameMoments: false, look: "original", punch: 1, slow: false, musicVolume: 0.3 },
      lay.total,
      moments.map((m, i) => ({ start: lay.clips[i].start, name: MOMENT_NAMES[m.category as MomentCategory] ?? "Moment" })),
      ids,
      extras.logo ?? null
    );
    project = { ...project, overlays: [...project.overlays, ...layers] };
  }
  if (opts.inset && !whole) {
    const layers: Overlay[] = [];
    let slow = 0;
    moments.forEach((m, i) => {
      const v = videos[m.video];
      const panel = cornerPanel(v?.hud);
      const clip = project.clips[i];
      if (!panel || !v) return;
      // An inset plays at normal speed, so it would drift from slowed footage.
      if (clip.ramp?.length) {
        slow++;
        return;
      }
      const lc = lay.clips[i];
      const width = 0.34;
      const aspect = (panel.w * v.width) / Math.max(1, panel.h * v.height);
      const height = (width * canvasPx.width) / aspect / canvasPx.height;
      const left = panel.x + panel.w / 2 < 0.5;
      const top = panel.y + panel.h / 2 < 0.5;
      layers.push({
        id: ids("ovl"),
        name: "Map inset",
        start: Math.round(lc.start * 1000) / 1000,
        end: Math.round((lc.start + lc.duration) * 1000) / 1000,
        x: left ? 0.04 + width / 2 : 0.96 - width / 2,
        y: top ? 0.12 + height / 2 : 0.88 - height / 2,
        width,
        rotation: 0,
        opacity: 1,
        animIn: "none",
        animOut: "none",
        hidden: false,
        locked: false,
        kind: "video",
        sourceId: v.sourceId,
        offset: clip.start,
        volume: 0,
        crop: panel,
        frame: { radius: 0.12, border: 0.02, borderColor: "#ffffff", shadow: 0.4 },
      });
    });
    if (layers.length) {
      project = { ...project, overlays: [...project.overlays, ...layers] };
      notes.push(`The on-screen map is kept as an inset${slow ? ` (not on the ${slow} slowed clip${slow === 1 ? "" : "s"})` : ""}.`);
    }
  }
  if (extras.music && extras.music.duration > 0) {
    const peaks = moments.map((_, i) => peakOn(i));
    project = { ...project, audio: [...project.audio, musicTrack(ids("aud"), extras.music.sourceId, extras.music.duration, lay.total, peaks, template?.musicVolume ?? 0.3)] };
    notes.push("Music added under the game's sound; it dips at each moment's peak. Check you have the rights to use it.");
  }
  const items: Highlight[] = moments.map((m, i) => {
    const lc = lay.clips[i];
    const r = (v: number) => Math.round(v * 100) / 100;
    return {
      id: m.id,
      start: r(lc.start),
      end: r(lc.start + lc.duration),
      peak: r(peakOn(i)),
      score: m.score,
      confidence: m.confidence,
      reasons: m.reasons,
      status: "kept",
      title: `${CATEGORY_LABELS[m.category as MomentCategory] ?? "Moment"} at ${formatTime(m.peak)}`,
      category: m.category,
      description: m.description,
      scores: m.scores,
      anchor: { sourceId: videos[m.video].sourceId, start: m.start, end: m.end },
    };
  });
  return {
    project: {
      ...project,
      highlights: {
        version: HIGHLIGHTS_VERSION,
        createdAt: now.toISOString(),
        timelineKey: timelineKey(lay),
        inputsKey: "studio",
        items,
        notes,
        stats: { suggested: items.length, kept: items.length, rejected: 0, edited: 0, exported: 0 },
      },
    },
    notes,
  };
}
