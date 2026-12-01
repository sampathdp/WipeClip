/** Cutting to the music: every cut of the main video track moved onto a
 * beat of a music track (every beat, every other one, or once a bar).
 *
 * Clips are lengthened or shortened at their end - the next clip moves up
 * or back with it - by the least that lands the cut on a beat: the nearest
 * beat when the clip's video allows it (lengthening needs more of the
 * source after its end), else the nearest one on the other side. A cut is
 * never moved by more than the beat spacing, and a clip never gets shorter
 * than MIN_SYNC_SECONDS. Freeze frames simply hold longer or shorter.
 * Layers linked to the main track follow the clips (follow.ts, applied by
 * the editor's history). Pure - see tests/desktop/beatSync.test.ts. */
import { activeRamp, clipTimelineLength } from "./speed.ts";
import { clipVisualSpan, layout } from "./timeline.ts";
import type { AudioClip, Clip, MediaSource, Project } from "./types.ts";

/** Shortest a clip is made to land a cut on a beat (timeline seconds). */
export const MIN_SYNC_SECONDS = 0.4;

export type BeatEvery = 1 | 2 | 4;

export const BEAT_EVERY_LABELS: Record<BeatEvery, string> = {
  1: "Every beat",
  2: "Every 2 beats",
  4: "Every bar",
};

/** A track's beats in timeline seconds (the part of the file it plays),
 * every `every`-th one counting from its first. */
export function trackBeats(a: AudioClip, every: BeatEvery = 1): number[] {
  const all = a.beats?.times ?? [];
  const out: number[] = [];
  all.forEach((b, i) => {
    if (i % every === 0 && b >= a.offset && b < a.offset + a.duration) out.push(a.start + b - a.offset);
  });
  return out;
}

/** The clip resized to `length` timeline seconds at its end, or null when
 * its source can't give that much (or it would get too short). */
export function resizeClip(clip: Clip, length: number, src: MediaSource | undefined): Clip | null {
  if (length < MIN_SYNC_SECONDS) return null;
  const now = clipTimelineLength(clip);
  if (!(now > 0)) return null;
  const srcLen = clip.end - clip.start;
  const want = activeRamp(clip) ? srcLen * (length / now) : length * (clip.freeze !== null ? 1 : clip.speed || 1);
  if (clip.freeze !== null) return { ...clip, end: clip.start + want };
  const limit = src && src.duration > 0 ? src.duration : Infinity;
  if (clip.reverse) {
    // Plays from `end` back to `start`: its tail is the start of the range.
    const start = clip.end - want;
    return start < -1e-6 ? null : { ...clip, start: Math.max(0, start) };
  }
  const end = clip.start + want;
  return end > limit + 1e-6 ? null : { ...clip, end: Math.min(limit, end) };
}

export interface BeatSyncResult {
  project: Project;
  /** Cuts moved onto a beat. */
  moved: number;
  /** Cuts left where they were (no beat near enough, or no video to spare). */
  kept: number;
}

/** Moves each cut of the main track (and the end of the last clip) onto
 * the nearest workable beat in `beats` (timeline seconds, sorted). */
export function cutToBeats(project: Project, fps: number, beats: number[], sources: Record<string, MediaSource>): BeatSyncResult {
  let p = project;
  let moved = 0;
  let kept = 0;
  if (beats.length < 2) return { project, moved, kept: project.clips.length };
  const gap = (beats[beats.length - 1] - beats[0]) / (beats.length - 1);
  const frame = 1 / (fps > 0 ? fps : 30);
  for (let i = 0; i < p.clips.length; i++) {
    const lay = layout(p, fps);
    const laid = lay.clips[i];
    const last = i === p.clips.length - 1;
    // Where the cut is seen: the middle of a transition, else the boundary.
    const cut = last ? laid.start + laid.duration : clipVisualSpan(lay, i).to;
    const tail = last ? 0 : laid.transitionOut / 2;
    const from = clipVisualSpan(lay, i).from;
    const near = beats
      .filter((b) => b - from >= MIN_SYNC_SECONDS && Math.abs(b - cut) <= gap + 1e-6)
      .sort((a, b) => Math.abs(a - cut) - Math.abs(b - cut));
    if (near.length && Math.abs(near[0] - cut) < frame / 2) continue; // already on a beat
    let done = false;
    for (const b of near) {
      const next = resizeClip(laid.clip, laid.duration + (b - cut), sources[laid.clip.sourceId]);
      if (!next || (tail > 0 && clipTimelineLength(next) < tail * 2 + MIN_SYNC_SECONDS)) continue;
      p = { ...p, clips: p.clips.map((c, k) => (k === i ? next : c)) };
      done = true;
      break;
    }
    if (done) moved++;
    else kept++;
  }
  return { project: p, moved, kept };
}
