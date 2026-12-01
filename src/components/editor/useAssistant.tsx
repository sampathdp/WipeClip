"use client";

/** The editing assistant's conversation (src/app/api/assistant/route.ts):
 * the editor sends each request with a summary of the project and what the
 * assistant has learned about the user (src/lib/assistant/memory.ts), runs
 * the tools the model asks for on the user's own project, sends their
 * results back, and repeats until the model answers. Everything one
 * request changes is one undo step. What the user keeps, undoes, likes or
 * dislikes is recorded so later requests go better. */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type Anthropic from "@anthropic-ai/sdk";
import { projectSummary, transcriptText } from "@/lib/assistant/context";
import { addText, addTransitions, applyLook, cutRanges, placeMarker, removeFillers, removePauses, setAspect, setSpeed, type EditResult } from "@/lib/assistant/edits";
import { forgetFact, profileNow, profileSummary, recordFeedback, recordUndo, recordUse, rememberFact, subscribeProfile, updateProfile } from "@/lib/assistant/memory";
import type { Clock } from "@/lib/editor/clock";
import { layout, type Layout } from "@/lib/editor/timeline";
import type { CanvasAspect, FilterId, MediaSource, Project, TransitionType } from "@/lib/editor/types";
import { transcriptCurrent } from "@/lib/editor/wordEdit";
import { findInVideo } from "@/lib/editor/visualSearchRun";
import { IS_DESKTOP } from "@/lib/platform";
import { assistantTurn } from "@/lib/toolsApi";

const CONSENT_KEY = "wipeclip.assistant.consent";
/** Model turns per request (tool rounds included). */
const MAX_TURNS = 12;
/** A longer conversation starts over (what was learned is kept). */
const MAX_MESSAGES = 60;

/** Edits that change the project (recorded as used / undone). */
const CHANGES = new Set([
  "cut_ranges",
  "remove_pauses",
  "remove_filler_words",
  "add_captions",
  "add_text",
  "set_aspect",
  "apply_look",
  "add_transitions",
  "set_speed",
  "make_music",
  "cut_to_beat",
  "switch_cameras_by_speaker",
  "add_marker",
]);

export interface AssistantActions {
  transcribe: () => Promise<string>;
  captions: () => Promise<string>;
  makeMusic: (style: string) => Promise<string>;
  cutToBeat: (every: 1 | 2 | 4) => Promise<string>;
  switchCameras: (wide: boolean) => Promise<string>;
  seek: (t: number) => void;
  undo: () => void;
}

export interface ChatItem {
  id: number;
  role: "user" | "assistant" | "note";
  text: string;
  /** What the assistant did, in words. */
  steps?: { tool: string; text: string; ok: boolean }[];
  /** Tools that changed the project in this reply. */
  changed?: string[];
  feedback?: "up" | "down";
  /** The reply failed (not stopped by the user). */
  error?: boolean;
}

type Msg = Anthropic.Beta.BetaMessageParam;

export function useAssistant({
  project,
  lay,
  sources,
  canvasSize,
  clock,
  selectionLabel,
  apply,
  beginGesture,
  endGesture,
  actions,
}: {
  project: Project;
  lay: Layout;
  sources: Record<string, MediaSource>;
  canvasSize: { width: number; height: number };
  clock: Clock;
  selectionLabel: string | null;
  apply: (fn: (p: Project) => Project) => void;
  beginGesture: () => void;
  endGesture: () => void;
  actions: AssistantActions;
}) {
  const [items, setItems] = useState<ChatItem[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [consented, setConsented] = useState(() => {
    try {
      return typeof window !== "undefined" && localStorage.getItem(CONSENT_KEY) === "1";
    } catch {
      return false;
    }
  });
  const profile = useSyncExternalStore(subscribeProfile, profileNow, profileNow);
  const history = useRef<Msg[]>([]);
  const nextId = useRef(1);
  const abort = useRef<AbortController | null>(null);
  const live = useRef({ project, lay, sources, canvasSize, selectionLabel, actions });
  useEffect(() => {
    live.current = { project, lay, sources, canvasSize, selectionLabel, actions };
  }, [project, lay, sources, canvasSize, selectionLabel, actions]);
  /** The project right after the last reply that changed it, to tell when
   * the user undoes exactly that. */
  const lastChange = useRef<{ after: Project; tools: string[]; itemId: number } | null>(null);

  const push = (item: Omit<ChatItem, "id">) => {
    const id = nextId.current++;
    setItems((xs) => [...xs, { ...item, id }]);
    return id;
  };
  const patch = (id: number, p: Partial<ChatItem>) => setItems((xs) => xs.map((x) => (x.id === id ? { ...x, ...p } : x)));

  /** The latest project, after React has applied what was just changed. */
  const settled = () => new Promise<Project>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(live.current.project))));

  const run = useCallback(
    async (name: string, input: Record<string, unknown>, cur: Project): Promise<{ text: string; ok: boolean; project?: Project }> => {
      const fps = live.current.lay.fps;
      const pure = (r: EditResult) => (r.ok ? { text: r.message, ok: true, project: r.project } : { text: r.error, ok: false });
      const num = (k: string) => Number(input[k]);
      const a = live.current.actions;
      switch (name) {
        case "get_transcript": {
          const t = cur.transcript;
          if (!t) return { text: "There is no transcript. Call transcribe first.", ok: false };
          const stale = transcriptCurrent(t, layout(cur, fps)) ? "" : "Warning: the transcript is out of date; times may be wrong. Call transcribe for exact times.\n";
          return { text: stale + transcriptText(t.words, input.from === null ? null : num("from"), input.to === null ? null : num("to")), ok: true };
        }
        case "search_footage": {
          if (!IS_DESKTOP) return { text: "Visual search runs in the desktop app only.", ok: false };
          setBusy("Looking through the video…");
          const found = await findInVideo(String(input.query ?? ""), { lay: layout(cur, fps), project: cur, sources: live.current.sources }, (p) =>
            setBusy(p.stage === "download" ? `Downloading the search model (first time only)… ${Math.round(p.value * 100)}%` : `Looking through the video… ${Math.round(p.value * 100)}%`)
          );
          if (!found.length) return { text: "Nothing to search: there's no video.", ok: true };
          const lines = found.map((r, i) => `${i + 1}. ${r.start.toFixed(1)}s-${r.end.toFixed(1)}s (best at ${r.peak.toFixed(1)}s): ${r.strength === "strong" ? "clear match" : r.strength === "good" ? "likely match" : "weak, closest guess"}`);
          return { text: lines.join("\n"), ok: true };
        }
        case "cut_ranges":
          return pure(cutRanges(cur, fps, Array.isArray(input.ranges) ? (input.ranges as { start: number; end: number }[]) : []));
        case "remove_pauses":
          return pure(removePauses(cur, fps, num("longer_than")));
        case "remove_filler_words":
          return pure(removeFillers(cur, fps));
        case "add_text":
          return pure(addText(cur, fps, input as never));
        case "set_aspect":
          return pure(setAspect(cur, String(input.aspect) as CanvasAspect));
        case "apply_look":
          return pure(applyLook(cur, String(input.filter) as FilterId, num("intensity")));
        case "add_transitions":
          return pure(addTransitions(cur, String(input.type) as TransitionType | "none", num("duration")));
        case "set_speed":
          return pure(setSpeed(cur, input.clip === null ? null : num("clip"), num("speed")));
        case "add_marker":
          return pure(placeMarker(cur, fps, num("time"), String(input.label ?? "")));
        case "seek":
          a.seek(num("time"));
          return { text: `Playhead at ${num("time").toFixed(1)}s.`, ok: true };
        case "transcribe":
          setBusy("Transcribing…");
          return { text: await a.transcribe(), ok: true };
        case "add_captions":
          setBusy("Adding captions…");
          return { text: await a.captions(), ok: true };
        case "make_music":
          setBusy("Making music…");
          return { text: await a.makeMusic(String(input.style)), ok: true };
        case "cut_to_beat":
          return { text: await a.cutToBeat(num("every") as 1 | 2 | 4), ok: true };
        case "switch_cameras_by_speaker":
          return { text: await a.switchCameras(input.wide_main !== false), ok: true };
        case "remember": {
          let id: string | null = null;
          updateProfile((p) => {
            const r = rememberFact(p, String(input.fact ?? ""));
            id = r.fact?.id ?? null;
            return r.profile;
          });
          return id ? { text: `Saved as ${id}.`, ok: true } : { text: "Nothing to remember.", ok: false };
        }
        case "forget": {
          const id = String(input.fact_id ?? "");
          let removed = false;
          updateProfile((p) => {
            const r = forgetFact(p, id);
            removed = r.removed;
            return r.profile;
          });
          return { text: removed ? `Forgot ${id}.` : `There is no preference ${id}.`, ok: removed };
        }
        default:
          return { text: `Unknown tool ${name}.`, ok: false };
      }
    },
    []
  );

  const send = useCallback(
    async (request: string) => {
      const text = request.trim();
      if (!text || busy) return;
      if (history.current.length > MAX_MESSAGES) {
        history.current = [];
        push({ role: "note", text: "Started a new conversation (what I learned about you is kept)." });
      }
      push({ role: "user", text });
      const ctrl = (abort.current = new AbortController());
      const L = live.current;
      const context = projectSummary(L.project, L.lay, L.sources, L.canvasSize, { playhead: clock.get(), selection: L.selectionLabel });
      history.current.push({
        role: "user",
        content: [{ type: "text", text: `<project>\n${context}\n</project>\n<profile>\n${profileSummary(profileNow())}\n</profile>\n\n${text}` }],
      });
      const replyId = push({ role: "assistant", text: "", steps: [] });
      const steps: ChatItem["steps"] = [];
      const changed: string[] = [];
      let cur = L.project;
      setBusy("Thinking…");
      beginGesture();
      try {
        for (let turn = 0; turn < MAX_TURNS; turn++) {
          const res = await assistantTurn(history.current, ctrl.signal);
          history.current.push({ role: "assistant", content: res.content });
          const said = res.content
            .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
            .map((b) => b.text)
            .join("\n")
            .trim();
          if (said) patch(replyId, { text: said });
          if (res.stop_reason === "refusal") {
            patch(replyId, { text: "I can't help with that request." });
            break;
          }
          if (res.stop_reason !== "tool_use") break;
          const uses = res.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
          const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
          for (const u of uses) {
            if (ctrl.signal.aborted) throw new DOMException("Stopped", "AbortError");
            let out: { text: string; ok: boolean; project?: Project };
            try {
              out = await run(u.name, (u.input ?? {}) as Record<string, unknown>, cur);
            } catch (e) {
              out = { text: e instanceof Error ? e.message : "That didn't work.", ok: false };
            }
            if (out.project) {
              const next = out.project;
              apply(() => next);
              cur = next;
            } else if (CHANGES.has(u.name)) {
              // The editor changed the project itself (captions, music...).
              cur = await settled();
            }
            if (out.ok && CHANGES.has(u.name) && !/^No /.test(out.text)) changed.push(u.name);
            steps.push({ tool: u.name, text: out.text, ok: out.ok });
            patch(replyId, { steps: [...steps] });
            results.push({ type: "tool_result", tool_use_id: u.id, content: out.text, ...(out.ok ? {} : { is_error: true }) });
            setBusy("Thinking…");
          }
          history.current.push({ role: "user", content: results });
          if (turn === MAX_TURNS - 1) patch(replyId, { text: `${said ? `${said}\n` : ""}(Stopped after many steps. Ask me to continue if needed.)` });
        }
      } catch (e) {
        const stopped = e instanceof DOMException && e.name === "AbortError";
        patch(replyId, { text: stopped ? "Stopped." : e instanceof Error ? e.message : "The assistant couldn't answer.", error: !stopped });
        // The conversation can't continue from a half-finished turn.
        history.current = [];
      } finally {
        endGesture();
        setBusy(null);
        abort.current = null;
      }
      if (changed.length) {
        patch(replyId, { changed: [...new Set(changed)] });
        updateProfile((p) => recordUse(p, changed));
        lastChange.current = { after: await settled(), tools: [...new Set(changed)], itemId: replyId };
      }
    },
    [busy, clock, apply, beginGesture, endGesture, run]
  );

  /** Called before every undo: undoing exactly the last reply's change
   * teaches that it wasn't wanted. */
  const noteUndo = useCallback((current: Project) => {
    const last = lastChange.current;
    if (last && last.after === current) {
      updateProfile((p) => recordUndo(p, last.tools));
      lastChange.current = null;
    }
  }, []);

  const rate = useCallback((item: ChatItem, good: boolean, comment = "") => {
    if (item.feedback) return;
    updateProfile((p) => recordFeedback(p, item.changed ?? item.steps?.map((s) => s.tool) ?? [], good, comment));
    setItems((xs) => xs.map((x) => (x.id === item.id ? { ...x, feedback: good ? "up" : "down" } : x)));
  }, []);

  const undoReply = useCallback(
    (item: ChatItem) => {
      if (lastChange.current?.itemId !== item.id) return;
      live.current.actions.undo();
    },
    []
  );

  return {
    items,
    busy,
    profile,
    consented,
    canUndo: (item: ChatItem) => lastChange.current?.itemId === item.id,
    consent: () => {
      try {
        localStorage.setItem(CONSENT_KEY, "1");
      } catch {
        // asked again next time
      }
      setConsented(true);
    },
    send,
    stop: () => abort.current?.abort(),
    reset: () => {
      history.current = [];
      setItems([]);
    },
    noteUndo,
    rate,
    undoReply,
  };
}

export type AssistantState = ReturnType<typeof useAssistant>;
