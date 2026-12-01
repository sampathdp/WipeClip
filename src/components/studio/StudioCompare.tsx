"use client";

/** Gaming Highlights Studio: two or three moments side by side, each
 * looping its own range (sound from the first only, so they don't clash),
 * with their scores in one table. */
import { useEffect, useRef } from "react";
import { CATEGORY_LABELS } from "@/lib/editor/gameProfiles";
import { SCORE_LABELS, type ScoreKey } from "@/lib/editor/gameplay";
import type { StudioMoment } from "@/lib/editor/studio";
import { formatTime } from "@/lib/editor/timeline";

function Looping({ m, url, muted }: { m: StudioMoment; url: string; muted: boolean }) {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const start = () => {
      el.currentTime = m.start;
      void el.play().catch(() => {});
    };
    const loop = () => {
      if (el.currentTime >= m.end || el.currentTime < m.start - 0.5) start();
    };
    el.addEventListener("loadedmetadata", start);
    el.addEventListener("timeupdate", loop);
    if (el.readyState >= 1) start();
    return () => {
      el.removeEventListener("loadedmetadata", start);
      el.removeEventListener("timeupdate", loop);
      el.pause();
    };
  }, [m.start, m.end, url]);
  return <video ref={ref} src={url} muted={muted} playsInline className="aspect-video w-full rounded-xl bg-black object-contain" />;
}

export default function StudioCompare({ moments, urls, onClose }: { moments: StudioMoment[]; urls: string[]; onClose: () => void }) {
  return (
    <div className="rounded-2xl border border-border p-3" aria-label="Compare moments">
      <div className="mb-2 flex items-center">
        <h2 className="text-sm font-semibold text-foreground">Compare</h2>
        <button type="button" onClick={onClose} className="btn-secondary ml-auto rounded-full px-3 py-1 text-xs font-semibold">
          Close
        </button>
      </div>
      <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${moments.length}, minmax(0, 1fr))` }}>
        {moments.map((m, i) => (
          <div key={m.id} className="min-w-0">
            <Looping m={m} url={urls[i]} muted={i > 0} />
            <p className="mt-1 truncate text-xs font-semibold text-foreground">
              {CATEGORY_LABELS[m.category]} · {formatTime(m.start)}-{formatTime(m.end)}
            </p>
            <p className="truncate text-[11px] text-muted" title={m.description}>
              {m.description}
            </p>
          </div>
        ))}
      </div>
      <table className="mt-2 w-full text-[11px] text-muted">
        <tbody>
          {(["entertainment", ...Object.keys(SCORE_LABELS).filter((k) => k !== "entertainment")] as ScoreKey[]).map((k) => {
            const best = Math.max(...moments.map((m) => m.scores[k]));
            return (
              <tr key={k}>
                <th className="py-0.5 pr-2 text-left font-normal">{SCORE_LABELS[k]}</th>
                {moments.map((m) => (
                  <td key={m.id} className={`text-right tabular-nums ${m.scores[k] === best && best > 0 ? "font-semibold text-foreground" : ""}`}>
                    {Math.round(m.scores[k] * 100)}
                  </td>
                ))}
              </tr>
            );
          })}
          <tr>
            <th className="py-0.5 pr-2 text-left font-normal">Overall</th>
            {moments.map((m) => (
              <td key={m.id} className="text-right font-semibold tabular-nums text-foreground">
                {Math.round(m.score * 100)}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );
}
