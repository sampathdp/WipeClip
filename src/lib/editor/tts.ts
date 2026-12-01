/** Text to speech (desktop app): a typed script said in a voice taken from
 * the project - the video's speaker or an audio track such as a recorded
 * voiceover - by the engine (backend/app/pipeline/tts.py), on this
 * computer. The editor adds the result as an audio track at the playhead.
 *
 * The voice is learned from up to TTS_REFERENCE_SECONDS of audio: for the
 * video, the stretch with the most speech in the transcript (its sentence
 * times sent along), or the start of the timeline without a transcript.
 */
import { ApiError, engineTts, type DubVoice, type TtsStage } from "@/lib/toolsApi";
import { buildSpeechMix } from "./captions";
import { dubSentences, encodePcm } from "./dubPlan.ts";
import { decodeSourceAudio } from "./sourceAudio";
import type { Layout } from "./timeline";
import type { MediaSource, Project } from "./types";

export const TTS_RATE = 44100;
/** The engine's tts.MAX_REFERENCE_SECONDS, less a margin. */
export const TTS_REFERENCE_SECONDS = 85;
/** The engine's tts.MAX_CHARS. */
export const TTS_MAX_CHARS = 5000;

/** Where the voice comes from: the video's speech, or one audio track. */
export type TtsVoiceSource = { kind: "video" } | { kind: "track"; audioId: string };

/** The window of `total` seconds, `length` long, holding the most of `spans`. */
export function busiestWindow(spans: [number, number][], total: number, length: number): number {
  if (total <= length || spans.length === 0) return 0;
  let best = 0;
  let bestSum = -1;
  for (const [a] of spans) {
    const start = Math.max(0, Math.min(a - 0.5, total - length));
    let sum = 0;
    for (const [s, e] of spans) sum += Math.max(0, Math.min(e, start + length) - Math.max(s, start));
    if (sum > bestSum) {
      bestSum = sum;
      best = start;
    }
  }
  return best;
}

/** The reference audio (44.1 kHz stereo) and the speech spans in it. */
async function reference(
  from: TtsVoiceSource,
  lay: Layout,
  project: Project,
  sources: Record<string, MediaSource>,
  signal: AbortSignal
): Promise<{ channels: Float32Array[]; spans: [number, number][] }> {
  const n = TTS_REFERENCE_SECONDS * TTS_RATE;
  if (from.kind === "track") {
    const a = project.audio.find((x) => x.id === from.audioId);
    const src = a && sources[a.sourceId];
    if (!a || !src) throw new ApiError("That audio track is no longer in the project.");
    const buf = await decodeSourceAudio(src, TTS_RATE, 2);
    if (!buf || buf === "too_large") throw new ApiError("That track's audio couldn't be read here. Pick another voice.");
    const at = Math.floor(a.offset * TTS_RATE);
    const len = Math.min(n, Math.floor(a.duration * TTS_RATE), buf.length - at);
    if (len <= TTS_RATE) throw new ApiError("That track is too short to learn a voice from.");
    const ch = (i: number) => buf.getChannelData(Math.min(i, buf.numberOfChannels - 1)).slice(at, at + len);
    return { channels: [ch(0), ch(1)], spans: [] };
  }
  const mix = await buildSpeechMix(lay, project, sources, { rate: TTS_RATE, channels: 2, signal });
  if (!mix.channels) throw new ApiError("There's no speech on the timeline to learn a voice from. Pick an audio track instead.");
  const total = mix.channels[0].length / TTS_RATE;
  const sentences = project.transcript ? dubSentences(project.transcript.words).map((s) => [s.start, s.end] as [number, number]) : [];
  const start = busiestWindow(sentences, total, TTS_REFERENCE_SECONDS);
  const a = Math.floor(start * TTS_RATE);
  const channels = mix.channels.map((c) => c.slice(a, a + n));
  if (channels.length === 1) channels.push(channels[0]);
  const end = start + TTS_REFERENCE_SECONDS;
  const spans = sentences.filter(([s, e]) => e > start && s < end).map(([s, e]) => [Math.max(0, s - start), Math.min(TTS_REFERENCE_SECONDS, e - start)] as [number, number]);
  return { channels, spans };
}

/** The script said in the chosen voice, as a mono WAV file. */
export async function speakScript(
  script: string,
  from: TtsVoiceSource,
  lay: Layout,
  project: Project,
  sources: Record<string, MediaSource>,
  target: string,
  voice: DubVoice | undefined,
  onProgress: (stage: TtsStage | "prepare", value: number) => void,
  signal: AbortSignal
): Promise<{ file: File; duration: number }> {
  onProgress("prepare", 0);
  const ref = await reference(from, lay, project, sources, signal);
  const wav = await engineTts(ref.channels, ref.spans, script.slice(0, TTS_MAX_CHARS), target, voice, onProgress, signal);
  const buffer = await new OfflineAudioContext(1, 1, 24000).decodeAudioData(await wav.arrayBuffer());
  const words = script.trim().split(/\s+/).slice(0, 4).join(" ");
  const file = new File([encodePcm([buffer.getChannelData(0)], buffer.sampleRate)], `Voiceover - ${words.replace(/[\\/:*?"<>|]/g, "")}.wav`, { type: "audio/wav" });
  return { file, duration: buffer.duration };
}
