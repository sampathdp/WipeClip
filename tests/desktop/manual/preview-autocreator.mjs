// AI Auto Creator from footage to an edited version, in the real editor
// (headless Chrome) with the real local engine: probing, speech recognition,
// picture measuring and saving are not stand-ins. Only Tauri's bridge is, and
// videos are dropped in instead of picked in the native dialog.
//
//   npx next dev desktop --port 3100
//   node tests/desktop/manual/preview-autocreator.mjs http://localhost:3100/ out-dir
//
// Needs backend/.venv and a downloaded speech model. Exits non-zero on the
// first failed check.
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { ffmpegPath, launch, sleep } from "./cdp.mjs";

const url = process.argv[2] ?? "http://localhost:3100/";
const out = resolve(process.argv[3] ?? join(tmpdir(), "wipeclip-preview-autocreator"));
mkdirSync(out, { recursive: true });

const ffmpeg = ffmpegPath();
const make = (name, args) => {
  const path = join(out, name);
  execFileSync(ffmpeg, ["-y", "-loglevel", "error", ...args, "-pix_fmt", "yuv420p", "-c:v", "libx264", "-c:a", "aac", "-movflags", "+faststart", path]);
  return path;
};
// A "talk": the speech fixture twice with a 4 s pause between, over a still picture.
const talk = make("talk.mp4", [
  "-f", "lavfi", "-i", "color=c=0x335577:s=640x360:r=30",
  "-i", "tests/fixtures/speech-10s.wav",
  "-i", "tests/fixtures/speech-10s.wav",
  "-filter_complex", "[1:a]apad=pad_dur=4[a1];[a1][2:a]concat=n=2:v=0:a=1[a]",
  "-map", "0:v", "-map", "[a]", "-shortest",
]);
// Moving pictures without sound.
const broll = make("broll.mp4", ["-f", "lavfi", "-i", "testsrc2=s=640x360:r=30:d=8", "-an"]);

const port = 8977;
const token = "preview-autocreator-token-0123456789abcdef";
const engine = spawn("backend/.venv/Scripts/python.exe", ["backend/desktop_engine.py"], {
  env: {
    ...process.env,
    // Renders need room; point these elsewhere when the system drive is full.
    ...(process.env.WIPECLIP_PREVIEW_TMP ? { TEMP: process.env.WIPECLIP_PREVIEW_TMP, TMP: process.env.WIPECLIP_PREVIEW_TMP, WIPECLIP_EXPORTS_DIR: process.env.WIPECLIP_PREVIEW_TMP } : {}),
    WIPECLIP_LOCAL_PORT: String(port),
    WIPECLIP_LOCAL_TOKEN: token,
    ALLOWED_ORIGINS: new URL(url).origin,
    WIPECLIP_MODELS_DIR: process.env.WIPECLIP_MODELS_DIR ?? join(process.env.LOCALAPPDATA, "co.wipeclip.desktop", "speech-models"),
  },
  stdio: ["ignore", "ignore", "pipe"],
});
let engineLog = "";
engine.stderr.on("data", (d) => (engineLog += d));

const check = (name, ok, detail) => {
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

let b;
let media;
try {
  const healthy = await waitFor(
    () => fetch(`http://127.0.0.1:${port}/api/health`, { headers: { "X-Local-Token": token } }).then((r) => r.ok, () => false),
    120000,
  );
  check("engine up", !!healthy, engineLog.slice(-400));
  // Stands in for the app's asset protocol: a "picked" video plays from here.
  media = createServer((req, res) => {
    const data = readFileSync(broll);
    const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? "");
    const from = m ? Number(m[1]) : 0;
    const to = m?.[2] ? Number(m[2]) : data.length - 1;
    res.writeHead(m ? 206 : 200, {
      "Access-Control-Allow-Origin": "*", "Cross-Origin-Resource-Policy": "cross-origin", "Content-Type": "video/mp4",
      "Accept-Ranges": "bytes", "Content-Length": to - from + 1, ...(m ? { "Content-Range": `bytes ${from}-${to}/${data.length}` } : {}),
    });
    res.end(data.subarray(from, to + 1));
  }).listen(8978);
  const picked = JSON.stringify({ path: broll, name: "broll.mp4", size: statSync(broll).size, type: "video/mp4" });
  b = await launch();
  await b.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `window.__TAURI_INTERNALS__ = {
      invoke: async (cmd, args) => {
        if (cmd === "local_engine") return { url: "http://127.0.0.1:${port}", token: "${token}" };
        if (cmd === "media_choose") return ${picked};
        if (cmd === "media_open") return args.paths.map((path) => ({ path, ok: true, size: ${statSync(broll).size} }));
        if (cmd === "opened_files") return [];
        if (cmd === "plugin:event|listen") return 1;
        return null;
      },
      transformCallback: (f) => 0, unregisterCallback: () => {}, convertFileSrc: () => "http://127.0.0.1:8978/broll.mp4",
      metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
    };
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };`,
  });
  // The website issues the export ticket; this stands in for that one answer
  // (the local development engine checks its hash, not a signature). The
  // render itself is the real engine.
  await b.send("Fetch.enable", { patterns: [{ urlPattern: "*/api/export" }] });
  b.onEvent(async (m) => {
    if (m.method !== "Fetch.requestPaused") return;
    const { requestId, request } = m.params;
    const headers = [{ name: "Access-Control-Allow-Origin", value: "*" }, { name: "Access-Control-Allow-Headers", value: "*" }, { name: "Content-Type", value: "application/json" }];
    let body = "";
    if (request.method === "POST") {
      const data = request.postData ?? (await b.send("Fetch.getRequestPostData", { requestId }).catch(() => ({ postData: "{}" }))).postData;
      const { project } = JSON.parse(data);
      const claims = { kind: "export", local: true, exp: Date.now() + 600000, projectHash: createHash("sha256").update(project).digest("hex"), resolution: "720p", branding: true, compact: true, maxSeconds: null };
      body = JSON.stringify({ ticket: `${Buffer.from(JSON.stringify(claims)).toString("base64url")}.preview`, resolution: "720p" });
    }
    await b.send("Fetch.fulfillRequest", { requestId, responseCode: 200, responseHeaders: headers, body: Buffer.from(body).toString("base64") });
  });
  await b.goto(url);
  const dialog = () => b.evaluate(`document.querySelector('[aria-label="AI Auto Creator"]')?.innerText ?? ""`);
  check("start button", !!(await waitFor(() => b.click("AI Auto Creator"), 60000)));

  const { root } = await b.send("DOM.getDocument", { depth: -1, pierce: true });
  const { nodeId } = await b.send("DOM.querySelector", { nodeId: root.nodeId, selector: '[data-testid="auto-creator-files"]' });
  await b.send("DOM.setFileInputFiles", { nodeId, files: [talk] });
  await waitFor(async () => (await dialog()).includes("talk.mp4"), 60000);
  check("pick from disk", !!(await waitFor(() => b.click("Add video"), 30000)));
  check("two videos added", !!(await waitFor(async () => (await dialog()).includes("broll.mp4") && (await dialog()).includes("talk.mp4"), 60000)), (await dialog()).slice(0, 600));

  // Music on, suggested per version.
  check("music chosen", await b.evaluate(`(() => {
    const s = [...document.querySelectorAll("select")].find((x) => [...x.options].some((o) => o.value === "auto" && /Suggested/.test(o.text)));
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(s, "auto");
    s.dispatchEvent(new Event("change", { bubbles: true }));
    return !!s;
  })()`));

  const started = Date.now();
  check("analyze", !!(await waitFor(() => b.evaluate(`(() => { const x = [...document.querySelectorAll("button")].find(x => /analyze/i.test(x.textContent) && !x.disabled); x?.click(); return !!x; })()`), 30000)));
  check("analysis done", !!(await waitFor(async () => (await dialog()).includes("What was found"), 300000)), (await dialog()).slice(-800));
  const analysisSeconds = (Date.now() - started) / 1000;
  const found = await dialog();
  check("speech was recognized", !/0:00 of speech/.test(found), found.match(/.*of footage.*/)?.[0]);
  console.log(found.slice(found.indexOf("What was found"), found.indexOf("What was found") + 900));

  check("picture measured for the picked video", !found.includes("broll.mp4: The picture wasn't measured"));

  const planning = Date.now();
  check("generate", await b.click("Generate three versions"));
  check("three versions", !!(await waitFor(async () => (await dialog()).includes("All three are saved"), 120000)), (await dialog()).slice(-800));
  const generateSeconds = (Date.now() - planning) / 1000;
  const versions = await dialog();
  for (const name of ["Hook-Forward", "Professional", "Storytelling"]) check(`shows ${name}`, versions.includes(name));
  const shot = async (name) => writeFileSync(join(out, name), Buffer.from((await b.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
  await shot("versions.png");

  const opens = await b.evaluate(`[...document.querySelectorAll("button")].filter(x => x.textContent.trim() === "Open in editor").length`);
  check("an Open button per version", opens === 3, opens);
  for (const [i, name] of ["Hook-Forward", "Professional", "Storytelling"].entries()) {
    await b.evaluate(`[...document.querySelectorAll("button")].filter(x => x.textContent.trim() === "Open in editor")[${i}].click()`);
    const clips = await waitFor(() => b.evaluate(`document.querySelectorAll('[data-pick^="clip:"]').length`), 60000);
    check(`${name} opens in the editor`, clips > 0, { clips });
    check(`${name} has its music track`, !!(await waitFor(() => b.evaluate(`[...document.querySelectorAll("[aria-label]")].some((e) => e.getAttribute("aria-label").includes("Background music"))`), 20000)));
    await sleep(2500);
    const picture = await b.evaluate(`(() => { const v = [...document.querySelectorAll("video")].find((v) => !v.closest('[aria-label="AI Auto Creator"]') && v.videoWidth); if (!v) return null; const c = document.createElement("canvas"); c.width = c.height = 1; const g = c.getContext("2d"); g.drawImage(v, 0, 0, 1, 1); return { pixel: [...g.getImageData(0, 0, 1, 1).data], readyState: v.readyState, at: v.currentTime }; })()`);
    check(`${name} video is loaded in the preview`, !!picture && picture.readyState >= 2, picture);
    await shot(`editor-${i}.png`);
    if (i === 0) {
      // An ordinary project: split at the playhead, then undo.
      await b.key("End", "End", 35);
      await b.key("Home", "Home", 36);
      for (let k = 0; k < 4; k++) await b.key("ArrowRight", "ArrowRight", 39, 8);
      await b.key("s", "KeyS", 83);
      await sleep(400);
      const split = await b.evaluate(`document.querySelectorAll('[data-pick^="clip:"]').length`);
      check("split works", split === clips + 1, { clips, split });
      await b.key("z", "KeyZ", 90, 2);
      await sleep(400);
      check("undo works", (await b.evaluate(`document.querySelectorAll('[data-pick^="clip:"]').length`)) === clips);
    }
    if (i === 1) {
      const exporting = Date.now();
      check("export dialog", !!(await b.click("Export")));
      await sleep(800);
      check("export started", await b.evaluate(`(() => { const d = [...document.querySelectorAll('[role=dialog]')].find((d) => /720p/.test(d.innerText) && !d.getAttribute("aria-label")?.includes("Auto")); const x = d && [...d.querySelectorAll("button")].filter((x) => !x.disabled && /^(Export|Render|Create)/i.test(x.textContent.trim())).pop(); x?.click(); return !!x; })()`));
      const rendered = await waitFor(() => b.evaluate(`(() => { const v = [...document.querySelectorAll('[role=dialog] video')].find((v) => !v.closest('[aria-label="AI Auto Creator"]') && v.duration > 1); return v ? { duration: v.duration, width: v.videoWidth, height: v.videoHeight } : null; })()`), 180000);
      check("version exports to a video", !!rendered, rendered ?? (await b.evaluate(`[...document.querySelectorAll('[role=dialog]')].map((d) => d.innerText).join(" | ").slice(0, 600)`)));
      console.log(JSON.stringify({ exportSeconds: (Date.now() - exporting) / 1000 }));
      await shot("export.png");
      await b.key("Escape", "Escape", 27);
      await sleep(500);
    }
    // Back to the Auto Creator, which keeps its versions.
    check("back to the Auto Creator", !!(await waitFor(async () => (await b.click("AI Auto Creator")) || (await b.click("More")), 10000)));
    if (!(await dialog()).includes("All three are saved")) await b.click("AI Auto Creator");
    check("versions still listed", !!(await waitFor(async () => (await dialog()).includes("All three are saved"), 10000)));
  }
  console.log(JSON.stringify({ analysisSeconds, generateSeconds, footageSeconds: 33 }));
  const errors = b.errors.filter((e) => !/supabase|Failed to load resource|Sentry|license/i.test(e));
  check("no page errors", errors.length === 0, errors.slice(0, 5));
} catch (e) {
  console.error(e.message);
  console.error(engineLog.slice(-1500));
  if (b) writeFileSync(join(out, "failed.png"), Buffer.from((await b.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
  if (b) console.error(b.errors.slice(0, 8));
  process.exitCode = 1;
} finally {
  b?.close();
  engine.kill();
  media?.close();
}
