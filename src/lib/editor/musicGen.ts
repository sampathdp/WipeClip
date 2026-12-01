/** Background music made on the device (no sample library or catalogue to
 * license, like the sound effects in sfx.ts): a style, a length and a seed
 * become a short arrangement (planSong, pure) that Web Audio renders to a
 * WAV (renderMusic).
 *
 * The music is made to fit: the tempo is nudged (within a few percent of
 * the style's) so a whole number of bars fills the requested length
 * exactly, and the last bar is an ending - a final chord that rings out -
 * rather than a fade in the middle of a phrase. Its beats are known
 * exactly, so they're marked without detection and clips can be cut to
 * them (beatSync.ts). Pure apart from renderMusic - see
 * tests/desktop/musicGen.test.ts.
 */

export type MusicStyle = "upbeat" | "corporate" | "chill" | "hiphop" | "cinematic" | "ambient";

interface StyleDef {
  label: string;
  hint: string;
  bpm: number;
  minor: boolean;
  /** Chords as [semitones above the key, quality], one per bar, looped. */
  progressions: [number, Quality][][];
  drums: boolean;
  /** 8th-note swing, 0 (straight) .. 0.33 (triplet feel). */
  swing: number;
}

type Quality = "maj" | "min" | "maj7" | "min7" | "dom7" | "sus2";

const INTERVALS: Record<Quality, number[]> = {
  maj: [0, 4, 7],
  min: [0, 3, 7],
  maj7: [0, 4, 7, 11],
  min7: [0, 3, 7, 10],
  dom7: [0, 4, 7, 10],
  sus2: [0, 2, 7],
};

export const MUSIC_STYLES: Record<MusicStyle, StyleDef> = {
  upbeat: {
    label: "Upbeat",
    hint: "Bright and driving: vlogs, travel, product launches",
    bpm: 118,
    minor: false,
    progressions: [
      [[0, "maj"], [7, "maj"], [9, "min"], [5, "maj"]],
      [[9, "min"], [5, "maj"], [0, "maj"], [7, "maj"]],
    ],
    drums: true,
    swing: 0,
  },
  corporate: {
    label: "Bright & clean",
    hint: "Light and positive: tutorials, presentations",
    bpm: 108,
    minor: false,
    progressions: [
      [[0, "maj"], [9, "min"], [5, "maj"], [7, "maj"]],
      [[5, "maj7"], [0, "maj"], [7, "sus2"], [9, "min7"]],
    ],
    drums: true,
    swing: 0,
  },
  chill: {
    label: "Lo-fi chill",
    hint: "Warm and relaxed: study, cooking, slow scenes",
    bpm: 80,
    minor: false,
    progressions: [
      [[2, "min7"], [7, "dom7"], [0, "maj7"], [9, "min7"]],
      [[5, "maj7"], [4, "min7"], [2, "min7"], [0, "maj7"]],
    ],
    drums: true,
    swing: 0.18,
  },
  hiphop: {
    label: "Hip-hop",
    hint: "Heavy and confident: gaming, sports, edits",
    bpm: 90,
    minor: true,
    progressions: [
      [[0, "min"], [8, "maj"], [3, "maj"], [10, "maj"]],
      [[0, "min7"], [5, "min7"], [8, "maj7"], [7, "min"]],
    ],
    drums: true,
    swing: 0.08,
  },
  cinematic: {
    label: "Cinematic",
    hint: "Big and emotional: trailers, intros, landscapes",
    bpm: 72,
    minor: true,
    progressions: [
      [[0, "min"], [8, "maj"], [3, "maj"], [10, "maj"]],
      [[0, "min"], [8, "maj"], [5, "min"], [7, "maj"]],
    ],
    drums: true,
    swing: 0,
  },
  ambient: {
    label: "Ambient",
    hint: "Calm and spacious: nature, meditation, backgrounds",
    bpm: 64,
    minor: false,
    progressions: [
      [[0, "maj7"], [5, "maj7"], [9, "min7"], [7, "sus2"]],
      [[0, "sus2"], [4, "min7"], [5, "maj7"], [7, "sus2"]],
    ],
    drums: false,
    swing: 0,
  },
};

export type Instrument = "kick" | "snare" | "clap" | "hat" | "openhat" | "crash" | "tom" | "boom" | "bass" | "sub" | "pad" | "keys" | "pluck" | "bell";

/** One note or hit: start and length in seconds, MIDI note (pitched
 * instruments), velocity 0..1, pan -1..1. */
export interface NoteEvent {
  inst: Instrument;
  t: number;
  dur: number;
  midi: number;
  vel: number;
  pan: number;
}

export interface SongPlan {
  style: MusicStyle;
  seed: number;
  seconds: number;
  bpm: number;
  bars: number;
  /** Every beat (quarter note), seconds from the start. */
  beats: number[];
  events: NoteEvent[];
}

/** Longest music made at once (a WAV of it stays a reasonable size). */
export const MAX_MUSIC_SECONDS = 600;
export const MIN_MUSIC_SECONDS = 2;

/** Seeded random 0..1 (mulberry32). */
function rng(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The tempo and bar count that fill `seconds` exactly: whole bars, at the
 * tempo nearest the style's (very short pieces get at least one bar). */
export function fitTempo(bpm: number, seconds: number): { bpm: number; bars: number } {
  const bars = Math.max(1, Math.round((seconds * bpm) / 240));
  const options = [bars - 1, bars, bars + 1].filter((b) => b >= 1).map((b) => ({ bars: b, bpm: (b * 240) / seconds }));
  options.sort((a, b) => Math.abs(Math.log(a.bpm / bpm)) - Math.abs(Math.log(b.bpm / bpm)));
  return options[0];
}

/** Chord tones near middle C (MIDI), each moved by octaves towards `center`
 * so chords change smoothly. */
function voice(root: number, q: Quality, center: number): number[] {
  return INTERVALS[q].map((i) => {
    let n = root + i;
    while (n < center - 6) n += 12;
    while (n > center + 6) n -= 12;
    return n;
  });
}

/** The arrangement of `style` filling `seconds`. Same inputs, same song. */
export function planSong(style: MusicStyle, seconds: number, seed = 1): SongPlan {
  const def = MUSIC_STYLES[style];
  const len = Math.min(MAX_MUSIC_SECONDS, Math.max(MIN_MUSIC_SECONDS, seconds));
  const { bpm, bars } = fitTempo(def.bpm, len);
  const rand = rng(seed * 7919 + style.length);
  const beat = 60 / bpm;
  const bar = 4 * beat;
  const key = [57, 60, 62, 55, 53, 58][Math.floor(rand() * 6)];
  const prog = def.progressions[Math.floor(rand() * def.progressions.length)];
  const events: NoteEvent[] = [];
  const add = (inst: Instrument, t: number, dur: number, midi = 0, vel = 1, pan = 0) => {
    if (t < len - 1e-6) events.push({ inst, t, dur: Math.max(0.01, Math.min(dur, len - t)), midi, vel, pan });
  };
  // 8th note `k` (0..7) of a bar, swung.
  const eighth = (b: number, k: number) => b * bar + k * (beat / 2) + (k % 2 === 1 ? def.swing * (beat / 2) : 0);
  const sixteenth = (b: number, k: number) => b * bar + k * (beat / 4);

  // Sections: a short intro, the body (with a breakdown in longer pieces)
  // and the ending bar.
  const intro = bars >= 8 ? 2 : bars >= 4 ? 1 : 0;
  const ending = bars - 1;
  const breakdown = bars >= 16 ? [Math.round(bars * 0.55), Math.round(bars * 0.55) + 2] : null;
  const inBreak = (b: number) => !!breakdown && b >= breakdown[0] && b < breakdown[1];
  // Arpeggio pattern (8ths, indexes into the chord), picked once.
  const arp = [[0, 1, 2, 1, 0, 1, 2, 3], [0, 2, 1, 2, 0, 2, 3, 2], [2, 1, 0, 1, 2, 3, 2, 1]][Math.floor(rand() * 3)];

  for (let b = 0; b < bars; b++) {
    const [deg, q] = prog[b % prog.length];
    const root = key + deg;
    const t0 = b * bar;
    const full = b >= intro && b < ending && !inBreak(b);
    const phraseEnd = full && b % 8 === 7 && b + 1 < ending;

    if (b === ending) {
      // The ending: the home chord, held to the end; a last hit under it.
      const [hd, hq] = prog[0];
      const home = key + hd;
      for (const n of voice(home, hq, 64)) add(style === "ambient" || style === "cinematic" ? "pad" : "keys", t0, len - t0, n, 0.8);
      add(style === "hiphop" ? "sub" : "bass", t0, Math.min(len - t0, bar), home - 24, 0.9);
      if (def.drums) {
        add(style === "cinematic" ? "boom" : "kick", t0, 0.5, 0, 1);
        add("crash", t0, Math.min(2.5, len - t0), 0, style === "chill" ? 0.35 : 0.7);
      } else add("bell", t0, Math.min(4, len - t0), home + 24, 0.5);
      continue;
    }

    const chord = voice(root, q, style === "cinematic" ? 60 : 64);
    // Harmony bed.
    if (style === "ambient" || style === "cinematic" || style === "hiphop" || (style === "upbeat" && !full) || style === "corporate") {
      for (const n of chord) add("pad", t0, bar, n, style === "corporate" ? 0.45 : 0.7, 0);
    }
    if (style === "cinematic") for (const n of chord.slice(0, 2)) add("pad", t0, bar, n - 12, 0.6);
    if (style === "chill") {
      // Lazy piano: the chord on 1 and just before 3.
      for (const n of chord) add("keys", t0, beat * 1.8, n, 0.6);
      for (const n of chord) add("keys", eighth(b, 3), beat * 1.6, n, 0.45);
    }
    if (style === "corporate" && full) for (let k = 0; k < 4; k++) for (const n of chord) add("keys", t0 + k * beat, beat * 0.45, n, 0.35);

    // Bass.
    if (b >= intro || style === "ambient") {
      if (style === "upbeat" && full) for (let k = 0; k < 8; k++) add("bass", eighth(b, k), beat * 0.42, root - 24 + (k % 2 === 1 ? 12 : 0), k % 2 ? 0.55 : 0.8);
      else if (style === "hiphop") {
        add("sub", t0, beat * 1.4, root - 24, 0.95);
        add("sub", eighth(b, 5), beat * 1.2, root - 24, 0.8);
      } else if (style === "ambient") add("bass", t0, bar, root - 24, 0.4);
      else if (style === "cinematic") add("bass", t0, bar, root - 24, 0.7);
      else {
        add("bass", t0, beat * 1.8, root - 24, 0.75);
        add("bass", t0 + 2 * beat, beat * 1.8, root - 24 + (style === "chill" ? 7 : 0), 0.6);
      }
    }

    // Melody instruments.
    if ((style === "upbeat" || style === "corporate") && full) {
      const tones = voice(root, q, 72);
      for (let k = 0; k < 8; k++) add("pluck", eighth(b, k), beat * 0.4, tones[arp[k] % tones.length], 0.5, k % 2 ? 0.35 : -0.35);
    }
    if (style === "hiphop" && full && b % 2 === 0) {
      const tones = voice(root, q, 76);
      [0, 3, 6].forEach((k, i) => add("pluck", eighth(b, k), beat * 0.6, tones[(i + b) % tones.length], 0.45, 0.2));
    }
    if (style === "ambient") {
      // Sparse bells on chord tones, two or three a bar.
      const tones = voice(root, q, 76);
      const count = 2 + Math.floor(rand() * 2);
      for (let i = 0; i < count; i++) add("bell", t0 + Math.floor(rand() * 8) * (beat / 2), beat * 3, tones[Math.floor(rand() * tones.length)] + 12, 0.35, rand() * 1.2 - 0.6);
    }

    // Drums.
    if (!def.drums) continue;
    if (style === "cinematic") {
      if (b % 4 === 0) add("boom", t0, 2, 0, 0.9);
      if (full) {
        [0, 1.5, 2, 3].forEach((x, i) => add("tom", t0 + x * beat, 0.6, 0, i === 0 ? 0.9 : 0.6));
        if (phraseEnd) for (let k = 8; k < 16; k++) add("tom", sixteenth(b, k), 0.3, 0, 0.4 + k * 0.03);
      }
      if (b > 0 && b % 8 === 0 && b < ending) add("crash", t0, 2.5, 0, 0.5);
      continue;
    }
    if (b < intro) {
      // Intro: just the hats (or nothing, for lo-fi).
      if (style !== "chill") for (let k = 0; k < 8; k++) add("hat", eighth(b, k), 0.05, 0, 0.25, 0.2);
      continue;
    }
    if (inBreak(b)) {
      if (b === breakdown![1] - 1) for (let k = 0; k < 16; k++) add("snare", sixteenth(b, k), 0.12, 0, 0.15 + k * 0.04);
      continue;
    }
    if (b === intro || (breakdown && b === breakdown[1]) || (b % 8 === 0 && b > 0)) add("crash", t0, 2, 0, 0.45);
    if (style === "upbeat") {
      for (let k = 0; k < 4; k++) add("kick", t0 + k * beat, 0.35, 0, 1);
      add("clap", t0 + beat, 0.2, 0, 0.8);
      add("clap", t0 + 3 * beat, 0.2, 0, 0.8);
      for (let k = 0; k < 8; k++) add(k % 2 ? "openhat" : "hat", eighth(b, k), k % 2 ? 0.2 : 0.05, 0, k % 2 ? 0.35 : 0.3, 0.25);
    } else if (style === "corporate") {
      add("kick", t0, 0.35, 0, 0.85);
      add("kick", t0 + 2.5 * beat, 0.35, 0, 0.7);
      add("snare", t0 + beat, 0.2, 0, 0.45);
      add("snare", t0 + 3 * beat, 0.2, 0, 0.45);
      for (let k = 0; k < 8; k++) add("hat", eighth(b, k), 0.05, 0, k % 2 ? 0.18 : 0.26, 0.2);
    } else if (style === "chill") {
      add("kick", t0, 0.3, 0, 0.75);
      add("kick", eighth(b, 5), 0.3, 0, 0.6);
      add("snare", t0 + beat, 0.25, 0, 0.45);
      add("snare", t0 + 3 * beat, 0.25, 0, 0.45);
      for (let k = 0; k < 8; k++) add("hat", eighth(b, k), 0.05, 0, k % 2 ? 0.14 : 0.22, 0.15);
    } else if (style === "hiphop") {
      add("kick", t0, 0.4, 0, 1);
      add("kick", sixteenth(b, 3), 0.4, 0, 0.7);
      add("kick", sixteenth(b, 10), 0.4, 0, 0.85);
      add("clap", t0 + beat, 0.25, 0, 0.85);
      add("clap", t0 + 3 * beat, 0.25, 0, 0.85);
      for (let k = 0; k < 16; k++) {
        // A quick hat roll at the end of every other bar.
        if (b % 2 === 1 && k >= 14) for (let r = 0; r < 3; r++) add("hat", sixteenth(b, k) + (r * beat) / 12, 0.03, 0, 0.2, 0.3);
        else add("hat", sixteenth(b, k), 0.04, 0, k % 4 === 0 ? 0.3 : 0.16 + rand() * 0.08, 0.3);
      }
    }
    if (phraseEnd && style !== "hiphop") for (let k = 12; k < 16; k++) add("snare", sixteenth(b, k), 0.12, 0, 0.3 + (k - 12) * 0.12);
  }

  events.sort((a, b) => a.t - b.t);
  const beats: number[] = [];
  for (let i = 0; i * beat < len - 1e-6; i++) beats.push(Math.round(i * beat * 10000) / 10000);
  return { style, seed, seconds: len, bpm, bars, beats, events };
}

// --- rendering (browser) ----------------------------------------------------------

const RATE = 32000;
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/** The plan as a stereo WAV. The tail of the last chord fades to silence
 * exactly at the end. */
export async function renderMusic(plan: SongPlan): Promise<File> {
  const frames = Math.ceil(plan.seconds * RATE);
  const ctx = new OfflineAudioContext(2, frames, RATE);
  const rand = rng(plan.seed);

  // Shared white noise (one buffer, random offsets).
  const noiseBuf = ctx.createBuffer(1, RATE * 2, RATE);
  const nd = noiseBuf.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = rand() * 2 - 1;

  // Buses: drums dry, music with a reverb send, all into a gentle bus
  // compressor and a final fade.
  const master = ctx.createGain();
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.ratio.value = 3;
  comp.attack.value = 0.01;
  comp.release.value = 0.2;
  master.connect(comp).connect(ctx.destination);
  const fadeAt = Math.max(0, plan.seconds - Math.min(1.5, plan.seconds * 0.2));
  master.gain.setValueAtTime(0.85, 0);
  master.gain.setValueAtTime(0.85, fadeAt);
  master.gain.linearRampToValueAtTime(0, plan.seconds);
  const drums = ctx.createGain();
  drums.gain.value = 0.9;
  drums.connect(master);
  const music = ctx.createGain();
  music.gain.value = 0.7;
  const tone = ctx.createBiquadFilter();
  tone.type = "lowpass";
  tone.frequency.value = plan.style === "chill" ? 4200 : 16000;
  music.connect(tone).connect(master);
  const reverb = ctx.createConvolver();
  reverb.buffer = impulse(ctx, plan.style === "ambient" || plan.style === "cinematic" ? 4 : 2.2, rand);
  const wet = ctx.createGain();
  wet.gain.value = plan.style === "ambient" || plan.style === "cinematic" ? 0.55 : 0.25;
  reverb.connect(wet).connect(master);

  const out = (bus: AudioNode, pan: number, send = 0): AudioNode => {
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    p.connect(bus);
    if (send > 0) {
      const s = ctx.createGain();
      s.gain.value = send;
      p.connect(s).connect(reverb);
    }
    return p;
  };
  const noise = (t: number, dur: number) => {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.start(t, rand() * 1.5, dur + 0.05);
    return src;
  };
  const envGain = (t: number, peak: number, attack: number, decay: number, hold = 0) => {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    if (hold > 0) g.gain.setValueAtTime(peak, t + attack + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + hold + decay);
    return g;
  };
  const osc = (type: OscillatorType, f: number, t: number, end: number, detune = 0) => {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = f;
    o.detune.value = detune;
    o.start(t);
    o.stop(end);
    return o;
  };

  // Lo-fi: a soft, crackly noise bed under everything.
  if (plan.style === "chill") {
    const bed = ctx.createGain();
    bed.gain.value = 0.012;
    const band = ctx.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = 3000;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    src.start(0);
    src.connect(band).connect(bed).connect(master);
  }

  for (const e of plan.events) {
    const { t, dur, vel } = e;
    switch (e.inst) {
      case "kick": {
        const o = osc("sine", 150, t, t + 0.45);
        o.frequency.setValueAtTime(150, t);
        o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
        o.connect(envGain(t, 0.9 * vel, 0.003, 0.35)).connect(out(drums, 0));
        break;
      }
      case "boom": {
        const o = osc("sine", 70, t, t + dur + 0.1);
        o.frequency.exponentialRampToValueAtTime(32, t + dur);
        o.connect(envGain(t, 0.9 * vel, 0.01, dur)).connect(out(drums, 0, 0.3));
        const f = ctx.createBiquadFilter();
        f.type = "lowpass";
        f.frequency.value = 400;
        noise(t, 0.6).connect(f).connect(envGain(t, 0.35 * vel, 0.005, 0.5)).connect(out(drums, 0, 0.3));
        break;
      }
      case "tom": {
        const o = osc("sine", 130, t, t + 0.6);
        o.frequency.exponentialRampToValueAtTime(75, t + 0.25);
        o.connect(envGain(t, 0.7 * vel, 0.003, 0.5)).connect(out(drums, 0, 0.25));
        break;
      }
      case "snare": {
        const f = ctx.createBiquadFilter();
        f.type = "bandpass";
        f.frequency.value = 1900;
        f.Q.value = 0.7;
        noise(t, dur).connect(f).connect(envGain(t, 0.55 * vel, 0.002, Math.max(0.08, dur))).connect(out(drums, 0.05, 0.15));
        osc("triangle", 190, t, t + 0.15).connect(envGain(t, 0.35 * vel, 0.002, 0.1)).connect(out(drums, 0.05));
        break;
      }
      case "clap": {
        const f = ctx.createBiquadFilter();
        f.type = "bandpass";
        f.frequency.value = 1300;
        f.Q.value = 1.2;
        const bus = out(drums, -0.05, 0.2);
        for (let k = 0; k < 3; k++) noise(t + k * 0.011, 0.2).connect(f);
        f.connect(envGain(t, 0.7 * vel, 0.002, 0.18)).connect(bus);
        break;
      }
      case "hat":
      case "openhat": {
        const f = ctx.createBiquadFilter();
        f.type = "highpass";
        f.frequency.value = 7500;
        noise(t, dur).connect(f).connect(envGain(t, 0.35 * vel, 0.001, e.inst === "openhat" ? 0.22 : 0.045)).connect(out(drums, e.pan));
        break;
      }
      case "crash": {
        const f = ctx.createBiquadFilter();
        f.type = "highpass";
        f.frequency.value = 4500;
        const src = noise(t, Math.min(dur, 1.9));
        src.connect(f).connect(envGain(t, 0.3 * vel, 0.002, Math.max(0.3, Math.min(dur, 1.9)))).connect(out(drums, 0.1, 0.3));
        break;
      }
      case "bass": {
        const f = ctx.createBiquadFilter();
        f.type = "lowpass";
        f.frequency.value = plan.style === "upbeat" ? 900 : 500;
        const o = osc(plan.style === "chill" || plan.style === "ambient" ? "triangle" : "sawtooth", hz(e.midi), t, t + dur + 0.1);
        o.connect(f).connect(envGain(t, 0.45 * vel, 0.01, 0.08, Math.max(0, dur - 0.1))).connect(out(music, 0));
        break;
      }
      case "sub": {
        const o = osc("sine", hz(e.midi), t, t + dur + 0.2);
        o.connect(envGain(t, 0.8 * vel, 0.005, 0.15, Math.max(0, dur - 0.15))).connect(out(music, 0));
        break;
      }
      case "pad": {
        const f = ctx.createBiquadFilter();
        f.type = "lowpass";
        f.frequency.value = plan.style === "cinematic" ? 1400 : 2200;
        const attack = Math.min(dur / 3, plan.style === "ambient" ? 1.2 : 0.35);
        const g = envGain(t, 0.09 * vel, attack, 0.6, Math.max(0, dur - attack - 0.2));
        for (const d of [-7, 0, 7]) osc("sawtooth", hz(e.midi), t, t + dur + 0.7, d).connect(f);
        f.connect(g).connect(out(music, e.pan, 0.6));
        break;
      }
      case "keys": {
        const g = envGain(t, 0.16 * vel, 0.005, Math.min(2.2, dur + 0.6));
        osc("sine", hz(e.midi), t, t + dur + 2.3).connect(g);
        const h = ctx.createGain();
        h.gain.value = 0.3;
        osc("triangle", hz(e.midi) * 2, t, t + dur + 2.3).connect(h).connect(g);
        g.connect(out(music, (e.midi - 64) / 40, 0.35));
        break;
      }
      case "pluck": {
        const f = ctx.createBiquadFilter();
        f.type = "lowpass";
        f.frequency.setValueAtTime(4000, t);
        f.frequency.exponentialRampToValueAtTime(700, t + 0.25);
        osc("square", hz(e.midi), t, t + 0.5).connect(f).connect(envGain(t, 0.08 * vel, 0.003, 0.3)).connect(out(music, e.pan, 0.3));
        break;
      }
      case "bell": {
        const g = envGain(t, 0.12 * vel, 0.005, Math.max(1, dur));
        osc("sine", hz(e.midi), t, t + dur + 1).connect(g);
        const h = ctx.createGain();
        h.gain.value = 0.25;
        osc("sine", hz(e.midi) * 2.76, t, t + dur + 1).connect(h).connect(g);
        g.connect(out(music, e.pan, 0.7));
        break;
      }
    }
  }

  const buffer = await ctx.startRendering();
  normalize(buffer, 0.89);
  return new File([wavStereo(buffer)], `${MUSIC_STYLES[plan.style].label} music.wav`, { type: "audio/wav" });
}

/** A decaying stereo noise burst: the reverb's room. */
function impulse(ctx: BaseAudioContext, seconds: number, rand: () => number): AudioBuffer {
  const n = Math.ceil(seconds * ctx.sampleRate);
  const buf = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < n; i++) d[i] = (rand() * 2 - 1) * (1 - i / n) ** 3;
  }
  return buf;
}

/** Scales the buffer so its peak is `peak` (linear). */
function normalize(buf: AudioBuffer, peak: number) {
  let max = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i++) max = Math.max(max, Math.abs(d[i]));
  }
  if (max < 1e-6) return;
  const k = peak / max;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i++) d[i] *= k;
  }
}

/** 16-bit PCM stereo WAV. */
export function wavStereo(buf: { length: number; sampleRate: number; numberOfChannels: number; getChannelData: (c: number) => Float32Array }): Blob {
  const n = buf.length;
  const ch = Math.min(2, buf.numberOfChannels);
  const out = new DataView(new ArrayBuffer(44 + n * ch * 2));
  const str = (o: number, s: string) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF");
  out.setUint32(4, 36 + n * ch * 2, true);
  str(8, "WAVE");
  str(12, "fmt ");
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true);
  out.setUint16(22, ch, true);
  out.setUint32(24, buf.sampleRate, true);
  out.setUint32(28, buf.sampleRate * ch * 2, true);
  out.setUint16(32, ch * 2, true);
  out.setUint16(34, 16, true);
  str(36, "data");
  out.setUint32(40, n * ch * 2, true);
  const data = Array.from({ length: ch }, (_, c) => buf.getChannelData(c));
  let o = 44;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < ch; c++) {
      const v = Math.max(-1, Math.min(1, data[c][i]));
      out.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true);
      o += 2;
    }
  }
  return new Blob([out.buffer], { type: "audio/wav" });
}
