/** Motion tracking: a layer or a privacy mask that moves with something in
 * the video (a face, a car, a ball).
 *
 * The engine follows the subject the user boxed at one moment through the
 * clip under it (backend/app/pipeline/track.py, OpenCV CSRT, on this
 * machine) and returns its centre over the clip's source time. Here that
 * path becomes:
 *
 * - for a layer: keyframes (linear, thinned to the ones that matter) that
 *   keep the layer where it was relative to the subject. The layer's own
 *   size, turn and opacity animation is kept. Keyframes are what the
 *   preview and the export already draw, so nothing else needs to know;
 * - for a privacy mask: a "track" mask in video space that moves by the
 *   subject's move (masks.ts), kept in source time so trims and splits
 *   keep it on the subject.
 *
 * Where the tracker loses the subject the path holds its last position -
 * nothing is guessed. Pure - see tests/desktop/motionTrack.test.ts.
 */
import { CameraCache } from "./camera.ts";
import { overlayValues } from "./keyframes.ts";
import { canvasToFrame, frameToCanvas, pathAt, placeClip, type ClipPlacement } from "./masks.ts";
import { sourceTimeAt, type LaidOutClip, type Layout } from "./timeline.ts";
import type { Keyframe, MediaSource, Overlay, PrivacyMask, Project, ZoomPathPoint } from "./types.ts";

type Size = { width: number; height: number };

/** The engine's answer (toolsApi.ts engineTrack). */
export interface TrackResult {
  times: number[];
  cx: number[];
  cy: number[];
  ok: boolean[];
  tracked: number;
}

/** Below this share of samples followed, the result isn't used. */
export const MIN_TRACKED = 0.3;
/** Keyframes are dropped where the layer would be off by less than this
 * (canvas fractions; about 2 px of a 1080p canvas). */
export const KEYFRAME_TOLERANCE = 0.002;
/** Seconds between the times a tracked layer is checked. */
const SAMPLE_STEP = 1 / 8;

/** What can be followed for a layer or mask at timeline time `t`: the main
 * clip under it, the part of the item's range that clip plays (timeline),
 * and the clip's source range for that part. Null with a reason. */
export type TrackTarget =
  | { ok: true; laid: LaidOutClip; from: number; to: number; srcStart: number; srcEnd: number }
  | { ok: false; error: string };

export function trackTarget(lay: Layout, item: { start: number; end: number }, t: number, sources: Record<string, MediaSource>): TrackTarget {
  const at = Math.min(Math.max(t, item.start), item.end - 1e-3);
  const laid = [...lay.clips].reverse().find((c) => c.start <= at && at < c.start + c.duration);
  if (!laid) return { ok: false, error: "There's no video under it to follow." };
  const src = sources[laid.clip.sourceId];
  if (!src || src.kind === "image" || src.kind === "audio" || !src.duration) return { ok: false, error: "There's no video under it to follow." };
  if (laid.clip.freeze !== null) return { ok: false, error: "A freeze frame doesn't move: nothing to follow." };
  const from = Math.max(item.start, laid.start);
  const to = Math.min(item.end, laid.start + laid.duration);
  if (to - from < 0.2) return { ok: false, error: "It overlaps the clip under it too briefly to follow." };
  const a = sourceTimeAt(laid, from);
  const b = sourceTimeAt(laid, Math.max(from, to - 1e-3));
  return { ok: true, laid, from, to, srcStart: Math.max(0, Math.min(a, b)), srcEnd: Math.min(src.duration, Math.max(a, b) + 0.05) };
}

/** The engine's samples as a path in source time. Lost samples hold the
 * nearest followed position (before it, or the first one). Null when too
 * little was followed. */
export function trackPath(r: TrackResult): ZoomPathPoint[] | null {
  const n = Math.min(r.times.length, r.cx.length, r.cy.length, r.ok.length);
  if (n === 0 || r.tracked < MIN_TRACKED) return null;
  const first = r.ok.findIndex(Boolean);
  if (first < 0) return null;
  const out: ZoomPathPoint[] = [];
  let last = { x: r.cx[first], y: r.cy[first] };
  for (let i = 0; i < n; i++) {
    if (r.ok[i]) last = { x: r.cx[i], y: r.cy[i] };
    out.push({ t: r.times[i], x: last.x, y: last.y });
  }
  return out;
}

/** The box the engine is asked to follow ([x, y, w, h], frame fractions):
 * a canvas rectangle (fractions) over the clip's picture at `t`. */
export function subjectBox(
  rect: { x: number; y: number; w: number; h: number },
  laid: LaidOutClip,
  src: MediaSource,
  t: number,
  project: Project,
  canvas: Size,
  camera = new CameraCache()
): [number, number, number, number] {
  const g = placeClip(laid, src, t, project, canvas, camera);
  const corners = [
    canvasToFrame(g, canvas, rect.x, rect.y),
    canvasToFrame(g, canvas, rect.x + rect.w, rect.y),
    canvasToFrame(g, canvas, rect.x, rect.y + rect.h),
    canvasToFrame(g, canvas, rect.x + rect.w, rect.y + rect.h),
  ];
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  const x0 = clamp(Math.min(...corners.map((c) => c.x)));
  const y0 = clamp(Math.min(...corners.map((c) => c.y)));
  const x1 = clamp(Math.max(...corners.map((c) => c.x)));
  const y1 = clamp(Math.max(...corners.map((c) => c.y)));
  // At least 2% of the frame each way, still inside it.
  const w = Math.max(0.02, x1 - x0);
  const h = Math.max(0.02, y1 - y0);
  return [Math.min(1 - w, x0), Math.min(1 - h, y0), Math.min(1, w), Math.min(1, h)];
}

/** Ramer-Douglas-Peucker on keyframe values: keeps the keyframes needed to
 * stay within `tol` of every sample when drawn straight between them. */
export function thinKeyframes(kfs: Keyframe[], tol = KEYFRAME_TOLERANCE): Keyframe[] {
  if (kfs.length <= 2) return kfs;
  const keep = new Uint8Array(kfs.length);
  keep[0] = keep[kfs.length - 1] = 1;
  const err = (a: Keyframe, b: Keyframe, p: Keyframe) => {
    const k = (p.t - a.t) / Math.max(1e-9, b.t - a.t);
    const lerp = (u: number, v: number) => u + (v - u) * k;
    return Math.max(
      Math.abs(lerp(a.x, b.x) - p.x),
      Math.abs(lerp(a.y, b.y) - p.y),
      Math.abs(lerp(a.scale, b.scale) - p.scale) / 10,
      Math.abs(lerp(a.rotation, b.rotation) - p.rotation) / 360,
      Math.abs(lerp(a.opacity, b.opacity) - p.opacity) / 10
    );
  };
  const stack: [number, number][] = [[0, kfs.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop()!;
    let worst = -1;
    let at = -1;
    for (let k = i + 1; k < j; k++) {
      const e = err(kfs[i], kfs[j], kfs[k]);
      if (e > worst) {
        worst = e;
        at = k;
      }
    }
    if (at >= 0 && worst > tol) {
      keep[at] = 1;
      stack.push([i, at], [at, j]);
    }
  }
  return kfs.filter((_, i) => keep[i]);
}

/** A layer's keyframes following `path` (the subject in `laid`'s source),
 * keeping the layer where it is now relative to the subject at `anchorT`.
 * Over the part the clip doesn't play the layer holds its first/last
 * tracked place. Its size, turn and opacity animation stay as they were. */
export function trackedLayerKeyframes(
  o: Overlay,
  laid: LaidOutClip,
  from: number,
  to: number,
  path: ZoomPathPoint[],
  anchorT: number,
  project: Project,
  sources: Record<string, MediaSource>,
  canvas: Size,
  camera = new CameraCache()
): Keyframe[] {
  const src = sources[laid.clip.sourceId];
  const at = (t: number): { g: ClipPlacement; p: { x: number; y: number } } => {
    const g = placeClip(laid, src, t, project, canvas, camera);
    return { g, p: frameToCanvas(g, canvas, ...xy(pathAt(path, g.s))) };
  };
  const anchor = Math.min(Math.max(anchorT, from), to - 1e-3);
  const now = overlayValues(o, anchor);
  const subj = at(anchor).p;
  const off = { x: now.x - subj.x, y: now.y - subj.y };

  const times: number[] = [];
  for (let t = from; t < to - 1e-6; t += SAMPLE_STEP) times.push(t);
  times.push(Math.max(from, to - 1e-3));
  // Existing keyframe times stay, so their size/turn/opacity values
  // survive; outside the followed part the layer holds its tracked place.
  for (const k of o.keyframes ?? []) times.push(o.start + k.t);
  times.sort((a, b) => a - b);

  const kfs: Keyframe[] = [];
  for (const t of times) {
    const { p } = at(Math.min(Math.max(t, from), to - 1e-3));
    const v = overlayValues(o, t);
    const k: Keyframe = { t: round(t - o.start), x: round(p.x + off.x), y: round(p.y + off.y), scale: v.scale, rotation: v.rotation, opacity: v.opacity, ease: "linear" };
    if (kfs.length && Math.abs(kfs[kfs.length - 1].t - k.t) < 1e-3) kfs[kfs.length - 1] = k;
    else kfs.push(k);
  }
  return thinKeyframes(kfs);
}

/** A privacy mask moving with `path`: put in video space on `laid`'s
 * source (where it is at `t`), following the subject's move from there. */
export function trackedMask(
  m: PrivacyMask,
  laid: LaidOutClip,
  path: ZoomPathPoint[],
  t: number,
  project: Project,
  sources: Record<string, MediaSource>,
  canvas: Size,
  current: { x: number; y: number; w: number; h: number },
  camera = new CameraCache()
): PrivacyMask {
  const src = sources[laid.clip.sourceId];
  const g = placeClip(laid, src, t, project, canvas, camera);
  let rect = { x: m.x, y: m.y, w: m.w, h: m.h };
  if (m.space !== "video" || m.sourceId !== laid.clip.sourceId) {
    // The rectangle it covers now, as a part of the source frame.
    const [x, y, w, h] = subjectBox(current, laid, src, t, project, canvas, camera);
    rect = { x, y, w, h };
  } else if (m.follow === "track" && m.track?.path.length) {
    // Re-followed: start from where it shows now.
    const p = pathAt(m.track.path, g.s);
    rect = { ...rect, x: m.x + p.x - m.track.ref.x, y: m.y + p.y - m.track.ref.y };
  }
  return { ...m, ...rect, space: "video", sourceId: laid.clip.sourceId, follow: "track", track: { path, ref: pathAt(path, g.s) } };
}

const xy = (p: { x: number; y: number }): [number, number] => [p.x, p.y];
const round = (v: number) => Math.round(v * 10000) / 10000;
