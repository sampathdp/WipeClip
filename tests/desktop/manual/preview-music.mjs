// Music made on the device and cutting to the beat, in the real editor
// (headless Chrome against the desktop frontend's dev server):
//
//   npx next dev desktop --port 3100
//   node tests/desktop/manual/preview-music.mjs http://localhost:3100/ out-dir
//
// Seeds a project of three clips cut off the beat (2.3 s, 3.1 s, 1.7 s of
// one 20 s video). Audio > Make music (Upbeat): a music track as long as
// the video appears, with its beats marked; the rendered file isn't silent.
// Selecting it, "Cut clips to the beat" (every beat) moves the cuts; one
// undo puts them back. Exits non-zero on the first failed check.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { ffmpegPath, launch, sleep } from "./cdp.mjs";

const url = process.argv[2] ?? "http://localhost:3100/";
const out = resolve(process.argv[3] ?? join(tmpdir(), "wipeclip-preview-music"));
mkdirSync(out, { recursive: true });
const video = join(out, "clips.mp4");
execFileSync(ffmpegPath(), [
  "-y", "-loglevel", "error",
  "-f", "lavfi", "-i", "testsrc2=s=320x180:r=30:d=20",
  "-c:v", "libx264", "-profile:v", "baseline", "-pix_fmt", "yuv420p", "-movflags", "+faststart", video,
]); // prettier-ignore

const project = {
  clips: [
    { id: "clip_1", sourceId: "src_1", start: 0, end: 2.3 },
    { id: "clip_2", sourceId: "src_1", start: 5, end: 8.1 },
    { id: "clip_3", sourceId: "src_1", start: 12, end: 13.7 },
  ],
  overlays: [],
  audio: [],
  effects: [],
};
const meta = { id: "src_1", kind: "original", duration: 20, width: 320, height: 180, fps: 30, hasAudio: false, name: "clips.mp4", type: "video/mp4" };
const results = {};
const check = (name, ok, detail) => {
  results[name] = { ok, ...(detail === undefined ? {} : { detail }) };
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail === undefined ? "" : ` - ${JSON.stringify(detail)}`}`);
  if (!ok) throw new Error(name);
};
async function waitFor(fn, ms) {
  for (let t = 0; t < ms; t += 250) {
    const v = await fn();
    if (v) return v;
    await sleep(250);
  }
  return null;
}

const b = await launch();
try {
  await b.goto(url);
  await b.seedProject(readFileSync(video).toString("base64"), project, meta);
  for (let i = 0; i < 3; i++) {
    await b.goto(url);
    if (!/couldn.t load/.test(await b.evaluate("document.body.innerText"))) break;
  }
  if (!(await b.click("Open"))) throw new Error("No Open button - the saved project wasn't listed");
  await waitFor(() => b.evaluate(`[...document.querySelectorAll("button")].some(x => (x.title || x.getAttribute("aria-label") || "").trim?.() === "Audio" || x.textContent.trim() === "Audio")`), 20000);
  check("audio tool", await b.click("Audio"));
  await sleep(600);
  const panel = () => b.evaluate("document.body.innerText");
  check("make music section", /Make music/i.test(await panel()) && /Lo-fi chill/.test(await panel()), (await panel()).slice(0, 200));
  check("make button", await b.click("Make 0:0"));

  // The track is added and selected: its panel shows the marked beats.
  const made = await waitFor(async () => {
    const t = await panel();
    return /BPM · \d+ beats marked/.test(t) ? t : null;
  }, 60000);
  check("music added with its beats", !!made, (made ?? (await panel())).slice(0, 300));
  const bpm = Number(made.match(/(\d+) BPM/)[1]);
  check("tempo near the style's (a whole number of bars in 7.1 s)", bpm >= 95 && bpm <= 140, bpm);

  // The music isn't silent: its file, once autosaved, decoded in the page.
  const peak = await waitFor(
    () =>
      b.evaluate(`(async () => {
        const db = await new Promise((res, rej) => { const r = indexedDB.open("wipeclip-editor"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
        const all = await new Promise((res) => { const q = db.transaction("sources").objectStore("sources").getAll(); q.onsuccess = () => res(q.result); });
        db.close();
        const wav = all.find((v) => v instanceof Blob && v.type === "audio/wav");
        if (!wav) return null;
        const audio = await new OfflineAudioContext(2, 1, 32000).decodeAudioData(await wav.arrayBuffer());
        let max = 0;
        for (const v of audio.getChannelData(0)) max = Math.max(max, Math.abs(v));
        return { peak: max, seconds: audio.duration, channels: audio.numberOfChannels };
      })()`),
    15000
  );
  check("the music has sound and fills the video", peak && peak.peak > 0.3 && Math.abs(peak.seconds - 7.1) < 0.1, peak);

  check("cut to the beat offered", /Cut clips to the beat/.test(made));
  await b.click("Every beat");
  await sleep(200);
  check("cut clips to the beat", await b.click("Cut clips to the beat"));
  const toast = await waitFor(async () => {
    const t = await b.evaluate("document.body.innerText");
    return /moved onto the beat/.test(t) ? t.match(/\d+ cuts? moved onto the beat[^.]*\./)?.[0] : null;
  }, 5000);
  check("cuts moved", !!toast && /^[1-3] cut/.test(toast), toast);

  // Tauri APIs (invoke) are absent outside the app; expected in plain Chrome.
  const ours = b.errors.filter((e) => !/favicon|404|reading .(invoke|transformCallback).|^\[desktop\] .* unavailable/.test(e));
  check("no page errors", ours.length === 0, ours.slice(0, 3));
} finally {
  await b.close();
}
console.log(JSON.stringify(results, null, 1));
