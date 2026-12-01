/** Reframing gameplay for another shape (vertical, square, portrait): where
 * to put the crop in each clip, from the engine's action track
 * (backend/app/pipeline/gameplay.py: the center of what moves on screen,
 * with the camera's own movement and the HUD taken out). Pure - see
 * tests/desktop/reframe.test.ts.
 *
 * - follow: the crop follows the action like a slow camera operator - it
 *   waits until the action leaves the middle part of the crop (dead zone),
 *   then pans at a limited speed, along a smoothed path, never past the
 *   picture's edges. Written as the clip's own position keyframes, so it is
 *   edited and exported like any keyframed clip.
 * - steady: one fixed crop, centered on where the action mostly was.
 * - fit-blur / fit-color: no crop; the whole picture over a blurred copy or
 *   a color (set on the canvas).
 *
 * It never claims more than it measured: when there's too little action to
 * follow the crop stays steady (or centered), and when the action is wider
 * than the crop it stays steady on where most of it was - the result says
 * which, so the user can check those clips.
 */
import { centerOn } from "./creatorPresets.ts";
import { videoBox } from "./timeline.ts";
import type { Clip, Keyframe } from "./types.ts";

export type Framing = "follow" | "steady" | "fit-blur" | "fit-color";

export const FRAMING_LABELS: Record<Framing, string> = {
  follow: "Follow the action",
  steady: "Steady crop on the action",
  "fit-blur": "Whole picture, blurred background",
  "fit-color": "Whole picture, color background",
};

/** gameplay.py's per-sample action and its center (fractions of the frame). */
export interface ActionTrack {
  times: number[];
  action: number[];
  cx: number[];
  cy: number[];
  spread: number[];
}

/** A subject the user picked, followed by the engine (backend/app/pipeline/
 * track.py): its center per sample and whether it was tracked there. */
export interface SubjectTrack {
  times: number[];
  cx: number[];
  cy: number[];
  ok: boolean[];
}

/** A subject's track read as action at its center (none where it was lost,
 * so the crop holds there). */
export function subjectAsTrack(s: SubjectTrack): ActionTrack {
  return { times: s.times, cx: s.cx, cy: s.cy, action: s.ok.map((o) => (o ? 0.02 : 0)), spread: s.ok.map(() => 0.01) };
}

/** A fixed panel near a corner (a map, usually) among the HUD boxes
 * (gameplay.py hud): the largest whose center is in an outer third both
 * ways and that covers 0.5-15% of the frame; padded a little. Null when
 * there's none. */
export function cornerPanel(hud: [number, number, number, number][] | undefined): { x: number; y: number; w: number; h: number } | null {
  let best: [number, number, number, number] | null = null;
  for (const b of hud ?? []) {
    const [x, y, w, h] = b;
    const cx = x + w / 2;
    const cy = y + h / 2;
    const area = w * h;
    const corner = (cx < 1 / 3 || cx > 2 / 3) && (cy < 1 / 3 || cy > 2 / 3);
    if (corner && area >= 0.005 && area <= 0.15 && (!best || area > best[2] * best[3])) best = b;
  }
  if (!best) return null;
  const pad = 0.015;
  const r = (v: number) => Math.round(v * 10000) / 10000;
  const x = Math.max(0, best[0] - pad);
  const y = Math.max(0, best[1] - pad);
  return { x: r(x), y: r(y), w: r(Math.min(1, best[0] + best[2] + pad) - x), h: r(Math.min(1, best[1] + best[3] + pad) - y) };
}

/** A crop leaving out black bars (gameplay.py content box), or null when
 * there are none. */
export function barsCrop(content: [number, number, number, number] | undefined): { x: number; y: number; w: number; h: number } | null {
  if (!content) return null;
  const [x, y, w, h] = content;
  return w < 0.999 || h < 0.999 ? { x, y, w, h } : null;
}

export interface ClipFraming {
  x: number;
  y: number;
  keyframes?: Keyframe[];
  /** follow: keyframed; steady: fixed on the action; wide: fixed, the action
   * was wider than the crop; center: nothing to follow; whole: no crop. */
  mode: "follow" | "steady" | "wide" | "center" | "whole";
}

/** Action (gameplay.py action, 0..1) below this is noise. */
export const ACTIVE = 0.004;
/** Part of the crop the action may move in before the crop follows. */
const DEAD_ZONE = 0.12;
/** Fastest pan, in crop widths a second. */
const MAX_SPEED = 0.6;
/** Smoothing of the target path (seconds). */
const TAU = 1.0;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function weightedMedian(values: number[], weights: number[]): number {
  const order = values.map((v, i) => [v, weights[i]] as const).sort((a, b) => a[0] - b[0]);
  const total = order.reduce((s, [, w]) => s + w, 0);
  let acc = 0;
  for (const [v, w] of order) {
    acc += w;
    if (acc >= total / 2) return v;
  }
  return order.length ? order[order.length - 1][0] : 0.5;
}

/** Ramer-Douglas-Peucker on (t, v): the fewest points that stay within
 * `tol` of the path. */
function simplify(pts: { t: number; v: number }[], tol: number): { t: number; v: number }[] {
  if (pts.length <= 2) return pts;
  const [a, b] = [pts[0], pts[pts.length - 1]];
  let worst = -1;
  let far = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i];
    const k = b.t === a.t ? 0 : (p.t - a.t) / (b.t - a.t);
    const d = Math.abs(p.v - (a.v + k * (b.v - a.v)));
    if (d > far) {
      far = d;
      worst = i;
    }
  }
  if (far <= tol) return [a, b];
  return [...simplify(pts.slice(0, worst + 1), tol).slice(0, -1), ...simplify(pts.slice(worst), tol)];
}

/** The crop's path along one axis: the action's position `u` (0..1 of the
 * frame) at times `ts`, as the crop window's center, `visible` wide. */
export function cropPath(ts: number[], u: number[], visible: number): number[] {
  const n = ts.length;
  if (!n) return [];
  const half = visible / 2;
  // Median of 5 against single-sample jumps, then smoothing both ways.
  const med = u.map((_, i) => {
    const w = u.slice(Math.max(0, i - 2), Math.min(n, i + 3)).sort((a, b) => a - b);
    return w[Math.floor(w.length / 2)];
  });
  const fwd = [...med];
  for (let i = 1; i < n; i++) fwd[i] = fwd[i - 1] + (1 - Math.exp(-(ts[i] - ts[i - 1]) / TAU)) * (med[i] - fwd[i - 1]);
  const both = [...fwd];
  for (let i = n - 2; i >= 0; i--) both[i] = both[i + 1] + (1 - Math.exp(-(ts[i + 1] - ts[i]) / TAU)) * (fwd[i] - both[i + 1]);
  // A lazy camera: stays put while the target is near the middle, then
  // catches up at a limited speed.
  const out: number[] = new Array(n);
  let cam = clamp(both[0], half, 1 - half);
  for (let i = 0; i < n; i++) {
    const dt = i ? ts[i] - ts[i - 1] : 0;
    const d = both[i] - cam;
    const dead = visible * DEAD_ZONE;
    if (Math.abs(d) > dead) cam += Math.sign(d) * Math.min(Math.abs(d) - dead, MAX_SPEED * visible * dt);
    cam = clamp(cam, half, 1 - half);
    out[i] = cam;
  }
  return out;
}

/** Where `clip` (of a `src`-sized video) sits on a `canvas`-sized canvas
 * filled edge to edge, from its part of `track`. */
export function frameClip(clip: Clip, src: { width: number; height: number }, canvas: { width: number; height: number }, track: ActionTrack | null, framing: Framing): ClipFraming {
  if (framing === "fit-blur" || framing === "fit-color") return { x: 0.5, y: 0.5, mode: "whole" };
  const box = videoBox(clip, src, canvas, { fit: "fill" });
  const horizontal = box.w > 1.001;
  const vertical = box.h > 1.001;
  if (!horizontal && !vertical) return { x: 0.5, y: 0.5, mode: "whole" };
  const size = horizontal ? box.w : box.h;
  const visible = 1 / size;
  const lo = Math.min(clip.start, clip.end);
  const hi = Math.max(clip.start, clip.end);
  const ts: number[] = [];
  const us: number[] = [];
  const ws: number[] = [];
  const onPos: number[] = [];
  const spreads: number[] = [];
  let last: number | null = null;
  let active = 0;
  if (track) {
    const crop = horizontal ? { a: clip.crop.x, s: clip.crop.w } : { a: clip.crop.y, s: clip.crop.h };
    for (let i = 0; i < track.times.length; i++) {
      const t = track.times[i];
      if (t < lo || t > hi) continue;
      const on = track.action[i] >= ACTIVE;
      const raw = horizontal ? track.cx[i] : track.cy[i];
      const pos = clamp((raw - crop.a) / Math.max(0.01, crop.s), 0, 1);
      if (on) {
        active++;
        last = pos;
        ws.push(track.action[i] - ACTIVE + 1e-4);
        onPos.push(pos);
        spreads.push(track.spread[i]);
      }
      ts.push(t);
      us.push(on ? pos : (last ?? NaN));
    }
  }
  const place = (u: number) => {
    const c = centerOn(u, size);
    return horizontal ? { x: c, y: clip.transform.y } : { x: clip.transform.x, y: c };
  };
  if (active < 3 || active < 0.3 * ts.length) return { ...place(0.5), mode: "center" };
  // Samples before the first active one take its position.
  const first = us.find((v) => !Number.isNaN(v))!;
  for (let i = 0; i < us.length && Number.isNaN(us[i]); i++) us[i] = first;
  const center = weightedMedian(onPos, ws);
  const typicalSpread = [...spreads].sort((a, b) => a - b)[Math.floor(spreads.length / 2)];
  if (typicalSpread > visible * 0.45) return { ...place(center), mode: "wide" };
  if (framing === "steady") return { ...place(center), mode: "steady" };
  const path = cropPath(ts, us, visible);
  const range = Math.max(...path) - Math.min(...path);
  if (range < visible * 0.04) return { ...place(center), mode: "steady" };
  const pts = simplify(
    path.map((v, i) => ({ t: ts[i], v })),
    visible * 0.02
  );
  // At least half a second between keyframes, and one at each end of the clip.
  const kept: { t: number; v: number }[] = [];
  for (const p of pts) if (!kept.length || p.t - kept[kept.length - 1].t >= 0.5) kept.push(p);
  const r = (v: number) => Math.round(v * 10000) / 10000;
  const keyframes: Keyframe[] = kept.map((p) => {
    const at = place(p.v);
    return { t: r(p.t), x: r(at.x), y: r(at.y), scale: clip.transform.scale, rotation: clip.transform.rotation, opacity: 1, ease: "smooth" };
  });
  // One at each end of the clip: the nearest one moves there when it is
  // closer than half a second, else a copy of it is added.
  const ends = (at: number, i: number, add: (k: Keyframe) => void) => {
    const k = keyframes[i];
    if (Math.abs(k.t - at) <= 0.01) return;
    if (Math.abs(k.t - at) < 0.5 && keyframes.length > 1) keyframes[i] = { ...k, t: r(at) };
    else add({ ...k, t: r(at) });
  };
  ends(lo, 0, (k) => keyframes.unshift(k));
  ends(hi, keyframes.length - 1, (k) => keyframes.push(k));
  return { ...place(path[0]), keyframes, mode: "follow" };
}
