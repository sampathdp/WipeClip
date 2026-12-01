"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useShortcutKeys } from "@/lib/platform/keys";
import {
  MAX_FREEZE_SECONDS,
  MAX_REVERSE_SECONDS,
  MIN_CLIP_SECONDS,
  TRANSITION_DURATIONS,
  TRANSITION_LABELS,
  formatTime,
  type LaidOutClip,
} from "@/lib/editor/timeline";
import type { Clip, MediaSource, TransitionType } from "@/lib/editor/types";
import { isPremiumTransition } from "@/lib/entitlements";
import { ChevronLeftIcon, ChevronRightIcon, CloseIcon, DuplicateIcon, InfoIcon, SparkleIcon, SplitIcon, TrashIcon } from "./icons";
import PremiumBadge from "./PremiumBadge";
import { AI_CLEANUP_ENABLED } from "@/lib/features";

/** Every side panel: a slim header (title, optional actions, close) over
 * a scrolling body. `top` stays pinned under the header (tabs, a search). */
export function PanelShell({ title, onClose, children, actions, top }: { title: string; onClose?: () => void; children: ReactNode; actions?: ReactNode; top?: ReactNode }) {
  return (
    <section className="flex h-full flex-col" aria-label={title}>
      <header className="flex h-11 shrink-0 items-center gap-2 border-b border-border px-3">
        <h2 className="min-w-0 flex-1 truncate text-[13px] font-semibold text-foreground">{title}</h2>
        {actions}
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            title="Close"
            aria-label={`Close ${title}`}
            className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-muted transition hover:bg-surface-3 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-2"
          >
            <CloseIcon width={15} height={15} />
          </button>
        )}
      </header>
      {top && <div className="shrink-0 border-b border-border px-3 py-2">{top}</div>}
      <div className="panel-body flex-1 overflow-y-auto px-3 py-3">{children}</div>
    </section>
  );
}

/** A part of a panel: a small heading that folds it away, then its
 * controls. Sections sit one under another, split by a hairline. Long
 * explanations go in `hint` (an ⓘ beside the title), not in the body. */
export function Section({
  title,
  children,
  defaultOpen = true,
  hint,
  aside,
}: {
  title: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
  hint?: ReactNode;
  aside?: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="border-b border-border py-3 first:pt-0 last:border-b-0 last:pb-0">
      <div className="flex min-h-6 items-center gap-1.5">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center gap-1.5 rounded text-left text-[11px] font-semibold uppercase tracking-wider text-muted transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-2"
        >
          <ChevronRightIcon width={12} height={12} className={`shrink-0 transition-transform ${open ? "rotate-90" : ""}`} />
          <span className="truncate">{title}</span>
        </button>
        {hint && <InfoTip>{hint}</InfoTip>}
        {aside}
      </div>
      {open && <div className="mt-2.5 space-y-2.5">{children}</div>}
    </section>
  );
}

/** A small ⓘ that shows an explanation on hover (title) or click. */
export function InfoTip({ children, label = "More info" }: { children: ReactNode; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-flex shrink-0">
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        onBlur={() => setOpen(false)}
        className={`grid h-5 w-5 place-items-center rounded-full text-muted transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-2 ${open ? "text-foreground" : ""}`}
      >
        <InfoIcon width={13} height={13} />
      </button>
      {open && (
        <span
          role="tooltip"
          className="absolute right-0 top-6 z-30 w-60 rounded-lg border border-border bg-surface-2 p-2.5 text-[11px] font-normal normal-case leading-relaxed tracking-normal text-muted shadow-xl"
        >
          {children}
        </span>
      )}
    </span>
  );
}

/** Help text under a control: two lines at most, with "more" to read the
 * rest, so explanations never push the controls out of view. */
export function Hint({ children, className = "" }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && !open) setLong(el.scrollHeight > el.clientHeight + 1);
  }, [children, open]);
  return (
    <div className={`text-[11px] leading-snug text-muted ${className}`}>
      <div ref={ref} className={open ? "" : "line-clamp-2"}>
        {children}
      </div>
      {(long || open) && (
        <button type="button" onClick={() => setOpen((o) => !o)} className="mt-0.5 text-[10px] font-semibold text-muted underline-offset-2 hover:text-foreground hover:underline">
          {open ? "Less" : "More"}
        </button>
      )}
    </div>
  );
}

/** A labelled switch on one line: the label left, the switch right. */
export function Toggle({ label, checked, onChange, hint }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 text-xs font-medium text-foreground" title={hint}>
      <span className="min-w-0">{label}</span>
      <input type="checkbox" role="switch" className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span
        aria-hidden
        className="relative h-[18px] w-8 shrink-0 rounded-full bg-surface-3 ring-1 ring-border transition after:absolute after:left-0.5 after:top-0.5 after:h-3.5 after:w-3.5 after:rounded-full after:bg-white after:shadow after:transition peer-checked:bg-accent peer-checked:ring-accent peer-checked:after:translate-x-3.5 peer-focus-visible:ring-2 peer-focus-visible:ring-accent-2"
      />
    </label>
  );
}

/** A square icon button for a panel's action strip (the label is its tooltip). */
export function IconAction({
  label,
  onClick,
  disabled,
  children,
  danger,
  accent,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
  danger?: boolean;
  accent?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      className={`grid h-7 w-7 shrink-0 place-items-center rounded-md transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-2 disabled:cursor-not-allowed disabled:opacity-30 ${
        danger ? "text-rose-500 hover:bg-rose-500/10" : accent ? "text-accent hover:bg-accent/10 dark:text-accent-light" : "text-foreground hover:bg-surface-3"
      }`}
    >
      {children}
    </button>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[11px] font-medium text-muted">{label}</span>
      {children}
    </label>
  );
}

/** Seconds field that commits on blur/Enter, so typing "1" on the way to
 * "12.5" doesn't apply (and record in undo) every keystroke.
 */
export function SecondsInput({ value, min, max, onCommit }: { value: number; min: number; max: number; onCommit: (v: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const v = Number(draft);
    setDraft(null);
    if (Number.isFinite(v)) onCommit(Math.min(max, Math.max(min, v)));
  };
  return (
    <input
      type="number"
      inputMode="decimal"
      step={0.1}
      min={min}
      max={max}
      value={draft ?? value.toFixed(2)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && commit()}
      className="w-full rounded-lg border border-border bg-surface px-3 py-2 font-mono text-sm text-foreground focus:border-accent-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-2/40"
    />
  );
}

export function ActionButton({
  onClick,
  disabled,
  children,
  tone = "default",
  title,
}: {
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
  tone?: "default" | "danger" | "accent";
  title?: string;
}) {
  const tones = {
    default: "border-border bg-surface hover:border-accent/50 text-foreground",
    danger: "border-rose-500/30 bg-rose-500/10 text-rose-600 hover:bg-rose-500/20 dark:text-rose-400",
    accent: "border-accent/40 bg-accent/10 text-accent hover:bg-accent/20 dark:text-accent-light",
  };
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-2 disabled:cursor-not-allowed disabled:opacity-40 ${tones[tone]}`}
    >
      {children}
    </button>
  );
}

export type ClipSection = "basics" | "speed" | "frame";
const CLIP_TABS: { id: ClipSection; label: string }[] = [
  { id: "basics", label: "Basics" },
  { id: "speed", label: "Speed & sound" },
  { id: "frame", label: "Frame" },
];

/** Segmented tabs inside a panel; the tabs share the width. */
export function PanelTabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
  bare = false,
}: {
  tabs: { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
  label: string;
  /** No space below (inside PanelShell's `top`). */
  bare?: boolean;
}) {
  return (
    <div role="tablist" aria-label={label} className={`flex gap-0.5 rounded-lg border border-border bg-surface-2/70 p-0.5 ${bare ? "" : "mb-4"}`}>
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={`min-w-0 flex-1 truncate rounded-md px-1.5 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-2 ${
            value === t.id ? "bg-surface-3 text-foreground shadow-sm ring-1 ring-border" : "text-muted hover:text-foreground"
          }`}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function ClipPanel({
  laid,
  count,
  source,
  playheadSourceTime,
  onChange,
  onSplit,
  onDuplicate,
  onDelete,
  onMove,
  onAiCleanup,
  onClose,
  extra,
}: {
  laid: LaidOutClip;
  count: number;
  source: MediaSource;
  /** Playhead position in this clip's source time, if the playhead is inside it. */
  playheadSourceTime: number | null;
  onChange: (patch: Partial<Clip>) => void;
  onSplit: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onMove: (dir: -1 | 1) => void;
  onAiCleanup: () => void;
  onClose: () => void;
  /** The rest of each tab: speed and sound, framing, look (see ClipExtras in Panels.tsx). */
  extra?: (section: ClipSection) => ReactNode;
}) {
  const [tab, setTab] = useState<ClipSection>("basics");
  const shortcutKeys = useShortcutKeys();
  const { clip, index } = laid;
  const canTrimHere = playheadSourceTime !== null;
  const p = playheadSourceTime ?? 0;
  const frozen = clip.freeze !== null;
  // A reversed range has a length cap (the export buffers it in memory).
  const cap = clip.reverse ? MAX_REVERSE_SECONDS : Infinity;
  // Trimming "before the playhead" removes the start of what plays: the
  // source start normally, the source end when reversed.
  const trimStart = clip.reverse
    ? { patch: { end: p }, blocked: clip.end - p < 0.01 || p - clip.start < MIN_CLIP_SECONDS }
    : { patch: { start: p }, blocked: p - clip.start < 0.01 || clip.end - p < MIN_CLIP_SECONDS };
  const trimEnd = clip.reverse
    ? { patch: { start: p }, blocked: clip.end - p < MIN_CLIP_SECONDS }
    : { patch: { end: p }, blocked: p - clip.start < MIN_CLIP_SECONDS };
  // A freeze frame has no speed or sound.
  const tabs = frozen ? CLIP_TABS.filter((t) => t.id !== "speed") : CLIP_TABS;
  const current = tabs.some((t) => t.id === tab) ? tab : "basics";
  return (
    <PanelShell
      title={`Clip ${index + 1}${frozen ? " · Freeze frame" : source.kind === "cleaned" ? " · AI cleaned" : ""}`}
      onClose={onClose}
      top={tabs.length > 1 && <PanelTabs label="Clip settings" bare tabs={tabs} value={current} onChange={setTab} />}
    >
      {current !== "basics" ? (
        extra?.(current)
      ) : (
        <div>
          <div className="mb-3 flex items-center gap-1 rounded-lg border border-border bg-surface p-1" role="toolbar" aria-label="Clip actions">
            <IconAction label={canTrimHere ? "Split at the playhead (S)" : "Move the playhead into this clip to split it"} onClick={onSplit} disabled={!canTrimHere}>
              <SplitIcon width={15} height={15} />
            </IconAction>
            <IconAction label={`Duplicate (${shortcutKeys.mod}+D)`} onClick={onDuplicate}>
              <DuplicateIcon width={15} height={15} />
            </IconAction>
            <IconAction label="Move earlier" onClick={() => onMove(-1)} disabled={index === 0}>
              <ChevronLeftIcon width={15} height={15} />
            </IconAction>
            <IconAction label="Move later" onClick={() => onMove(1)} disabled={index === count - 1}>
              <ChevronRightIcon width={15} height={15} />
            </IconAction>
            <span className="flex-1" />
            {AI_CLEANUP_ENABLED && !frozen && (
              <IconAction label="AI Cleanup: remove an unwanted object from this clip (undo brings the original back)" onClick={onAiCleanup} accent>
                <SparkleIcon width={15} height={15} />
              </IconAction>
            )}
            <IconAction label={count <= 1 ? "A project needs at least one clip" : "Delete clip"} onClick={onDelete} disabled={count <= 1} danger>
              <TrashIcon width={15} height={15} />
            </IconAction>
          </div>
          <Section
            title={frozen ? "Hold" : "Trim"}
            hint={
              frozen
                ? `Holds the frame at ${formatTime(clip.freeze!, true)} of the video. You can also drag the clip's edges on the timeline.`
                : "Set where the clip starts and ends in its video, or drag the clip's edges on the timeline."
            }
            aside={<span className="font-mono text-[11px] text-muted">{formatTime(clip.end - clip.start, true)}</span>}
          >
            {frozen ? (
              <Field label="Hold for (seconds)">
                <SecondsInput value={clip.end - clip.start} min={MIN_CLIP_SECONDS} max={MAX_FREEZE_SECONDS} onCommit={(hold) => onChange({ start: 0, end: hold })} />
              </Field>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Start">
                    <SecondsInput value={clip.start} min={Math.max(0, clip.end - cap)} max={clip.end - MIN_CLIP_SECONDS} onCommit={(start) => onChange({ start })} />
                  </Field>
                  <Field label="End">
                    <SecondsInput value={clip.end} min={clip.start + MIN_CLIP_SECONDS} max={Math.min(source.duration, clip.start + cap)} onCommit={(end) => onChange({ end })} />
                  </Field>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <ActionButton disabled={!canTrimHere || trimStart.blocked} onClick={() => onChange(trimStart.patch)} title="Remove everything in this clip before the playhead">
                    ⇤ Trim to playhead
                  </ActionButton>
                  <ActionButton disabled={!canTrimHere || trimEnd.blocked} onClick={() => onChange(trimEnd.patch)} title="Remove everything in this clip after the playhead">
                    Trim to playhead ⇥
                  </ActionButton>
                </div>
                {!canTrimHere && <Hint>Move the playhead into this clip to trim or split at it.</Hint>}
              </>
            )}
          </Section>
          {extra?.("basics")}
        </div>
      )}
    </PanelShell>
  );
}

const TRANSITION_ORDER: (TransitionType | null)[] = [
  null,
  "fade",
  "crossfade",
  "dipblack",
  "dipwhite",
  "fadegrays",
  "slideleft",
  "slideright",
  "slideup",
  "slidedown",
  "wipeleft",
  "wiperight",
  "wipeup",
  "wipedown",
  "smoothleft",
  "smoothright",
  "smoothup",
  "smoothdown",
  "vertopen",
  "horzopen",
  "diagtl",
  "diagbr",
  "radial",
  "circleopen",
  "circleclose",
  "circlecrop",
  "rectcrop",
  "zoom",
  "blur",
];

export function TransitionPanel({
  laid,
  next,
  onChange,
  onClose,
  premiumLocked = false,
}: {
  laid: LaidOutClip;
  next: LaidOutClip;
  onChange: (t: Clip["transition"]) => void;
  onClose: () => void;
  /** Mark premium transitions (the user's plan doesn't include them). */
  premiumLocked?: boolean;
}) {
  const current = laid.clip.transition;
  const maxDuration = Math.min(laid.duration, next.duration) / 2;
  return (
    <PanelShell title={`Transition · clip ${laid.index + 1} → ${next.index + 1}`} onClose={onClose}>
      {current && (
        <div className="mb-3 space-y-2 rounded-lg border border-border bg-surface p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-foreground">{TRANSITION_LABELS[current.type].label}</span>
            <InfoTip>
              {TRANSITION_LABELS[current.type].hint}. The two clips overlap by the transition&apos;s length, which can be at most half the shorter clip.
            </InfoTip>
          </div>
          <div className="flex gap-1" role="radiogroup" aria-label="Transition duration">
            {TRANSITION_DURATIONS.map((d) => (
              <button
                key={d}
                type="button"
                role="radio"
                aria-checked={current.duration === d}
                disabled={d > maxDuration + 1e-6}
                onClick={() => onChange({ ...current, duration: d })}
                className={`flex-1 rounded-md border py-1 font-mono text-[11px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-2 disabled:cursor-not-allowed disabled:opacity-30 ${
                  current.duration === d ? "border-accent/60 bg-accent/15 text-foreground" : "border-border text-muted hover:text-foreground"
                }`}
              >
                {d}s
              </button>
            ))}
          </div>
          {laid.transitionOut + 1e-6 < current.duration && <p className="text-[11px] text-amber-500">Shortened to {laid.transitionOut.toFixed(2)}s to fit the shorter clip.</p>}
          {premiumLocked && isPremiumTransition(current.type) && (
            <Hint>
              Premium: free to try, exports with{" "}
              <a href="/pricing" target="_blank" rel="noopener" className="font-semibold text-accent underline">
                any paid plan
              </a>
              .
            </Hint>
          )}
        </div>
      )}
      <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="Transition type">
        {TRANSITION_ORDER.map((type) => {
          const active = (current?.type ?? null) === type;
          return (
            <button
              key={type ?? "none"}
              type="button"
              role="radio"
              aria-checked={active}
              title={type ? TRANSITION_LABELS[type].hint : "Straight cut, no transition"}
              onClick={() => onChange(type ? { type, duration: current?.duration ?? 0.5 } : null)}
              className={`relative flex min-w-0 flex-col items-center gap-1 rounded-lg border p-1 text-[10px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-2 ${
                active ? "border-accent/60 bg-accent/10 text-foreground" : "border-transparent text-muted hover:bg-surface-2 hover:text-foreground"
              }`}
            >
              <TransitionSwatch type={type} />
              <span className="w-full truncate text-center">{type ? TRANSITION_LABELS[type].label : "Cut"}</span>
              {premiumLocked && type && isPremiumTransition(type) && <PremiumBadge className="absolute right-0.5 top-0.5" />}
            </button>
          );
        })}
      </div>
    </PanelShell>
  );
}

function TransitionSwatch({ type }: { type: TransitionType | null }) {
  const a = "#7c5cff";
  const b = "#22d3ee";
  const common = "h-7 w-full rounded-md text-[10px] leading-7 text-white";
  switch (type) {
    case null:
      return <div className={common} style={{ background: `linear-gradient(90deg, ${a} 50%, ${b} 50%)` }} />;
    case "dipblack":
      return <div className={common} style={{ background: `linear-gradient(90deg, ${a}, #000, ${b})` }} />;
    case "dipwhite":
      return <div className={common} style={{ background: `linear-gradient(90deg, ${a}, #fff, ${b})` }} />;
    case "slideleft":
      return <div className={common} style={{ background: `linear-gradient(90deg, ${a} 35%, ${b} 35%)` }}>←</div>;
    case "slideright":
      return <div className={common} style={{ background: `linear-gradient(90deg, ${b} 65%, ${a} 65%)` }}>→</div>;
    case "zoom":
      return <div className={common} style={{ background: `radial-gradient(circle, ${b} 30%, ${a} 70%)` }} />;
    case "blur":
      return <div className={`${common} blur-[1.5px]`} style={{ background: `linear-gradient(90deg, ${a}, ${b})` }} />;
    case "fadegrays":
      return <div className={common} style={{ background: `linear-gradient(90deg, ${a}, #8a8a8a, ${b})` }} />;
    case "slideup":
    case "wipeup":
      return <div className={common} style={{ background: `linear-gradient(180deg, ${a} 60%, ${b} 60%)` }} />;
    case "slidedown":
    case "wipedown":
      return <div className={common} style={{ background: `linear-gradient(180deg, ${b} 40%, ${a} 40%)` }} />;
    case "wipeleft":
      return <div className={common} style={{ background: `linear-gradient(90deg, ${a} 60%, ${b} 60%)` }} />;
    case "wiperight":
      return <div className={common} style={{ background: `linear-gradient(90deg, ${b} 40%, ${a} 40%)` }} />;
    case "smoothleft":
      return <div className={common} style={{ background: `linear-gradient(90deg, ${a} 30%, ${b} 80%)` }} />;
    case "smoothright":
      return <div className={common} style={{ background: `linear-gradient(90deg, ${b} 20%, ${a} 70%)` }} />;
    case "smoothup":
      return <div className={common} style={{ background: `linear-gradient(180deg, ${a} 20%, ${b} 90%)` }} />;
    case "smoothdown":
      return <div className={common} style={{ background: `linear-gradient(180deg, ${b} 10%, ${a} 80%)` }} />;
    case "vertopen":
      return <div className={common} style={{ background: `linear-gradient(90deg, ${a} 15%, ${b} 40%, ${b} 60%, ${a} 85%)` }} />;
    case "horzopen":
      return <div className={common} style={{ background: `linear-gradient(180deg, ${a} 10%, ${b} 40%, ${b} 60%, ${a} 90%)` }} />;
    case "diagtl":
      return <div className={common} style={{ background: `linear-gradient(135deg, ${a} 45%, ${b} 85%)` }} />;
    case "diagbr":
      return <div className={common} style={{ background: `linear-gradient(135deg, ${b} 15%, ${a} 55%)` }} />;
    case "radial":
      return <div className={common} style={{ background: `conic-gradient(${b} 0 130deg, ${a} 130deg)` }} />;
    case "circleopen":
      return <div className={common} style={{ background: `radial-gradient(circle, ${b} 35%, ${a} 55%)` }} />;
    case "circleclose":
      return <div className={common} style={{ background: `radial-gradient(circle, ${a} 35%, ${b} 55%)` }} />;
    case "circlecrop":
      return <div className={common} style={{ background: `radial-gradient(circle, ${b} 30%, #000 31%)` }} />;
    case "rectcrop":
      return <div className={common} style={{ background: "#000", boxShadow: `inset 0 0 0 6px #000`, backgroundImage: `linear-gradient(${b}, ${b})`, backgroundSize: "50% 50%", backgroundPosition: "center", backgroundRepeat: "no-repeat" }} />;
    default:
      return <div className={common} style={{ background: `linear-gradient(90deg, ${a}, ${b})` }} />;
  }
}

