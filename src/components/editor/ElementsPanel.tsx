"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { SHAPE_LABELS, defaultShape, drawShape, shapeCanvasSize } from "@/lib/editor/shapes";
import { STICKER_CATEGORIES, STICKERS, stickerThumbSrc, type StickerCategory, type StickerDef } from "@/lib/editor/stickers";
import type { ShapeType } from "@/lib/editor/types";
import type { StockItem } from "@/lib/toolsApi";
import { Hint, PanelShell } from "./Inspector";
import { StockLibrary } from "./StockLibrary";
import { CanvasIcon, ImageIcon, SearchIcon, VideoLayerIcon } from "./icons";

/** The Elements library, laid out like a sticker browser: a category list
 * down the left, a grid of what's in it on the right, and one search box
 * over everything. Every item is added at the playhead. */

type Category = "recent" | "media" | "stock" | "shapes" | `sticker:${StickerCategory}`;
type Recent = { kind: "sticker"; id: string } | { kind: "shape"; type: ShapeType };

const RECENT_KEY = "wipeclip.recentElements";
const MAX_RECENT = 12;
const SHAPE_TYPES = Object.keys(SHAPE_LABELS) as ShapeType[];
const SHAPE_HINTS: Record<ShapeType, string> = {
  arrow: "Rotate it to point at anything",
  circle: "Circle something on screen",
  rect: "Frame an area",
  step: "1, 2, 3: numbers count up by themselves",
  callout: "A speech box with your text",
  outline: "A glowing frame around an area",
};

// The category the panel was last on, kept for the browser session.
const CATEGORY_KEY = "wipeclip.elementsCategory";
function readLastCategory(): Category | null {
  try {
    return typeof window === "undefined" ? null : (sessionStorage.getItem(CATEGORY_KEY) as Category | null);
  } catch {
    return null;
  }
}

function readRecent(): Recent[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((r) => (r?.kind === "sticker" && STICKERS.some((s) => s.id === r.id)) || (r?.kind === "shape" && r.type in SHAPE_LABELS)) : [];
  } catch {
    return [];
  }
}

const sameRecent = (a: Recent, b: Recent) => a.kind === b.kind && (a.kind === "sticker" ? a.id === (b as typeof a).id : a.type === (b as typeof a).type);

/** An annotation shape drawn the way it will look on the video. */
function ShapeThumb({ type }: { type: ShapeType }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    const s = defaultShape(type, 1);
    const size = shapeCanvasSize(s);
    const k = 96 / Math.max(size.width, size.height);
    c.width = Math.round(size.width * k);
    c.height = Math.round(size.height * k);
    ctx.clearRect(0, 0, c.width, c.height);
    drawShape(ctx, s, c.width, c.height);
  }, [type]);
  return <canvas ref={ref} aria-hidden className="max-h-full max-w-full" />;
}

function Tile({ label, title, onClick, children }: { label: string; title?: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      title={title ?? `Add ${label}`}
      aria-label={`Add ${label}`}
      onClick={onClick}
      className="group flex aspect-square items-center justify-center rounded-lg border border-border bg-surface p-1.5 transition hover:border-accent/40 hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-2"
    >
      <span className="flex h-full w-full items-center justify-center transition group-hover:scale-105">{children}</span>
    </button>
  );
}

/** CSS versions of the repeating motions (timeline.ts LOOPS) for the
 * animated stickers' tiles. */
const LOOP_CSS = `
@keyframes wc-pulse { 0%,100% { transform: scale(1) } 25% { transform: scale(1.08) } 75% { transform: scale(0.92) } }
@keyframes wc-heartbeat { 0%,20%,40%,100% { transform: scale(1) } 10% { transform: scale(1.12) } 32% { transform: scale(1.07) } }
@keyframes wc-float { 0%,100% { transform: translateY(0) } 25% { transform: translateY(-8%) } 75% { transform: translateY(8%) } }
@keyframes wc-wiggle { 0%,100% { transform: rotate(0) } 25% { transform: rotate(7deg) } 75% { transform: rotate(-7deg) } }
@keyframes wc-swing { 0%,100% { transform: rotate(0) } 25% { transform: rotate(15deg) } 75% { transform: rotate(-15deg) } }
@keyframes wc-spin { to { transform: rotate(360deg) } }
@media (prefers-reduced-motion: reduce) { .wc-loop { animation: none !important } }
`;
const LOOP_STYLE: Record<string, string> = {
  pulse: "wc-pulse 1s ease-in-out infinite",
  heartbeat: "wc-heartbeat 0.9s linear infinite",
  float: "wc-float 2s ease-in-out infinite",
  wiggle: "wc-wiggle 0.5s ease-in-out infinite",
  swing: "wc-swing 1.6s ease-in-out infinite",
  spin: "wc-spin 3s linear infinite",
};

function StickerTile({ s, onAdd }: { s: StickerDef; onAdd: () => void }) {
  const thumb = stickerThumbSrc(s);
  const animation = s.loop ? LOOP_STYLE[s.loop] : undefined;
  return (
    <Tile label={`${s.label} sticker`} title={`Add ${s.label}`} onClick={onAdd}>
      <span className="wc-loop flex h-full w-full items-center justify-center" style={animation ? { animation } : undefined}>
        {thumb ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={thumb} alt="" className="max-h-full max-w-full object-contain" draggable={false} />
        ) : (
          <span className="text-2xl leading-none">{s.kind === "emoji" ? s.char : ""}</span>
        )}
      </span>
    </Tile>
  );
}

function ShapeTile({ type, onAdd }: { type: ShapeType; onAdd: () => void }) {
  return (
    <Tile label={SHAPE_LABELS[type]} title={`${SHAPE_LABELS[type]}: ${SHAPE_HINTS[type]}`} onClick={onAdd}>
      <ShapeThumb type={type} />
    </Tile>
  );
}

function MediaCard({ icon, title, hint, onClick }: { icon: ReactNode; title: string; hint: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-3 rounded-lg border border-border bg-surface p-2.5 text-left transition hover:border-accent/40 hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-2"
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-accent/10 text-accent dark:text-accent-light">{icon}</span>
      <span className="min-w-0">
        <span className="block text-xs font-semibold text-foreground">{title}</span>
        <span className="block text-[11px] leading-snug text-muted">{hint}</span>
      </span>
    </button>
  );
}

const Heading = ({ children }: { children: ReactNode }) => <p className="mb-2.5 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-muted/80 after:h-px after:flex-1 after:bg-border">{children}</p>;

export function ElementsPanel({
  onAddSticker,
  onAddShape,
  onUploadImage,
  onUploadVideo,
  onOpenLayout,
  onAddStock,
  onClose,
}: {
  /** Adds a free stock video or photo (Elements > Stock); absent = hidden. */
  onAddStock?: (file: File, item: StockItem) => Promise<void> | void;
  onAddSticker: (id: string) => void;
  onAddShape: (type: ShapeType) => void;
  onUploadImage: (file: File) => void;
  onUploadVideo: (file: File) => void;
  /** Opens the split-screen layouts. */
  onOpenLayout: () => void;
  onClose: () => void;
}) {
  const imageInput = useRef<HTMLInputElement>(null);
  const videoInput = useRef<HTMLInputElement>(null);
  // The panel only opens on a click, so it never renders on the server.
  const [recent, setRecent] = useState<Recent[]>(() => (typeof window === "undefined" ? [] : readRecent()));
  const [category, setCategoryState] = useState<Category>(() => readLastCategory() ?? (recent.length ? "recent" : "sticker:emoji"));
  const [query, setQuery] = useState("");
  const setCategory = (c: Category) => {
    try {
      sessionStorage.setItem(CATEGORY_KEY, c);
    } catch {
      // Not kept: the panel opens on the default next time.
    }
    setCategoryState(c);
    setQuery("");
  };

  const remember = (item: Recent) => {
    const next = [item, ...recent.filter((r) => !sameRecent(r, item))].slice(0, MAX_RECENT);
    setRecent(next);
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {
      // Private mode: recents just aren't kept.
    }
  };
  const addSticker = (id: string) => {
    onAddSticker(id);
    remember({ kind: "sticker", id });
  };
  const addShape = (type: ShapeType) => {
    onAddShape(type);
    remember({ kind: "shape", type });
  };

  const nav: { id: Category; label: string }[] = [
    ...(recent.length ? [{ id: "recent" as const, label: "Recent" }] : []),
    { id: "media", label: "Media" },
    ...(onAddStock ? [{ id: "stock" as const, label: "Stock" }] : []),
    { id: "shapes", label: "Shapes" },
    ...STICKER_CATEGORIES.map((c) => ({ id: `sticker:${c.key}` as const, label: c.label })),
  ];
  const active = nav.some((n) => n.id === category) ? category : "sticker:emoji";

  const q = query.trim().toLowerCase();
  const results = useMemo(() => {
    if (!q) return null;
    const catLabel = (k: StickerCategory) => STICKER_CATEGORIES.find((c) => c.key === k)?.label.toLowerCase() ?? "";
    return {
      shapes: SHAPE_TYPES.filter((t) => SHAPE_LABELS[t].toLowerCase().includes(q) || "shape".includes(q) || SHAPE_HINTS[t].toLowerCase().includes(q)),
      stickers: STICKERS.filter((s) => s.label.toLowerCase().includes(q) || catLabel(s.category).includes(q) || (s.kind === "emoji" && s.char === query.trim())),
      media: (["video", "image", "picture", "pip", "layer", "upload", "photo", "logo", "split", "screen"] as const).some((w) => w.includes(q) || q.includes(w)),
    };
  }, [q, query]);

  const grid = "grid grid-cols-3 gap-1.5";
  const media = (
    <div className="space-y-2">
      <MediaCard icon={<VideoLayerIcon width={18} height={18} />} title="Video layer" hint="A second video over the main one (picture in picture)" onClick={() => videoInput.current?.click()} />
      <MediaCard icon={<ImageIcon width={18} height={18} />} title="Image" hint="PNG, JPG or WebP: a logo, photo or screenshot" onClick={() => imageInput.current?.click()} />
      <MediaCard icon={<CanvasIcon width={18} height={18} />} title="Split screen" hint="Side by side, grids and picture-in-picture layouts" onClick={onOpenLayout} />
    </div>
  );

  let body: ReactNode;
  if (results) {
    const none = !results.media && results.shapes.length === 0 && results.stickers.length === 0;
    body = (
      <div className="space-y-4">
        {results.media && (
          <div>
            <Heading>Media</Heading>
            {media}
          </div>
        )}
        {results.shapes.length > 0 && (
          <div>
            <Heading>Shapes</Heading>
            <div className={grid}>
              {results.shapes.map((t) => (
                <ShapeTile key={t} type={t} onAdd={() => addShape(t)} />
              ))}
            </div>
          </div>
        )}
        {results.stickers.length > 0 && (
          <div>
            <Heading>Stickers</Heading>
            <div className={grid}>
              {results.stickers.map((s) => (
                <StickerTile key={s.id} s={s} onAdd={() => addSticker(s.id)} />
              ))}
            </div>
          </div>
        )}
        {none && <Hint>Nothing called &ldquo;{query.trim()}&rdquo;. Try arrow, heart, star, subscribe or new.</Hint>}
      </div>
    );
  } else if (active === "recent") {
    body = (
      <div className={grid}>
        {recent.map((r) => {
          if (r.kind === "shape") return <ShapeTile key={`sh:${r.type}`} type={r.type} onAdd={() => addShape(r.type)} />;
          const s = STICKERS.find((x) => x.id === r.id);
          return s ? <StickerTile key={s.id} s={s} onAdd={() => addSticker(s.id)} /> : null;
        })}
      </div>
    );
  } else if (active === "media") {
    body = media;
  } else if (active === "stock" && onAddStock) {
    body = <StockLibrary onAdd={onAddStock} />;
  } else if (active === "shapes") {
    body = (
      <>
        <div className={grid}>
          {SHAPE_TYPES.map((t) => (
            <ShapeTile key={t} type={t} onAdd={() => addShape(t)} />
          ))}
        </div>
        <Hint className="mt-3">Shapes are editable: pick one on the video to change its color, size, number or text.</Hint>
      </>
    );
  } else {
    const key = active.slice(8) as StickerCategory;
    body = (
      <div className={grid}>
        {STICKERS.filter((s) => s.category === key).map((s) => (
          <StickerTile key={s.id} s={s} onAdd={() => addSticker(s.id)} />
        ))}
      </div>
    );
  }

  return (
    <PanelShell title="Elements" onClose={onClose}>
      <style>{LOOP_CSS}</style>
      <input
        ref={videoInput}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onUploadVideo(f);
          e.target.value = "";
        }}
      />
      <input
        ref={imageInput}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onUploadImage(f);
          e.target.value = "";
        }}
      />
      <label className="relative mb-3 block">
        <SearchIcon width={14} height={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Escape") setQuery("");
          }}
          placeholder="Search stickers, shapes, media"
          aria-label="Search elements"
          className="w-full rounded-lg border border-border bg-surface py-2 pl-8 pr-2 text-xs text-foreground placeholder:text-muted focus:border-accent-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-2/40"
        />
      </label>
      <div className="flex gap-2">
        {!results && (
          <nav aria-label="Element categories" className="sticky top-0 flex w-[4.75rem] shrink-0 flex-col gap-0.5 self-start">
            {nav.map((n) => (
              <button
                key={n.id}
                type="button"
                aria-current={active === n.id ? "true" : undefined}
                onClick={() => setCategory(n.id)}
                className={`truncate rounded-md px-2 py-1.5 text-left text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-2 ${
                  active === n.id ? "bg-accent/15 text-accent dark:text-accent-light" : "text-muted hover:bg-surface-3 hover:text-foreground"
                }`}
              >
                {n.label}
              </button>
            ))}
          </nav>
        )}
        <div className="min-w-0 flex-1">{body}</div>
      </div>
      <Hint className="mt-4">Added at the playhead. Drag it on the video to place it; drag its edges on the timeline to change how long it shows.</Hint>
    </PanelShell>
  );
}
