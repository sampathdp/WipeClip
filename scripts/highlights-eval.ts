// Measures the Gaming Highlights Studio against moments marked by hand
// (src/lib/editor/highlightEval.ts). Use only recordings you may use:
// your own gameplay, or footage you have permission for.
//
//   node --experimental-strip-types --no-warnings scripts/highlights-eval.ts LABELS.json [--profile open-world] [--duration short] [--sensitivity 0.5]
//
// LABELS.json: { "videos": [ { "path": "D:/rec/run1.mp4", "moments": [ { "start": 61, "end": 74, "category": "driving" } ] } ] }
// (category optional: driving, combat, explosion, chase, npc, funny, cinematic, unexpected).
//
// Or a WipeClip recording folder instead of LABELS.json: press the marker
// key right after each good moment while you play; each marker counts as
// the MARK_BEFORE seconds before it and MARK_AFTER after. A marker's label
// that names a kind (e.g. "chase", "crash", "funny") sets its category.
// Each video is analyzed by the local engine (backend/.venv), cached like
// the app's own analysis, then scored with the given settings. Nothing is
// uploaded.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { DEFAULT_STUDIO, findMoments, type GameplayAnalysis } from "../src/lib/editor/gameplay.ts";
import { evaluate, type MarkedMoment } from "../src/lib/editor/highlightEval.ts";

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--"));
const opt = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
if (!file) {
  console.error("Usage: scripts/highlights-eval.ts LABELS.json|RECORDING_FOLDER [--profile id] [--duration quick|short|standard|extended] [--sensitivity 0..1]");
  process.exit(2);
}
const settings = {
  ...DEFAULT_STUDIO,
  profile: opt("profile") ?? DEFAULT_STUDIO.profile,
  duration: (opt("duration") ?? DEFAULT_STUDIO.duration) as typeof DEFAULT_STUDIO.duration,
  sensitivity: Number(opt("sensitivity") ?? DEFAULT_STUDIO.sensitivity),
};
const backend = path.join(import.meta.dirname, "..", "backend");
const python = path.join(backend, ".venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
if (!existsSync(python)) {
  console.error("backend/.venv is missing - run `npm run dev:setup` first.");
  process.exit(1);
}
const MARK_BEFORE = 7;
const MARK_AFTER = 2;
const KIND_WORDS: [RegExp, MarkedMoment["category"]][] = [
  [/chase|police|siren/i, "chase"],
  [/crash|unexpected|fail/i, "unexpected"],
  [/drive|drift|jump|stunt/i, "driving"],
  [/shoot|gun|fight|combat/i, "combat"],
  [/explo|boom/i, "explosion"],
  [/funny|lol|haha/i, "funny"],
  [/npc|people|character/i, "npc"],
  [/view|scenic|sunset|cinematic/i, "cinematic"],
];

/** Labels from a recording folder's markers (recording.json). */
function fromRecording(dir: string): { videos: { path: string; moments: MarkedMoment[] }[] } {
  const manifest = JSON.parse(readFileSync(path.join(dir, "recording.json"), "utf8")) as {
    tracks: { kind: string; path: string; hasVideo: boolean }[];
    markers: { tMs: number; label: string }[];
  };
  const screen = manifest.tracks.find((t) => t.kind === "screen" && t.hasVideo) ?? manifest.tracks.find((t) => t.hasVideo);
  if (!screen) throw new Error("This recording has no video track.");
  const moments = manifest.markers.map((m) => {
    const t = m.tMs / 1000;
    const kind = KIND_WORDS.find(([re]) => re.test(m.label ?? ""))?.[1];
    return { start: Math.max(0, t - MARK_BEFORE), end: t + MARK_AFTER, ...(kind ? { category: kind } : {}) };
  });
  if (!moments.length) throw new Error("This recording has no markers: press the marker key after each good moment while you play.");
  return { videos: [{ path: path.join(dir, screen.path), moments }] };
}

const labels = statSync(file).isDirectory() ? fromRecording(file) : (JSON.parse(readFileSync(file, "utf8")) as { videos: { path: string; moments: MarkedMoment[] }[] });
const pct = (v: number | null) => (v === null ? "-" : `${Math.round(v * 100)}%`);
const sec = (v: number | null) => (v === null ? "-" : `${v.toFixed(1)} s`);
let marked = 0;
let matched = 0;
let suggested = 0;
let footage = 0;
for (const v of labels.videos) {
  const t0 = performance.now();
  const run = spawnSync(python, ["-m", "app.pipeline.gameplay", v.path], { cwd: backend, maxBuffer: 512 * 1024 * 1024 });
  if (run.status !== 0) {
    console.error(`${path.basename(v.path)}: the engine couldn't analyze it.\n${run.stderr.toString().slice(-800)}`);
    process.exitCode = 1;
    continue;
  }
  const seconds = (performance.now() - t0) / 1000;
  const a = JSON.parse(run.stdout.toString()) as GameplayAnalysis;
  const { moments } = findMoments(a, 0, settings);
  const r = evaluate(moments, v.moments, a.duration);
  marked += r.marked;
  matched += r.matched;
  suggested += r.suggested;
  footage += a.duration;
  console.log(`\n${path.basename(v.path)} (${(a.duration / 60).toFixed(1)} min, analyzed in ${seconds.toFixed(1)} s = ${(a.duration / seconds).toFixed(1)}x real time)`);
  console.log(`  found ${r.matched} of ${r.marked} marked moments (recall ${pct(r.recall)}), ${r.suggested} suggested (precision ${pct(r.precision)}), ${r.falsePerHour.toFixed(1)} false per hour`);
  console.log(`  right kind ${pct(r.kindRight)}; start off by ${sec(r.startError)}, end off by ${sec(r.endError)} (median); covers ${pct(r.coverage)} of the marked moment`);
  for (const [k, c] of Object.entries(r.byCategory)) console.log(`  ${k}: ${c.found}/${c.marked}`);
  for (const m of r.misses) console.log(`  missed ${m.start}-${m.end}${m.category ? ` (${m.category})` : ""}`);
}
if (labels.videos.length > 1)
  console.log(`\nAll: found ${matched}/${marked}, precision ${pct(suggested ? matched / suggested : 0)}, ${(((suggested - matched) * 3600) / Math.max(1, footage)).toFixed(1)} false per hour`);
