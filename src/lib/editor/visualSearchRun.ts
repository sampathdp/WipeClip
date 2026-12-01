/** Runs a visual search (visualSearch.ts) with the engine on this machine:
 * embeds the frames it hasn't yet (kept for the session), embeds the
 * description, ranks. Shared by the Find panel and the assistant. */
import { decode } from "./recognition.ts";
import { matteInput } from "./matte.ts";
import type { Layout } from "./timeline.ts";
import type { MediaSource, Project } from "./types.ts";
import { QUERY_PREFIX, cachedEmbedding, rankMoments, sampleStep, searchSamples, storeEmbedding, timesBySource, type SearchResult } from "./visualSearch.ts";
import { engineRecognize, engineTextEmbed } from "../toolsApi.ts";

/** Frames the engine embeds per request (recognize.py MAX_TIMES). */
const BATCH = 300;

export type SearchStage = { stage: "download" | "frames"; value: number };

export async function findInVideo(
  query: string,
  ctx: { lay: Layout; project: Project; sources: Record<string, MediaSource> },
  onProgress: (p: SearchStage) => void = () => {},
  signal?: AbortSignal
): Promise<SearchResult[]> {
  const q = query.trim().slice(0, 180);
  if (!q) return [];
  const step = sampleStep(ctx.lay.total);
  const samples = searchSamples(ctx.lay, ctx.project, ctx.sources, step);
  if (samples.length === 0) return [];

  // The description first: it also downloads the models on first use.
  const [packed] = await engineTextEmbed([QUERY_PREFIX + q], (stage, value) => onProgress({ stage, value }), signal);
  const qv = decode(packed);

  const todo = [...timesBySource(samples)].map(([id, times]) => [id, times.filter((s) => cachedEmbedding(id, s) === undefined)] as const).filter(([, t]) => t.length);
  const total = todo.reduce((n, [, t]) => n + t.length, 0);
  let done = 0;
  for (const [id, times] of todo) {
    const src = ctx.sources[id];
    if (!src) continue;
    for (let i = 0; i < times.length; i += BATCH) {
      const batch = times.slice(i, i + BATCH);
      const got = await engineRecognize(
        matteInput(src),
        batch,
        (stage, value) => onProgress(stage === "download" ? { stage, value } : { stage: "frames", value: (done + value * batch.length) / Math.max(1, total) }),
        signal
      );
      batch.forEach((s, k) => storeEmbedding(id, s, got[k] ?? null));
      done += batch.length;
      onProgress({ stage: "frames", value: done / Math.max(1, total) });
    }
  }
  return rankMoments(samples, (x) => cachedEmbedding(x.sourceId, x.s), qv, step, ctx.lay.total);
}
