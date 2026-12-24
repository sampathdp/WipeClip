/** An EditPlan as an ordinary editor project: clips, caption and title text
 * layers, a music track, loudness, chapters and the transcript. Everything
 * is a normal project item, so it opens, edits, undoes and exports like one
 * made by hand. Pure; the caption layout and the music file are passed in. */
import { DEFAULT_TEXT } from "../textRaster.ts";
import { layout, newId } from "../timeline.ts";
import { DEFAULT_CANVAS, DEFAULT_MASTER, DEFAULT_TRANSFORM, newClip, type Overlay, type Project, type TranscriptWord } from "../types.ts";
import type { Footage } from "./job.ts";
import { companionAudio } from "./recording.ts";
import type { EditPlan } from "./types.ts";

/** The music repeated to the end: each repeat an ordinary audio clip. */
function musicClips(sourceId: string, length: number, label: string, total: number, volume: number): Project["audio"] {
  const count = Math.max(1, Math.ceil((total - 0.05) / length));
  return Array.from({ length: count }, (_, i) => ({
    id: newId("aud"),
    sourceId,
    label,
    start: i * length,
    offset: 0,
    duration: Math.min(length, total - i * length),
    volume,
    fadeIn: i === 0 ? 0.5 : 0,
    fadeOut: i === count - 1 ? 1.5 : 0,
    muted: false,
    captions: "music" as const,
  }));
}

export interface BuildInputs {
  fps: number;
  /** captions.ts groupWords + captionOverlays for these words. */
  captionLayers: (words: TranscriptWord[], total: number, plan: EditPlan) => Overlay[];
  /** The rendered music source, when the plan has music. */
  music?: { sourceId: string; duration: number; label: string } | null;
  /** For recordings: their separate sound and selected screen area. */
  footage?: Footage[];
}

/** Shortest fade at a cut in separate sound, so it doesn't click. */
const CUT_FADE = 0.02;

export function planToProject(plan: EditPlan, inputs: BuildInputs): Project {
  const of = new Map(inputs.footage?.map((f) => [f.source.id, f]));
  const sound = plan.clips.flatMap((c, i) =>
    companionAudio(
      {
        at: c.at,
        start: c.start,
        end: c.end,
        volume: c.volume,
        fadeIn: plan.clips[i - 1]?.transition?.duration ?? CUT_FADE,
        fadeOut: (i < plan.clips.length - 1 ? c.transition?.duration : undefined) ?? CUT_FADE,
      },
      of.get(c.sourceId)?.companions ?? []
    )
  );
  const clips = plan.clips.map((c) => ({
    ...newClip(c.id, c.sourceId, c.start, c.end),
    volume: c.volume,
    transition: c.transition,
    ...(of.get(c.sourceId)?.crop ? { crop: of.get(c.sourceId)!.crop! } : {}),
    ...(c.zoom !== 1 ? { transform: { ...DEFAULT_TRANSFORM, scale: c.zoom } } : {}),
  }));
  const base: Project = {
    clips,
    overlays: [],
    audio: [],
    effects: [],
    canvas: { ...DEFAULT_CANVAS, aspect: plan.aspect, fit: plan.fit, background: { type: "blur" } },
  };
  const total = layout(base, inputs.fps).total;

  const overlays: Overlay[] = plan.captions.on && plan.words.length ? inputs.captionLayers(plan.words, total, plan) : [];
  for (const t of plan.texts) {
    overlays.push({
      id: newId("txt"),
      kind: "text",
      name: t.role === "hook" ? "Opening hook" : "Title",
      start: t.start,
      end: Math.min(t.end, total),
      x: 0.5,
      y: 0.18,
      width: 0.8,
      rotation: 0,
      opacity: 1,
      animIn: t.role === "hook" ? "pop" : "fade",
      animOut: "fade",
      hidden: false,
      locked: false,
      text: { ...DEFAULT_TEXT, content: wrapTitle(t.text), size: plan.aspect === "9:16" ? 0.04 : 0.06 },
    });
  }

  const music = plan.music && inputs.music;
  return {
    ...base,
    overlays,
    audio: [...sound, ...(music ? musicClips(music.sourceId, music.duration, music.label, total, plan.music!.volume) : [])],
    ...(plan.loudness ? { master: { ...DEFAULT_MASTER, loudness: plan.loudness.target, gainDb: plan.loudness.gainDb } } : {}),
    chapters: plan.chapters.map((c) => ({ id: newId("chp"), t: c.t, title: c.title, auto: true })),
    ...(plan.words.length ? { transcript: { language: plan.language, words: plan.words, total } } : {}),
  };
}

/** Up to two balanced lines. */
export function wrapTitle(text: string): string {
  if (text.length <= 22) return text;
  const words = text.split(" ");
  let best = text;
  let width = text.length;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(" ");
    const b = words.slice(i).join(" ");
    if (Math.max(a.length, b.length) < width) {
      width = Math.max(a.length, b.length);
      best = `${a}\n${b}`;
    }
  }
  return best;
}
