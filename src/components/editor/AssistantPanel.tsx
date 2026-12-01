"use client";

/** The editing assistant (useAssistant.tsx): ask for an edit in your own
 * words. Shows what it did, lets you rate or undo each reply, and shows -
 * and lets you change - everything it has learned about you. */
import { useEffect, useRef, useState } from "react";
import { HABIT_LABELS, clearProfile, forgetFact, rememberFact, updateProfile, type AssistantProfile } from "@/lib/assistant/memory";
import AssistantMascot, { type MascotMood } from "./AssistantMascot";
import { Hint, PanelShell } from "./Inspector";
import type { AssistantState, ChatItem } from "./useAssistant";

const STARTERS = [
  "Remove the long pauses and the ums",
  "Make it vertical with captions",
  "Add upbeat music and cut the clips to the beat",
  "Find the shots with a dog and put a marker on each",
];

const TOOL_WORDS: Record<string, string> = {
  get_transcript: "Read the transcript",
  search_footage: "Searched the video",
  cut_ranges: "Cut",
  remove_pauses: "Removed pauses",
  remove_filler_words: "Removed filler words",
  transcribe: "Transcribed",
  add_captions: "Added captions",
  add_text: "Added text",
  set_aspect: "Canvas",
  apply_look: "Filter",
  add_transitions: "Transitions",
  set_speed: "Speed",
  make_music: "Music",
  cut_to_beat: "Cut to the beat",
  switch_cameras_by_speaker: "Camera switching",
  add_marker: "Marker",
  seek: "Moved the playhead",
  remember: "Remembered",
  forget: "Forgot",
};

export function AssistantPanel({ a, signedIn, onSignIn, onClose }: { a: AssistantState; signedIn: boolean; onSignIn: () => void; onClose: () => void }) {
  const [text, setText] = useState("");
  const [tab, setTab] = useState<"chat" | "memory">("chat");
  const [typing, setTyping] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Not returned: newer browsers return a Promise from scrollIntoView,
    // which React would take for a cleanup function.
    end.current?.scrollIntoView({ block: "end" });
  }, [a.items, a.busy]);
  const mood = useMascotMood(a, typing && text.trim().length > 0);

  const submit = (t: string) => {
    if (!t.trim() || a.busy) return;
    void a.send(t);
    setText("");
  };

  return (
    <PanelShell title="Assistant" onClose={onClose}>
      <div className="mb-3 flex gap-1.5 text-xs">
        {(["chat", "memory"] as const).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`rounded-lg border px-2.5 py-1 font-semibold ${tab === k ? "border-accent/60 bg-accent/10 text-foreground" : "border-border text-muted"}`}
          >
            {k === "chat" ? "Chat" : "What I know about you"}
          </button>
        ))}
      </div>
      <div className="mb-2 flex items-end gap-2">
        <AssistantMascot mood={mood} size={84} />
        <Hint className="mb-2">
          {mood === "thinking"
            ? "Hmm, let me think…"
            : mood === "working"
              ? a.busy
              : mood === "happy"
                ? "Done! That's a wrap."
                : mood === "oops"
                  ? "Oops. That didn't work."
                  : mood === "sleepy"
                    ? "Zzz… type something to wake me."
                    : mood === "listening"
                      ? "I'm all ears."
                      : "Hi, I'm Clappy. Tell me what to edit."}
        </Hint>
      </div>
      {tab === "memory" ? (
        <MemoryView profile={a.profile} />
      ) : !signedIn ? (
        <div className="space-y-2 text-xs">
          <p className="text-muted">Sign in to use the assistant.</p>
          <button type="button" onClick={onSignIn} className="btn-primary rounded-xl px-3 py-2 font-semibold">
            Sign in
          </button>
        </div>
      ) : !a.consented ? (
        <div className="space-y-2 rounded-lg bg-surface-2/50 p-2.5 text-[11px] text-foreground" role="alertdialog" aria-label="Before you use the assistant">
          <p className="font-semibold">Before you start</p>
          <p>
            The assistant sends your request, a text summary of your project (clip times, file names, layer texts, the transcript when it needs it) and the
            preferences it has learned about you to WipeClip&apos;s server, which passes them to an AI provider to plan the edit. No video, pictures or sound
            are sent. Nothing is stored there.
          </p>
          <p>
            It learns from what you tell it and from how you edit (canvas shapes, music, transitions, which of its edits you keep or undo). That stays on this
            device; you can see, change or clear it under “What I know about you”, or turn learning off.
          </p>
          <button type="button" onClick={a.consent} className="btn-primary rounded-xl px-3 py-1.5 text-xs font-semibold">
            Agree and start
          </button>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-2">
          <div className="min-h-[160px] flex-1 space-y-2 overflow-y-auto pr-1">
            {a.items.length === 0 && (
              <div className="space-y-1.5">
                <Hint>Ask for an edit in your own words. It sees a summary of your project, never the video itself.</Hint>
                {STARTERS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => submit(s)}
                    className="block w-full rounded-lg border border-border px-2 py-1.5 text-left text-[11px] hover:border-accent/40"
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
            {a.items.map((item) => (
              <Message key={item.id} item={item} a={a} />
            ))}
            {a.busy && (
              <p className="text-[11px] text-muted" role="status">
                {a.busy}
              </p>
            )}
            <div ref={end} />
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submit(text);
            }}
            className="space-y-1.5"
          >
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              onFocus={() => setTyping(true)}
              onBlur={() => setTyping(false)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  submit(text);
                }
                e.stopPropagation();
              }}
              rows={2}
              maxLength={2000}
              placeholder="e.g. cut the boring parts and add a title"
              aria-label="Ask the assistant"
              className="w-full resize-none rounded-lg border border-border bg-surface px-2 py-1.5 text-xs"
            />
            <div className="flex gap-2">
              {a.busy ? (
                <button type="button" onClick={a.stop} className="flex-1 rounded-lg border border-border py-1.5 text-xs font-semibold hover:border-accent/40">
                  Stop
                </button>
              ) : (
                <button type="submit" disabled={!text.trim()} className="btn-primary flex-1 rounded-xl py-1.5 text-xs font-semibold disabled:opacity-50">
                  Send
                </button>
              )}
              {a.items.length > 0 && !a.busy && (
                <button
                  type="button"
                  onClick={a.reset}
                  className="rounded-lg border border-border px-3 text-xs hover:border-accent/40"
                  title="Start a new conversation (what it learned is kept)"
                >
                  New
                </button>
              )}
            </div>
          </form>
        </div>
      )}
    </PanelShell>
  );
}

function Message({ item, a }: { item: ChatItem; a: AssistantState }) {
  const [why, setWhy] = useState<string | null>(null);
  if (item.role === "note") return <p className="text-center text-[10px] text-muted">{item.text}</p>;
  if (item.role === "user") return <p className="ml-6 rounded-lg bg-accent-2/10 px-2 py-1.5 text-xs text-foreground">{item.text}</p>;
  return (
    <div className="mr-4 flex items-start gap-1.5">
      <span className="mt-0.5 shrink-0">
        <AssistantMascot mood="idle" size={24} still />
      </span>
      <div className="min-w-0 flex-1 space-y-1 rounded-lg border border-border px-2 py-1.5 text-xs">
        {item.steps && item.steps.length > 0 && (
          <ul className="space-y-0.5">
            {item.steps
              .filter((s) => s.tool !== "get_transcript")
              .map((s, i) => (
                <li key={i} className={`text-[10px] ${s.ok ? "text-muted" : "text-red-600 dark:text-red-400"}`} title={s.text}>
                  {s.ok ? "✓" : "✕"} {TOOL_WORDS[s.tool] ?? s.tool}: {s.text.split("\n")[0].slice(0, 120)}
                </li>
              ))}
          </ul>
        )}
        {item.text && <p className="whitespace-pre-wrap text-foreground">{item.text}</p>}
        {!a.busy && item.text && (
          <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[10px]">
            {item.feedback ? (
              <span className="text-muted">{item.feedback === "up" ? "Thanks, noted." : "Noted, I'll do better."}</span>
            ) : why !== null ? (
              <form
                className="flex w-full gap-1"
                onSubmit={(e) => {
                  e.preventDefault();
                  a.rate(item, false, why);
                }}
              >
                <input
                  autoFocus
                  value={why}
                  onChange={(e) => setWhy(e.target.value)}
                  onKeyDown={(e) => e.stopPropagation()}
                  maxLength={160}
                  placeholder="What should I do differently? (optional)"
                  className="min-w-0 flex-1 rounded border border-border bg-surface px-1.5 py-0.5"
                />
                <button type="submit" className="rounded border border-border px-1.5 hover:border-accent/40">
                  Send
                </button>
              </form>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => a.rate(item, true)}
                  className="rounded border border-border px-1.5 hover:border-accent/40"
                  aria-label="Good reply"
                >
                  👍
                </button>
                <button type="button" onClick={() => setWhy("")} className="rounded border border-border px-1.5 hover:border-accent/40" aria-label="Bad reply">
                  👎
                </button>
              </>
            )}
            {a.canUndo(item) && (
              <button type="button" onClick={() => a.undoReply(item)} className="rounded border border-border px-1.5 font-semibold hover:border-accent/40">
                Undo this
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** Seconds without anything happening before the mascot dozes off. */
const SLEEP_AFTER = 90;

/** The mascot's mood from what the assistant is doing: thinking or
 * working while busy, happy for a moment after an edit, worried after a
 * failure, listening while you type, asleep when left alone. */
function useMascotMood(a: AssistantState, typing: boolean): MascotMood {
  const last = [...a.items].reverse().find((x) => x.role === "assistant");
  const lastId = last?.id ?? 0;
  const lastMood: MascotMood | null = !last || a.busy ? null : last.error ? "oops" : last.changed?.length ? "happy" : null;
  // The reply whose happy / worried moment is over.
  const [shown, setShown] = useState(0);
  // What was going on when it fell asleep (anything new wakes it).
  const activity = `${a.items.length}|${typing}|${!!a.busy}`;
  const [asleepAt, setAsleepAt] = useState<string | null>(null);

  useEffect(() => {
    if (!lastMood) return;
    const t = setTimeout(() => setShown(lastId), lastMood === "happy" ? 2800 : 4000);
    return () => clearTimeout(t);
  }, [lastId, lastMood]);

  useEffect(() => {
    if (a.busy || typing) return;
    const t = setTimeout(() => setAsleepAt(activity), SLEEP_AFTER * 1000);
    return () => clearTimeout(t);
  }, [a.busy, typing, activity]);

  if (a.busy) return a.busy === "Thinking…" ? "thinking" : "working";
  if (typing) return "listening";
  if (lastMood && shown !== lastId) return lastMood;
  return asleepAt === activity ? "sleepy" : "idle";
}

function MemoryView({ profile }: { profile: AssistantProfile }) {
  const [add, setAdd] = useState("");
  const told = profile.facts.filter((f) => f.source === "told");
  const lessons = profile.facts.filter((f) => f.source === "lesson");
  const habits = Object.keys(HABIT_LABELS)
    .map((k) => ({
      key: k,
      values: profile.habits.filter((h) => h.key === k).sort((a, b) => b.count - a.count),
    }))
    .filter((h) => h.values.length);
  const outcomes = Object.entries(profile.tools).filter(([, o]) => o.used || o.liked || o.disliked);
  const remove = (id: string) => updateProfile((p) => forgetFact(p, id).profile);
  return (
    <div className="space-y-4 text-xs">
      <Hint>Kept on this device only, and sent as a short summary with each request so the assistant edits the way you like.</Hint>
      <label className="flex items-center gap-2 font-medium">
        <input
          type="checkbox"
          className="accent-[var(--accent)]"
          checked={profile.learning}
          onChange={(e) => updateProfile((p) => ({ ...p, learning: e.target.checked }))}
        />
        Learn from how I edit and rate replies
      </label>
      <section className="space-y-1.5">
        <p className="font-semibold">Your preferences</p>
        {told.length === 0 && <Hint>None yet. Tell the assistant things like “always add captions” and it saves them here.</Hint>}
        {told.map((f) => (
          <div key={f.id} className="flex items-start justify-between gap-2 rounded-lg bg-surface-2 px-2 py-1">
            <span>{f.text}</span>
            <button type="button" onClick={() => remove(f.id)} className="shrink-0 text-[11px] font-semibold text-accent-2 hover:underline">
              Remove
            </button>
          </div>
        ))}
        <form
          className="flex gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            if (add.trim()) updateProfile((p) => rememberFact(p, add).profile);
            setAdd("");
          }}
        >
          <input
            value={add}
            onChange={(e) => setAdd(e.target.value)}
            onKeyDown={(e) => e.stopPropagation()}
            maxLength={200}
            placeholder="Add one, e.g. Never use fade transitions"
            className="min-w-0 flex-1 rounded-lg border border-border bg-surface px-2 py-1"
          />
          <button type="submit" className="rounded-lg border border-border px-2 hover:border-accent/40">
            Add
          </button>
        </form>
      </section>
      {lessons.length > 0 && (
        <section className="space-y-1.5">
          <p className="font-semibold">Your feedback</p>
          {lessons.map((f) => (
            <div key={f.id} className="flex items-start justify-between gap-2 rounded-lg bg-surface-2 px-2 py-1">
              <span>{f.text}</span>
              <button type="button" onClick={() => remove(f.id)} className="shrink-0 text-[11px] font-semibold text-accent-2 hover:underline">
                Remove
              </button>
            </div>
          ))}
        </section>
      )}
      {profile.learning && habits.length > 0 && (
        <section className="space-y-1">
          <p className="font-semibold">What you usually pick</p>
          {habits.map((h) => (
            <p key={h.key} className="text-[11px]">
              <span className="text-muted">{HABIT_LABELS[h.key]}:</span>{" "}
              {h.values
                .slice(0, 3)
                .map((v) => `${v.value} (${v.count}×)`)
                .join(", ")}
            </p>
          ))}
        </section>
      )}
      {profile.learning && outcomes.length > 0 && (
        <section className="space-y-1">
          <p className="font-semibold">How its edits went</p>
          {outcomes.map(([tool, o]) => (
            <p key={tool} className="text-[11px]">
              <span className="text-muted">{TOOL_WORDS[tool] ?? tool}:</span> used {o.used}, undone {o.undone}
              {o.liked || o.disliked ? `, 👍 ${o.liked} 👎 ${o.disliked}` : ""}
            </p>
          ))}
        </section>
      )}
      <button
        type="button"
        onClick={() =>
          updateProfile(() => ({
            ...clearProfile(),
            learning: profile.learning,
          }))
        }
        className="text-[11px] font-semibold text-red-600 hover:underline dark:text-red-400"
      >
        Forget everything
      </button>
    </div>
  );
}
