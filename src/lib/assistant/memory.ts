/** What the editing assistant learns about the user, kept on this device
 * only (localStorage), shown and editable in the assistant panel, and sent
 * - as a short summary - with each request the user makes to it:
 *
 * - told: preferences the user stated ("always add captions", "I hate
 *   fades"), saved by the assistant's remember tool or typed in the panel;
 * - habits: what the user picks in the editor themselves (canvas shape,
 *   music style, transitions, filters, export format...), counted;
 * - outcomes: which of the assistant's edits were kept, undone, liked or
 *   disliked, so it repeats what works and is careful with what doesn't;
 * - lessons: what the user wrote when they disliked a reply.
 *
 * Learning from habits and outcomes can be turned off; told preferences
 * are only ever added on purpose. Pure apart from load/save - see
 * tests/desktop/assistantMemory.test.ts. */

export interface Fact {
  id: string;
  text: string;
  source: "told" | "lesson";
  at: number;
}

export interface Habit {
  key: string;
  value: string;
  count: number;
  at: number;
}

export interface ToolOutcome {
  used: number;
  undone: number;
  liked: number;
  disliked: number;
}

export interface AssistantProfile {
  version: 1;
  /** Learn from habits and outcomes (told preferences are always kept). */
  learning: boolean;
  facts: Fact[];
  habits: Habit[];
  tools: Record<string, ToolOutcome>;
  nextId: number;
}

export const MAX_FACTS = 40;
export const MAX_FACT_CHARS = 200;
const MAX_VALUES_PER_HABIT = 6;
const STORAGE_KEY = "wipeclip.assistant.profile";

/** What the habits are about, in words the model reads. */
export const HABIT_LABELS: Record<string, string> = {
  aspect: "canvas shape",
  music: "music style",
  beat: "cutting to the beat",
  transition: "transition",
  filter: "color filter",
  export: "export format",
  resolution: "export resolution",
  captions: "caption style",
  pause: "pause removal threshold (s)",
};

export function emptyProfile(): AssistantProfile {
  return { version: 1, learning: true, facts: [], habits: [], tools: {}, nextId: 1 };
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Adds a preference the user stated; the same one again is just refreshed. */
export function rememberFact(p: AssistantProfile, text: string, source: Fact["source"] = "told", now = Date.now()): { profile: AssistantProfile; fact: Fact | null } {
  const clean = text.replace(/\s+/g, " ").trim().slice(0, MAX_FACT_CHARS);
  if (!clean) return { profile: p, fact: null };
  const same = p.facts.find((f) => norm(f.text) === norm(clean));
  if (same) {
    const fact = { ...same, at: now };
    return { profile: { ...p, facts: [...p.facts.filter((f) => f !== same), fact] }, fact };
  }
  const fact: Fact = { id: `f${p.nextId}`, text: clean, source, at: now };
  // Over the cap, the oldest lesson goes first, then the oldest preference.
  let facts = [...p.facts, fact];
  while (facts.length > MAX_FACTS) {
    const lesson = facts.findIndex((f) => f.source === "lesson");
    facts = facts.filter((_, i) => i !== (lesson >= 0 ? lesson : 0));
  }
  return { profile: { ...p, facts, nextId: p.nextId + 1 }, fact };
}

export function forgetFact(p: AssistantProfile, id: string): { profile: AssistantProfile; removed: boolean } {
  const facts = p.facts.filter((f) => f.id !== id);
  return { profile: { ...p, facts }, removed: facts.length !== p.facts.length };
}

/** Counts a choice the user made in the editor (when learning is on). */
export function observe(p: AssistantProfile, key: string, value: string | number, now = Date.now()): AssistantProfile {
  if (!p.learning || !(key in HABIT_LABELS)) return p;
  const v = String(value).slice(0, 40);
  const at = p.habits.findIndex((h) => h.key === key && h.value === v);
  let habits = at >= 0 ? p.habits.map((h, i) => (i === at ? { ...h, count: h.count + 1, at: now } : h)) : [...p.habits, { key, value: v, count: 1, at: now }];
  // Keep the most used values of each habit.
  const mine = habits.filter((h) => h.key === key).sort((a, b) => b.count - a.count || b.at - a.at);
  const drop = new Set(mine.slice(MAX_VALUES_PER_HABIT));
  habits = habits.filter((h) => !drop.has(h));
  return { ...p, habits };
}

function bump(p: AssistantProfile, tools: string[], field: keyof ToolOutcome): AssistantProfile {
  if (!p.learning || tools.length === 0) return p;
  const next = { ...p.tools };
  for (const t of new Set(tools)) next[t] = { ...(next[t] ?? { used: 0, undone: 0, liked: 0, disliked: 0 }), [field]: (next[t]?.[field] ?? 0) + 1 };
  return { ...p, tools: next };
}

/** The tools that changed the project in one assistant turn were used... */
export const recordUse = (p: AssistantProfile, tools: string[]) => bump(p, tools, "used");
/** ...then undone by the user... */
export const recordUndo = (p: AssistantProfile, tools: string[]) => bump(p, tools, "undone");

/** ...or rated. A thumbs-down with a comment becomes a lesson. */
export function recordFeedback(p: AssistantProfile, tools: string[], good: boolean, comment = "", now = Date.now()): AssistantProfile {
  let next = bump(p, tools, good ? "liked" : "disliked");
  const c = comment.trim();
  if (c) next = rememberFact(next, good ? `Liked: ${c}` : `Didn't like: ${c}`, "lesson", now).profile;
  return next;
}

/** The profile as the model reads it: short, most useful first. */
export function profileSummary(p: AssistantProfile): string {
  const lines: string[] = [];
  const told = p.facts.filter((f) => f.source === "told").sort((a, b) => b.at - a.at);
  if (told.length) {
    lines.push("Preferences the user told you (follow them unless this request says otherwise):");
    for (const f of told) lines.push(`- [${f.id}] ${f.text}`);
  }
  const lessons = p.facts.filter((f) => f.source === "lesson").sort((a, b) => b.at - a.at).slice(0, 10);
  if (lessons.length) {
    lines.push("Feedback the user gave on earlier replies:");
    for (const f of lessons) lines.push(`- [${f.id}] ${f.text}`);
  }
  if (p.learning) {
    const habits: string[] = [];
    for (const key of Object.keys(HABIT_LABELS)) {
      const mine = p.habits.filter((h) => h.key === key);
      const total = mine.reduce((n, h) => n + h.count, 0);
      if (total < 2) continue;
      const top = mine.reduce((a, b) => (b.count > a.count ? b : a));
      const share = top.count / total;
      if (share >= 0.6) habits.push(`- ${HABIT_LABELS[key]}: usually ${top.value} (${top.count} of ${total} times)`);
      else habits.push(`- ${HABIT_LABELS[key]}: varies (${mine.sort((a, b) => b.count - a.count).slice(0, 3).map((h) => `${h.value} ${h.count}x`).join(", ")})`);
    }
    if (habits.length) {
      lines.push("What the user usually picks in the editor (use as defaults when the request leaves it open, and say so):");
      lines.push(...habits);
    }
    const outcomes: string[] = [];
    for (const [tool, o] of Object.entries(p.tools).sort()) {
      if (o.used >= 2 && o.undone / o.used >= 0.4) outcomes.push(`- ${tool}: undone ${o.undone} of ${o.used} times - be more conservative, or ask first`);
      else if (o.disliked >= 2 && o.disliked > o.liked) outcomes.push(`- ${tool}: disliked ${o.disliked} times`);
      else if (o.used >= 3 && o.undone === 0) outcomes.push(`- ${tool}: kept every time (${o.used})`);
    }
    if (outcomes.length) {
      lines.push("How your earlier edits went:");
      lines.push(...outcomes);
    }
  }
  return lines.length ? lines.join("\n") : "Nothing learned yet.";
}

/** A stored profile, checked field by field (anything else is dropped). */
export function parseProfile(raw: unknown): AssistantProfile {
  const p = raw as Partial<AssistantProfile> | null;
  const base = emptyProfile();
  if (!p || p.version !== 1) return base;
  const facts = Array.isArray(p.facts)
    ? p.facts.filter((f) => f && typeof f.id === "string" && typeof f.text === "string" && (f.source === "told" || f.source === "lesson") && Number.isFinite(f.at)).slice(-MAX_FACTS)
    : [];
  const habits = Array.isArray(p.habits)
    ? p.habits.filter((h) => h && typeof h.key === "string" && h.key in HABIT_LABELS && typeof h.value === "string" && Number.isFinite(h.count) && Number.isFinite(h.at))
    : [];
  const tools: Record<string, ToolOutcome> = {};
  for (const [k, o] of Object.entries(p.tools ?? {})) {
    if (o && [o.used, o.undone, o.liked, o.disliked].every(Number.isFinite)) tools[k] = { used: o.used, undone: o.undone, liked: o.liked, disliked: o.disliked };
  }
  const maxId = Math.max(0, ...facts.map((f) => Number(f.id.slice(1)) || 0));
  return { version: 1, learning: p.learning !== false, facts, habits, tools, nextId: Math.max(maxId + 1, Number(p.nextId) || 1) };
}

export function loadProfile(): AssistantProfile {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? parseProfile(JSON.parse(raw)) : emptyProfile();
  } catch {
    return emptyProfile();
  }
}

export function saveProfile(p: AssistantProfile): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(p));
  } catch {
    // storage unavailable: kept for this session only
  }
}

export function clearProfile(): AssistantProfile {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // nothing stored
  }
  return emptyProfile();
}

// --- live profile (one per window), with listeners for the panel -------------------

let current: AssistantProfile | null = null;
const listeners = new Set<() => void>();

export function profileNow(): AssistantProfile {
  current ??= loadProfile();
  return current;
}

export function updateProfile(fn: (p: AssistantProfile) => AssistantProfile): AssistantProfile {
  const next = fn(profileNow());
  if (next !== current) {
    current = next;
    saveProfile(next);
    listeners.forEach((l) => l());
  }
  return next;
}

export function subscribeProfile(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Records a choice the user made in the editor (see observe). */
export function learnChoice(key: string, value: string | number): void {
  updateProfile((p) => observe(p, key, value));
}
