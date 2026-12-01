/** Voiceover scripts (the Script tool): a script written line by line, each
 * line said by text to speech (tts.ts) into its own audio clip at its time
 * on the timeline. The lines remember the clip they were said into and the
 * text it was made from, so an edited line shows as changed until it is
 * said again.
 */
import type { AudioClip, ScriptLine, VoiceScript } from "./types";

/** Seconds between one line's clip and the next when lines are placed in a row. */
export const LINE_GAP = 0.35;

export type LineStatus = "new" | "voiced" | "changed";

export const EMPTY_SCRIPT: VoiceScript = { voice: "video", language: "en", lines: [] };

/** A pasted script as lines: one per paragraph or line break, trimmed. */
export function splitScript(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

/** About how long a line takes to say (150 words a minute), before it's made. */
export function estimateSeconds(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(0.8, Math.round((words / 2.5 + 0.3) * 10) / 10);
}

/** The audio clip a line was said into, if it's still on the timeline. */
export function lineClip(line: ScriptLine, audio: AudioClip[]): AudioClip | undefined {
  return line.audioId ? audio.find((a) => a.id === line.audioId) : undefined;
}

export function lineStatus(line: ScriptLine, audio: AudioClip[]): LineStatus {
  if (!lineClip(line, audio)) return "new";
  return line.said === line.text.trim() ? "voiced" : "changed";
}

/** Where a line starts: its clip's start once said (the clip may have been
 * moved on the timeline), its planned time before. */
export function lineStart(line: ScriptLine, audio: AudioClip[]): number {
  return lineClip(line, audio)?.start ?? line.at;
}

/** Where a line ends: its clip's end, or its estimated length. */
export function lineEnd(line: ScriptLine, audio: AudioClip[]): number {
  const c = lineClip(line, audio);
  return c ? c.start + c.duration : line.at + estimateSeconds(line.text);
}

/** New lines placed one after another from `from`, each at its estimated length. */
export function placeLines(texts: string[], from: number, newId: () => string): ScriptLine[] {
  let at = from;
  return texts.map((text) => {
    const line: ScriptLine = { id: newId(), text, at: Math.round(at * 100) / 100 };
    at += estimateSeconds(text) + LINE_GAP;
    return line;
  });
}

/** Lines that need saying: new ones and ones edited since. */
export function pendingLines(script: VoiceScript, audio: AudioClip[]): ScriptLine[] {
  return script.lines.filter((l) => l.text.trim() && lineStatus(l, audio) !== "voiced");
}

/** Where a line is said: its own time, but never over the end of the line
 * before it (which may have come out longer than estimated). */
export function sayAt(script: VoiceScript, audio: AudioClip[], id: string): number {
  const i = script.lines.findIndex((l) => l.id === id);
  const line = script.lines[i];
  if (!line) return 0;
  const own = lineStart(line, audio);
  const prev = script.lines[i - 1];
  if (!prev || lineStatus(prev, audio) === "new") return own;
  return Math.max(own, Math.round((lineEnd(prev, audio) + LINE_GAP) * 100) / 100);
}

/** Lines sorted by where they start. */
export function sortedLines(script: VoiceScript, audio: AudioClip[]): ScriptLine[] {
  return [...script.lines].sort((a, b) => lineStart(a, audio) - lineStart(b, audio));
}
