"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useClockTime, type Clock } from "@/lib/editor/clock";
import { formatTime } from "@/lib/editor/timeline";
import type { AudioClip, ScriptLine, VoiceScript } from "@/lib/editor/types";
import { LINE_GAP, lineEnd, lineStart, lineStatus, pendingLines, placeLines, sortedLines, splitScript, type LineStatus } from "@/lib/editor/script";
import { Field, InfoTip, PanelShell } from "./Inspector";
import { PlayIcon, TrashIcon } from "./icons";

export interface ScriptProgress {
  /** The line being said now. */
  lineId: string | null;
  done: number;
  total: number;
}

const STATUS: Record<LineStatus, { dot: string; label: string }> = {
  new: { dot: "bg-transparent ring-1 ring-muted", label: "Not said yet" },
  voiced: { dot: "bg-emerald-500", label: "Said" },
  changed: { dot: "bg-amber-500", label: "Edited since it was said: say it again" },
};

const selectCls = "w-full rounded-md border border-border bg-surface px-2 py-1.5 text-xs text-foreground focus:border-accent-2 focus:outline-none";

/** The Script tool: a voiceover written like a document, one line per
 * paragraph, each line said by text to speech into its own audio clip at
 * its time. Reads like the Transcript: times on the left, the line playing
 * highlighted, click a time to go there. */
export default function ScriptPanel({
  script,
  audio,
  clock,
  voices,
  languages,
  progress,
  newId,
  onChange,
  onSay,
  onCancel,
  onSeek,
  onMoveLine,
  onDeleteLine,
  onClose,
}: {
  script: VoiceScript;
  audio: AudioClip[];
  clock: Clock;
  /** Voices to learn from: "video" (the timeline's speech) and audio tracks. */
  voices: { value: string; label: string }[];
  languages: { code: string; label: string }[];
  /** Lines being said; null when idle. */
  progress: ScriptProgress | null;
  newId: () => string;
  /** Saves the script (one undo step). */
  onChange: (script: VoiceScript) => void;
  /** Says these lines, in order. */
  onSay: (ids: string[]) => void;
  onCancel: () => void;
  onSeek: (t: number) => void;
  /** Moves a line (and its clip) to the playhead. */
  onMoveLine: (id: string) => void;
  /** Deletes a line and its clip. */
  onDeleteLine: (id: string) => void;
  onClose: () => void;
}) {
  const t = useClockTime(clock);
  const [draft, setDraft] = useState("");
  const [focusId, setFocusId] = useState<string | null>(null);
  const lines = sortedLines(script, audio);
  const pending = pendingLines(script, audio);
  const busy = progress !== null;
  const voice = voices.some((v) => v.value === script.voice) ? script.voice : (voices[0]?.value ?? "video");
  const set = (patch: Partial<VoiceScript>) => onChange({ ...script, ...patch });
  const setLines = (next: ScriptLine[]) => set({ lines: next });
  const playing = lines.find((l) => lineStatus(l, audio) !== "new" && t >= lineStart(l, audio) && t < lineEnd(l, audio))?.id;
  const voiced = lines.filter((l) => lineStatus(l, audio) === "voiced").length;

  const editLine = (id: string, text: string) => setLines(script.lines.map((l) => (l.id === id ? { ...l, text } : l)));
  /** Enter in a line: the text after the caret becomes a new line after it. */
  const splitLine = (id: string, before: string, after: string) => {
    const line = script.lines.find((l) => l.id === id);
    if (!line) return;
    const next: ScriptLine = { id: newId(), text: after.trim(), at: Math.round((lineEnd({ ...line, text: before }, audio) + LINE_GAP) * 100) / 100 };
    setLines([...script.lines.map((l) => (l.id === id ? { ...l, text: before.trim() } : l)), next]);
    setFocusId(next.id);
  };
  /** Backspace in an empty line: remove it and go to the one before. */
  const dropLine = (id: string) => {
    const i = lines.findIndex((l) => l.id === id);
    if (lineStatus(lines[i], audio) !== "new") return;
    setLines(script.lines.filter((l) => l.id !== id));
    setFocusId(lines[i - 1]?.id ?? null);
  };
  const addLine = () => {
    const last = lines[lines.length - 1];
    const at = last ? lineEnd(last, audio) + LINE_GAP : clock.get();
    const line: ScriptLine = { id: newId(), text: "", at: Math.round(at * 100) / 100 };
    setLines([...script.lines, line]);
    setFocusId(line.id);
  };
  const makeLines = () => {
    const texts = splitScript(draft);
    if (!texts.length) return;
    setLines([...script.lines, ...placeLines(texts, clock.get(), newId)]);
    setDraft("");
  };

  return (
    <PanelShell
      title="Script"
      onClose={onClose}
      actions={
        <InfoTip>
          Write what the voice should say, one line per paragraph. Each line is said in the voice you pick, learned from a few seconds of it on this computer, and
          added as its own audio clip at its time. Edit a line and say it again to replace its clip. Only use a voice you have permission to use.
        </InfoTip>
      }
      top={
        <div className="grid grid-cols-2 gap-2">
          <Field label="Voice">
            <select className={selectCls} value={voice} disabled={busy || voices.length === 0} onChange={(e) => set({ voice: e.target.value })}>
              {voices.length === 0 && <option value="video">No voice yet</option>}
              {voices.map((v) => (
                <option key={v.value} value={v.value}>
                  {v.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Language">
            <select className={selectCls} value={script.language} disabled={busy} onChange={(e) => set({ language: e.target.value })}>
              {languages.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label}
                </option>
              ))}
            </select>
          </Field>
          {script.language === "en" && (
            <div className="col-span-2 flex gap-1" role="radiogroup" aria-label="Voice quality">
              {(
                [
                  ["auto", "Auto"],
                  ["fast", "Fast"],
                  ["accurate", "Natural"],
                ] as const
              ).map(([q, label]) => (
                <button
                  key={q}
                  type="button"
                  role="radio"
                  aria-checked={(script.quality ?? "auto") === q}
                  disabled={busy}
                  onClick={() => set({ quality: q })}
                  className={`flex-1 rounded-md border py-1 text-[11px] font-medium transition ${
                    (script.quality ?? "auto") === q ? "border-accent/60 bg-accent/15 text-foreground" : "border-border text-muted hover:text-foreground"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
      }
    >
      <div className="flex min-h-full flex-col">
        {voices.length === 0 && (
          <p className="mb-3 rounded-lg bg-amber-500/10 px-2.5 py-2 text-[11px] text-foreground">Add a video with speech or record a voiceover first: the voice is learned from it.</p>
        )}

        {lines.length === 0 ? (
          <div className="space-y-2">
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => e.stopPropagation()}
              rows={10}
              maxLength={20000}
              placeholder={"Write or paste your script here.\n\nEach line becomes its own voice clip, placed one after another from the playhead."}
              aria-label="Script"
              className="w-full resize-y rounded-lg border border-border bg-surface px-3 py-2.5 text-sm leading-6 text-foreground placeholder:text-muted/70 focus:border-accent-2 focus:outline-none"
            />
            <div className="flex gap-2">
              <button type="button" onClick={makeLines} disabled={!draft.trim()} className="btn-primary flex-1 rounded-lg py-2 text-xs font-semibold disabled:opacity-50">
                Make {splitScript(draft).length || ""} line{splitScript(draft).length === 1 ? "" : "s"}
              </button>
              <button type="button" onClick={addLine} className="rounded-lg border border-border px-3 text-xs font-semibold text-muted hover:text-foreground">
                Empty line
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="mb-2 flex items-center justify-between text-[11px] text-muted">
              <span>
                {lines.length} line{lines.length === 1 ? "" : "s"} · {voiced} said
              </span>
              <span className="flex items-center gap-2.5">
                {(["new", "voiced", "changed"] as const).map((k) => (
                  <span key={k} className="flex items-center gap-1" title={STATUS[k].label}>
                    <span className={`h-1.5 w-1.5 rounded-full ${STATUS[k].dot}`} aria-hidden />
                    {k === "new" ? "New" : k === "voiced" ? "Said" : "Edited"}
                  </span>
                ))}
              </span>
            </div>
            <ol className="-mx-1 space-y-0.5" aria-label="Script lines">
              {lines.map((l, i) => {
                const status = lineStatus(l, audio);
                const saying = progress?.lineId === l.id;
                return (
                  <li
                    key={l.id}
                    className={`group relative flex items-start gap-2 rounded-lg px-1.5 py-1 transition ${
                      saying ? "bg-accent/10 ring-1 ring-accent/40" : l.id === playing ? "bg-accent-2/10" : "hover:bg-surface-2/60 focus-within:bg-surface-2/60"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSeek(lineStart(l, audio))}
                      title="Go to this line"
                      className="mt-1 w-12 shrink-0 rounded px-1 text-left font-mono text-[10px] text-accent hover:bg-accent/10 dark:text-accent-light"
                    >
                      {formatTime(lineStart(l, audio), true)}
                    </button>
                    <LineText
                      value={l.text}
                      autoFocus={focusId === l.id}
                      disabled={saying}
                      placeholder={i === 0 ? "Type a line…" : ""}
                      onCommit={(text) => text !== l.text && editLine(l.id, text)}
                      onSplit={(before, after) => splitLine(l.id, before, after)}
                      onBackspaceEmpty={() => dropLine(l.id)}
                    />
                    <span className="mt-2 flex shrink-0 items-center gap-0.5">
                      <span className={`mr-1 h-2 w-2 rounded-full ${saying ? "animate-pulse bg-accent" : STATUS[status].dot}`} title={saying ? "Saying…" : STATUS[status].label} />
                      <span className="flex gap-0.5 opacity-0 transition group-hover:opacity-100 group-focus-within:opacity-100">
                        <LineAction label={status === "new" ? "Say this line" : "Say it again"} disabled={busy || !l.text.trim() || voices.length === 0} onClick={() => onSay([l.id])}>
                          <PlayIcon width={11} height={11} />
                        </LineAction>
                        <LineAction label="Move to the playhead" disabled={busy} onClick={() => onMoveLine(l.id)}>
                          <span className="text-[11px] leading-none">⌖</span>
                        </LineAction>
                        <LineAction label={status === "new" ? "Delete line" : "Delete line and its clip"} disabled={saying} onClick={() => onDeleteLine(l.id)} danger>
                          <TrashIcon width={11} height={11} />
                        </LineAction>
                      </span>
                    </span>
                  </li>
                );
              })}
            </ol>
            <button type="button" onClick={addLine} disabled={busy} className="mt-1 self-start rounded-md px-2 py-1 text-xs font-semibold text-muted transition hover:bg-surface-2 hover:text-foreground disabled:opacity-40">
              + Add line
            </button>
            <p className="mt-1 px-1 text-[10px] text-muted">Enter starts a new line · Backspace in an empty line removes it</p>
          </>
        )}

        <div className="sticky bottom-0 -mx-3 -mb-3 mt-auto border-t border-border bg-background/95 px-3 py-2.5 backdrop-blur">
          {progress ? (
            <div className="space-y-1.5" role="status">
              <div className="flex items-center justify-between text-xs text-foreground">
                <span>
                  Saying line {Math.min(progress.done + 1, progress.total)} of {progress.total}…
                </span>
                <button type="button" onClick={onCancel} className="text-[11px] font-semibold text-muted hover:text-foreground">
                  Stop
                </button>
              </div>
              <div className="h-1 overflow-hidden rounded-full bg-surface-3">
                <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }} />
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => onSay(pending.map((l) => l.id))}
              disabled={pending.length === 0 || voices.length === 0}
              className="btn-primary w-full rounded-lg py-2 text-xs font-semibold disabled:opacity-50"
            >
              {pending.length ? `Say ${pending.length} line${pending.length === 1 ? "" : "s"}` : lines.length ? "Every line is said" : "Say the script"}
            </button>
          )}
        </div>
      </div>
    </PanelShell>
  );
}

function LineAction({ label, onClick, disabled, danger, children }: { label: string; onClick: () => void; disabled?: boolean; danger?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className={`grid h-5 w-5 place-items-center rounded transition disabled:opacity-30 ${danger ? "text-muted hover:bg-rose-500/10 hover:text-rose-500" : "text-muted hover:bg-surface-3 hover:text-foreground"}`}
    >
      {children}
    </button>
  );
}

/** One line's text: grows with what's typed, saves when you leave it. */
function LineText({
  value,
  autoFocus,
  disabled,
  placeholder,
  onCommit,
  onSplit,
  onBackspaceEmpty,
}: {
  value: string;
  autoFocus: boolean;
  disabled?: boolean;
  placeholder?: string;
  onCommit: (text: string) => void;
  onSplit: (before: string, after: string) => void;
  onBackspaceEmpty: () => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const ref = useRef<HTMLTextAreaElement>(null);
  const text = draft ?? value;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [text]);
  useEffect(() => {
    if (autoFocus) ref.current?.focus();
  }, [autoFocus]);
  const commit = () => {
    if (draft !== null) onCommit(draft);
    setDraft(null);
  };
  return (
    <textarea
      ref={ref}
      rows={1}
      value={text}
      disabled={disabled}
      placeholder={placeholder}
      aria-label="Script line"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        e.stopPropagation();
        const el = e.currentTarget;
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          setDraft(null);
          onSplit(text.slice(0, el.selectionStart), text.slice(el.selectionEnd));
        } else if (e.key === "Backspace" && text === "") {
          e.preventDefault();
          setDraft(null);
          onBackspaceEmpty();
        }
      }}
      className="min-w-0 flex-1 resize-none overflow-hidden border-0 bg-transparent p-0 py-0.5 text-sm leading-6 text-foreground placeholder:text-muted/60 focus:outline-none focus:ring-0 disabled:opacity-60"
    />
  );
}
