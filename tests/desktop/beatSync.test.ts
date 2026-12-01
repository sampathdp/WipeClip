// Run with: npm run desktop:test:js
import assert from "node:assert/strict";
import { test } from "node:test";
import { cutToBeats, resizeClip, trackBeats } from "../../src/lib/editor/beatSync.ts";
import { fitTempo, planSong, MUSIC_STYLES, wavStereo, type MusicStyle } from "../../src/lib/editor/musicGen.ts";
import { clipVisualSpan, layout } from "../../src/lib/editor/timeline.ts";
import { DEFAULT_CANVAS, newClip, type AudioClip, type MediaSource, type Project } from "../../src/lib/editor/types.ts";

const src: MediaSource = { id: "s", kind: "original", file: null, url: "", duration: 60, width: 1920, height: 1080, fps: 30, hasAudio: true };
const sources = { s: src };
const close = (a: number, b: number, eps = 1 / 60) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

function project(clips = [newClip("a", "s", 0, 2.3), newClip("b", "s", 10, 13.1), newClip("c", "s", 20, 21.7)]): Project {
  return { clips, overlays: [], audio: [], effects: [], canvas: DEFAULT_CANVAS };
}

const music = (patch: Partial<AudioClip> = {}): AudioClip => ({
  id: "m", sourceId: "x", label: "Music", start: 0, offset: 0, duration: 20, volume: 1, fadeIn: 0, fadeOut: 0, muted: false,
  beats: { bpm: 120, times: Array.from({ length: 40 }, (_, i) => i * 0.5) },
  ...patch,
});

test("trackBeats: timeline times of the part played, every n-th", () => {
  const a = music({ start: 5, offset: 1, duration: 3 });
  assert.deepEqual(trackBeats(a), [5, 5.5, 6, 6.5, 7, 7.5]);
  assert.deepEqual(trackBeats(a, 2), [5, 6, 7]);
});

test("every cut lands on a beat", () => {
  const p = project();
  const beats = trackBeats(music());
  const r = cutToBeats(p, 30, beats, sources);
  assert.equal(r.moved, 3);
  const lay = layout(r.project, 30);
  for (let i = 0; i < lay.clips.length - 1; i++) {
    const cut = clipVisualSpan(lay, i).to;
    close(cut, Math.round(cut * 2) / 2);
  }
  const end = lay.clips[2].start + lay.clips[2].duration;
  close(end, Math.round(end * 2) / 2);
  // Moved by the least: 2.3 -> 2.5 (lengthened), not 2.0.
  close(lay.clips[0].duration, 2.5);
});

test("a clip with no video to spare is shortened instead", () => {
  const p = project([newClip("a", "s", 57.7, 60), newClip("b", "s", 0, 2)]);
  const r = cutToBeats(p, 30, trackBeats(music()), sources);
  const lay = layout(r.project, 30);
  close(lay.clips[0].duration, 2.0);
  assert.equal(r.project.clips[0].end, 59.7);
});

test("cuts far from any beat stay; bars only", () => {
  const p = project();
  const r = cutToBeats(p, 30, trackBeats(music({ duration: 1 })), sources);
  assert.equal(r.moved, 0);
  const bars = cutToBeats(p, 30, trackBeats(music(), 4), sources);
  const lay = layout(bars.project, 30);
  const cut = clipVisualSpan(lay, 0).to;
  close(cut, 2);
});

test("resizeClip: speed, reverse and freeze", () => {
  const fast = { ...newClip("a", "s", 10, 14), speed: 2 };
  assert.equal(resizeClip(fast, 3, src)!.end, 16);
  const back = { ...newClip("a", "s", 10, 14), reverse: true };
  assert.equal(resizeClip(back, 5, src)!.start, 9);
  assert.equal(resizeClip({ ...back, start: 0.5, end: 2 }, 5, src), null);
  const held = { ...newClip("a", "s", 3, 6), freeze: 4 };
  assert.equal(resizeClip(held, 2, src)!.end, 5);
  assert.equal(resizeClip(fast, 0.1, src), null);
});

test("fitTempo fills the length with whole bars near the style's tempo", () => {
  for (const [bpm, seconds] of [[118, 30], [80, 12.4], [64, 3], [90, 187]] as const) {
    const f = fitTempo(bpm, seconds);
    close((f.bars * 240) / f.bpm, seconds, 1e-9);
    assert.ok(Math.abs(f.bpm / bpm - 1) < (seconds > 10 ? 0.15 : 0.6), `${f.bpm} vs ${bpm}`);
  }
});

test("planSong: fits the length exactly, ends on a chord, same seed same song", () => {
  for (const style of Object.keys(MUSIC_STYLES) as MusicStyle[]) {
    const s = planSong(style, 37.3, 4);
    assert.equal(s.seconds, 37.3);
    close((s.bars * 240) / s.bpm, 37.3, 1e-9);
    close(s.beats[1] - s.beats[0], 60 / s.bpm, 1e-3);
    assert.ok(s.beats.every((b) => b < 37.3));
    assert.ok(s.events.length > 10, style);
    assert.ok(s.events.every((e) => e.t >= 0 && e.t + e.dur <= 37.3 + 1e-9 && Number.isFinite(e.midi)), style);
    const lastBar = (s.bars - 1) * (240 / s.bpm);
    assert.ok(s.events.some((e) => Math.abs(e.t - lastBar) < 1e-6 && (e.inst === "keys" || e.inst === "pad")), `${style} ends on a chord`);
    assert.deepEqual(planSong(style, 37.3, 4), s);
    assert.notDeepEqual(planSong(style, 37.3, 5).events, s.events);
  }
});

test("wavStereo writes a 16-bit stereo WAV", async () => {
  const l = new Float32Array([0, 0.5, -1]);
  const r = new Float32Array([1, -0.5, 0]);
  const blob = wavStereo({ length: 3, sampleRate: 32000, numberOfChannels: 2, getChannelData: (c) => (c ? r : l) });
  const v = new DataView(await blob.arrayBuffer());
  assert.equal(v.byteLength, 44 + 12);
  assert.equal(v.getUint16(22, true), 2);
  assert.equal(v.getUint32(24, true), 32000);
  assert.equal(v.getInt16(46, true), 32767);
  assert.equal(v.getInt16(52, true), -32768);
});
