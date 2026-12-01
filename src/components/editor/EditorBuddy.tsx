"use client";

/** Clappy out in the editor: the assistant's mascot walks along the bottom
 * of the window between jobs. It wanders, stops to look around, waves now
 * and then and drops the odd tip for the tool that's open. While the editor
 * works it works too, it cheers when the work is done, watches while the
 * video plays and dozes off when left alone. It steps aside when you drag
 * near it, and clicking it opens the assistant. With reduced motion it
 * stays put in the corner. */
import { useCallback, useEffect, useRef, useState } from "react";
import AssistantMascot, { type MascotMood } from "./AssistantMascot";

const SIZE = 72;
const SPEED = 70; // px per second
const SLEEP_AFTER = 90_000;
const EDGE = 12;

/** Tips per open tool, and for when none is. */
const TIPS: Record<string, string[]> = {
  none: ["Press S to split at the playhead.", "Click me to ask for an edit in your own words.", "Ctrl+Z undoes anything. Go wild.", "Drop a marker with M."],
  text: ["Double-click text on the video to edit it."],
  captions: ["Pick the spoken language for better captions."],
  audio: ["Try Lower under speech for music under talking."],
  script: ["Enter starts a new line. Say all when you're ready."],
  filters: ["Apply to all uses this look on every clip."],
  adjust: ["Click a changed value to reset it."],
  transition: ["Transitions go between two clips: split first."],
  canvas: ["Try a Frame for screen recordings."],
  elements: ["Drag stickers on the preview to place them."],
};

type Plan = { kind: "walk"; to: number } | { kind: "look" } | { kind: "wave" } | { kind: "tip" };

export default function EditorBuddy({
  busy,
  playing,
  tool,
  onOpen,
  onHide,
}: {
  /** What the editor is busy with, or null. */
  busy: string | null;
  playing: boolean;
  /** The open tool, for tips. */
  tool: string | null;
  onOpen: () => void;
  onHide: () => void;
}) {
  const [x, setX] = useState<number | null>(null);
  const [facing, setFacing] = useState<1 | -1>(1);
  const [walkFor, setWalkFor] = useState(0);
  const [mood, setMood] = useState<MascotMood>("idle");
  const [look, setLook] = useState<{ x: number; y: number } | undefined>(undefined);
  const [bubble, setBubble] = useState<string | null>(null);
  const [hover, setHover] = useState(false);
  const [sleepy, setSleepy] = useState(false);
  const [cheer, setCheer] = useState(false);
  const xRef = useRef(0);
  const lastInput = useRef(0);
  const wasBusy = useRef(false);
  const reduced = useRef(false);
  const toolRef = useRef(tool);
  useEffect(() => {
    toolRef.current = tool;
  }, [tool]);

  const maxX = () => Math.max(EDGE, window.innerWidth - SIZE - EDGE);

  /** Walks to `to` at walking speed; resolves the walk's length in ms. */
  const walkTo = useCallback((to: number) => {
    const from = xRef.current;
    const target = Math.min(maxX(), Math.max(EDGE, to));
    const ms = Math.round((Math.abs(target - from) / SPEED) * 1000);
    if (ms < 120) return 0;
    setFacing(target < from ? -1 : 1);
    setWalkFor(ms);
    setMood("walking");
    setLook(undefined);
    xRef.current = target;
    setX(target);
    return ms;
  }, []);

  // Start in the bottom-right corner, and keep inside the window.
  useEffect(() => {
    reduced.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    lastInput.current = Date.now();
    xRef.current = maxX() - 40;
    setX(xRef.current);
    const fit = () => {
      if (xRef.current > maxX()) {
        xRef.current = maxX();
        setX(xRef.current);
      }
    };
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);

  // Activity: wakes it up; a drag near it makes it step aside.
  useEffect(() => {
    const input = (e: Event) => {
      lastInput.current = Date.now();
      setSleepy(false);
      if (e instanceof PointerEvent && e.buttons && !reduced.current) {
        const cx = xRef.current + SIZE / 2;
        if (Math.abs(e.clientX - cx) < 80 && e.clientY > window.innerHeight - SIZE - 50) {
          walkTo(e.clientX > cx ? xRef.current - 220 : xRef.current + 220);
        }
      }
    };
    window.addEventListener("pointerdown", input);
    window.addEventListener("pointermove", input);
    window.addEventListener("keydown", input);
    const nap = window.setInterval(() => Date.now() - lastInput.current > SLEEP_AFTER && setSleepy(true), 5000);
    return () => {
      window.removeEventListener("pointerdown", input);
      window.removeEventListener("pointermove", input);
      window.removeEventListener("keydown", input);
      window.clearInterval(nap);
    };
  }, [walkTo]);

  // A job that just finished: a short cheer.
  useEffect(() => {
    if (busy) wasBusy.current = true;
    else if (wasBusy.current) {
      wasBusy.current = false;
      setCheer(true);
      const t = window.setTimeout(() => setCheer(false), 2200);
      return () => window.clearTimeout(t);
    }
  }, [busy]);

  // Walking ends: back to standing.
  useEffect(() => {
    if (!walkFor) return;
    const t = window.setTimeout(() => {
      setWalkFor(0);
      setMood("idle");
    }, walkFor);
    return () => window.clearTimeout(t);
  }, [walkFor, x]);

  // The bubble fades after a while.
  useEffect(() => {
    if (!bubble) return;
    const t = window.setTimeout(() => setBubble(null), 4200);
    return () => window.clearTimeout(t);
  }, [bubble]);

  // Wandering, when nothing else is going on.
  const free = !busy && !playing && !sleepy && !cheer && !hover;
  useEffect(() => {
    if (!free || reduced.current) return;
    let t = 0;
    const next = (delay: number) => {
      t = window.setTimeout(() => {
        const r = Math.random();
        const plan: Plan =
          r < 0.5
            ? { kind: "walk", to: EDGE + Math.random() * (maxX() - EDGE) }
            : r < 0.75
              ? { kind: "look" }
              : r < 0.88
                ? { kind: "wave" }
                : { kind: "tip" };
        let took = 2500;
        if (plan.kind === "walk") took = walkTo(plan.to) + 400;
        else if (plan.kind === "look") {
          setMood("idle");
          const dir = Math.random() < 0.5 ? -1 : 1;
          setLook({ x: dir, y: -0.4 });
          window.setTimeout(() => setLook({ x: -dir, y: -0.2 }), 900);
          window.setTimeout(() => setLook(undefined), 1900);
          took = 2200;
        } else if (plan.kind === "wave") {
          setMood("waving");
          window.setTimeout(() => setMood((m) => (m === "waving" ? "idle" : m)), 1500);
          took = 1700;
        } else {
          const list = TIPS[toolRef.current ?? "none"] ?? TIPS.none;
          setBubble(list[Math.floor(Math.random() * list.length)]);
          took = 4500;
        }
        next(took + 2500 + Math.random() * 6000);
      }, delay);
    };
    next(1500 + Math.random() * 2500);
    return () => window.clearTimeout(t);
  }, [free, walkTo]);

  if (x === null) return null;
  const shown: MascotMood = busy ? "working" : cheer ? "happy" : sleepy ? "sleepy" : playing ? "listening" : hover ? "idle" : mood;
  const moving = shown === "walking";
  const say = busy ? null : bubble;

  return (
    <div
      className="pointer-events-none fixed bottom-0 left-0 z-[70]"
      style={{
        transform: `translateX(${x}px)`,
        transition: moving ? `transform ${walkFor}ms linear` : "none",
      }}
    >
      <div className="pointer-events-auto relative" onPointerEnter={() => setHover(true)} onPointerLeave={() => setHover(false)}>
        {say && (
          <div
            role="status"
            className="absolute bottom-full left-1/2 mb-1 w-max max-w-[200px] -translate-x-1/2 rounded-xl border border-border bg-surface px-2.5 py-1.5 text-center text-[11px] leading-snug text-foreground shadow-lg"
          >
            {say}
          </div>
        )}
        {hover && !say && (
          <div className="absolute bottom-full left-1/2 mb-1 flex w-max -translate-x-1/2 items-center gap-1 rounded-full border border-border bg-surface py-0.5 pl-2.5 pr-1 text-[11px] text-foreground shadow-lg">
            Ask me anything
            <button
              type="button"
              onClick={onHide}
              title="Hide the buddy (bring it back from the ⋯ menu)"
              aria-label="Hide the assistant buddy"
              className="grid h-4 w-4 place-items-center rounded-full text-muted hover:bg-surface-3 hover:text-foreground"
            >
              ×
            </button>
          </div>
        )}
        <div style={{ transform: `scaleX(${moving ? facing : 1})` }}>
          <AssistantMascot mood={shown} size={SIZE} talk={false} onActivate={onOpen} look={moving ? { x: 1, y: 0 } : look} />
        </div>
      </div>
    </div>
  );
}
