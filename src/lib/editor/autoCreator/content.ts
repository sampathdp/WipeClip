/** Content understanding without a language model: sentences from word
 * timings, the stretches between them, and scores from signals the user can
 * check (cue phrases, numbers, questions, repeated topic words, loudness,
 * movement). It doesn't know what is true or important to the speaker, and
 * every score says what it rests on. Pure. */
import type { TranscriptWord } from "../types.ts";
import type { Analysis, Confidence, ContentType, Moment, Range, SourceAnalysis } from "./types.ts";

const SENTENCE_GAP = 0.7;
const MAX_SENTENCE = 20;
/** A stretch without words at least this long is its own visual moment. */
const MIN_VISUAL = 1.5;
/** Visual moments are cut into pieces of at most this long. */
const VISUAL_PIECE = 6;
/** Mean motion (0..100) above which a picture counts as moving. */
export const MOVING = 1.5;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

const STOP = new Set(
  (
    "the a an and or but so of to in on at for with is are was were be been am i you he she it we they this that these those my your our " +
    "their me him her us them as if then than too very just not no yes do does did have has had will would can could should from by about " +
    "there here what which who when where how all some more most one like really going get got know think because into out up down " +
    "le la les un une des et ou mais donc de du à en dans sur pour avec est sont que qui ce cette je tu il elle nous vous ils pas plus " +
    "der die das ein eine und oder aber zu in auf für mit ist sind ich du er sie es wir ihr nicht auch " +
    "el los las una unos y o pero en con es son que yo tú él ella nosotros no más " +
    "il lo gli le uno e ma di da con che io lui lei noi voi loro non più"
  ).split(" ")
);

/** Phrases that usually introduce a point worth keeping or opening with. */
const CUES: RegExp[] = [
  /\b(important|remember|the key|secret|mistake|never|always|the truth|best|worst|biggest|first time|you need|you should|here'?s (why|how|what)|how to|why)\b/i,
  /\b(important|retenez|le secret|l'erreur|jamais|toujours|le meilleur|voici|comment|pourquoi)\b/i,
  /\b(wichtig|merk|geheimnis|fehler|niemals|immer|beste|so geht|warum)\b/i,
  /\b(importante|recuerda|secreto|error|nunca|siempre|mejor|cómo|por qué)\b/i,
  /\b(importante|ricorda|segreto|errore|mai|sempre|migliore|ecco|come|perché)\b/i,
];

/** A sentence starting like this leans on what came before it. */
const DEPENDENT = /^(and|but|so|because|or|also|then|it|that|this|he|she|they|which|et|mais|donc|und|aber|y|pero|e|ma)\b/i;

export const tokens = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];
export const contentWords = (text: string) => tokens(text).filter((t) => t.length > 2 && !STOP.has(t));

export function sentences(words: TranscriptWord[]): { start: number; end: number; text: string }[] {
  const out: TranscriptWord[][] = [];
  let cur: TranscriptWord[] = [];
  for (const w of words) {
    const prev = cur[cur.length - 1];
    if (prev && (w.start - prev.end > SENTENCE_GAP || /[.!?。！？]["”']?$/.test(prev.text) || w.end - cur[0].start > MAX_SENTENCE)) {
      out.push(cur);
      cur = [];
    }
    cur.push(w);
  }
  if (cur.length) out.push(cur);
  return out.map((s) => ({ start: s[0].start, end: s[s.length - 1].end, text: s.map((w) => w.text).join(" ") }));
}

function mean(values: number[]): number {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
}

export function motionIn(s: SourceAnalysis, r: Range): number | null {
  if (!s.picture) return null;
  const inside = s.picture.filter((p) => p.t >= r.start && p.t < r.end);
  return inside.length ? mean(inside.map((p) => p.motion)) : 0;
}

/** Loudness of a range against the source's speech level, dB. */
function loudnessIn(s: SourceAnalysis, r: Range): number {
  const part = s.secondDb.slice(Math.floor(r.start), Math.max(Math.floor(r.start) + 1, Math.ceil(r.end)));
  return s.speechDb === null || !part.length ? 0 : Math.max(...part) - s.speechDb;
}

/** Share of a range that the level-based detector calls silent. */
export function silentShare(s: SourceAnalysis, r: Range): number {
  if (!s.silences) return 0;
  const quiet = s.silences.reduce((t, q) => t + Math.max(0, Math.min(q.end, r.end) - Math.max(q.start, r.start)), 0);
  return quiet / Math.max(1e-6, r.end - r.start);
}

/** Has something to hear: speech, or footage that is mostly not silent
 * (also when the sound couldn't be measured). */
export const audible = (s: SourceAnalysis, m: Moment) => m.kind === "speech" || silentShare(s, m) <= 0.2;

function visualGaps(s: SourceAnalysis, spoken: Range[]): Range[] {
  const gaps: Range[] = [];
  let at = 0;
  for (const r of [...spoken, { start: s.duration, end: s.duration }]) {
    if (r.start - at >= (spoken.length ? MIN_VISUAL : 0.2)) gaps.push({ start: at, end: r.start });
    at = Math.max(at, r.end);
  }
  // Long stretches are split at scene cuts, then into pieces.
  return gaps.flatMap((g) => {
    const marks = [g.start, ...s.sceneCuts.filter((t) => t > g.start + 1 && t < g.end - 1), g.end];
    return marks.slice(1).flatMap((end, i) => {
      const start = marks[i];
      const n = Math.max(1, Math.ceil((end - start) / VISUAL_PIECE - 0.2));
      return Array.from({ length: n }, (_, k) => ({ start: start + ((end - start) * k) / n, end: start + ((end - start) * (k + 1)) / n }));
    });
  });
}

function scoreSpeech(s: SourceAnalysis, r: Range, text: string, topic: Map<string, number>, top: number) {
  const why: string[] = [];
  const words = contentWords(text);
  const salience = words.length ? mean(words.map((w) => (topic.get(w) ?? 0) / top)) : 0;
  const cue = CUES.some((c) => c.test(text));
  const number = /\d/.test(text);
  const question = /[?？]["”']?$/.test(text);
  const exclaim = /[!！]["”']?$/.test(text);
  const loud = loudnessIn(s, r);
  if (cue) why.push("uses a phrase that usually introduces a point");
  if (number) why.push("gives a number");
  if (question) why.push("asks a question");
  if (salience > 0.4) why.push("uses the words this video repeats most");
  if (loud > 6) why.push("said louder than usual");
  const length = r.end - r.start;
  const sized = words.length >= 4 && length <= 12;
  const score = clamp01(0.2 + 0.3 * salience + (cue ? 0.2 : 0) + (number ? 0.1 : 0) + (question ? 0.08 : 0) + (exclaim ? 0.05 : 0) + (loud > 6 ? 0.1 : 0) + (sized ? 0.1 : -0.1));
  const standsAlone = !DEPENDENT.test(text.trim());
  const hookScore = clamp01(score + (cue ? 0.1 : 0) + (question ? 0.1 : 0) + (standsAlone ? 0.1 : -0.25) + (length >= 1.5 && length <= 8 ? 0.1 : -0.2) + (words.length < 3 ? -0.3 : 0));
  return { score, hookScore, why, confidence: (why.length >= 2 ? "high" : why.length === 1 ? "medium" : "low") as Confidence };
}

/** Speech sentences and the stretches between them, per source in order. */
export function moments(list: SourceAnalysis[]): Moment[] {
  const topic = new Map<string, number>();
  for (const s of list) for (const w of s.words) for (const t of contentWords(w.text)) topic.set(t, (topic.get(t) ?? 0) + 1);
  const top = Math.max(1, ...[...topic.values()]);
  const out: Moment[] = [];
  list.forEach((s, order) => {
    const spoken = sentences(s.words);
    const own: Omit<Moment, "id">[] = spoken.map((x) => ({
      sourceId: s.sourceId,
      order,
      kind: "speech" as const,
      start: x.start,
      end: x.end,
      text: x.text,
      ...scoreSpeech(s, x, x.text, topic, top),
    }));
    for (const g of visualGaps(s, spoken)) {
      const motion = motionIn(s, g);
      const still = motion === null || motion < MOVING;
      // In a video with speech, a silent and still stretch is a pause. Silent
      // but moving is footage, and a video without speech is never thinned on
      // silence alone.
      if (spoken.length && still && silentShare(s, g) > 0.8) continue;
      const loud = loudnessIn(s, g);
      const why: string[] = [];
      if (motion !== null && motion >= MOVING) why.push("the picture is moving");
      if (s.sceneCuts.some((t) => t >= g.start && t < g.end)) why.push("the scene changes");
      if (loud > 6) why.push("the sound rises");
      const score = clamp01(0.15 + (motion === null ? 0 : Math.min(0.4, motion / 20)) + (why.includes("the scene changes") ? 0.1 : 0) + (loud > 6 ? 0.2 : 0));
      own.push({ sourceId: s.sourceId, order, kind: "visual", start: g.start, end: g.end, text: "", score, hookScore: score * 0.6, why, confidence: why.length >= 2 ? "medium" : "low" });
    }
    own.sort((a, b) => a.start - b.start).forEach((m, i) => out.push({ ...m, id: `m_${order}_${i}` }));
  });
  return out;
}

const TYPE_CUES: Partial<Record<ContentType, RegExp>> = {
  tutorial: /\b(click|step|first|next|then|open|select|tutorial|how to|cliquez|étape|klick|schritt|paso|clic)\b/gi,
  product: /\b(product|price|buy|feature|order|discount|available|produit|prix|produkt|preis|producto|precio|prodotto|prezzo)\b/gi,
  interview: /\b(question|guest|podcast|welcome to|thank you for having|tell us|what do you think|invité|gast|invitado|ospite)\b/gi,
};

export function guessContentType(list: SourceAnalysis[], all: Moment[]): { type: ContentType; confidence: Confidence } {
  const total = list.reduce((t, s) => t + s.duration, 0);
  const speech = all.filter((m) => m.kind === "speech").reduce((t, m) => t + m.end - m.start, 0);
  const share = total ? speech / total : 0;
  const text = list.flatMap((s) => s.words.map((w) => w.text)).join(" ");
  const words = tokens(text).length;
  const hits = (t: ContentType) => (words ? (text.match(TYPE_CUES[t]!)?.length ?? 0) / words : 0);
  if (share < 0.45) return { type: list.some((s) => s.sceneCuts.length || s.picture) ? "vlog" : "general", confidence: "low" };
  if (hits("interview") > 0.008 || (total > 180 && all.filter((m) => /\?$/.test(m.text)).length >= 5)) return { type: "interview", confidence: "low" };
  if (hits("product") > 0.02) return { type: "product", confidence: "medium" };
  if (hits("tutorial") > 0.03) return { type: "tutorial", confidence: "medium" };
  return share > 0.65 ? { type: "talking-head", confidence: "medium" } : { type: "general", confidence: "low" };
}

/** Enough said to open a video with or name it: not a stray "so" or "I'm"
 * (also what the speech model tends to write over music). */
export const meaningful = (text: string) => tokens(text).length >= 4 && contentWords(text).length >= 2;

/** Everything the strategies need, from the measured sources. */
export function understand(list: SourceAnalysis[]): Analysis {
  const all = moments(list);
  const totalSeconds = list.reduce((t, s) => t + s.duration, 0);
  const speechSeconds = all.filter((m) => m.kind === "speech").reduce((t, m) => t + m.end - m.start, 0);
  const guess = guessContentType(list, all);
  const warnings = list.flatMap((s) => s.notes.map((n) => `${s.name}: ${n}`));
  if (totalSeconds < 15) warnings.push("There's very little footage (under 15 seconds), so the three versions will be close to each other.");
  else if (all.length < 4) warnings.push("The footage has few separate moments, so the three versions will be close to each other.");
  const spoken = all.filter((m) => m.kind === "speech" && meaningful(m.text));
  // Without a line to open with, footage that can be heard beats silence.
  const visual = all.filter((m) => m.kind === "visual");
  const heard = visual.filter((m) => audible(list[m.order], m));
  const pool = spoken.length ? spoken : heard.length ? heard : visual.length ? visual : all;
  return {
    sources: list,
    moments: all,
    contentType: guess.type,
    contentTypeConfidence: guess.confidence,
    // The same line said twice (two takes) is suggested once.
    hooks: [...pool]
      .sort((a, b) => b.hookScore - a.hookScore)
      .filter((m, i, list) => !m.text || list.findIndex((o) => tokens(o.text).join(" ") === tokens(m.text).join(" ")) === i)
      .slice(0, 3),
    highlights: [...all].sort((a, b) => b.score - a.score).slice(0, 8),
    warnings,
    totalSeconds,
    speechSeconds,
  };
}
