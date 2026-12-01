// The editor-side half of the Gaming Highlights Studio end-to-end test
// (backend/bench/studio_e2e.py runs the engine half and calls this).
//
//   moments ANALYSIS.json SETTINGS.json            -> {moments, times}: level-1 moments and the frames to read
//   compose ANALYSIS.json SETTINGS.json EMBEDS.json -> the reviewed moments and export payloads
//
// It uses the app's own modules (gameplay, recognition, reel, templates),
// and builds export payloads the way src/lib/editor/exportProject.ts does
// for these projects' parts: clips (with framing keyframes, speed ramps,
// transitions, looks), music and layers. Text layers are listed for the
// engine half to draw; the app draws them in the browser.
import { readFileSync } from "node:fs";
import { clipSoundWire } from "../src/lib/editor/clipSound.ts";
import { gameProfile } from "../src/lib/editor/gameProfiles.ts";
import { DEFAULT_STUDIO, findMoments, type GameplayAnalysis, type StudioSettings } from "../src/lib/editor/gameplay.ts";
import { clipKeyTimeToLocal } from "../src/lib/editor/keyframes.ts";
import { clipMixVolume } from "../src/lib/editor/mix.ts";
import { applyReading, decode, momentTimes, readMoment } from "../src/lib/editor/recognition.ts";
import { DEFAULT_REEL, composeReel, type ReelOptions } from "../src/lib/editor/reel.ts";
import { choiceFrom, reelTemplate } from "../src/lib/editor/reelTemplates.ts";
import { activeRamp, rampSegments } from "../src/lib/editor/speed.ts";
import { carryStatuses, type StudioMoment } from "../src/lib/editor/studio.ts";
import { layout } from "../src/lib/editor/timeline.ts";
import { DEFAULT_CANVAS, migrateProject, type Project } from "../src/lib/editor/types.ts";

const [mode, analysisFile, settingsFile, embedsFile, subjectFile] = process.argv.slice(2);
const a = JSON.parse(readFileSync(analysisFile, "utf8")) as GameplayAnalysis;
const input = JSON.parse(readFileSync(settingsFile, "utf8")) as Partial<StudioSettings> & { video: { width: number; height: number; fps: number }; template?: string; keep?: number; reel?: Partial<ReelOptions> };
const settings: StudioSettings = { ...DEFAULT_STUDIO, ...input, priorities: input.priorities ?? {} };
const level1 = findMoments(a, 0, settings);
const round = (v: number) => Math.round(v * 1000) / 1000;

if (mode === "moments") {
  console.log(JSON.stringify({ moments: level1.moments, notes: level1.notes, times: [...new Set(level1.moments.flatMap(momentTimes))] }));
} else {
  const embeds = JSON.parse(readFileSync(embedsFile, "utf8")) as Record<string, string | null>;
  const profile = gameProfile(settings.profile);
  let n = 0;
  const ids = (p: string) => `${p}-${++n}`;
  const read = level1.moments
    .map((m) => {
      const frames = momentTimes(m)
        .map((t) => embeds[String(t)])
        .filter((e): e is string => !!e)
        .map(decode);
      const r = frames.length ? readMoment(frames, profile) : null;
      return r ? applyReading(m, r, settings.priorities) : m;
    })
    .sort((x, y) => y.score - x.score);
  // Review: keep the best few, in time order, as a person might.
  const moments = carryStatuses([], read, () => `m${++n}`);
  let kept: StudioMoment[] = moments
    .slice(0, input.keep ?? 3)
    .map((m) => ({ ...m, status: "kept" as const }))
    .sort((x, y) => x.start - y.start);
  // A subject picked for the best moment (track.py's result), when given.
  if (subjectFile) {
    const sub = JSON.parse(readFileSync(subjectFile, "utf8")) as { id: string; times: number[]; cx: number[]; cy: number[]; ok: boolean[] };
    kept = kept.map((m) => (m.id === sub.id ? { ...m, subject: sub } : m));
  }
  const t = reelTemplate(input.template);
  const template = t ? { ...choiceFrom(t), label: "Test footage" } : null;
  const reel: ReelOptions = { ...DEFAULT_REEL, ...(t?.reel ?? {}), ...(input.reel ?? {}) };
  const base = migrateProject({ clips: [], overlays: [], audio: [], effects: [], canvas: DEFAULT_CANVAS }) as Project;
  const video = { sourceId: "video", width: input.video.width, height: input.video.height, duration: a.duration, track: a.picture, content: a.content, hud: a.hud };
  const extras = { template, music: { sourceId: "music", duration: 120 }, logo: { sourceId: "logo" } };
  const montage = composeReel(base, [video], kept, reel, input.video.fps, ids, new Date(), extras);
  const single = composeReel(base, [video], kept.slice(0, 1), { ...reel, mode: "separate" }, input.video.fps, ids, new Date(), { template });

  const payload = (p: Project) => {
    const lay = layout(p, input.video.fps);
    return {
      timeline: round(lay.total),
      project: {
        canvas: { aspect: p.canvas.aspect, fit: p.canvas.fit, background: { type: p.canvas.background.type, color: "color" in p.canvas.background ? p.canvas.background.color : "#000000", color2: "#000000" } },
        clips: p.clips.map((c, i) => ({
          source: 0,
          start: round(c.start),
          end: round(c.end),
          freeze: null,
          reverse: c.reverse,
          crop: c.crop,
          transition: c.transition,
          speed: c.speed,
          volume: clipMixVolume(p, c),
          transform: c.transform,
          look: { filter: c.look.filter, intensity: c.look.intensity, adjust: c.look.adjust },
          ...(c.keyframes?.length ? { keyframes: c.keyframes.map((k) => ({ t: round(clipKeyTimeToLocal(c, k.t)), x: k.x, y: k.y, scale: k.scale, rotation: k.rotation, ease: k.ease })) } : {}),
          ...(activeRamp(c) ? { ramp: rampSegments(activeRamp(c)!) } : {}),
          ...clipSoundWire(lay.clips[i]),
        })),
        overlays: [] as unknown[],
        audio: p.audio.map((au) => ({
          audio: 0,
          start: round(au.start),
          offset: round(au.offset),
          duration: round(au.duration),
          volume: au.volume,
          fadeIn: au.fadeIn,
          fadeOut: au.fadeOut,
          ...(au.duck ? { duck: au.duck } : {}),
        })),
        effects: [],
      },
      // Layers for the engine half to draw (text) or attach (the logo), in order.
      layers: p.overlays.map((o) => ({
        kind: o.kind,
        start: round(o.start),
        end: round(o.end),
        x: o.x,
        y: o.y,
        width: o.width,
        rotation: o.rotation,
        opacity: o.opacity,
        animIn: o.animIn,
        animOut: o.animOut,
        ...(o.kind === "text" ? { text: o.text.content, size: o.text.size } : {}),
        ...(o.kind === "video" ? { offset: o.offset, volume: o.volume, crop: o.crop, frame: o.frame } : {}),
      })),
    };
  };
  console.log(
    JSON.stringify({
      notes: level1.notes,
      reviewed: moments.map((m) => ({ id: m.id, start: m.start, end: m.end, peak: m.peak, category: m.category, score: m.score, confidence: m.confidence, description: m.description, reasons: m.reasons.map((r) => r.text) })),
      kept: kept.map((m) => m.id),
      montage: { ...payload(montage.project), notes: montage.notes, framing: montage.project.clips.map((c) => (c.keyframes?.length ? `${c.keyframes.length} keyframes` : "steady")) },
      single: payload(single.project),
    })
  );
}
