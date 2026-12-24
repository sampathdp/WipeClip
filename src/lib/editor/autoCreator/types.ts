/** AI Auto Creator: the shapes passed between analysis, editing strategies,
 * validation and project building. Plain JSON. Nothing here touches the
 * project format: a plan becomes an ordinary Project (project.ts). */
import type { CaptionStyleId } from "../captions.ts";
import type { MusicStyle } from "../musicGen.ts";
import type { CanvasAspect, TransitionType, TranscriptWord } from "../types.ts";

export const PLAN_VERSION = 1;
/** Longest piece of music rendered; longer versions repeat it (rendering
 * whole minutes took minutes on a real computer). */
export const MUSIC_LOOP_SECONDS = 32;

export type StyleId = "hook" | "professional" | "story";
export type Confidence = "low" | "medium" | "high";
export type ContentType = "talking-head" | "interview" | "vlog" | "tutorial" | "product" | "general";
export type Platform = "youtube" | "tiktok" | "reels" | "shorts" | "square" | "portrait" | "classic";
export type Intensity = "light" | "medium" | "high";

export interface Preferences {
  contentType: ContentType | "auto";
  platform: Platform;
  aspect: CanvasAspect;
  /** Seconds; null = as long as the footage justifies. */
  targetSeconds: number | null;
  captions: { on: boolean; style: CaptionStyleId; y: number };
  music: { on: boolean; style: MusicStyle | "auto" };
  intensity: Intensity;
  /** "fit": nothing cropped away (blurred background); "fill": centre crop. */
  fit: "fit" | "fill";
}

export interface Range {
  start: number;
  end: number;
}

/** One sample of picture change (activity.py motion_profile), source seconds. */
export interface Picture {
  t: number;
  motion: number;
  scene: number;
}

/** What was measured of one source. Times are source seconds. */
export interface SourceAnalysis {
  sourceId: string;
  name: string;
  duration: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  /** Empty: no speech, or transcription wasn't possible (see notes). */
  words: TranscriptWord[];
  language: string;
  /** null: the sound couldn't be read. */
  silences: Range[] | null;
  clipping: Range[];
  /** Loudness of the speech (or of everything), dBFS RMS; null unknown. */
  speechDb: number | null;
  noiseFloorDb: number | null;
  /** Level of each second, dBFS. */
  secondDb: number[];
  /** null: the picture couldn't be measured here. */
  picture: Picture[] | null;
  sceneCuts: number[];
  /** Fillers, restarts and held sounds found (not yet removed). */
  disfluencies: Disfluency[];
  notes: string[];
}

export interface Disfluency extends Range {
  kind: "filler" | "repeat" | "hesitation";
  confidence: Confidence;
  title: string;
}

/** A stretch of footage that can be kept as a whole. */
export interface Moment extends Range {
  id: string;
  sourceId: string;
  /** Position of its source among the footage. */
  order: number;
  kind: "speech" | "visual";
  text: string;
  /** 0..1 */
  score: number;
  /** 0..1, how well it would open a video. */
  hookScore: number;
  confidence: Confidence;
  why: string[];
}

export interface Analysis {
  sources: SourceAnalysis[];
  moments: Moment[];
  contentType: ContentType;
  contentTypeConfidence: Confidence;
  hooks: Moment[];
  highlights: Moment[];
  warnings: string[];
  totalSeconds: number;
  speechSeconds: number;
}

export interface PlanClip extends Range {
  id: string;
  sourceId: string;
  momentIds: string[];
  /** Timeline position, seconds (matches timeline.ts layout). */
  at: number;
  reason: string;
  confidence: Confidence;
  transition: { type: TransitionType; duration: number } | null;
  volume: number;
  /** 1 = untouched; above: a punch-in. */
  zoom: number;
}

export interface Removed extends Range {
  sourceId: string;
  kind: "pause" | "filler" | "repeat" | "hesitation" | "not-selected";
  confidence: Confidence;
  /** Words lost with it, "" for none. */
  text: string;
}

export interface PlanText extends Range {
  text: string;
  role: "title" | "hook";
}

export interface EditPlan {
  version: typeof PLAN_VERSION;
  style: StyleId;
  name: string;
  aspect: CanvasAspect;
  fit: "fit" | "fill";
  clips: PlanClip[];
  /** Spoken words kept, in timeline seconds. */
  words: TranscriptWord[];
  language: string;
  captions: Preferences["captions"];
  texts: PlanText[];
  music: { style: MusicStyle; seconds: number; volume: number } | null;
  /** Fixed gain bringing the mix to the target loudness; null = leave it. */
  loudness: { target: "online" | "voice"; gainDb: number } | null;
  title: string;
  hook: string;
  chapters: { t: number; title: string }[];
  removed: Removed[];
  warnings: string[];
  duration: number;
}
