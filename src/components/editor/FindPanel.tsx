"use client";

/** Find: search the edit for what you describe (visualSearch.ts), on this
 * computer. Results jump the playhead there, drop a marker or select the
 * moment as the in/out range. */
import { useEffect, useRef, useState } from "react";
import { matteInput } from "@/lib/editor/matte";
import { formatTime, type Layout } from "@/lib/editor/timeline";
import type { MediaSource, Project } from "@/lib/editor/types";
import type { SearchResult } from "@/lib/editor/visualSearch";
import { findInVideo, type SearchStage } from "@/lib/editor/visualSearchRun";
import { engineGameplayThumbnails, engineSearchStatus } from "@/lib/toolsApi";
import { ActionButton, Hint, PanelShell } from "./Inspector";

const EXAMPLES = ["a dog", "someone laughing", "a car at night", "a beach at sunset", "text on a screen"];

export function FindPanel({
  lay,
  project,
  sources,
  onSeek,
  onMark,
  onSelectRange,
  onClose,
}: {
  lay: Layout;
  project: Project;
  sources: Record<string, MediaSource>;
  onSeek: (t: number) => void;
  onMark: (t: number, label: string) => void;
  onSelectRange: (from: number, to: number) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<SearchStage | null>(null);
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [searched, setSearched] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [download, setDownload] = useState<number | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => {
    void engineSearchStatus().then((s) => setDownload(s && !s.ready ? s.sizeMb : null));
    return () => abort.current?.abort();
  }, []);

  const run = async (q: string) => {
    if (!q.trim() || busy) return;
    abort.current?.abort();
    const ctrl = (abort.current = new AbortController());
    setError(null);
    setBusy({ stage: "frames", value: 0 });
    try {
      const found = await findInVideo(q, { lay, project, sources }, setBusy, ctrl.signal);
      setResults(found);
      setSearched(q.trim());
      setDownload(null);
      // Small frames of the results, per source.
      const bySource = new Map<string, SearchResult[]>();
      for (const r of found) bySource.set(r.sourceId, [...(bySource.get(r.sourceId) ?? []), r]);
      for (const [id, rs] of bySource) {
        const src = sources[id];
        if (!src) continue;
        const pics = await engineGameplayThumbnails(matteInput(src), rs.map((r) => r.peakSource), ctrl.signal, 160).catch(() => []);
        setThumbs((t) => ({ ...t, ...Object.fromEntries(rs.flatMap((r, i) => (pics[i] ? [[`${id}|${r.peakSource}`, pics[i]!]] : []))) }));
      }
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) setError(e instanceof Error ? e.message : "The search couldn't run.");
    } finally {
      if (abort.current === ctrl) abort.current = null;
      setBusy(null);
    }
  };

  const pct = (v: number) => `${Math.round(v * 100)}%`;
  return (
    <PanelShell title="Find in the video" onClose={onClose}>
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          void run(query);
        }}
      >
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Describe what to find, e.g. a dog on the beach"
          maxLength={180}
          aria-label="What to find"
          className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm"
        />
        <div className="flex gap-2">
          <button type="submit" disabled={!query.trim() || !!busy} className="btn-primary flex-1 rounded-xl py-2 text-xs font-semibold disabled:opacity-50">
            {busy ? "Searching…" : "Search"}
          </button>
          {busy && (
            <button type="button" onClick={() => abort.current?.abort()} className="rounded-lg border border-border px-3 text-xs hover:border-accent/40">
              Cancel
            </button>
          )}
        </div>
      </form>
      {busy && (
        <p className="mt-2 text-[11px] text-muted" role="status">
          {busy.stage === "download" ? `Downloading the search model (first time only)… ${pct(busy.value)}` : `Looking through the video… ${pct(busy.value)}`}
        </p>
      )}
      {!busy && download !== null && (
        <Hint className="mt-2">The first search downloads a {download} MB search model. Everything runs on this computer; nothing is uploaded.</Hint>
      )}
      {error && (
        <p className="mt-2 rounded-lg border border-red-500/40 bg-red-500/5 p-2 text-[11px] text-red-600 dark:text-red-400" role="alert">
          {error}
        </p>
      )}
      {!results && !busy && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {EXAMPLES.map((x) => (
            <button key={x} type="button" onClick={() => setQuery(x)} className="rounded-full border border-border px-2 py-0.5 text-[11px] text-muted hover:border-accent/40">
              {x}
            </button>
          ))}
        </div>
      )}
      {results && !busy && (
        <div className="mt-3 space-y-2">
          <Hint>
            {results.length === 0
              ? "Nothing to search yet: add some video first."
              : results.every((r) => r.strength === "weak")
                ? `Nothing clearly shows “${searched}”. The closest frames:`
                : `Moments that show “${searched}”, best first:`}
          </Hint>
          <ul className="space-y-1.5">
            {results.map((r) => {
              const pic = thumbs[`${r.sourceId}|${r.peakSource}`];
              return (
                <li key={`${r.start}-${r.peak}`} className="flex items-center gap-2 rounded-lg border border-border p-1.5">
                  <button type="button" onClick={() => onSeek(r.peak)} className="shrink-0" title="Go there">
                    {pic ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={pic} alt="" className="h-12 w-20 rounded object-cover" />
                    ) : (
                      <span className="block h-12 w-20 rounded bg-surface-3" />
                    )}
                  </button>
                  <div className="min-w-0 flex-1">
                    <button type="button" onClick={() => onSeek(r.peak)} className="text-xs font-semibold text-foreground hover:underline">
                      {formatTime(r.start)} – {formatTime(r.end)}
                    </button>
                    <p className="text-[10px] text-muted">{r.strength === "strong" ? "Clear match" : r.strength === "good" ? "Likely match" : "Closest guess"}</p>
                  </div>
                  <ActionButton onClick={() => onMark(r.peak, searched)} title="Drop a marker here">
                    Mark
                  </ActionButton>
                  <ActionButton onClick={() => onSelectRange(r.start, r.end)} title="Select this moment as the in/out range, to cut, loop or export it">
                    Select
                  </ActionButton>
                </li>
              );
            })}
          </ul>
          <Hint>Short English descriptions of what can be seen work best.</Hint>
        </div>
      )}
    </PanelShell>
  );
}
