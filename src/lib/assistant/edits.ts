/** The assistant's edits that are plain project changes: each takes the
 * project and the tool's input and returns the changed project and what
 * happened in words (for the model), or an error it can act on. Times are
 * timeline seconds. Pure - see tests/desktop/assistantEdits.test.ts. */
import { MAX_SPEED, MIN_SPEED, layout, newId } from "../editor/timeline.ts";
import { rippleCut } from "../editor/ripple.ts";
import { DEFAULT_TEXT } from "../editor/textRaster.ts";
import { addMarker } from "../editor/timelineNav.ts";
import { cutWords, fillerIndices, transcriptCurrent } from "../editor/wordEdit.ts";
import type { CanvasAspect, FilterId, Overlay, Project, TransitionType } from "../editor/types.ts";

export type EditResult = { ok: true; project: Project; message: string } | { ok: false; error: string };

const sec = (t: number) => `${(Math.round(t * 10) / 10).toFixed(1)}s`;
const fail = (error: string): EditResult => ({ ok: false, error });

/** Removes timeline ranges, last first so earlier times stay valid. */
export function cutRanges(project: Project, fps: number, ranges: { start: number; end: number }[]): EditResult {
  const total = layout(project, fps).total;
  const clean = ranges
    .map((r) => ({ start: Math.max(0, Math.min(r.start, r.end)), end: Math.min(total, Math.max(r.start, r.end)) }))
    .filter((r) => Number.isFinite(r.start) && Number.isFinite(r.end) && r.end - r.start >= 1 / fps)
    .sort((a, b) => b.start - a.start);
  if (clean.length === 0) return fail("No valid ranges inside the timeline.");
  // Overlapping ranges merged.
  const merged: { start: number; end: number }[] = [];
  for (const r of clean) {
    const last = merged[merged.length - 1];
    if (last && r.end >= last.start) last.start = Math.min(last.start, r.start);
    else merged.push({ ...r });
  }
  let p = project;
  let removed = 0;
  const skipped: string[] = [];
  for (const r of merged) {
    const res = rippleCut(p, layout(p, fps), r.start, r.end);
    if (!res.ok) {
      skipped.push(`${sec(r.start)}-${sec(r.end)}: ${res.error}`);
      continue;
    }
    p = res.project;
    removed += res.removed;
  }
  if (removed === 0) return fail(`Nothing was cut. ${skipped.join(" ")}`);
  return { ok: true, project: p, message: `Removed ${sec(removed)} in ${merged.length - skipped.length} cut(s); everything after moved up. New length ${sec(layout(p, fps).total)}.${skipped.length ? ` Skipped: ${skipped.join(" ")}` : ""}` };
}

/** Shortens pauses between words longer than `longerThan`, keeping PAD of
 * silence on each side (so speech doesn't sound clipped). */
export const PAUSE_PAD = 0.15;
export function removePauses(project: Project, fps: number, longerThan: number): EditResult {
  const lay = layout(project, fps);
  const t = project.transcript;
  if (!t || !transcriptCurrent(t, lay)) return fail("There is no current transcript. Call transcribe first.");
  if (t.words.length === 0) return fail("The transcript has no words.");
  const min = Math.min(3, Math.max(0.3, longerThan));
  const ranges: { start: number; end: number }[] = [];
  const gap = (a: number, b: number) => {
    if (b - a > min) ranges.push({ start: a + PAUSE_PAD, end: b - PAUSE_PAD });
  };
  gap(-PAUSE_PAD, t.words[0].start);
  for (let i = 1; i < t.words.length; i++) gap(t.words[i - 1].end, t.words[i].start);
  gap(t.words[t.words.length - 1].end, lay.total + PAUSE_PAD);
  if (ranges.length === 0) return { ok: true, project, message: `No pauses longer than ${min}s found.` };
  const res = cutRanges(project, fps, ranges);
  return res.ok ? { ...res, message: `Shortened ${ranges.length} pause(s) longer than ${min}s. ${res.message}` } : res;
}

export function removeFillers(project: Project, fps: number): EditResult {
  const lay = layout(project, fps);
  const t = project.transcript;
  if (!t || !transcriptCurrent(t, lay)) return fail("There is no current transcript. Call transcribe first.");
  const idx = fillerIndices(t.words);
  if (idx.length === 0) return { ok: true, project, message: "No filler words found." };
  const res = cutWords(project, fps, idx);
  if (!res.ok) return fail(res.error);
  return { ok: true, project: res.project, message: `Removed ${idx.length} filler word(s) (${sec(res.removed)}).` };
}

const SIZES = { small: 0.05, medium: 0.08, large: 0.12 } as const;
const PLACES = { top: 0.15, middle: 0.5, bottom: 0.82 } as const;

export function addText(project: Project, fps: number, a: { text: string; start: number; end: number; position: keyof typeof PLACES; size: keyof typeof SIZES }): EditResult {
  const total = layout(project, fps).total;
  const content = a.text.trim().slice(0, 300);
  if (!content) return fail("The text is empty.");
  const start = Math.max(0, Math.min(total - 0.2, a.start));
  const end = Math.min(Math.max(total, 0.5), Math.max(start + 0.3, a.end));
  const o: Overlay = {
    id: newId("ovl"),
    kind: "text",
    text: { ...DEFAULT_TEXT, content, size: SIZES[a.size] ?? SIZES.medium },
    start,
    end,
    x: 0.5,
    y: PLACES[a.position] ?? PLACES.middle,
    width: 0.25,
    rotation: 0,
    opacity: 1,
    animIn: "fade",
    animOut: "fade",
    hidden: false,
    locked: false,
  };
  return { ok: true, project: { ...project, overlays: [...project.overlays, o] }, message: `Added text "${content}" from ${sec(start)} to ${sec(end)}.` };
}

export function setAspect(project: Project, aspect: CanvasAspect): EditResult {
  return { ok: true, project: { ...project, canvas: { ...project.canvas, aspect } }, message: `Canvas set to ${aspect === "original" ? "the video's own shape" : aspect}.` };
}

export function applyLook(project: Project, filter: FilterId, intensity: number): EditResult {
  if (project.clips.length === 0) return fail("There are no clips.");
  const k = Math.min(100, Math.max(0, intensity));
  return {
    ok: true,
    project: { ...project, clips: project.clips.map((c) => ({ ...c, look: { ...c.look, filter, intensity: k } })) },
    message: filter === "original" ? "Filters removed from every clip." : `Filter ${filter} at ${Math.round(k)}% on ${project.clips.length} clip(s).`,
  };
}

export function addTransitions(project: Project, type: TransitionType | "none", duration: number): EditResult {
  if (project.clips.length < 2) return fail("There's only one clip: nothing to put a transition between.");
  const d = Math.min(2, Math.max(0.2, duration));
  const clips = project.clips.map((c, i) => (i === project.clips.length - 1 ? c : { ...c, transition: type === "none" ? null : { type, duration: d } }));
  return { ok: true, project: { ...project, clips }, message: type === "none" ? "Transitions removed." : `${type} transitions (${d}s) between all ${project.clips.length} clips.` };
}

export function setSpeed(project: Project, clip: number | null, speed: number): EditResult {
  const v = Math.round(Math.min(MAX_SPEED, Math.max(MIN_SPEED, speed)) * 100) / 100;
  if (clip !== null && (clip < 1 || clip > project.clips.length || !Number.isInteger(clip))) return fail(`There is no clip ${clip}; clips are 1 to ${project.clips.length}.`);
  const clips = project.clips.map((c, i) => (clip === null || i === clip - 1) && c.freeze === null ? { ...c, speed: v, ramp: undefined } : c);
  return { ok: true, project: { ...project, clips }, message: `Speed ${v}x on ${clip === null ? "every clip" : `clip ${clip}`}.` };
}

export function placeMarker(project: Project, fps: number, time: number, label: string): EditResult {
  const total = layout(project, fps).total;
  const r = addMarker(project.markers, Math.min(total, Math.max(0, time)));
  const markers = r.markers.map((m) => (m.id === r.marker.id && r.added ? { ...m, label: label.trim().slice(0, 40) || m.label } : m));
  return { ok: true, project: { ...project, markers }, message: `Marker "${label}" at ${sec(r.marker.t)}.` };
}
