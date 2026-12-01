"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, downloadStock, searchStock, type StockItem, type StockKind } from "@/lib/toolsApi";

/** Elements > Stock: free stock videos and photos (src/lib/stock.ts).
 * Videos are added as a full-frame video layer at the playhead (a cutaway
 * over the main video), photos as an image layer. Each tile names its
 * creator. */
export function StockLibrary({ onAdd }: { onAdd: (file: File, item: StockItem) => Promise<void> | void }) {
  const [kind, setKind] = useState<StockKind>("video");
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<StockItem[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const run = useRef<AbortController | null>(null);

  /** Fetches a page; state changes only once it answers. */
  const fetchPage = useCallback(
    (page: number) => {
      run.current?.abort();
      const ctrl = new AbortController();
      run.current = ctrl;
      searchStock(kind, query, page, ctrl.signal)
        .then((res) => {
          setItems((cur) => (page === 1 ? res.items : [...cur, ...res.items]));
          setNext(res.next);
        })
        .catch((e) => {
          if ((e as Error)?.name === "AbortError") return;
          setError(e instanceof ApiError ? e.message : "The stock library couldn't be reached. Check your connection.");
          if (page === 1) setItems([]);
        })
        .finally(() => {
          if (run.current === ctrl) setLoading(false);
        });
      return ctrl;
    },
    [kind, query]
  );
  const start = fetchPage;

  useEffect(() => {
    const ctrl = fetchPage(1);
    return () => ctrl.abort();
  }, [fetchPage]);

  /** Loading state for a new search (kind or words). */
  const restart = () => {
    setLoading(true);
    setError(null);
    setItems([]);
    setNext(null);
  };

  const add = async (item: StockItem) => {
    setAdding(item.id);
    setError(null);
    try {
      await onAdd(await downloadStock(item), item);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "That item couldn't be added. Try again.");
    } finally {
      setAdding(null);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex gap-1" role="tablist" aria-label="Stock media type">
        {(["video", "photo"] as const).map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={kind === k}
            onClick={() => {
              if (k === kind) return;
              restart();
              setKind(k);
            }}
            className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${kind === k ? "border-accent/60 bg-accent/15 text-foreground" : "border-border bg-surface text-foreground"}`}
          >
            {k === "video" ? "Videos" : "Photos"}
          </button>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (draft.trim() === query) return;
          restart();
          setQuery(draft.trim());
        }}
      >
        <input
          type="search"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.stopPropagation()}
          placeholder={kind === "video" ? "Search videos: city, ocean, coffee…" : "Search photos: mountains, office…"}
          aria-label="Search stock media"
          className="w-full rounded-lg border border-border bg-surface px-2.5 py-2 text-xs text-foreground placeholder:text-muted focus:border-accent-2 focus:outline-none"
        />
      </form>
      {error && <p className="text-[11px] text-rose-500">{error}</p>}
      <div className="grid grid-cols-2 gap-1.5">
        {items.map((item) => (
          <StockTile key={`${item.kind}:${item.id}`} item={item} busy={adding === item.id} disabled={adding !== null} onAdd={() => void add(item)} />
        ))}
      </div>
      {!loading && !error && items.length === 0 && <p className="text-xs text-muted">Nothing found. Try another word.</p>}
      {loading && <p className="text-xs text-muted">Loading…</p>}
      {next && !loading && (
        <button
          type="button"
          onClick={() => {
            setLoading(true);
            setError(null);
            start(next);
          }} className="w-full rounded-lg border border-border py-1.5 text-xs font-semibold text-foreground hover:border-accent/40">
          Show more
        </button>
      )}
      <p className="text-[11px] text-muted">Free to use in your videos. Crediting the creator is appreciated.</p>
    </div>
  );
}

function StockTile({ item, busy, disabled, onAdd }: { item: StockItem; busy: boolean; disabled: boolean; onAdd: () => void }) {
  const [hover, setHover] = useState(false);
  const by = item.credit ? `${item.kind === "video" ? "Video" : "Photo"} by ${item.credit}` : "";
  return (
    <button
      type="button"
      onClick={onAdd}
      disabled={disabled}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      title={by ? `Add · ${by}` : "Add"}
      className="group relative aspect-video overflow-hidden rounded-lg border border-border bg-surface-2 transition hover:border-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-2 disabled:cursor-wait"
    >
      {hover && item.preview ? (
        <video src={item.preview} poster={item.thumb} autoPlay muted loop playsInline className="h-full w-full object-cover" />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={item.thumb} alt="" loading="lazy" className="h-full w-full object-cover" draggable={false} />
      )}
      {item.duration ? (
        <span className="absolute bottom-1 right-1 rounded bg-black/60 px-1 font-mono text-[9px] text-white">
          {Math.floor(item.duration / 60)}:{String(Math.round(item.duration % 60)).padStart(2, "0")}
        </span>
      ) : null}
      {by && <span className="absolute inset-x-0 bottom-0 hidden truncate bg-black/60 px-1 text-left text-[9px] text-white group-hover:block">{by}</span>}
      {busy && <span className="absolute inset-0 flex items-center justify-center bg-black/60 text-[11px] font-semibold text-white">Adding…</span>}
    </button>
  );
}
