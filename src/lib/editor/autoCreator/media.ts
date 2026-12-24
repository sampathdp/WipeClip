/** The Auto Creator's reading of footage in the desktop app: opening videos,
 * their sound, transcript and picture, captions and music. Each step is the
 * editor's own (captions.ts, sourceAudio.ts, activity.py, musicGen.ts). */
import { chooseVideoOnDisk, diskMediaUrl, openDiskMedia } from "@/lib/platform/media";
import { recordingOpen } from "@/lib/platform/recorder";
import { loadRecordingBundle } from "@/lib/recorder/bundle";
import { recordingToSources } from "@/lib/recorder/editorImport";
import { parseManifest } from "@/lib/recorder/format";
import { probeVideo, videoMotion } from "@/lib/toolsApi";
import { cancelSpeech, captionOverlays, groupWords, lineCharsFor, speechCudaWanted, transcribe } from "../captions";
import { profileChunks } from "../highlights";
import { loadAudioMeta } from "../media";
import { MUSIC_STYLES, planSong, renderMusic, type MusicStyle } from "../musicGen";
import { openPlayable, playableInput, restorePlayable } from "../playable";
import { isProjectProblem, loadProject } from "../projectStore";
import { decodeSourceAudio } from "../sourceAudio";
import { canvasSize, newId } from "../timeline";
import type { DiskMedia, MediaSource } from "../types";
import { RATE } from "./analysis";
import type { Footage, GenerateDeps, MediaDeps } from "./job";
import { recordingFootage } from "./recording";
import { MUSIC_LOOP_SECONDS, type Picture } from "./types";

export { chooseVideoOnDisk };

export async function openFootage(input: File | DiskMedia): Promise<Footage> {
  const file = input instanceof File ? input : null;
  const url = file ? URL.createObjectURL(file) : await diskMediaUrl((input as DiskMedia).path);
  try {
    const [opened, probe] = await Promise.all([openPlayable(playableInput(input), url), probeVideo(input)]);
    URL.revokeObjectURL(probe.previewUrl);
    if (opened.playable && file) URL.revokeObjectURL(url);
    const { meta } = opened;
    return {
      name: input.name,
      source: {
        id: newId("src"),
        kind: "original",
        file,
        ...(file ? {} : { disk: input as DiskMedia }),
        url: opened.url,
        ...(opened.playable ? { playable: true } : {}),
        duration: meta.duration,
        width: meta.width,
        height: meta.height,
        fps: probe.info.fps > 0 && probe.info.fps <= 240 ? probe.info.fps : 30,
        hasAudio: probe.info.hasAudio ?? true,
      },
    };
  } catch (e) {
    if (file) URL.revokeObjectURL(url);
    if (e instanceof Error && e.message === "media_error") throw new Error(`"${input.name}" can't be opened. It may be damaged or in an unsupported format.`);
    throw e;
  }
}

/** A recording the user picks (its recording.json), with its separate
 * sound; null if cancelled. Its files stay in the folder. */
export async function openRecording(): Promise<Footage | null> {
  const found = await recordingOpen();
  if (!found) return null;
  const bundle = await loadRecordingBundle(found.path, parseManifest(found.manifest));
  const { made } = await recordingToSources(bundle, "original");
  const screen = made.find((s) => s.recording?.trackKind === "screen");
  if (!screen) throw new Error("This recording has no screen video.");
  const when = new Date(bundle.manifest.createdAt || Date.now()).toLocaleString();
  return recordingFootage(screen, made, `Recording ${when}`);
}

/** The videos of a saved project (its files, not its edits). The project is
 * only read. */
export async function footageFromProject(id: string): Promise<Footage[]> {
  const saved = await loadProject(id);
  if (isProjectProblem(saved)) throw new Error(saved.problem);
  const videos = saved.sources.filter((s) => s.kind === "original" || s.kind === "take");
  const sound = saved.sources.filter((s) => s.kind === "audio" && s.recording);
  const disk = [...videos, ...sound].filter((s) => s.disk);
  const found = await openDiskMedia(disk.map((s) => s.disk!.path));
  const missing = disk.find((s) => !found.get(s.disk!.path)?.ok);
  if (missing) throw new Error(`"${missing.disk!.name}" isn't where it was. Open the project in the editor once to find it, then try again.`);
  for (const s of disk) s.url = await diskMediaUrl(s.disk!.path);
  await restorePlayable(videos);
  if (!videos.length) throw new Error("That project has no videos to work from.");
  return videos.map((s) => recordingFootage(s, sound, s.recording ? saved.info.name : (s.disk?.name ?? s.file?.name ?? saved.info.name)));
}

export function mediaDeps(language: string): MediaDeps {
  return {
    decode: async (s: MediaSource) => {
      const buf = await decodeSourceAudio(s, RATE);
      if (buf === "too_large") throw new Error("The file is too large to read here. Pick it from disk instead of dropping it.");
      return buf ? buf.getChannelData(0).slice() : null;
    },
    transcribe: (samples, onProgress) =>
      transcribe(samples, language, (p) => onProgress(p.value), { accurate: false }),
    picture: async (s: MediaSource, signal: AbortSignal): Promise<Picture[] | null> => {
      if (!s.disk) return null;
      const out: Picture[] = [];
      for (const [a, b] of profileChunks(0, s.duration)) {
        const part = await videoMotion(s.disk.path, a, Math.min(b, s.duration), signal);
        if (!part) return null;
        out.push(...part.times.map((t, i) => ({ t, motion: part.motion[i], scene: part.scene[i] })));
      }
      return out;
    },
  };
}

export function generateDeps(footage: Footage[]): GenerateDeps {
  const { width, height } = footage[0].source;
  // Versions with the same style and length share one rendered file.
  const songs = new Map<string, Promise<MediaSource>>();
  const render = async (style: MusicStyle, seconds: number): Promise<MediaSource> => {
    const file = await renderMusic(planSong(style, seconds));
    const url = URL.createObjectURL(file);
    return {
      id: newId("snd"),
      kind: "audio",
      file: new File([file], `${MUSIC_STYLES[style].label}.wav`, { type: "audio/wav" }),
      url,
      duration: await loadAudioMeta(url),
      width: 0,
      height: 0,
      fps: 0,
      hasAudio: true,
    };
  };
  return {
    captionLayers: (words, total, plan) => {
      const size = canvasSize(plan.aspect, width, height);
      return captionOverlays(groupWords(words, plan.style === "hook" ? 4 : 8, lineCharsFor(size), total), plan.captions.style, plan.captions.y);
    },
    music: async (plan) => {
      if (!plan.music) return null;
      const seconds = Math.min(MUSIC_LOOP_SECONDS, plan.music.seconds);
      const key = `${plan.music.style} ${seconds}`;
      let song = songs.get(key);
      if (!song) songs.set(key, (song = render(plan.music.style, seconds)));
      return song;
    },
  };
}

/** Stops a running transcription when the job is cancelled. */
export function cancelSpeechOn(signal: AbortSignal) {
  signal.addEventListener("abort", cancelSpeech, { once: true });
}

export { speechCudaWanted };
