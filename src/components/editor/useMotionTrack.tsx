"use client";

/** Motion tracking in the editor (src/lib/editor/motionTrack.ts): a layer
 * or a privacy mask that moves with something in the video.
 *
 * A layer: "Track motion" asks for a box around the subject on the preview
 * (TrackPickLayer), the engine follows it through the clip under the layer,
 * and the layer gets keyframes that keep it beside the subject - one undo
 * step. A mask already covers its subject, so it's followed right away.
 * Desktop app only: the tracker runs in the engine on this computer. */
import { useCallback, useEffect, useRef, useState } from "react";
import { CameraCache } from "@/lib/editor/camera";
import type { Clock } from "@/lib/editor/clock";
import { matteInput } from "@/lib/editor/matte";
import { maskRect } from "@/lib/editor/masks";
import { subjectBox, trackPath, trackTarget, trackedLayerKeyframes, trackedMask } from "@/lib/editor/motionTrack";
import { PointerCache } from "@/lib/editor/pointer";
import { layout, sourceTimeAt, updateOverlay, type Layout } from "@/lib/editor/timeline";
import type { MediaSource, Overlay, PrivacyMask, Project } from "@/lib/editor/types";
import { IS_DESKTOP } from "@/lib/platform";
import { engineTrack } from "@/lib/toolsApi";

/** Longest stretch the engine follows at once (track.py MAX_SECONDS). */
const MAX_TRACK_SECONDS = 120;

type Rect = { x: number; y: number; w: number; h: number };

export interface MotionTrack {
  /** Tracking works here (desktop app). */
  available: boolean;
  /** The layer waiting for its subject box, or null. */
  picking: string | null;
  /** What's being followed now ("layer:<id>" / "mask:<id>"), or null. */
  busy: string | null;
  pickFor: (o: Overlay) => void;
  trackMask: (m: PrivacyMask) => void;
  cancel: () => void;
  /** The box picker, to render inside the preview while picking. */
  picker: React.ReactNode;
}

export function useMotionTrack({
  project,
  lay,
  sources,
  canvasSize,
  clock,
  apply,
  say,
}: {
  project: Project;
  lay: Layout;
  sources: Record<string, MediaSource>;
  canvasSize: { width: number; height: number };
  clock: Clock;
  apply: (fn: (p: Project) => Project) => void;
  say: (message: string) => void;
}): MotionTrack {
  const [picking, setPicking] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const live = useRef({ project, lay, sources, canvasSize });
  useEffect(() => {
    live.current = { project, lay, sources, canvasSize };
  }, [project, lay, sources, canvasSize]);
  useEffect(() => () => abort.current?.abort(), []);

  const cancel = useCallback(() => {
    setPicking(null);
    abort.current?.abort();
  }, []);

  /** Follows `rect` (canvas fractions) at time `t` through the clip under
   * `item`; the path in source time and the clip it's on, or null (said why). */
  const follow = useCallback(
    async (item: { start: number; end: number }, rect: Rect, t: number, key: string) => {
      const { project, lay, sources, canvasSize } = live.current;
      const target = trackTarget(lay, item, t, sources);
      if (!target.ok) {
        say(target.error);
        return null;
      }
      const src = sources[target.laid.clip.sourceId];
      const at = Math.min(Math.max(t, target.from), target.to - 1e-3);
      const box = subjectBox(rect, target.laid, src, at, project, canvasSize);
      let input: ReturnType<typeof matteInput>;
      try {
        input = matteInput(src);
      } catch {
        say("The video under it is missing.");
        return null;
      }
      abort.current?.abort();
      const ctrl = (abort.current = new AbortController());
      setBusy(key);
      try {
        const r = await engineTrack(input, target.srcStart, target.srcEnd, sourceTimeAt(target.laid, at), box, ctrl.signal);
        const path = trackPath(r);
        if (!path) {
          say("The subject was lost too soon to follow. Try a tighter box right around it, at a moment where it's clearly visible.");
          return null;
        }
        if (target.srcEnd - target.srcStart > MAX_TRACK_SECONDS) say("Followed the first 2 minutes; after that it holds its place. Split the layer to follow more.");
        else if (r.tracked < 0.9) say("Followed. Where the subject was lost it holds its last place - check the result.");
        return { path, clipId: target.laid.clip.id, from: target.from, to: target.to, at };
      } catch (e) {
        if (!(e instanceof DOMException && e.name === "AbortError")) say(e instanceof Error ? e.message : "The subject couldn't be followed.");
        return null;
      } finally {
        if (abort.current === ctrl) abort.current = null;
        setBusy(null);
      }
    },
    [say]
  );

  const trackLayer = useCallback(
    async (id: string, rect: Rect) => {
      setPicking(null);
      const o = live.current.project.overlays.find((x) => x.id === id);
      if (!o) return;
      const t = clock.get();
      const got = await follow(o, rect, t, `layer:${id}`);
      if (!got) return;
      apply((p) => {
        const cur = p.overlays.find((x) => x.id === id);
        const l = layout(p, live.current.lay.fps);
        const laid = l.clips.find((c) => c.clip.id === got.clipId);
        if (!cur || !laid) return p;
        const keyframes = trackedLayerKeyframes(cur, laid, got.from, got.to, got.path, got.at, p, live.current.sources, live.current.canvasSize);
        return updateOverlay(p, id, { keyframes });
      });
    },
    [apply, clock, follow]
  );

  const trackMask = useCallback(
    async (m: PrivacyMask) => {
      const { project, lay, sources, canvasSize } = live.current;
      const t = Math.min(Math.max(clock.get(), m.start), m.end - 1e-3);
      const caches = { camera: new CameraCache(), pointer: new PointerCache() };
      const rect = maskRect({ ...m, enabled: true }, t, lay, project, sources, canvasSize, caches);
      if (!rect) {
        say("Move the playhead to where the mask covers what it should follow.");
        return;
      }
      const got = await follow(m, rect, t, `mask:${m.id}`);
      if (!got) return;
      apply((p) => {
        const l = layout(p, live.current.lay.fps);
        const laid = l.clips.find((c) => c.clip.id === got.clipId);
        if (!laid) return p;
        return {
          ...p,
          masks: (p.masks ?? []).map((x) =>
            x.id === m.id ? trackedMask(x, laid, got.path, got.at, p, live.current.sources, live.current.canvasSize, rect) : x
          ),
        };
      });
    },
    [apply, clock, follow, say]
  );

  const picker = picking ? (
    <TrackPickLayer onPick={(r) => void trackLayer(picking, r)} onCancel={() => setPicking(null)} />
  ) : null;

  return {
    available: IS_DESKTOP,
    picking,
    busy,
    pickFor: (o) => {
      if (o.locked) {
        say("Unlock the layer first.");
        return;
      }
      setPicking(o.id);
    },
    trackMask: (m) => void trackMask(m),
    cancel,
    picker,
  };
}

/** Drag a box on the preview around what the layer should follow. */
function TrackPickLayer({ onPick, onCancel }: { onPick: (r: Rect) => void; onCancel: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onCancel]);
  const at = (e: React.PointerEvent) => {
    const b = ref.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - b.left) / b.width)), y: Math.min(1, Math.max(0, (e.clientY - b.top) / b.height)) };
  };
  const rect = drag && { x: Math.min(drag.x0, drag.x1), y: Math.min(drag.y0, drag.y1), w: Math.abs(drag.x1 - drag.x0), h: Math.abs(drag.y1 - drag.y0) };
  return (
    <div
      ref={ref}
      className="absolute inset-0 z-30 cursor-crosshair bg-black/30"
      onPointerDown={(e) => {
        e.stopPropagation();
        e.preventDefault();
        (e.target as Element).setPointerCapture(e.pointerId);
        const p = at(e);
        setDrag({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
      }}
      onPointerMove={(e) => {
        if (!drag) return;
        const p = at(e);
        setDrag({ ...drag, x1: p.x, y1: p.y });
      }}
      onPointerUp={() => {
        if (rect && rect.w > 0.01 && rect.h > 0.01) onPick(rect);
        setDrag(null);
      }}
    >
      <div className="pointer-events-none absolute left-1/2 top-2 -translate-x-1/2 rounded-lg bg-black/80 px-3 py-1.5 text-center text-xs text-white">
        Drag a box around what the layer should follow · Esc to cancel
      </div>
      {rect && (
        <div
          className="pointer-events-none absolute border-2 border-dashed border-accent-2 bg-accent-2/10"
          style={{ left: `${rect.x * 100}%`, top: `${rect.y * 100}%`, width: `${rect.w * 100}%`, height: `${rect.h * 100}%` }}
        />
      )}
      <button
        type="button"
        className="absolute bottom-2 right-2 rounded-lg bg-black/80 px-3 py-1 text-xs text-white hover:bg-black"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={onCancel}
      >
        Cancel
      </button>
    </div>
  );
}
