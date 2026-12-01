"use client";

/** One suggested moment in the Gaming Highlights Studio: preview frame, kind,
 * time, score, confidence, what was measured, and the review actions -
 * select, keep, reject, and edit (in/out points, a clip length, look again). */
import { useState } from "react";
import { CATEGORY_LABELS, DURATION_PRESETS, type DurationPreset } from "@/lib/editor/gameProfiles";
import { SCORE_LABELS, type ScoreKey } from "@/lib/editor/gameplay";
import type { MomentStatus, StudioMoment } from "@/lib/editor/studio";
import { formatTime } from "@/lib/editor/timeline";

const CONFIDENCE: Record<StudioMoment["confidence"], string> = {
  high: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  medium: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  low: "bg-surface-3 text-muted",
};

const round = (v: number) => Math.round(v * 10) / 10;

export default function MomentCard({
  m,
  thumb,
  video,
  duration,
  previewing,
  selected,
  onSelect,
  onPreview,
  onStatus,
  onRange,
  onRefit,
  onLookAgain,
  onSubject,
  playhead,
}: {
  m: StudioMoment;
  thumb: string | undefined;
  /** The video's number when there are several. */
  video: number | null;
  duration: number;
  previewing: boolean;
  selected: boolean;
  onSelect: (on: boolean) => void;
  onPreview: () => void;
  onStatus: (s: MomentStatus) => void;
  onRange: (start: number, end: number) => void;
  onRefit: (p: DurationPreset) => void;
  onLookAgain: () => void;
  /** Follow the subject at this point of the preview frame ([x, y] fractions); null stops following. */
  onSubject: (at: [number, number] | null) => Promise<void>;
  /** The preview's position in this moment's video, or null. */
  playhead: () => number | null;
}) {
  const [why, setWhy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [picking, setPicking] = useState(false);
  const [tracking, setTracking] = useState(false);
  const tracked = m.subject ? m.subject.ok.filter(Boolean).length / Math.max(1, m.subject.ok.length) : 0;
  const field = (label: string, value: number, set: (v: number) => void, min: number, max: number) => (
    <label className="block text-[11px] text-muted">
      {label}
      <span className="mt-0.5 flex items-center gap-1">
        <button type="button" className="rounded border border-border px-1.5" onClick={() => set(value - 1)} aria-label={`${label} one second earlier`}>
          −1s
        </button>
        <input
          key={value}
          type="number"
          step={0.1}
          min={min}
          max={max}
          defaultValue={round(value)}
          onBlur={(e) => {
            const v = Number(e.target.value);
            if (Number.isFinite(v) && v !== round(value)) set(v);
          }}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          className="w-16 rounded border border-border bg-surface px-1 py-0.5 text-right text-xs tabular-nums text-foreground"
        />
        <button type="button" className="rounded border border-border px-1.5" onClick={() => set(value + 1)} aria-label={`${label} one second later`}>
          +1s
        </button>
      </span>
    </label>
  );
  const atPlayhead = (which: "start" | "end") => {
    const t = playhead();
    if (t === null) return;
    if (which === "start") onRange(t, Math.max(m.end, t + 1));
    else onRange(Math.min(m.start, t - 1), t);
  };

  return (
    <li
      className={`rounded-2xl border p-2.5 ${m.status === "kept" ? "border-emerald-500/60" : m.status === "rejected" ? "border-border opacity-60" : "border-border"} ${previewing ? "ring-2 ring-accent-2/60" : ""}`}
    >
      <div className="relative">
        <button
          type="button"
          onClick={(e) => {
            if (!picking) return onPreview();
            const r = e.currentTarget.getBoundingClientRect();
            setPicking(false);
            setTracking(true);
            void onSubject([(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]).finally(() => setTracking(false));
          }}
          className={`block w-full overflow-hidden rounded-xl bg-surface-3 ${picking ? "cursor-crosshair ring-2 ring-amber-400" : ""}`}
          aria-label={picking ? "Click the subject to follow" : `Preview: ${m.description}`}
        >
          {thumb ? (
            // eslint-disable-next-line @next/next/no-img-element -- a local preview frame (data URL)
            <img src={thumb} alt="" className="aspect-video w-full object-cover" />
          ) : (
            <span className="block aspect-video w-full animate-pulse" />
          )}
          <span className="absolute bottom-1.5 right-1.5 rounded-full bg-black/70 px-2 py-0.5 text-[11px] text-white">
            {video ? `Video ${video} · ` : ""}
            {formatTime(m.start)}-{formatTime(m.end)} · {Math.round(m.end - m.start)} s
          </span>
        </button>
        <label className="absolute left-1.5 top-1.5 flex items-center gap-1 rounded-full bg-black/70 px-2 py-0.5 text-[11px] font-semibold text-white">
          <input type="checkbox" checked={selected} onChange={(e) => onSelect(e.target.checked)} aria-label={`Select ${m.description}`} />
          {CATEGORY_LABELS[m.category]}
        </label>
      </div>
      <div className="mt-2 flex items-center gap-1.5">
        <span className="text-sm font-bold text-foreground" title="Highlight score">
          {Math.round(m.score * 100)}
        </span>
        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${CONFIDENCE[m.confidence]}`}>{m.confidence} confidence</span>
        {m.edited && <span className="text-[11px] text-muted">· trimmed by you</span>}
      </div>
      <p className="mt-1 text-xs text-foreground">{m.description}</p>
      <div className="mt-1 flex gap-3 text-[11px]">
        <button type="button" onClick={() => setWhy((o) => !o)} className="text-muted underline hover:text-foreground" aria-expanded={why}>
          {why ? "Hide why" : "Why this moment"}
        </button>
        <button type="button" onClick={() => setEditing((o) => !o)} className="text-muted underline hover:text-foreground" aria-expanded={editing}>
          {editing ? "Done editing" : "Edit"}
        </button>
      </div>
      {why && (
        <div className="mt-1 space-y-1">
          <ul className="list-disc pl-4 text-[11px] text-muted">
            {m.reasons.map((r) => (
              <li key={r.text}>{r.text}</li>
            ))}
          </ul>
          <dl className="grid grid-cols-2 gap-x-2 text-[11px] text-muted">
            {(Object.keys(SCORE_LABELS) as ScoreKey[]).map((k) => (
              <div key={k} className="flex justify-between">
                <dt>{SCORE_LABELS[k]}</dt>
                <dd className="tabular-nums">{Math.round(m.scores[k] * 100)}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      {editing && (
        <div className="mt-2 space-y-2 rounded-xl bg-surface-2/60 p-2">
          <div className="grid grid-cols-2 gap-2">
            {field("Start (s)", m.start, (v) => onRange(v, m.end), 0, duration)}
            {field("End (s)", m.end, (v) => onRange(m.start, v), 0, duration)}
          </div>
          <div className="flex flex-wrap gap-2 text-[11px]">
            <button type="button" className="font-semibold text-muted underline" onClick={() => atPlayhead("start")} title="Play the preview, pause where it should start">
              Start at preview
            </button>
            <button type="button" className="font-semibold text-muted underline" onClick={() => atPlayhead("end")}>
              End at preview
            </button>
          </div>
          <label className="block text-[11px] text-muted">
            Length
            <select
              value=""
              onChange={(e) => e.target.value && onRefit(e.target.value as DurationPreset)}
              className="mt-0.5 w-full rounded border border-border bg-surface px-1 py-0.5 text-xs text-foreground"
            >
              <option value="">Fit to a length…</option>
              {(Object.keys(DURATION_PRESETS) as DurationPreset[]).map((k) => (
                <option key={k} value={k}>
                  {DURATION_PRESETS[k].label}
                </option>
              ))}
            </select>
          </label>
          <button type="button" onClick={onLookAgain} className="text-[11px] font-semibold text-muted underline" title="Score this part again with the current settings and suggest its range again">
            Look again
          </button>
          <div className="text-[11px] text-muted">
            {tracking ? (
              <span role="status">Following the subject…</span>
            ) : picking ? (
              <span>
                Click the car or character in the picture above.{" "}
                <button type="button" className="underline" onClick={() => setPicking(false)}>
                  Cancel
                </button>
              </span>
            ) : m.subject ? (
              <span>
                The vertical crop follows your subject ({Math.round(tracked * 100)}% of the clip; it holds where the subject was lost).{" "}
                <button type="button" className="underline" onClick={() => void onSubject(null)}>
                  Stop following
                </button>
              </span>
            ) : (
              <button type="button" className="font-semibold underline" onClick={() => setPicking(true)} title="For a vertical crop: pick a car or character to keep in the middle">
                Follow a subject
              </button>
            )}
          </div>
        </div>
      )}
      <div className="mt-2 flex gap-1.5">
        <button
          type="button"
          onClick={() => onStatus("kept")}
          aria-pressed={m.status === "kept"}
          className={`flex-1 rounded-full px-3 py-1 text-xs font-semibold ${m.status === "kept" ? "bg-emerald-600 text-white" : "btn-secondary"}`}
        >
          {m.status === "kept" ? "Kept" : "Keep"}
        </button>
        <button
          type="button"
          onClick={() => onStatus("rejected")}
          aria-pressed={m.status === "rejected"}
          className={`flex-1 rounded-full px-3 py-1 text-xs font-semibold ${m.status === "rejected" ? "bg-surface-3 text-foreground" : "btn-secondary"}`}
        >
          {m.status === "rejected" ? "Rejected" : "Reject"}
        </button>
      </div>
    </li>
  );
}
