// Brand Kit in the real editor (headless Chrome) with the real local engine:
// a kit is made in the interface, applied to a project and exported, and the
// editor's preview is compared with the exported frames. Then the Auto
// Creator makes versions with the same kit. Only Tauri's bridge and the
// export ticket are stand-ins.
//
//   npx next dev desktop --port 3100
//   node tests/desktop/manual/preview-brand.mjs http://localhost:3100/ out-dir
//
// Needs backend/.venv and a downloaded speech model. Exits non-zero on the
// first failed check.
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { ffmpegPath, launch, sleep } from "./cdp.mjs";

const url = process.argv[2] ?? "http://localhost:3100/";
const out = resolve(process.argv[3] ?? join(tmpdir(), "wipeclip-preview-brand"));
mkdirSync(out, { recursive: true });

const ffmpeg = ffmpegPath();
const make = (name, args) => {
  const path = join(out, name);
  execFileSync(ffmpeg, ["-y", "-loglevel", "error", ...args, "-pix_fmt", "yuv420p", "-c:v", "libx264", "-c:a", "aac", "-movflags", "+faststart", path]);
  return path;
};
const talk = make("talk.mp4", [
  "-f", "lavfi", "-i", "color=c=0x335577:s=640x360:r=30",
  "-i", "tests/fixtures/speech-10s.wav",
  "-i", "tests/fixtures/speech-10s.wav",
  "-filter_complex", "[1:a]apad=pad_dur=4[a1];[a1][2:a]concat=n=2:v=0:a=1[a]",
  "-map", "0:v", "-map", "[a]", "-shortest",
]);
const clip = make("clip.mp4", ["-f", "lavfi", "-i", "color=c=0x556677:s=640x360:r=30:d=6,drawbox=x=40:y=40:w=160:h=90:color=0x887766:t=fill", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo", "-shortest"]);
const logo = join(out, "logo.png");
execFileSync(ffmpeg, ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=0xffcc00:s=400x160,drawbox=x=30:y=30:w=100:h=100:color=0xd00050:t=fill", "-frames:v", "1", logo]);
const svg = join(out, "alt.svg");
writeFileSync(svg, '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><script>window.__svgRan = true</script><circle cx="100" cy="100" r="90" fill="#00a060"/></svg>');

const port = 8977;
const token = "preview-brand-token-0123456789abcdef";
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
try {
  const healthy = await waitFor(
    () => fetch(`http://127.0.0.1:${port}/api/health`, { headers: { "X-Local-Token": token } }).then((r) => r.ok, () => false),
    120000,
  );
  check("engine up", !!healthy, engineLog.slice(-400));
  b = await launch();
  await b.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `window.__TAURI_INTERNALS__ = {
      invoke: async (cmd) => {
        if (cmd === "local_engine") return { url: "http://127.0.0.1:${port}", token: "${token}" };
        if (cmd === "opened_files") return [];
        if (cmd === "plugin:event|listen") return 1;
        return null;
      },
      transformCallback: () => 0, unregisterCallback: () => {}, convertFileSrc: (p) => p,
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
      const claims = { kind: "export", local: true, exp: Date.now() + 600000, projectHash: createHash("sha256").update(project).digest("hex"), resolution: "720p", branding: false, compact: true, maxSeconds: null };
      body = JSON.stringify({ ticket: `${Buffer.from(JSON.stringify(claims)).toString("base64url")}.preview`, resolution: "720p" });
    }
    await b.send("Fetch.fulfillRequest", { requestId, responseCode: 200, responseHeaders: headers, body: Buffer.from(body).toString("base64") });
  });
  await b.goto(url);
  const shot = async (name) => writeFileSync(join(out, name), Buffer.from((await b.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
  const setFiles = async (selector, files) => {
    const { root } = await b.send("DOM.getDocument", { depth: -1, pierce: true });
    const { nodeId } = await b.send("DOM.querySelector", { nodeId: root.nodeId, selector });
    if (!nodeId) throw new Error("no input " + selector);
    await b.send("DOM.setFileInputFiles", { nodeId, files });
  };
  /** Sets the select or input labelled `name` inside the dialog. */
  const set = (dialog, name, value) =>
    b.evaluate(`(() => {
      const d = document.querySelector('[aria-label="${dialog}"]');
      const l = [...d.querySelectorAll("label")].find((l) => l.firstChild?.textContent.trim() === ${JSON.stringify(name)});
      const el = l?.querySelector("select, input");
      if (!el) return false;
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
      return true;
    })()`);
  const brand = () => b.evaluate(`document.querySelector('[aria-label="Brand Kit"]')?.innerText ?? ""`);

  const meta = { id: "src_clip", kind: "original", duration: 6, width: 640, height: 360, fps: 30, hasAudio: true, name: "clip.mp4", type: "video/mp4" };
  const text = { content: "A title about our spring offer", font: "inter", size: 0.07, color: "#ffffff", weight: 700, italic: false, align: "center", background: "#000000", backgroundOpacity: 0, strokeColor: "#000000", strokeWidth: 0, shadow: true, lineHeight: 1.2, letterSpacing: 0 };
  const layer = { x: 0.5, width: 0.5, rotation: 0, opacity: 1, animIn: "none", animOut: "none", hidden: false, locked: false, kind: "text", start: 0, end: 6 };
  const project = {
    clips: [{ id: "c1", sourceId: "src_clip", start: 0, end: 6, speed: 1, volume: 1, muted: false }],
    overlays: [{ ...layer, id: "title", y: 0.3, text }, { ...layer, id: "cap", y: 0.8, caption: true, text: { ...text, content: "We save 25 percent today", size: 0.05 } }],
    audio: [], effects: [],
    canvas: { aspect: "original", fit: "fit", background: { type: "color", color: "#000000" } },
  };
  await b.seedProject(readFileSync(clip).toString("base64"), project, meta);
  await b.goto(url);
  check("open the seeded project", !!(await waitFor(() => b.click("Open"), 60000)));
  check("editor open", !!(await waitFor(() => b.evaluate(`document.querySelectorAll('[data-pick^="clip:"]').length === 1`), 60000)));

  check("Brand Kit entry", !!(await waitFor(async () => (await b.click("Brand Kit")) || ((await b.click("More")), false), 20000)));
  check("kit screen", !!(await waitFor(async () => (await brand()).includes("Kept on this computer"), 30000)));
  check("new kit", !!(await waitFor(() => b.click("New brand kit"), 10000)));
  check("kit made", !!(await waitFor(async () => (await brand()).includes("Set as default"), 20000)));
  check("name", await set("Brand Kit", "Brand name", "Northwind Bakery"));
  await sleep(500);
  check("default", await b.click("Set as default"));
  await sleep(500);
  check("logos tab", await b.click("Logos"));
  await sleep(300);
  await setFiles('[data-testid="brand-upload-Choose logo"]', [logo]);
  await sleep(1200);
  await setFiles('[data-testid="brand-upload-Choose logoAlt"]', [svg]);
  await sleep(1500);
  await setFiles('[data-testid="brand-upload-Choose logoDark"]', [logo]);
  await sleep(1200);
  const thumbs = await b.evaluate(`[...document.querySelectorAll('[aria-label="Brand Kit"] section img')].map((i) => i.naturalWidth + "x" + i.naturalHeight)`);
  check("logos stored, SVG as a PNG", thumbs.length === 3, thumbs);
  check("the SVG's script didn't run", !(await b.evaluate("!!window.__svgRan")));
  await b.evaluate(`(() => { const l = [...document.querySelectorAll("label")].find((l) => l.textContent.includes("Show a logo in a corner")); if (!l.querySelector("input").checked) l.querySelector("input").click(); })()`);
  await sleep(400);
  await shot("kit-logos.png");

  check("intro tab", await b.click("Intro and outro"));
  await sleep(300);
  check("intro chosen", await set("Brand Kit", "Intro used", "intro"));
  await sleep(300);
  check("outro chosen", await set("Brand Kit", "Outro used", "outro"));
  await sleep(500);

  /** The dialog's own "Back to editor" is on top, not under the editor's header. */
  const onTop = (dialog) => b.evaluate(`(() => { const x = [...document.querySelectorAll('[aria-label="${dialog}"] button')].find((x) => x.textContent.trim() === "Back to editor"); const r = x.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === x; })()`);
  check("Brand Kit's top bar is visible", await onTop("Brand Kit"));
  const drawn = () => b.evaluate(`document.querySelector('[data-testid="brand-preview"]')?.dataset.ready ?? ""`);
  for (const aspect of ["16:9", "9:16", "1:1", "4:5", "4:3"]) {
    const t = Date.now();
    await b.click(aspect);
    check(`preview ${aspect}`, !!(await waitFor(async () => (await drawn()) === `${aspect} Video`, 20000)), { ms: Date.now() - t });
    await shot(`preview-${aspect.replace(":", "x")}.png`);
  }
  await b.click("16:9");
  await b.click("Intro");
  check("intro preview", !!(await waitFor(async () => (await drawn()) === "16:9 Intro", 20000)));
  await shot("preview-intro.png");

  const applying = Date.now();
  check("apply", await b.click("Apply to project"));
  check("applied", !!(await waitFor(async () => /Northwind Bakery|applied|added/i.test(await b.evaluate(`document.querySelector('[aria-label="Brand Kit"] [role=status]')?.textContent ?? ""`)), 60000)), await b.evaluate(`document.querySelector('[aria-label="Brand Kit"] [role=status]')?.textContent`));
  const applySeconds = (Date.now() - applying) / 1000;
  await shot("applied.png");
  check("close", await b.click("Back to editor"));
  const clips = () => b.evaluate(`document.querySelectorAll('[data-pick^="clip:"]').length`);
  check("intro and outro on the timeline", !!(await waitFor(async () => (await clips()) === 3, 20000)), await clips());
  await b.key("z", "KeyZ", 90, 2);
  check("one undo removes it all", !!(await waitFor(async () => (await clips()) === 1, 10000)), await clips());
  await b.key("z", "KeyZ", 90, 10);
  check("redo", !!(await waitFor(async () => (await clips()) === 3, 10000)), await clips());

  // The editor's picture at three moments: intro, video, outro.
  const times = [1.5, 6, 10.5];
  const seek = async (t) => {
    for (let k = 0; k < 14; k++) await b.key("ArrowLeft", "ArrowLeft", 37, 8);
    for (let k = 0; k < Math.floor(t); k++) await b.key("ArrowRight", "ArrowRight", 39, 8);
    for (let k = 0; k < Math.round((t % 1) * 30); k++) await b.key("ArrowRight", "ArrowRight", 39);
    await sleep(2000);
  };
  const stage = [];
  for (const [i, t] of times.entries()) {
    await seek(t);
    const rect = await b.evaluate(`(() => { const s = [...document.querySelectorAll("video")][0].closest(".rounded-xl").getBoundingClientRect(); return { x: s.x, y: s.y, width: s.width, height: s.height }; })()`);
    const { data } = await b.send("Page.captureScreenshot", { format: "png", clip: { ...rect, scale: 1 } });
    writeFileSync(join(out, `editor-${i}.png`), Buffer.from(data, "base64"));
    stage.push(rect);
  }

  const exporting = Date.now();
  check("export dialog", !!(await b.click("Export")));
  await sleep(800);
  check("export started", await b.evaluate(`(() => { const d = [...document.querySelectorAll('[role=dialog]')].find((d) => /720p/.test(d.innerText)); const x = d && [...d.querySelectorAll("button")].filter((x) => !x.disabled && /^(Export|Render|Create)/i.test(x.textContent.trim())).pop(); x?.click(); return !!x; })()`));
  const rendered = await waitFor(() => b.evaluate(`(() => { const v = [...document.querySelectorAll('[role=dialog] video')].find((v) => v.duration > 1); return v ? { duration: v.duration, width: v.videoWidth, height: v.videoHeight, src: v.src } : null; })()`), 300000);
  check("branded project exports", !!rendered, rendered ?? (await b.evaluate(`[...document.querySelectorAll('[role=dialog]')].map((d) => d.innerText).join(" | ").slice(0, 600)`)));
  const exportSeconds = (Date.now() - exporting) / 1000;
  check("intro and outro are in the file", Math.abs(rendered.duration - 12) < 0.3, rendered.duration);
  const mp4 = join(out, "export.mp4");
  const bytes = await b.evaluate(`fetch(${JSON.stringify(rendered.src)}).then((r) => r.blob()).then((b) => new Promise((res) => { const f = new FileReader(); f.onload = () => res(f.result.split(",")[1]); f.readAsDataURL(b); }))`);
  writeFileSync(mp4, Buffer.from(bytes, "base64"));
  const raw = (input, args = []) => execFileSync(ffmpeg, ["-loglevel", "error", ...args, "-i", input, "-frames:v", "1", "-vf", "scale=96:54:flags=area", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]);
  for (const [i, t] of times.entries()) {
    const frame = join(out, `export-${i}.png`);
    execFileSync(ffmpeg, ["-y", "-loglevel", "error", "-ss", String(t), "-i", mp4, "-frames:v", "1", frame]);
    const a = raw(join(out, `editor-${i}.png`));
    const e = raw(frame);
    let sum = 0;
    for (let n = 0; n < a.length; n++) sum += Math.abs(a[n] - e[n]);
    const difference = sum / a.length;
    check(`preview matches export at ${t} s`, difference < 14, { meanDifferenceOf255: Math.round(difference * 10) / 10 });
  }
  await b.key("Escape", "Escape", 27);
  await sleep(500);

  // The Auto Creator takes the default kit.
  check("Auto Creator", !!(await waitFor(async () => (await b.click("AI Auto Creator")) || ((await b.click("More")), false), 20000)));
  const auto = () => b.evaluate(`document.querySelector('[aria-label="AI Auto Creator"]')?.innerText ?? ""`);
  await sleep(800);
  check("Auto Creator's top bar is visible", await onTop("AI Auto Creator"));
  await setFiles('[data-testid="auto-creator-files"]', [talk]);
  check("footage added", !!(await waitFor(async () => (await auto()).includes("talk.mp4"), 60000)));
  const chosen = await b.evaluate(`(() => { const l = [...document.querySelectorAll('[aria-label="AI Auto Creator"] label')].find((l) => l.textContent.startsWith("Brand kit")); return l?.querySelector("select").selectedOptions[0].text; })()`);
  check("default kit preselected", chosen === "Northwind Bakery", chosen);
  check("analyze", !!(await waitFor(() => b.evaluate(`(() => { const x = [...document.querySelectorAll("button")].find(x => /analyze/i.test(x.textContent) && !x.disabled); x?.click(); return !!x; })()`), 30000)));
  check("analysis done", !!(await waitFor(async () => (await auto()).includes("What was found"), 300000)));
  const generating = Date.now();
  check("generate", await b.click("Generate three versions"));
  check("three branded versions", !!(await waitFor(async () => (await auto()).includes("All three are saved"), 180000)), (await auto()).slice(-600));
  const generateSeconds = (Date.now() - generating) / 1000;
  await b.evaluate(`[...document.querySelectorAll("button")].find(x => x.textContent.trim() === "Open in editor").click()`);
  check("version has the brand's intro", !!(await waitFor(() => b.evaluate(`document.body.innerText.includes("Northwind Bakery") && document.body.innerText.includes("Freeze")`), 60000)));
  await sleep(3000);
  // Another project used the same pictures just before: they must still load.
  const broken = await b.evaluate(`[...document.querySelector("video").closest(".rounded-xl").querySelectorAll("img")].filter((i) => !i.naturalWidth).length`);
  check("brand pictures load in the second project", broken === 0, broken);
  await shot("auto-version.png");

  console.log(JSON.stringify({ applySeconds, exportSeconds, exportedSeconds: 12, generateSeconds }));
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
}
