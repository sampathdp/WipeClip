/** Running the analysis and the generation: one source at a time (so only one
 * model is loaded at once), with progress, cancellation, and recovery - a
 * finished source is kept, so trying again only redoes what didn't finish.
 * The reading, models and storage are passed in (media.ts). Pure. */
import { saveProject, saveSource, loadProject, isProjectProblem, newProjectInfo, deleteProject, type ProjectInfo } from "../projectStore.ts";
import { layout } from "../timeline.ts";
import { newClip, type Crop, type MediaSource, type Project, type TranscriptWord } from "../types.ts";
import { analyzeSource, cleanWords } from "./analysis.ts";
import { understand } from "./content.ts";
import { buildPlans } from "./plan.ts";
import { planToProject, type BuildInputs } from "./project.ts";
import { companionAudio, mixCompanions } from "./recording.ts";
import type { Analysis, EditPlan, Picture, Preferences, SourceAnalysis } from "./types.ts";
import { validatePlan, validateProject } from "./validate.ts";

export interface Progress {
  stage: "sound" | "speech" | "picture" | "understand" | "plan" | "save";
  source: number;
  sources: number;
  /** 0..1 within the stage. */
  value: number;
}

export interface MediaDeps {
  /** 16 kHz mono, or null when there's no readable sound. */
  decode: (s: MediaSource) => Promise<Float32Array | null>;
  transcribe: (samples: Float32Array, onProgress: (v: number) => void) => Promise<{ language: string; words: TranscriptWord[] }>;
  /** null when the picture can't be measured here. */
  picture: (s: MediaSource, signal: AbortSignal) => Promise<Picture[] | null>;
}

/** A sound file that plays with a video: a recording's microphone or system
 * audio. */
export interface Companion {
  source: MediaSource;
  label: string;
  speech: boolean;
  /** Where it starts, in the video's seconds (negative: before it). */
  start: number;
}

export interface Footage {
  source: MediaSource;
  name: string;
  companions?: Companion[];
  /** A recording of a selected part of the screen: that part. */
  crop?: Crop;
  note?: string;
}

export interface SourceResult {
  analysis: SourceAnalysis;
  samples: Float32Array | null;
}

export interface AnalysisResult {
  analysis: Analysis;
  samples: Map<string, Float32Array>;
}

const cancelled = () => new DOMException("Cancelled", "AbortError");
const isAbort = (e: unknown) => (e as Error | null)?.name === "AbortError";
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** `done` carries finished sources between tries. A step that fails (no
 * speech model, a damaged file) is noted and the rest goes on; only footage
 * where nothing at all could be read is an error. */
export async function analyzeFootage(
  footage: Footage[],
  deps: MediaDeps,
  signal: AbortSignal,
  onProgress: (p: Progress) => void,
  done: Map<string, SourceResult> = new Map()
): Promise<AnalysisResult> {
  if (!footage.length) throw new Error("Choose at least one video.");
  const check = () => {
    if (signal.aborted) throw cancelled();
  };
  const results: SourceResult[] = [];
  for (const [i, { source, name, companions, note }] of footage.entries()) {
    check();
    const have = done.get(source.id);
    if (have) {
      results.push(have);
      continue;
    }
    const at = (stage: Progress["stage"], value: number) => onProgress({ stage, source: i, sources: footage.length, value });
    const notes: string[] = note ? [note] : [];
    let samples: Float32Array | null = null;
    let words: TranscriptWord[] = [];
    let language = "en";
    let picture: Picture[] | null = null;
    let failed = false;

    at("sound", 0);
    const hasAudio = source.hasAudio || !!companions;
    if (hasAudio) {
      try {
        samples = companions ? await mixCompanions(companions, source.duration, deps.decode) : await deps.decode(source);
      } catch (e) {
        if (isAbort(e)) throw e;
        notes.push(`The sound couldn't be read: ${message(e)}`);
      }
    }
    check();
    if (samples) {
      at("speech", 0);
      try {
        const res = await deps.transcribe(samples, (v) => at("speech", v));
        words = cleanWords(res.words, source.duration);
        language = res.language;
      } catch (e) {
        if (isAbort(e)) throw e;
        failed = true;
        notes.push(`Speech couldn't be transcribed: ${message(e)}`);
      }
    }
    check();
    at("picture", 0);
    try {
      picture = await deps.picture(source, signal);
    } catch (e) {
      if (isAbort(e) || signal.aborted) throw cancelled();
      failed = true;
      notes.push(`The picture couldn't be measured: ${message(e)}`);
    }
    check();
    const analysis = analyzeSource({
      sourceId: source.id,
      name,
      duration: source.duration,
      width: source.width,
      height: source.height,
      fps: source.fps,
      hasAudio,
      samples,
      words,
      language,
      picture,
      notes,
    });
    const result = { analysis, samples };
    // A source with a failed step is analyzed again on the next try.
    if (!failed) done.set(source.id, result);
    results.push(result);
  }
  onProgress({ stage: "understand", source: 0, sources: footage.length, value: 0 });
  return {
    analysis: understand(results.map((r) => r.analysis)),
    samples: new Map(results.flatMap((r) => (r.samples ? [[r.analysis.sourceId, r.samples] as const] : []))),
  };
}

export interface GenerateDeps {
  captionLayers: BuildInputs["captionLayers"];
  /** Renders the plan's music as a source; absent or null = no music. */
  music?: (plan: EditPlan) => Promise<MediaSource | null>;
  /** Puts the chosen brand kit onto a version (brand/apply.ts). */
  brand?: (project: Project, sources: Record<string, MediaSource>, fps: number) => Promise<{ project: Project; added: MediaSource[]; warnings: string[] }>;
}

export interface Variation {
  plan: EditPlan;
  project: Project;
  info: ProjectInfo;
  sources: MediaSource[];
}

export interface Generated {
  /** The untouched footage as its own project. */
  original: ProjectInfo;
  variations: Variation[];
}

/** The footage as it is, one clip per video. */
export function originalProject(footage: Footage[]): Project {
  let at = 0;
  const audio: Project["audio"] = [];
  const clips = footage.map((f, i) => {
    const length = f.source.duration;
    audio.push(...companionAudio({ at, start: 0, end: length, volume: 1, fadeIn: 0, fadeOut: 0 }, f.companions ?? []));
    at += length;
    return { ...newClip(`raw_${i}_${f.source.id}`, f.source.id, 0, length), ...(f.crop ? { crop: f.crop } : {}) };
  });
  return {
    clips,
    overlays: [],
    audio,
    effects: [],
    canvas: { aspect: "original", fit: "fit", background: { type: "color", color: "#000000" } },
  };
}

async function store(info: ProjectInfo, project: Project, sources: MediaSource[]) {
  for (const s of sources) if (!(await saveSource(s))) throw new Error("This device's storage is full, so the project couldn't be saved.");
  await saveProject(info, project, sources, null);
  // saveProject is best-effort: read it back.
  const saved = await loadProject(info.id);
  if (isProjectProblem(saved)) throw new Error(`"${info.name}" couldn't be saved: ${saved.problem}`);
  saved.sources.forEach((s) => s.file && URL.revokeObjectURL(s.url));
}

/** Plans, checks and saves the three versions and the untouched footage.
 * Existing projects are never written to. Cancelled or failed, the projects
 * this run saved are removed again. */
export async function generateVariations(
  footage: Footage[],
  result: AnalysisResult,
  prefs: Preferences,
  name: string,
  deps: GenerateDeps,
  signal: AbortSignal,
  onProgress: (p: Progress) => void
): Promise<Generated> {
  const fps = footage[0].source.fps || 30;
  const videos = footage.map((f) => f.source);
  onProgress({ stage: "plan", source: 0, sources: 3, value: 0 });
  const plans = buildPlans(result.analysis, prefs, { fps, samples: result.samples, name });

  const built: Variation[] = [];
  for (const [i, plan] of plans.entries()) {
    if (signal.aborted) throw cancelled();
    onProgress({ stage: "plan", source: i, sources: 3, value: i / 3 });
    const problems = validatePlan(plan, videos, fps);
    if (problems.length) throw new Error(`The ${plan.name} plan isn't valid: ${problems.join(" ")}`);
    let music: MediaSource | null = null;
    if (plan.music && deps.music) {
      try {
        music = await deps.music(plan);
      } catch (e) {
        if (isAbort(e)) throw e;
        plan.warnings.push(`Music couldn't be made: ${message(e)}`);
      }
    }
    let project = planToProject(plan, {
      fps,
      captionLayers: deps.captionLayers,
      footage,
      music: music ? { sourceId: music.id, duration: music.duration, label: "Background music" } : null,
    });
    const used = new Set(project.clips.map((c) => c.sourceId));
    const beside = footage.filter((f) => used.has(f.source.id)).flatMap((f) => (f.companions ?? []).map((c) => c.source));
    const sources = [...videos.filter((v) => used.has(v.id)), ...beside, ...(music ? [music] : [])];
    if (deps.brand) {
      try {
        const branded = await deps.brand(project, Object.fromEntries(sources.map((s) => [s.id, s])), fps);
        project = branded.project;
        sources.push(...branded.added);
        plan.warnings.push(...branded.warnings);
      } catch (e) {
        if (isAbort(e)) throw e;
        plan.warnings.push(`The brand kit couldn't be applied: ${message(e)}`);
      }
    }
    const bad = validateProject(project, sources, layout(project, fps).fps);
    if (bad.length) throw new Error(`The ${plan.name} project isn't valid: ${bad.join(" ")}`);
    built.push({ plan, project, info: newProjectInfo(plan.name), sources });
  }

  const original = newProjectInfo(`${name} (original footage)`);
  const written: string[] = [];
  try {
    const all = [{ info: original, project: originalProject(footage), sources: [...videos, ...footage.flatMap((f) => (f.companions ?? []).map((c) => c.source))] }, ...built];
    for (const [i, v] of all.entries()) {
      if (signal.aborted) throw cancelled();
      onProgress({ stage: "save", source: i, sources: all.length, value: i / all.length });
      written.push(v.info.id);
      await store(v.info, v.project, v.sources);
    }
  } catch (e) {
    for (const id of written) await deleteProject(id);
    throw e;
  }
  return { original, variations: built };
}
