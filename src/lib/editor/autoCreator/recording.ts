/** A WipeClip screen recording as footage. Its microphone and system audio
 * are separate files beside the video (lib/recorder/format.ts): they're
 * lined up with the picture the way the editor does (importPlan.ts), mixed
 * for the analysis, and cut along with the clips in each project. Pure. */
import { alignRecording, type ImportedTrack } from "../../recorder/importPlan.ts";
import { newId } from "../timeline.ts";
import type { AudioClip, MediaSource } from "../types.ts";
import { RATE } from "./analysis.ts";
import type { Companion, Footage } from "./job.ts";

/** `screen` is the recording's video source; `others` may hold anything,
 * only its own recording's audio is taken. */
export function recordingFootage(screen: MediaSource, others: MediaSource[], name: string): Footage {
  const rec = screen.recording;
  if (!rec) return { source: screen, name };
  const own = [screen, ...others.filter((s) => s !== screen && s.recording?.folder === rec.folder)];
  const imported: ImportedTrack[] = own.flatMap((s) => {
    const track = rec.manifest.tracks.find((t) => t.kind === s.recording!.trackKind);
    return track ? [{ track, sourceId: s.id, duration: s.duration, width: s.width, height: s.height }] : [];
  });
  const companions: Companion[] = alignRecording(rec.manifest, imported).tracks.flatMap((t) => {
    const kind = t.track.kind;
    if (kind !== "microphone" && kind !== "system-audio") return [];
    const source = own.find((s) => s.id === t.sourceId)!;
    const speech = kind === "microphone";
    return [{ source, speech, label: speech ? "Microphone" : "System audio", start: t.track.startOffsetMs / 1000 }];
  });
  const region = rec.manifest.capture.region;
  return {
    source: screen,
    name,
    ...(companions.length ? { companions } : {}),
    ...(region ? { crop: { x: region.x, y: region.y, w: region.width, h: region.height } } : {}),
    ...(rec.manifest.tracks.some((t) => t.kind === "webcam" && t.bytes > 0)
      ? { note: "The webcam picture isn't added to these versions. Open the recording in the editor to use it." }
      : {}),
  };
}

/** The tracks as one sound on the video's time; null when none can be read. */
export async function mixCompanions(companions: Companion[], duration: number, decode: (s: MediaSource) => Promise<Float32Array | null>): Promise<Float32Array | null> {
  const mix = new Float32Array(Math.ceil(duration * RATE));
  let any = false;
  for (const c of companions) {
    const data = await decode(c.source);
    if (!data) continue;
    any = true;
    const at = Math.round(c.start * RATE);
    for (let i = Math.max(0, -at); i < data.length && i + at < mix.length; i++) mix[i + at] += data[i];
  }
  if (!any) return null;
  for (let i = 0; i < mix.length; i++) mix[i] = Math.max(-1, Math.min(1, mix[i]));
  return mix;
}

/** A stretch of one video on the timeline. */
export interface Placed {
  at: number;
  start: number;
  end: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
}

/** The audio clips that play under one stretch of the video. */
export function companionAudio(part: Placed, companions: Companion[]): AudioClip[] {
  return companions.flatMap((c) => {
    const from = Math.max(part.start, c.start);
    const to = Math.min(part.end, c.start + c.source.duration);
    if (to - from < 0.05) return [];
    return [
      {
        id: newId("aud"),
        sourceId: c.source.id,
        label: c.label,
        start: part.at + (from - part.start),
        offset: from - c.start,
        duration: to - from,
        volume: part.volume,
        fadeIn: part.fadeIn,
        fadeOut: part.fadeOut,
        muted: false,
        ...(c.speech ? { captions: "speech" as const } : {}),
      },
    ];
  });
}
