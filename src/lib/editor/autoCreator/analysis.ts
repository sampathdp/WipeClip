/** Media analysis of one source, from its decoded sound, transcript and
 * picture samples. Reuses the editor's own detectors (audioAnalysis,
 * speechEdits, hesitations). Pure: the reading and transcribing is media.ts. */
import { analyzeAudio, DEFAULT_SILENCE, type AudioReport } from "../audioAnalysis.ts";
import { findHesitations, hesitationSuggestions } from "../hesitations.ts";
import { SCENE_CUT } from "../highlights.ts";
import { transcriptSuggestions } from "../speechEdits.ts";
import type { EditSuggestion, TranscriptWord } from "../types.ts";
import type { Disfluency, Picture, SourceAnalysis } from "./types.ts";

export const RATE = 16000;
/** Shortest pause worth removing from an edit, seconds. */
const MIN_PAUSE = 0.8;

export interface SourceInput {
  sourceId: string;
  name: string;
  duration: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  /** 16 kHz mono; null when there's no readable sound. */
  samples: Float32Array | null;
  words: TranscriptWord[];
  language: string;
  picture: Picture[] | null;
  notes?: string[];
}

const db = (v: number) => 20 * Math.log10(Math.max(1e-9, v));

/** Words with usable times, inside the file, in order. */
export function cleanWords(words: TranscriptWord[], duration: number): TranscriptWord[] {
  return words
    .filter((w) => Number.isFinite(w.start) && Number.isFinite(w.end) && w.text.trim() && w.end > w.start && w.start < duration)
    .map((w) => ({ start: Math.max(0, w.start), end: Math.min(duration, w.end), text: w.text.trim() }))
    .sort((a, b) => a.start - b.start);
}

function rmsDb(samples: Float32Array, ranges: { start: number; end: number }[]): number | null {
  let sum = 0;
  let n = 0;
  for (const r of ranges) {
    for (let i = Math.max(0, Math.floor(r.start * RATE)); i < Math.min(samples.length, Math.ceil(r.end * RATE)); i++) {
      sum += samples[i] * samples[i];
      n++;
    }
  }
  if (!n) return null;
  const v = db(Math.sqrt(sum / n));
  return v > -70 ? v : null;
}

export function analyzeSource(input: SourceInput): SourceAnalysis {
  const { samples, duration } = input;
  const words = cleanWords(input.words, duration);
  const notes = [...(input.notes ?? [])];
  let report: AudioReport | null = null;
  if (samples && samples.length >= RATE / 2) report = analyzeAudio(samples, { ...DEFAULT_SILENCE, minPause: MIN_PAUSE });
  else notes.push(input.hasAudio ? "The sound couldn't be read, so pauses and speech weren't checked." : "This video has no sound.");

  const secondDb: number[] = [];
  if (samples) {
    for (let s = 0; s * RATE < samples.length; s++) secondDb.push(rmsDb(samples, [{ start: s, end: s + 1 }]) ?? -90);
  }

  let n = 0;
  const ids = () => `af_${input.sourceId}_${n++}`;
  const transcript = words.length ? { language: input.language, words, total: duration } : null;
  const found: EditSuggestion[] = transcript ? transcriptSuggestions(transcript, ids) : [];
  if (samples && words.length) found.push(...hesitationSuggestions(findHesitations(samples, RATE), transcript, found, ids));
  const disfluencies: Disfluency[] = found
    .filter((s): s is EditSuggestion & { kind: Disfluency["kind"] } => s.kind === "filler" || s.kind === "repeat" || s.kind === "hesitation")
    .map((s) => ({ kind: s.kind, start: s.start, end: s.end, confidence: s.confidence, title: s.title }))
    .sort((a, b) => a.start - b.start);

  const picture = input.picture?.length ? input.picture : null;
  if (!picture) notes.push("The picture wasn't measured, so quiet stretches are judged by sound and words only.");
  if (samples && !words.length) notes.push("No speech was recognized.");

  return {
    sourceId: input.sourceId,
    name: input.name,
    duration,
    width: input.width,
    height: input.height,
    fps: input.fps,
    hasAudio: input.hasAudio,
    words,
    language: input.language,
    silences: report ? report.silences : null,
    clipping: report ? report.clipping : [],
    speechDb: samples ? rmsDb(samples, words.length ? words : [{ start: 0, end: duration }]) : null,
    noiseFloorDb: report ? report.noiseFloorDb : null,
    secondDb,
    picture,
    sceneCuts: (picture ?? []).filter((p) => p.scene >= SCENE_CUT).map((p) => p.t),
    disfluencies,
    notes,
  };
}
