/** Gaming Highlights Studio templates: starting points for a finished video
 * - shape, framing, transition, an opening title, an ending line, a game
 * name label, a look, a zoom and slow motion on each key moment, and how
 * loud added music sits under the game's sound. Data plus one pure
 * function that applies a template to a composed project (reel.ts); every
 * result is an ordinary layer, clip setting or track, so everything stays
 * editable in the editor. No footage, music or images ship with a
 * template. Pure - see tests/desktop/reframe.test.ts.
 */
import type { MomentCategory } from "./gameProfiles.ts";
import { sampleKeyframes, upsertKeyframe } from "./keyframes.ts";
import type { ReelOptions } from "./reel.ts";
import type { AudioClip, Clip, FilterId, Keyframe, Overlay, TextStyle } from "./types.ts";

export interface ReelTemplate {
  id: string;
  label: string;
  hint: string;
  /** Kinds of moment it is made for (the Studio offers to keep only these). */
  kinds: MomentCategory[];
  reel: Partial<ReelOptions>;
  title: string;
  outro: string;
  look: FilterId;
  /** Zoom on each moment's peak (1 = none). */
  punch: number;
  /** Slow motion around each moment's peak. */
  slow: boolean;
  /** Name each moment with a short title as it starts. */
  nameMoments: boolean;
  /** Added music's volume under the game's sound (0..1). */
  musicVolume: number;
}

export const REEL_TEMPLATES: ReelTemplate[] = [
  {
    id: "best-moments",
    label: "Best moments",
    hint: "The top moments of any kind, quick cuts",
    kinds: [],
    reel: { transition: "fade" },
    title: "BEST MOMENTS",
    outro: "Thanks for watching",
    look: "original",
    punch: 1,
    slow: false,
    nameMoments: false,
    musicVolume: 0.3,
  },
  {
    id: "crazy-driving",
    label: "Crazy driving",
    hint: "Fast driving, near misses and crashes, slow motion on impact",
    kinds: ["driving", "unexpected", "chase"],
    reel: { transition: "slideleft" },
    title: "CRAZY DRIVING",
    outro: "Which one was the wildest?",
    look: "vibrant",
    punch: 1.12,
    slow: true,
    nameMoments: false,
    musicVolume: 0.35,
  },
  {
    id: "best-shootouts",
    label: "Best shootouts",
    hint: "Firefights and explosions, a zoom on each one",
    kinds: ["combat", "explosion"],
    reel: { transition: "dipblack" },
    title: "BEST SHOOTOUTS",
    outro: "More next time",
    look: "dramatic",
    punch: 1.15,
    slow: false,
    nameMoments: false,
    musicVolume: 0.25,
  },
  {
    id: "chase",
    label: "Chase",
    hint: "Sirens and fast driving, kept tense",
    kinds: ["chase", "driving"],
    reel: { transition: "fade" },
    title: "THE CHASE",
    outro: "Did they get away?",
    look: "cool",
    punch: 1.08,
    slow: false,
    nameMoments: false,
    musicVolume: 0.3,
  },
  {
    id: "cinematic",
    label: "Cinematic moments",
    hint: "Scenery and steady shots, slow crossfades, a film look",
    kinds: ["cinematic"],
    reel: { transition: "fade", framing: "steady" },
    title: "",
    outro: "",
    look: "cinematic",
    punch: 1,
    slow: false,
    nameMoments: false,
    musicVolume: 0.6,
  },
  {
    id: "unexpected",
    label: "Unexpected moments",
    hint: "Sudden surprises, each named, slow motion on the moment",
    kinds: ["unexpected", "explosion"],
    reel: { transition: "fade" },
    title: "DIDN'T SEE THAT COMING",
    outro: "Wait for the last one",
    look: "original",
    punch: 1.1,
    slow: true,
    nameMoments: true,
    musicVolume: 0.3,
  },
  {
    id: "funny-characters",
    label: "Funny characters",
    hint: "For moments you pick yourself; each named as it starts",
    kinds: [],
    reel: { transition: "fade" },
    title: "FUNNY MOMENTS",
    outro: "Which one got you?",
    look: "vibrant",
    punch: 1.06,
    slow: false,
    nameMoments: true,
    musicVolume: 0.3,
  },
];

export function reelTemplate(id: string | undefined): ReelTemplate | null {
  return REEL_TEMPLATES.find((t) => t.id === id) ?? null;
}

/** What the user set for this video, starting from the template's. */
export interface TemplateChoice {
  id: string;
  title: string;
  outro: string;
  /** A game name label in a corner for the whole video; "" = none. */
  label: string;
  nameMoments: boolean;
  look: FilterId;
  punch: number;
  slow: boolean;
  musicVolume: number;
}

export function choiceFrom(t: ReelTemplate): TemplateChoice {
  return { id: t.id, title: t.title, outro: t.outro, label: "", nameMoments: t.nameMoments, look: t.look, punch: t.punch, slow: t.slow, musicVolume: t.musicVolume };
}

const TITLE: TextStyle = {
  content: "",
  font: "jakarta",
  size: 0.085,
  weight: 900,
  italic: false,
  color: "#ffffff",
  background: "#000000",
  backgroundOpacity: 0,
  strokeColor: "#000000",
  strokeWidth: 0.08,
  shadow: true,
  align: "center",
  letterSpacing: 0.02,
  lineHeight: 1.1,
};

const LABEL: TextStyle = { ...TITLE, size: 0.032, weight: 700, strokeWidth: 0, backgroundOpacity: 0.45, letterSpacing: 0.04 };

/** Speeds evenly spaced over a clip (speed.ts ramp): normal, easing down to
 * half speed around `at` (0..1 of the clip), then back. */
export function slowRamp(at: number, clipSeconds: number, points = 13): number[] {
  const width = Math.min(0.25, 1.2 / Math.max(1, clipSeconds));
  return Array.from({ length: points }, (_, k) => {
    const d = (k / (points - 1) - at) / width;
    return Math.round((1 - 0.5 * Math.exp(-d * d)) * 100) / 100;
  });
}

/** Clip changes of a template: its look, a zoom on the peak (added to any
 * framing keyframes the clip already has), slow motion around it. `peak`
 * is in source seconds. */
export function styleClip(clip: Clip, peak: number, c: TemplateChoice): Clip {
  let out: Clip = c.look === "original" ? clip : { ...clip, look: { ...clip.look, filter: c.look, intensity: 70 } };
  const len = clip.end - clip.start;
  if (c.punch > 1.001 && len > 2) {
    const base: Keyframe[] = out.keyframes?.length
      ? out.keyframes
      : [{ t: clip.start, ...clip.transform, opacity: 1, ease: "smooth" }];
    const at = (t: number) => sampleKeyframes(base, t);
    const times = [Math.max(clip.start, peak - 0.6), peak, Math.min(clip.end, peak + 1.2), Math.min(clip.end, peak + 1.8)];
    const scales = [1, c.punch, c.punch, 1];
    let kfs = base;
    times.forEach((t, i) => {
      const v = at(t);
      kfs = upsertKeyframe(kfs, Math.round(t * 1000) / 1000, { ...v, scale: (clip.transform.scale || 1) * scales[i] }, "smooth");
    });
    out = { ...out, keyframes: kfs };
  }
  if (c.slow && len > 3 && !clip.reverse && clip.freeze === null) out = { ...out, ramp: slowRamp((peak - clip.start) / len, len) };
  return out;
}

const textLayer = (id: string, start: number, end: number, y: number, style: TextStyle, animIn: Overlay["animIn"], animOut: Overlay["animOut"]): Overlay => ({
  id,
  start,
  end,
  x: 0.5,
  y,
  width: 0.8,
  rotation: 0,
  opacity: 1,
  animIn,
  animOut,
  hidden: false,
  locked: false,
  kind: "text",
  text: style,
});

/** Layers of a template on a timeline `total` seconds long whose moments
 * start at `starts` (with their names): opening title, ending line, game
 * label, moment names, and the logo image when one was given. */
export function templateLayers(
  c: TemplateChoice,
  total: number,
  moments: { start: number; name: string }[],
  ids: (prefix: string) => string,
  logo: { sourceId: string } | null
): Overlay[] {
  const out: Overlay[] = [];
  const title = c.title.trim();
  const outro = c.outro.trim();
  if (title) out.push(textLayer(ids("ovl"), 0, Math.min(total, 2.5), 0.42, { ...TITLE, content: title }, "pop", "fade"));
  if (outro && total > 6) out.push(textLayer(ids("ovl"), total - 2.5, total, 0.5, { ...TITLE, size: 0.06, content: outro }, "slideup", "fade"));
  if (c.nameMoments)
    for (const m of moments) {
      const start = m.start + (title && m.start < 2.5 ? 2.6 : 0.2);
      if (start + 1.8 <= total) out.push(textLayer(ids("ovl"), start, start + 1.8, 0.78, { ...TITLE, size: 0.05, content: m.name.toUpperCase() }, "bounce", "fade"));
    }
  if (c.label.trim()) out.push({ ...textLayer(ids("ovl"), 0, total, 0.07, { ...LABEL, content: c.label.trim() }, "none", "none"), width: 0.5 });
  if (logo)
    out.push({
      id: ids("ovl"),
      start: 0,
      end: total,
      x: 0.85,
      y: 0.9,
      width: 0.18,
      rotation: 0,
      opacity: 0.9,
      animIn: "fade",
      animOut: "none",
      hidden: false,
      locked: false,
      kind: "image",
      sourceId: logo.sourceId,
    });
  return out;
}

/** Added music under the game's sound: from the start, as long as the video
 * (or the music), faded in and out, and dipped at each moment's peak so the
 * game's big sound comes through (stored as ducking, editable in the mixer). */
export function musicTrack(
  id: string,
  sourceId: string,
  musicSeconds: number,
  total: number,
  peaks: number[],
  volume: number
): AudioClip {
  const duration = Math.min(total, musicSeconds);
  const regions: [number, number][] = peaks.filter((p) => p < duration).map((p) => [Math.max(0, p - 0.8), Math.min(duration, p + 1.5)]);
  return {
    id,
    sourceId,
    label: "Music",
    start: 0,
    offset: 0,
    duration,
    volume: Math.max(0, Math.min(1, volume)),
    fadeIn: Math.min(1.5, duration / 4),
    fadeOut: Math.min(2.5, duration / 4),
    muted: false,
    captions: "music",
    ...(regions.length ? { duck: { amount: 0.6, regions } } : {}),
  };
}
