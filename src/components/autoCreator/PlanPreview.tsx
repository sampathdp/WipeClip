"use client";

/** A rough preview of one version: the chosen source ranges played one after
 * the other from the original files, with their captions and titles. No
 * music, transitions or loudness - the editor shows the real thing. */
import { useEffect, useRef, useState } from "react";
import { groupWords, lineCharsFor } from "@/lib/editor/captions";
import type { EditPlan } from "@/lib/editor/autoCreator/types";
import { canvasSize, formatTime } from "@/lib/editor/timeline";
import type { MediaSource } from "@/lib/editor/types";

export default function PlanPreview({ plan, sources }: { plan: EditPlan; sources: Record<string, MediaSource> }) {
  const video = useRef<HTMLVideoElement>(null);
  const [index, setIndex] = useState(0);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const clip = plan.clips[Math.min(index, plan.clips.length - 1)];
  const src = sources[clip.sourceId];

  useEffect(() => {
    const v = video.current;
    if (!v || !src) return;
    const go = () => {
      v.currentTime = clip.start;
      v.volume = Math.min(1, clip.volume);
      if (playing) void v.play().catch(() => setPlaying(false));
    };
    if (v.getAttribute("src") !== src.url) {
      v.src = src.url;
      v.addEventListener("loadedmetadata", go, { once: true });
      return () => v.removeEventListener("loadedmetadata", go);
    }
    go();
    // Only a new clip seeks; play and pause are handled by the button.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clip.id, src?.url]);

  const tick = () => {
    const v = video.current!;
    if (v.currentTime >= clip.end - 0.03 || v.ended) {
      if (index + 1 < plan.clips.length) setIndex(index + 1);
      else {
        v.pause();
        setPlaying(false);
        setIndex(0);
      }
      return;
    }
    setTime(clip.at + Math.max(0, v.currentTime - clip.start));
  };

  const toggle = () => {
    const v = video.current!;
    if (playing) v.pause();
    else void v.play().catch(() => {});
    setPlaying(!playing);
  };

  const first = sources[plan.clips[0].sourceId];
  const size = canvasSize(plan.aspect, first?.width ?? 16, first?.height ?? 9);
  const chunk = plan.captions.on
    ? groupWords(plan.words, plan.style === "hook" ? 4 : 8, lineCharsFor(size), plan.duration).find((c) => time >= c.start && time < c.end)
    : undefined;
  const title = plan.texts.find((t) => time >= t.start && time < t.end);

  return (
    <div>
      <div className="relative mx-auto max-h-64 overflow-hidden rounded-xl bg-black" style={{ aspectRatio: `${size.width} / ${size.height}` }}>
        <video ref={video} onTimeUpdate={tick} playsInline className={`h-full w-full ${plan.fit === "fill" ? "object-cover" : "object-contain"}`} />
        {title && <p className="absolute inset-x-2 top-[14%] text-center text-sm font-extrabold text-white drop-shadow">{title.text}</p>}
        {chunk && (
          <p className="absolute inset-x-2 whitespace-pre-line text-center text-xs font-bold text-white drop-shadow" style={{ top: `${plan.captions.y * 100 - 5}%` }}>
            {chunk.text}
          </p>
        )}
      </div>
      <div className="mt-2 flex items-center gap-2 text-xs text-muted">
        <button type="button" onClick={toggle} className="btn-secondary rounded-full px-3 py-1 font-semibold">
          {playing ? "Pause" : "Play preview"}
        </button>
        <span>
          {formatTime(time)} / {formatTime(plan.duration)}
        </span>
      </div>
    </div>
  );
}
