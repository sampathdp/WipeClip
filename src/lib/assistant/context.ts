/** What the assistant is told about the project with each request: a short
 * text summary (no media, no file paths - names only), and the transcript
 * on demand. Pure - see tests/desktop/assistantEdits.test.ts. */
import { transcriptCurrent } from "../editor/wordEdit.ts";
import type { Layout } from "../editor/timeline.ts";
import type { MediaSource, Project, TranscriptWord } from "../editor/types.ts";

const MAX_CLIPS = 80;
const MAX_LAYERS = 60;
export const MAX_TRANSCRIPT_WORDS = 4000;

const sec = (t: number) => `${(Math.round(t * 10) / 10).toFixed(1)}s`;
const name = (s: MediaSource | undefined) => (s?.file?.name ?? s?.disk?.name ?? "video").replace(/[\r\n]+/g, " ").slice(0, 60);
const quote = (s: string) => JSON.stringify(s.replace(/\s+/g, " ").slice(0, 80));

export function projectSummary(
  project: Project,
  lay: Layout,
  sources: Record<string, MediaSource>,
  canvas: { width: number; height: number },
  at: { playhead: number; selection: string | null }
): string {
  const out: string[] = [];
  out.push(
    `Length ${sec(lay.total)}, canvas ${canvas.width}x${canvas.height} (${project.canvas.aspect === "original" ? "the video's own shape" : project.canvas.aspect}), ${lay.fps} fps. Playhead at ${sec(at.playhead)}.${at.selection ? ` Selected: ${at.selection}.` : ""}`
  );
  if (lay.clips.length === 0) out.push("The main track is empty.");
  else {
    out.push(`Main track (${lay.clips.length} clips; times are timeline seconds):`);
    for (const c of lay.clips.slice(0, MAX_CLIPS)) {
      const cl = c.clip;
      const bits = [`${c.index + 1}. ${sec(c.start)}-${sec(c.start + c.duration)}`, quote(name(sources[cl.sourceId]))];
      if (cl.freeze !== null) bits.push("freeze frame");
      if (cl.speed !== 1 || cl.ramp) bits.push(cl.ramp ? "speed curve" : `speed ${cl.speed}x`);
      if (cl.reverse) bits.push("reversed");
      if (cl.look.filter !== "original") bits.push(`filter ${cl.look.filter}`);
      if (cl.transition) bits.push(`${cl.transition.type} into next`);
      if (cl.matte) bits.push("background removed");
      out.push(`  ${bits.join(", ")}`);
    }
    if (lay.clips.length > MAX_CLIPS) out.push(`  ... and ${lay.clips.length - MAX_CLIPS} more clips`);
  }
  const captions = project.overlays.filter((o) => o.caption).length;
  const layers = project.overlays.filter((o) => !o.caption && !o.id.startsWith("mc_"));
  if (captions) out.push(`Automatic captions: ${captions} caption layers.`);
  if (layers.length) {
    out.push(`Layers (${layers.length}):`);
    for (const o of layers.slice(0, MAX_LAYERS)) {
      const what = o.kind === "text" ? `text ${quote(o.text.content)}` : o.kind === "video" ? `video ${quote(name(sources[o.sourceId]))}` : o.kind;
      out.push(`  ${what} ${sec(o.start)}-${sec(o.end)}${o.hidden ? " (hidden)" : ""}`);
    }
    if (layers.length > MAX_LAYERS) out.push(`  ... and ${layers.length - MAX_LAYERS} more`);
  }
  if (project.audio.length) {
    out.push("Audio tracks:");
    for (const a of project.audio) {
      out.push(`  ${quote(a.label)} ${sec(a.start)}-${sec(a.start + a.duration)}${a.muted ? " (muted)" : ""}${a.beats ? `, beats marked (${Math.round(a.beats.bpm)} BPM)` : ""}`);
    }
  }
  if (project.multicam?.angles.length) {
    out.push(`Multicam: main camera plus ${project.multicam.angles.length} more (${project.multicam.angles.map((a) => quote(a.label)).join(", ")}), ${project.multicam.cuts.length} switches.`);
  }
  const t = project.transcript;
  if (!t) out.push("Transcript: none yet (call transcribe to read or cut by words).");
  else out.push(`Transcript: ${t.words.length} words (${t.language})${transcriptCurrent(t, lay) ? "" : ", OUT OF DATE (the edit changed since; transcribe again before using word times)"}.`);
  if (project.markers?.length) out.push(`Markers: ${project.markers.map((m) => `${quote(m.label)} at ${sec(m.t)}`).join(", ")}.`);
  return out.join("\n");
}

/** Words with times, a line per phrase: "[12.3s] so today we're going to...". */
export function transcriptText(words: TranscriptWord[], from: number | null, to: number | null): string {
  const picked = words.filter((w) => (from === null || w.end > from) && (to === null || w.start < to)).slice(0, MAX_TRANSCRIPT_WORDS);
  if (picked.length === 0) return "No words in that range.";
  const lines: string[] = [];
  let line: TranscriptWord[] = [];
  const flush = () => {
    if (line.length) lines.push(`[${sec(line[0].start)}-${sec(line[line.length - 1].end)}] ${line.map((w) => w.text.trim()).join(" ")}`);
    line = [];
  };
  for (let i = 0; i < picked.length; i++) {
    const w = picked[i];
    if (line.length && (w.start - line[line.length - 1].end > 0.6 || line.length >= 14)) flush();
    line.push(w);
  }
  flush();
  const more = words.filter((w) => (from === null || w.end > from) && (to === null || w.start < to)).length - picked.length;
  return lines.join("\n") + (more > 0 ? `\n... ${more} more words: ask for a later range.` : "");
}
