/** Moving footage between the main video track and the video layer rows
 * above it, so a project can be edited on several video tracks: a clip
 * lifted onto a row above (it keeps its place in time; the main track
 * closes up behind it) or a layer put down into the main track (at the
 * layer's start, cutting the clip there). Pure - see
 * tests/desktop/tracks.test.ts. */
import { isNeutralColor } from "./look.ts";
import { layout, newId, splitAt, type Layout } from "./timeline.ts";
import { newClip, type Clip, type Overlay, type Project } from "./types.ts";

export type TrackMove = { ok: true; project: Project; note?: string; id: string } | { ok: false; error: string };

/** Why a clip can't become a layer, or null. */
export function liftBlocker(c: Clip): string | null {
  if (c.freeze !== null) return "A freeze frame can't move to a layer row. Move the clip it came from instead.";
  if (c.reverse) return "A reversed clip can't move to a layer row.";
  if (c.speed !== 1 || c.ramp) return "Only clips at normal speed can move to a layer row. Set the speed to 1× first.";
  return null;
}

/** The clip as a full-frame video layer at the time it played, taken out of
 * the main track. `cover`: the layer's width filling the canvas (canvas
 * aspect / the source's). */
export function liftClipToLayer(project: Project, lay: Layout, clipId: string, sourceAspect: number, canvasAspect: number): TrackMove {
  const laid = lay.clips.find((c) => c.clip.id === clipId);
  if (!laid) return { ok: false, error: "That clip isn't on the timeline." };
  if (project.clips.length < 2) return { ok: false, error: "The main track needs at least one other clip." };
  const c = laid.clip;
  const blocked = liftBlocker(c);
  if (blocked) return { ok: false, error: blocked };
  const ratio = sourceAspect / canvasAspect;
  const layer: Overlay = {
    id: newId("ovl"),
    kind: "video",
    sourceId: c.sourceId,
    offset: c.start,
    volume: c.volume,
    start: laid.start,
    end: laid.start + laid.duration,
    x: 0.5,
    y: 0.5,
    width: Math.max(1, ratio),
    rotation: 0,
    opacity: 1,
    animIn: "none",
    animOut: "none",
    hidden: false,
    locked: false,
    ...(c.crop && (c.crop.x > 0 || c.crop.y > 0 || c.crop.w < 1 || c.crop.h < 1) ? { crop: c.crop } : {}),
  };
  const lost = !isNeutralColor(c.look) || !!c.keyframes?.length || !!c.mask;
  return {
    ok: true,
    id: layer.id,
    project: { ...project, clips: project.clips.filter((x) => x.id !== clipId), overlays: [...project.overlays, layer] },
    note: lost ? "Its filter, keyframes and mask stay with the main track's settings and aren't carried onto the layer." : undefined,
  };
}

/** The video layer as a clip in the main track, at the layer's start: the
 * clip playing there is cut, and the layer's clip goes in after its first
 * part (the rest moves later). */
export function dropLayerToMain(project: Project, fps: number, overlayId: string): TrackMove {
  const o = project.overlays.find((x) => x.id === overlayId);
  if (!o || o.kind !== "video") return { ok: false, error: "Only a video layer can go into the main track." };
  const clip: Clip = { ...newClip(newId("clip"), o.sourceId, o.offset, o.offset + (o.end - o.start)), volume: o.volume, ...(o.crop ? { crop: o.crop } : {}) };
  const without = { ...project, overlays: project.overlays.filter((x) => x.id !== overlayId) };
  const lay = layout(without, fps);
  let base = without;
  let index = without.clips.length;
  if (o.start < lay.total - 0.05) {
    const split = o.start > 0.05 ? splitAt(without, lay, o.start) : null;
    if (split) {
      base = split;
      const at = layout(split, fps).clips.findIndex((c) => c.start >= o.start - 1e-3);
      index = at < 0 ? split.clips.length : at;
    } else {
      index = lay.clips.findIndex((c) => c.start + c.duration / 2 > o.start);
      if (index < 0) index = without.clips.length;
    }
  }
  const clips = [...base.clips];
  clips.splice(index, 0, clip);
  return { ok: true, id: clip.id, project: { ...base, clips } };
}
