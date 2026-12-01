"use client";

import { useEffect, useRef, useState } from "react";
import { useClockTime, type Clock } from "@/lib/editor/clock";
import { VECTOR_SIZE, computeScopes, type ScopeData, type ScopeKind } from "@/lib/editor/scopes";
import { localToSource } from "@/lib/editor/speed";
import type { LaidOutClip } from "@/lib/editor/timeline";
import type { Look, MediaSource } from "@/lib/editor/types";

const W = 192;
const H = 108;
const VIEW_W = 256;
const VIEW_H = 140;

/** The clip's frame at the playhead, small (its own video element, so the
 * preview isn't disturbed). Null when the frame can't be read. */
function useFrame(src: MediaSource | undefined, laid: LaidOutClip, t: number): ImageData | null {
  const video = useRef<HTMLVideoElement | null>(null);
  const [frame, setFrame] = useState<ImageData | null>(null);
  const clip = laid.clip;
  const local = Math.max(0, Math.min(laid.duration - 0.01, t - laid.start));
  const at = clip.freeze !== null ? clip.freeze : clip.reverse ? clip.end - localToSource(clip, local) : clip.start + localToSource(clip, local);
  useEffect(() => {
    if (!src) return;
    let v = video.current;
    if (!v || v.dataset.src !== src.url) {
      v = document.createElement("video");
      v.muted = true;
      v.preload = "auto";
      v.crossOrigin = "anonymous";
      v.src = src.url;
      v.dataset.src = src.url;
      video.current = v;
    }
    const el = v;
    let live = true;
    const timer = window.setTimeout(() => {
      const grab = () => {
        if (!live) return;
        try {
          const c = document.createElement("canvas");
          c.width = W;
          c.height = H;
          const ctx = c.getContext("2d", { willReadFrequently: true })!;
          ctx.drawImage(el, 0, 0, W, H);
          setFrame(ctx.getImageData(0, 0, W, H));
        } catch {
          setFrame(null); // a frame the page may not read
        }
      };
      el.addEventListener("seeked", grab, { once: true });
      el.currentTime = Math.max(0, at);
    }, 120);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [src, at]);
  return frame;
}

/** Histogram, waveform and vectorscope of the selected clip at the
 * playhead, with its look (scopes.ts). */
export function Scopes({ src, laid, look, clock }: { src: MediaSource | undefined; laid: LaidOutClip; look: Look; clock: Clock }) {
  const t = useClockTime(clock);
  const [kind, setKind] = useState<ScopeKind>("waveform");
  const frame = useFrame(src, laid, t);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = canvas.current;
    if (!c || !frame) return;
    draw(c, computeScopes(frame.data, frame.width, frame.height, look), kind, frame.width * frame.height);
  }, [frame, look, kind]);
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">Scopes</p>
        <div className="flex gap-1">
          {(["waveform", "vectorscope", "histogram"] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setKind(k)}
              aria-pressed={kind === k}
              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${kind === k ? "bg-accent-2 text-black" : "bg-surface-2 text-muted hover:text-foreground"}`}
            >
              {k === "waveform" ? "Waveform" : k === "vectorscope" ? "Vector" : "Histogram"}
            </button>
          ))}
        </div>
      </div>
      <canvas ref={canvas} width={VIEW_W} height={VIEW_H} className="w-full rounded-lg bg-black" aria-label={`${kind} of the clip at the playhead`} />
      {!frame && <p className="text-[11px] text-muted">Move the playhead over this clip to see its scopes.</p>}
    </div>
  );
}

function draw(c: HTMLCanvasElement, s: ScopeData, kind: ScopeKind, pixels: number) {
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.strokeStyle = "rgba(255,255,255,0.12)";
  ctx.lineWidth = 1;
  if (kind === "histogram") {
    const max = Math.max(1, ...s.histogram.slice(0, 3).flatMap((h) => Array.from(h.subarray(2, 254))));
    ctx.globalCompositeOperation = "lighter";
    (["rgba(255,60,60,0.7)", "rgba(60,255,60,0.7)", "rgba(70,110,255,0.7)"] as const).forEach((color, ch) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, VIEW_H);
      for (let i = 0; i < 256; i++) ctx.lineTo(i, VIEW_H - Math.min(1, s.histogram[ch][i] / max) * (VIEW_H - 4));
      ctx.lineTo(VIEW_W, VIEW_H);
      ctx.fill();
    });
    ctx.globalCompositeOperation = "source-over";
    return;
  }
  if (kind === "waveform") {
    for (const level of [0.25, 0.5, 0.75]) {
      ctx.beginPath();
      ctx.moveTo(0, VIEW_H * (1 - level));
      ctx.lineTo(VIEW_W, VIEW_H * (1 - level));
      ctx.stroke();
    }
    const img = ctx.getImageData(0, 0, VIEW_W, VIEW_H);
    const per = pixels / s.columns;
    for (let col = 0; col < s.columns; col++) {
      for (let v = 0; v < 256; v++) {
        const n = s.waveform[col * 256 + v];
        if (!n) continue;
        const a = Math.min(255, 60 + (n / per) * 2400);
        const x0 = Math.floor((col / s.columns) * VIEW_W);
        const x1 = Math.floor(((col + 1) / s.columns) * VIEW_W);
        const y = Math.round((1 - v / 255) * (VIEW_H - 1));
        for (let x = x0; x < x1; x++) {
          const i = (y * VIEW_W + x) * 4;
          img.data[i] = Math.min(255, img.data[i] + a * 0.45);
          img.data[i + 1] = Math.min(255, img.data[i + 1] + a);
          img.data[i + 2] = Math.min(255, img.data[i + 2] + a * 0.55);
          img.data[i + 3] = 255;
        }
      }
    }
    ctx.putImageData(img, 0, 0);
    return;
  }
  // Vectorscope: a square in the middle, a ring at 75% saturation and the
  // skin-tone line (I line, about 123 degrees).
  const size = VIEW_H - 8;
  const x0 = (VIEW_W - size) / 2;
  const y0 = 4;
  ctx.beginPath();
  ctx.arc(x0 + size / 2, y0 + size / 2, size / 2, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x0 + size / 2, y0 + size / 2);
  const skin = (-123 * Math.PI) / 180;
  ctx.lineTo(x0 + size / 2 + Math.cos(skin) * (size / 2), y0 + size / 2 + Math.sin(skin) * (size / 2));
  ctx.strokeStyle = "rgba(255,200,150,0.35)";
  ctx.stroke();
  const img = ctx.getImageData(0, 0, VIEW_W, VIEW_H);
  const per = pixels / (VECTOR_SIZE * 4);
  for (let vy = 0; vy < VECTOR_SIZE; vy++)
    for (let vx = 0; vx < VECTOR_SIZE; vx++) {
      const n = s.vector[vy * VECTOR_SIZE + vx];
      if (!n) continue;
      const a = Math.min(255, 80 + (n / per) * 600);
      const x = Math.round(x0 + (vx / (VECTOR_SIZE - 1)) * size);
      const y = Math.round(y0 + (vy / (VECTOR_SIZE - 1)) * size);
      const i = (y * VIEW_W + x) * 4;
      img.data[i] = Math.min(255, img.data[i] + a * 0.5);
      img.data[i + 1] = Math.min(255, img.data[i + 1] + a);
      img.data[i + 2] = Math.min(255, img.data[i + 2] + a * 0.6);
      img.data[i + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
}
