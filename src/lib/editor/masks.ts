/** Privacy masks: where each mask is on the canvas at a given time.
 * Pure and shared by the preview (PreviewPlayer draws them) and the export
 * (exportProject sends these rectangles; the backend blurs, pixelates or
 * fills exactly them) - see tests/desktop/tutorial.test.ts.
 *
 * A "video" mask is anchored to its source's frame, so it moves and scales
 * with the clip's crop, position and focus zoom; a "canvas" mask stays
 * put. "pointer" masks are centered on the recorded pointer; "track" masks
 * move with a subject followed through the video (motionTrack.ts). Rotated
 * clips get the mask's axis-aligned bounding box (it covers at least the
 * area).
 */
import { CameraCache, cameraCrop, evalCamera, visibleView } from "./camera.ts";
import { appliedZooms } from "./focusPrefs.ts";
import { clipTransformAt } from "./keyframes.ts";
import { PointerCache, pointerAt } from "./pointer.ts";
import { locate, sourceTimeAt, videoBox, type LaidOutClip, type Layout } from "./timeline.ts";
import type { Clip, Crop, MediaSource, PrivacyMask, Project, VideoTransform, ZoomPathPoint } from "./types.ts";

export interface CanvasRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface MaskCaches {
  camera: CameraCache;
  pointer: PointerCache;
}

const clampRect = (r: CanvasRect): CanvasRect | null => {
  const x0 = Math.max(0, r.x);
  const y0 = Math.max(0, r.y);
  const x1 = Math.min(1, r.x + r.w);
  const y1 = Math.min(1, r.y + r.h);
  return x1 - x0 > 1e-4 && y1 - y0 > 1e-4 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
};

/** Where a main-track clip's picture is on the canvas at timeline time `t`:
 * its source time, the visible part of the frame (crop and focus zoom), the
 * picture's box (canvas fractions) and its transform (keyframes included). */
export interface ClipPlacement {
  clip: Clip;
  s: number;
  crop: Crop;
  box: { w: number; h: number };
  tf: VideoTransform;
}

export function placeClip(
  laid: LaidOutClip,
  src: MediaSource,
  t: number,
  project: Project,
  canvas: { width: number; height: number },
  camera: CameraCache
): ClipPlacement {
  const clip = laid.clip;
  const s = sourceTimeAt(laid, Math.min(t, laid.start + laid.duration));
  const tf = clipTransformAt(clip, s);
  const box = videoBox({ ...clip, transform: tf }, src, canvas, project.canvas);
  const cam = camera.track(appliedZooms(project), clip, visibleView(box, clip.transform));
  const crop = cam ? cameraCrop(clip.crop, evalCamera(cam, s)) : clip.crop;
  return { clip, s, crop, box, tf };
}

/** A point of the source frame (fractions) on the canvas (fractions). */
export function frameToCanvas(g: ClipPlacement, canvas: { width: number; height: number }, px: number, py: number): { x: number; y: number } {
  const u = (px - g.crop.x) / g.crop.w;
  const v = (py - g.crop.y) / g.crop.h;
  const dx = (u - 0.5) * g.box.w * canvas.width;
  const dy = (v - 0.5) * g.box.h * canvas.height;
  const a = (g.tf.rotation * Math.PI) / 180;
  return {
    x: g.tf.x + (dx * Math.cos(a) - dy * Math.sin(a)) / canvas.width,
    y: g.tf.y + (dx * Math.sin(a) + dy * Math.cos(a)) / canvas.height,
  };
}

/** The inverse of frameToCanvas: a canvas point as a point of the frame. */
export function canvasToFrame(g: ClipPlacement, canvas: { width: number; height: number }, cx: number, cy: number): { x: number; y: number } {
  const ex = (cx - g.tf.x) * canvas.width;
  const ey = (cy - g.tf.y) * canvas.height;
  const a = (-g.tf.rotation * Math.PI) / 180;
  const dx = ex * Math.cos(a) - ey * Math.sin(a);
  const dy = ex * Math.sin(a) + ey * Math.cos(a);
  const u = dx / Math.max(1e-9, g.box.w * canvas.width) + 0.5;
  const v = dy / Math.max(1e-9, g.box.h * canvas.height) + 0.5;
  return { x: g.crop.x + u * g.crop.w, y: g.crop.y + v * g.crop.h };
}

/** A followed subject's position at source time `s`: straight between
 * samples, held before the first and after the last. */
export function pathAt(path: ZoomPathPoint[], s: number): { x: number; y: number } {
  if (s <= path[0].t || path.length === 1) return { x: path[0].x, y: path[0].y };
  let lo = 0;
  let hi = path.length - 1;
  if (s >= path[hi].t) return { x: path[hi].x, y: path[hi].y };
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (path[mid].t <= s) lo = mid;
    else hi = mid;
  }
  const a = path[lo];
  const b = path[hi];
  const k = (s - a.t) / Math.max(1e-9, b.t - a.t);
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
}

export function maskActive(m: PrivacyMask, t: number): boolean {
  return m.enabled && t >= m.start && t < m.end;
}

/** The mask's rectangle on the canvas at timeline time `t` (fractions),
 * or null when it isn't showing. */
export function maskRect(
  m: PrivacyMask,
  t: number,
  lay: Layout,
  project: Project,
  sources: Record<string, MediaSource>,
  canvas: { width: number; height: number },
  caches: MaskCaches
): CanvasRect | null {
  if (!maskActive(m, t)) return null;
  const loc = locate(lay, t);
  const laid = loc ? lay.clips[loc.primary.index] : undefined;
  const src = laid ? sources[laid.clip.sourceId] : undefined;

  // Geometry of the clip on screen right now.
  const place = () => (laid && src ? placeClip(laid, src, t, project, canvas, caches.camera) : null);
  const toCanvas = (g: ClipPlacement, px: number, py: number) => frameToCanvas(g, canvas, px, py);

  if (m.space === "canvas") {
    let { x, y } = m;
    if (m.follow === "pointer") {
      const g = place();
      const track = g ? caches.pointer.track(src, 0) : null;
      const p = g && track ? pointerAt(track, g.s) : null;
      if (!g || !p) return null; // nothing to follow here
      const c = toCanvas(g, p.x, p.y);
      x = c.x - m.w / 2;
      y = c.y - m.h / 2;
    }
    return clampRect({ x, y, w: m.w, h: m.h });
  }

  // Video space: only while its source is on screen.
  const g = place();
  if (!g || g.clip.sourceId !== m.sourceId) return null;
  let { x, y } = m;
  if (m.follow === "pointer") {
    const track = caches.pointer.track(src, 0);
    const p = track ? pointerAt(track, g.s) : null;
    if (!p) return null;
    x = p.x - m.w / 2;
    y = p.y - m.h / 2;
  } else if (m.follow === "track" && m.track?.path.length) {
    // The subject's move since the moment the mask was placed on it.
    const p = pathAt(m.track.path, g.s);
    x += p.x - m.track.ref.x;
    y += p.y - m.track.ref.y;
  }
  const corners = [
    toCanvas(g, x, y),
    toCanvas(g, x + m.w, y),
    toCanvas(g, x, y + m.h),
    toCanvas(g, x + m.w, y + m.h),
  ];
  const xs = corners.map((c) => c.x);
  const ys = corners.map((c) => c.y);
  // Also clip to the visible picture box (outside it the video isn't shown).
  const bx0 = g.tf.x - g.box.w / 2;
  const by0 = g.tf.y - g.box.h / 2;
  const r = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  const rot = g.tf.rotation % 360 !== 0;
  if (!rot) {
    const x0 = Math.max(r.x, bx0);
    const y0 = Math.max(r.y, by0);
    const x1 = Math.min(r.x + r.w, bx0 + g.box.w);
    const y1 = Math.min(r.y + r.h, by0 + g.box.h);
    if (x1 <= x0 || y1 <= y0) return null;
    return clampRect({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
  }
  return clampRect(r);
}

/** Export rows per mask: [t, x, y, w, h] at output frames where the
 * rectangle changes (w = 0 hides it), timeline time. */
export function maskRows(
  m: PrivacyMask,
  lay: Layout,
  project: Project,
  sources: Record<string, MediaSource>,
  canvas: { width: number; height: number },
  caches: MaskCaches = { camera: new CameraCache(), pointer: new PointerCache() }
): number[][] {
  const fps = lay.fps;
  const r4 = (v: number) => Math.round(v * 10000) / 10000;
  const rows: number[][] = [];
  let last = "";
  const f0 = Math.max(0, Math.floor(m.start * fps));
  const f1 = Math.min(Math.round(lay.total * fps), Math.ceil(m.end * fps));
  for (let f = f0; f < f1; f++) {
    const t = f / fps;
    const r = maskRect(m, t, lay, project, sources, canvas, caches);
    const row = r ? [r4(t), r4(r.x), r4(r.y), r4(r.w), r4(r.h)] : [r4(t), 0, 0, 0, 0];
    const key = row.slice(1).join(",");
    if (key !== last) {
      rows.push(row);
      last = key;
    }
  }
  return rows;
}
