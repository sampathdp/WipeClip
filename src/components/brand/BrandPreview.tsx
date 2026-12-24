"use client";

/** What a kit looks like: it is applied to a sample project by the same
 * code that applies it to a real one, and the layers are drawn from the
 * same pictures the editor shows and the export uses. Animations are shown
 * at rest. */
import { useEffect, useRef, useState } from "react";
import { applyKit } from "@/lib/editor/brand/media";
import type { ApplyOptions } from "@/lib/editor/brand/apply";
import type { BrandKit } from "@/lib/editor/brand/types";
import { loadRaster } from "@/lib/editor/rasters";
import { DEFAULT_TEXT, overlayWidth, rasterizeText } from "@/lib/editor/textRaster";
import { canvasSize, layout } from "@/lib/editor/timeline";
import { DEFAULT_CANVAS, newClip, type CanvasAspect, type MediaSource, type Overlay, type Project } from "@/lib/editor/types";

const SAMPLE: MediaSource = { id: "sample", kind: "original", file: null, url: "", duration: 30, width: 1920, height: 1080, fps: 30, hasAudio: false };
const PARTS = ["Video", "Intro", "Outro"] as const;

function sample(aspect: CanvasAspect): Project {
  const layer = { x: 0.5, width: 0.5, rotation: 0, opacity: 1, animIn: "none" as const, animOut: "none" as const, hidden: false, locked: false, kind: "text" as const };
  return {
    clips: [newClip("sample_clip", SAMPLE.id, 0, 10)],
    overlays: [
      { ...layer, id: "s_title", start: 0, end: 10, y: 0.3, text: { ...DEFAULT_TEXT, content: "Your video title", size: 0.07 } },
      { ...layer, id: "s_cap", start: 0, end: 10, y: 0.8, caption: true, text: { ...DEFAULT_TEXT, content: "Captions look like this in 2026" } },
    ],
    audio: [],
    effects: [],
    canvas: { ...DEFAULT_CANVAS, aspect },
  };
}

function image(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("image"));
    el.src = url;
  });
}

export default function BrandPreview({ kit, options }: { kit: BrandKit; options: ApplyOptions }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [aspect, setAspect] = useState<CanvasAspect>(kit.export.aspect || "16:9");
  const [part, setPart] = useState<(typeof PARTS)[number]>("Video");
  const [warnings, setWarnings] = useState<string[]>([]);

  useEffect(() => {
    let live = true;
    const timer = setTimeout(async () => {
      const sources = { [SAMPLE.id]: SAMPLE };
      const result = await applyKit(sample(aspect), sources, kit, { ...options, aspect, music: undefined } as ApplyOptions, 30);
      const all = { ...sources, ...Object.fromEntries(result.added.map((s) => [s.id, s])) };
      const lay = layout(result.project, 30);
      const intro = result.project.clips[0].freeze !== null && options.intro;
      const at = part === "Intro" ? (intro ? 1.5 : -1) : part === "Outro" ? (options.outro ? lay.total - 1.5 : -1) : (intro ? lay.clips[0].duration : 0) + 5;
      const size = canvasSize(aspect, SAMPLE.width, SAMPLE.height);
      const scale = 640 / Math.max(size.width, size.height);
      const work = document.createElement("canvas");
      work.width = Math.round(size.width * scale);
      work.height = Math.round(size.height * scale);
      const ctx = work.getContext("2d")!;
      const g = ctx.createLinearGradient(0, 0, work.width, work.height);
      g.addColorStop(0, "#64748b");
      g.addColorStop(1, "#1e293b");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, work.width, work.height);
      const shown = at < 0 ? [] : result.project.overlays.filter((o: Overlay) => !o.hidden && o.start <= at && o.end > at);
      for (const o of shown) {
        // Text as one still picture (the editor draws animated text in steps).
        const raster = o.kind === "text" ? await rasterizeText(o.text) : await loadRaster(o, all);
        const img = await image(raster.url);
        const w = overlayWidth(o, raster, size) * work.width;
        const h = (w * raster.height) / raster.width;
        ctx.globalAlpha = o.opacity;
        ctx.drawImage(img, o.x * work.width - w / 2, o.y * work.height - h / 2, w, h);
        ctx.globalAlpha = 1;
      }
      const target = canvasRef.current;
      if (!live || !target) return;
      target.width = work.width;
      target.height = work.height;
      target.getContext("2d")!.drawImage(work, 0, 0);
      target.dataset.ready = `${aspect} ${part}`;
      setWarnings(result.warnings);
      // The preview's own copies of the pictures aren't needed once drawn.
      result.added.forEach((s) => URL.revokeObjectURL(s.url));
    }, 200);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [kit, options, aspect, part]);

  return (
    <div>
      <div className="flex flex-wrap gap-1" role="group" aria-label="Preview shape">
        {(["16:9", "9:16", "1:1", "4:5", "4:3"] as CanvasAspect[]).map((a) => (
          <button key={a} type="button" aria-pressed={a === aspect} onClick={() => setAspect(a)} className={`rounded-full px-2.5 py-1 text-xs ${a === aspect ? "btn-primary" : "btn-secondary"}`}>
            {a}
          </button>
        ))}
      </div>
      <div className="mt-1 flex gap-1" role="group" aria-label="Preview part">
        {PARTS.map((p) => (
          <button key={p} type="button" aria-pressed={p === part} onClick={() => setPart(p)} className={`rounded-full px-2.5 py-1 text-xs ${p === part ? "btn-primary" : "btn-secondary"}`}>
            {p}
          </button>
        ))}
      </div>
      <div className="mt-2 flex h-72 items-center justify-center rounded-2xl bg-black/40 p-2">
        <canvas ref={canvasRef} data-testid="brand-preview" className="max-h-full max-w-full rounded-lg" />
      </div>
      {warnings.map((w) => (
        <p key={w} className="mt-1 text-xs text-amber-700 dark:text-amber-300">
          {w}
        </p>
      ))}
    </div>
  );
}
