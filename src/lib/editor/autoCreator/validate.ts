/** Checks a plan against its sources before any project is made from it, and
 * the project made from it before it's saved. Pure. */
import { layout, MIN_CLIP_SECONDS } from "../timeline.ts";
import type { MediaSource, Project } from "../types.ts";
import { PLAN_VERSION, type EditPlan } from "./types.ts";

type Src = Pick<MediaSource, "id" | "duration">;
const EPS = 0.05;

const span = (start: number, end: number) => Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end > start;

/** Problems found; empty = the plan can be built. */
export function validatePlan(plan: EditPlan, sources: Src[], fps: number): string[] {
  const out: string[] = [];
  if (plan.version !== PLAN_VERSION) out.push(`Unknown plan version ${plan.version}.`);
  if (!plan.clips.length) out.push("The plan has no clips.");
  const byId = new Map(sources.map((s) => [s.id, s]));
  const ids = new Set<string>();
  for (const c of plan.clips) {
    const s = byId.get(c.sourceId);
    if (ids.has(c.id)) out.push(`Two clips share the id ${c.id}.`);
    ids.add(c.id);
    if (!s) out.push(`A clip uses a video that isn't there (${c.sourceId}).`);
    else if (!span(c.start, c.end) || c.end > s.duration + EPS) out.push(`A clip's range ${c.start}-${c.end} is outside its video.`);
    if (c.end - c.start < MIN_CLIP_SECONDS - 1e-6) out.push("A clip is too short.");
    if (!(c.volume >= 0 && c.volume <= 2)) out.push("A clip's volume is out of range.");
  }
  const ranges = [...plan.clips].sort((a, b) => a.sourceId.localeCompare(b.sourceId) || a.start - b.start);
  for (let i = 1; i < ranges.length; i++) {
    if (ranges[i].sourceId === ranges[i - 1].sourceId && ranges[i].start < ranges[i - 1].end - 1e-6) out.push("Two clips show the same footage.");
  }
  if (out.length) return out;

  const lay = layout(
    {
      clips: plan.clips.map((c) => ({ id: c.id, sourceId: c.sourceId, start: c.start, end: c.end, speed: 1, freeze: null, reverse: false, transition: c.transition })),
      overlays: [],
    } as unknown as Project,
    fps
  );
  plan.clips.forEach((c, i) => {
    if (Math.abs(lay.clips[i].start - c.at) > EPS) out.push("A clip's timeline position doesn't match the timeline.");
  });
  if (Math.abs(lay.total - plan.duration) > EPS) out.push("The plan's length doesn't match its clips.");
  const inside = (x: { start: number; end: number }) => span(x.start, x.end) && x.end <= lay.total + EPS;
  if (plan.words.some((w) => !inside(w))) out.push("A spoken word is outside the timeline.");
  if (plan.texts.some((t) => !inside(t) || !t.text.trim())) out.push("A title is outside the timeline or empty.");
  if (plan.chapters.some((c) => !(c.t >= 0 && c.t <= lay.total))) out.push("A chapter is outside the timeline.");
  if (plan.music && !(plan.music.seconds > 0 && plan.music.volume >= 0 && plan.music.volume <= 2)) out.push("The music settings are out of range.");
  if (plan.loudness && !Number.isFinite(plan.loudness.gainDb)) out.push("The loudness gain isn't a number.");
  return out;
}

export function validateProject(project: Project, sources: Src[], fps: number): string[] {
  const out: string[] = [];
  const byId = new Map(sources.map((s) => [s.id, s]));
  if (!project.clips.length) out.push("The project has no clips.");
  for (const c of project.clips) {
    const s = byId.get(c.sourceId);
    if (!s) out.push("A clip uses a video that isn't there.");
    else if (!span(c.start, c.end) || c.end > s.duration + EPS) out.push("A clip is outside its video.");
  }
  if (out.length) return out;
  const total = layout(project, fps).total;
  for (const o of project.overlays) {
    if (!span(o.start, o.end) || o.end > total + EPS) out.push("A layer is outside the timeline.");
    if ((o.kind === "image" || o.kind === "video") && !byId.has(o.sourceId)) out.push("A layer uses a file that isn't there.");
  }
  for (const a of project.audio) {
    const s = byId.get(a.sourceId);
    if (!s) out.push("An audio track uses a file that isn't there.");
    else if (!(a.start >= 0 && a.duration > 0 && a.offset >= 0 && a.offset + a.duration <= s.duration + 0.5)) out.push("An audio track is out of range.");
  }
  return out;
}
