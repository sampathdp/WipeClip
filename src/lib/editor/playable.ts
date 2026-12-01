/** Videos the desktop app's WebView can't decode itself: on Windows, HEVC
 * without Microsoft's HEVC Video Extensions, and 10-bit HDR HEVC, which is
 * what many phones record by default. Instead of refusing them, the local
 * engine converts them once to a full-size H.264 copy (HDR tone mapped to
 * SDR) and the editor plays that copy (backend/app/pipeline/proxy.py,
 * make_playable). The source keeps pointing at the original file, which
 * the export reads; for HDR the export reads the same copy, so what plays
 * is what exports. The website has no engine and keeps the
 * "can't play this format" message.
 */

import { IS_DESKTOP } from "@/lib/platform";
import { matteUrl } from "@/lib/platform/media";
import { enginePlayable } from "@/lib/toolsApi";
import { matteInput, memoryKey, type MatteInput } from "./matte";
import { loadVideoMeta, type BrowserVideoMeta } from "./media";
import type { DiskMedia, MediaSource } from "./types";

export interface PlayableVideo {
  meta: BrowserVideoMeta;
  /** What the editor plays: `url` itself, or the engine's copy. */
  url: string;
  /** True when `url` is the engine's copy (MediaSource.playable). */
  playable: boolean;
}

/** The engine's input for a video being imported. */
export function playableInput(input: File | DiskMedia): MatteInput {
  return input instanceof File ? { key: memoryKey(input), file: input } : { path: input.path };
}

const isMediaError = (e: unknown) => e instanceof Error && e.message === "media_error";

/** Opens `url` (the video `input`) the way the editor will play it. If the
 * WebView can't decode it, the desktop app converts it first, calling
 * `onConvert` with 0..1 while it does (the first call means converting has
 * started). Rejects with "media_error" when it can't be played at all. */
export async function openPlayable(input: MatteInput, url: string, onConvert?: (progress: number) => void, signal?: AbortSignal): Promise<PlayableVideo> {
  try {
    return { meta: await loadVideoMeta(url), url, playable: false };
  } catch (e) {
    if (!IS_DESKTOP || !isMediaError(e)) throw e;
  }
  onConvert?.(0);
  const copy = await matteUrl(await enginePlayable(input, (v) => onConvert?.(v), signal));
  return { meta: await loadVideoMeta(copy), url: copy, playable: true };
}

const VIDEO_KINDS: ReadonlySet<MediaSource["kind"]> = new Set(["original", "cleaned", "layer", "take"]);

/** Points reopened sources that play through a copy (MediaSource.playable)
 * at that copy, made again if it was cleared from the cache. With `check`
 * (a project file, maybe made on another computer), every video is tried
 * first and only one the app can't decode gets a copy. Call once the disk
 * sources are linked. */
export async function restorePlayable(sources: MediaSource[], onConvert?: (progress: number) => void, check = false): Promise<void> {
  if (!IS_DESKTOP) return;
  for (const s of sources) {
    if (!VIDEO_KINDS.has(s.kind) || !s.url) continue;
    if (!s.playable) {
      if (!check) continue;
      try {
        await loadVideoMeta(s.url);
        continue;
      } catch (e) {
        if (!isMediaError(e)) continue; // left as it is; the preview reports it
      }
    }
    onConvert?.(0);
    const path = await enginePlayable(matteInput(s), (v) => onConvert?.(v));
    if (s.file) URL.revokeObjectURL(s.url);
    s.url = await matteUrl(path);
    s.playable = true;
  }
}

/** "Converting this video so it can play… 40%" */
export function convertingLabel(progress: number): string {
  return `Converting this video so it can play… ${Math.round(progress * 100)}%`;
}
