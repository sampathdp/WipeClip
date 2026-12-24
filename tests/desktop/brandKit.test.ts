// Run with: npm run desktop:test:js
// AI Brand Kit (src/lib/editor/brand): the kit store and package files on an
// in-memory IndexedDB, schema and asset checks, layout in every shape, and
// applying a kit to a project. Pictures of files are stand-ins; drawing is
// checked against the export by tests/desktop/manual/preview-brand.mjs.
import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { IDBFactory } from "fake-indexeddb";
import { allOptions, applyBrand, keywordsOf, stripBrand, type ApplyDeps } from "../../src/lib/editor/brand/apply.ts";
import { captionY, contrast, cornerBox, heightFor, lineChars, safeArea, textSize, wrap } from "../../src/lib/editor/brand/layout.ts";
import { exportKit, importKit } from "../../src/lib/editor/brand/packageFile.ts";
import { parseKit, sniffAsset } from "../../src/lib/editor/brand/schema.ts";
import { addAsset, createKit, defaultKit, deleteKit, duplicateKit, getAsset, getKit, listKits, saveKit, setDefaultKit } from "../../src/lib/editor/brand/store.ts";
import { BRAND_TEMPLATES } from "../../src/lib/editor/brand/templates.ts";
import { BUILT_IN_CAPTIONS, captionPresetsOf, newKit, type BrandKit } from "../../src/lib/editor/brand/types.ts";
import { historyReducer, type HistoryState } from "../../src/lib/editor/history.ts";
import { createProjectFile, readProjectFile } from "../../src/lib/editor/projectFile.ts";
import { DEFAULT_TEXT } from "../../src/lib/editor/textRaster.ts";
import { canvasSize, layout } from "../../src/lib/editor/timeline.ts";
import { DEFAULT_CANVAS, newClip, type CanvasAspect, type MediaSource, type Overlay, type Project } from "../../src/lib/editor/types.ts";
import { buildZip } from "../../src/lib/editor/zip.ts";

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

const PNG = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])]);
const TTF = new Blob([new Uint8Array([0, 1, 0, 0, 9, 9, 9, 9])]);
const SHAPES: CanvasAspect[] = ["16:9", "9:16", "1:1", "4:5", "4:3"];

const file = (name: string, type: string) => new File([new Uint8Array(100)], name, { type });
const video: MediaSource = { id: "src_v", kind: "original", file: file("v.mp4", "video/mp4"), url: "blob:v", duration: 40, width: 1920, height: 1080, fps: 30, hasAudio: true };
const image = (id: string, width = 400, height = 200): MediaSource => ({ id, kind: "image", file: file(`${id}.png`, "image/png"), url: `blob:${id}`, duration: 0, width, height, fps: 0, hasAudio: false });

const deps: ApplyDeps = {
  asset: getAsset,
  source: (a, id) => ({ ...image(id, a.width, a.height), kind: a.kind, file: new File([a.blob], a.name, { type: a.type }) }),
  background: async (_, size, id) => image(id, size.width, size.height),
  music: async (_, seconds) => ({ ...video, id: "snd_song", kind: "audio", file: file("s.wav", "audio/wav"), duration: seconds + 1, width: 0, height: 0 }),
};

const text = (id: string, content: string, over: Partial<Overlay> = {}): Overlay =>
  ({ id, kind: "text", start: 1, end: 4, x: 0.5, y: 0.8, width: 0.3, rotation: 0, opacity: 1, animIn: "none", animOut: "none", hidden: false, locked: false, text: { ...DEFAULT_TEXT, content }, ...over }) as Overlay;

function project(): Project {
  return {
    clips: [newClip("c1", video.id, 0, 10), newClip("c2", video.id, 20, 30)],
    overlays: [text("cap1", "we made 36 loaves this morning", { caption: true, words: [] }), text("title", "Fresh bread every single day", { start: 0, end: 3, y: 0.18 })],
    audio: [{ id: "a1", sourceId: video.id, label: "Voice", start: 2, offset: 2, duration: 6, volume: 1, fadeIn: 0, fadeOut: 0, muted: false }],
    effects: [],
    canvas: { ...DEFAULT_CANVAS },
    chapters: [{ id: "ch", t: 5, title: "Part" }],
  };
}

async function brand(over: Partial<BrandKit> = {}): Promise<BrandKit> {
  const logo = await addAsset(PNG, "logo.png", { width: 400, height: 100 });
  const kit = await createKit("Anarka");
  return saveKit({ ...kit, slogan: "Baked at dawn", assets: { logo: logo.id, illustrations: [] }, introId: "intro", outroId: "outro", ...over });
}

const run = (p: Project, kit: BrandKit, over = {}) => applyBrand(p, { [video.id]: video }, kit, { ...allOptions(kit), ...over }, deps);
const byId = (p: Project, id: string) => p.overlays.find((o) => o.id === id) as Extract<Overlay, { kind: "text" }>;
const brandLayers = (p: Project) => p.overlays.filter((o) => o.id.startsWith("brd_"));

test("kits: create, update, duplicate, delete and the default", async () => {
  const a = await brand();
  const b = await duplicateKit(a.id);
  assert.notEqual(a.id, b.id);
  assert.equal((await listKits()).length, 2);
  await saveKit({ ...a, name: "Renamed" });
  assert.equal((await getKit(a.id))!.name, "Renamed");
  assert.equal((await getKit(b.id))!.name, "Anarka (copy)");
  await setDefaultKit(a.id);
  assert.equal((await defaultKit())!.id, a.id);
  await deleteKit(a.id);
  assert.equal(await defaultKit(), null);
  assert.ok(await getAsset(a.assets.logo!), "the copy still uses the logo");
  await deleteKit(b.id);
  assert.equal(await getAsset(a.assets.logo!), null, "unused files are removed");
});

test("schema: bad values fall back, unknown fields go, newer and foreign data is refused", () => {
  const kit = parseKit({
    ...newKit("kit_1", 1),
    website: "javascript:alert(1)",
    colors: { primary: "red", custom: ["#123456", "url(x)"] },
    fonts: { heading: "comic", body: "asset:../x" },
    assets: { logo: "../../etc", illustrations: ["ok_1", "a/b"] },
    corner: { size: 9, opacity: -1, position: "middle" },
    captionPresetId: "nope",
    script: "<script>",
  });
  assert.equal(kit.website, "");
  assert.equal(kit.colors.primary, "#4f46e5");
  assert.deepEqual(kit.colors.custom, ["#123456"]);
  assert.equal(kit.fonts.heading, "montserrat");
  assert.equal(kit.fonts.body, "inter");
  assert.equal(kit.assets.logo, undefined);
  assert.deepEqual(kit.assets.illustrations, ["ok_1"]);
  assert.deepEqual([kit.corner.size, kit.corner.opacity, kit.corner.position], [0.35, 0.1, "top-right"]);
  assert.equal(kit.captionPresetId, "clean");
  assert.ok(!("script" in kit));
  assert.throws(() => parseKit({ ...kit, schema: 2 }), /newer version/);
  assert.throws(() => parseKit({ clips: [] }), /isn't a WipeClip brand kit/);
});

test("assets: judged by content; SVG, HTML and oversized files are refused", async () => {
  assert.equal((await sniffAsset(PNG)).type, "image/png");
  assert.equal((await sniffAsset(TTF)).kind, "font");
  await assert.rejects(sniffAsset(new Blob(['<svg onload="x()"/>'], { type: "image/png" })), /isn't a PNG/);
  await assert.rejects(sniffAsset(new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), new Uint8Array(11 * 1024 * 1024)])), /limit/);
});

test("package: export and import round-trips as a new kit with its own files", async () => {
  const font = await addAsset(TTF, "brand.ttf");
  const kit = await brand({ fonts: { heading: `asset:${font.id}`, body: "inter", caption: "inter" } });
  const packed = await exportKit(kit);
  const copy = await importKit(packed);
  assert.notEqual(copy.id, kit.id);
  assert.notEqual(copy.assets.logo, kit.assets.logo);
  assert.match(copy.fonts.heading, /^asset:/);
  assert.notEqual(copy.fonts.heading, kit.fonts.heading);
  assert.equal((await getAsset(copy.assets.logo!))!.width, 400);
  assert.equal((await listKits()).length, 2);
});

test("package: bad paths, wrong content and other files are refused and leave nothing behind", async () => {
  const bad = async (assets: unknown[], files: { name: string; data: Blob }[] = []) =>
    buildZip([{ name: "brand.json", data: new Blob([JSON.stringify({ format: "wipeclip.brand", kit: newKit("k", 1), assets })]) }, ...files]);
  await assert.rejects(importKit(await bad([{ id: "a", path: "../evil.png" }], [{ name: "../evil.png", data: PNG }])), /shouldn't/);
  await assert.rejects(importKit(await bad([{ id: "a", path: "assets/a.exe" }], [{ name: "assets/a.exe", data: PNG }])), /shouldn't/);
  await assert.rejects(importKit(await bad([{ id: "a", path: "assets/a.png" }], [{ name: "assets/a.png", data: new Blob(["MZ not an image"]) }])), /isn't a PNG/);
  await assert.rejects(importKit(new Blob(["hello"])), /isn't a WipeClip brand kit/);
  assert.equal((await listKits()).length, 0);
});

test("layout: the corner logo keeps its proportions inside the safe area in every shape", () => {
  for (const aspect of SHAPES) {
    const c = canvasSize(aspect, 1920, 1080);
    for (const logo of [{ width: 400, height: 100 }, { width: 100, height: 400 }, { width: 200, height: 200 }]) {
      for (const position of ["top-left", "top-right", "bottom-left", "bottom-right"] as const) {
        const b = cornerBox(c, logo, { position, size: 0.14, margin: 0.02 });
        const safe = safeArea(c);
        assert.ok(Math.abs((b.height * c.height) / (b.width * c.width) - logo.height / logo.width) < 1e-6, `${aspect} stretched`);
        assert.ok(b.x - b.width / 2 >= safe.left - 1e-9 && b.x + b.width / 2 <= 1 - safe.right + 1e-9, `${aspect} ${position} x`);
        assert.ok(b.y - b.height / 2 >= safe.top - 1e-9 && b.y + b.height / 2 <= 1 - safe.bottom + 1e-9, `${aspect} ${position} y`);
      }
    }
  }
  assert.equal(heightFor({ width: 1000, height: 500 }, { width: 2, height: 1 }, 0.5), 0.5);
});

test("layout: captions stay in the safe area, above a bottom logo, and wrap without losing words", () => {
  for (const aspect of SHAPES) {
    const c = canvasSize(aspect, 1920, 1080);
    const size = textSize(c, 0.06);
    const logo = cornerBox(c, { width: 300, height: 100 }, { position: "bottom-right", size: 0.14, margin: 0.02 });
    const y = captionY(c, 0.9, size, logo);
    assert.ok(y + size <= logo.y - logo.height / 2, `${aspect} caption covers the logo`);
    assert.ok(captionY(c, 0.9, size, null) <= 1 - safeArea(c).bottom);
    const long = "one two three four five six seven eight nine ten eleven twelve";
    assert.equal(wrap(long, lineChars(c, size)).replace(/\n/g, " "), long);
  }
  assert.ok(lineChars(canvasSize("9:16", 1920, 1080), textSize(canvasSize("9:16", 1920, 1080), 0.06)) < lineChars(canvasSize("16:9", 1920, 1080), 0.06));
});

test("applying: captions, titles, logo, intro and outro; everything else moves in step", async () => {
  const kit = await brand();
  const { project: p, added, warnings } = await run(project(), kit);
  assert.deepEqual(warnings, []);
  assert.equal(layout(p, 30).total, 26);
  assert.equal(p.clips.length, 4);
  assert.equal(p.clips[0].freeze, 0);
  assert.equal(p.audio[0].start, 5);
  assert.equal(p.chapters![0].t, 8);
  const cap = byId(p, "cap1");
  assert.equal(cap.start, 4);
  assert.equal(cap.text.font, "inter");
  assert.equal(byId(p, "title").text.font, "montserrat");
  const names = brandLayers(p).map((o) => o.name);
  for (const n of ["Brand intro: background", "Brand intro: logo", "Brand intro: name", "Brand intro: slogan", "Brand outro: call to action", "Brand logo"]) assert.ok(names.includes(n), `missing ${n}`);
  const mark = brandLayers(p).find((o) => o.name === "Brand logo")!;
  assert.deepEqual([mark.start, mark.end], [3, 23]);
  assert.ok(added.some((s) => s.kind === "image"));
  const all = new Set([video.id, ...added.map((s) => s.id)]);
  assert.ok(p.overlays.every((o) => o.kind !== "image" || all.has(o.sourceId)));
});

test("applying again replaces the brand items; removing restores the timeline; undo and redo", async () => {
  const kit = await brand();
  const once = (await run(project(), kit)).project;
  const twice = (await run(once, { ...kit, colors: { ...kit.colors, accent: "#00ff00" } })).project;
  assert.equal(layout(twice, 30).total, 26);
  assert.equal(brandLayers(twice).length, brandLayers(once).length);
  const bare = stripBrand(twice, 30).project;
  assert.equal(layout(bare, 30).total, 20);
  assert.equal(brandLayers(bare).length, 0);
  assert.equal(bare.audio[0].start, 2);
  // The editor applies it as one step of its own history.
  const start: HistoryState = { past: [], present: project(), future: [], gestureBase: null };
  const applied = historyReducer(start, { type: "apply", fn: () => once, record: true });
  const undone = historyReducer(applied, { type: "undo" });
  assert.equal(applied.past.length, 1);
  assert.deepEqual(undone.present, start.present);
  assert.deepEqual(historyReducer(undone, { type: "redo" }).present, applied.present);
});

test("applying to every shape: brand layers stay on the canvas", async () => {
  const kit = await brand();
  for (const aspect of SHAPES) {
    const { project: p } = await run(project(), kit, { aspect });
    assert.equal(p.canvas.aspect, aspect);
    for (const o of brandLayers(p).filter((o) => !o.name!.endsWith("background"))) assert.ok(o.x > 0 && o.x < 1 && o.y > 0 && o.y < 1, `${aspect} ${o.name} ${o.y}`);
  }
});

test("options are respected: nothing is added that wasn't asked for", async () => {
  const kit = await brand();
  const before = project();
  const { project: p } = await run(before, kit, { captions: false, titles: false, cornerLogo: false, intro: false, outro: false });
  assert.deepEqual(p, before);
});

test("missing files and unreadable colors warn and fall back", async () => {
  const kit = await brand({ fonts: { heading: "asset:gone", body: "inter", caption: "inter" }, assets: { logo: "gone_logo", illustrations: [] }, colors: { ...newKit("k", 1).colors, text: "#101010", background: "#000000" } });
  // saveKit keeps a reference whose file has since been lost.
  const { project: p, warnings } = await run(project(), { ...kit, fonts: { heading: "asset:gone", body: "inter", caption: "inter" }, assets: { logo: "gone_logo", illustrations: [] } });
  assert.ok(warnings.some((w) => /font/.test(w)) && warnings.some((w) => /logo/.test(w)), String(warnings));
  assert.equal(byId(p, "title").text.font, "inter");
  const name = brandLayers(p).find((o) => o.name === "Brand intro: name") as Extract<Overlay, { kind: "text" }>;
  assert.ok(contrast(name.text.color, "#000000") >= 3);
});

test("caption styles: all six apply; keywords and karaoke are marked", async () => {
  const kit = await brand();
  assert.equal(BUILT_IN_CAPTIONS.length, 6);
  for (const preset of BUILT_IN_CAPTIONS) {
    const { project: p, warnings } = await run(project(), kit, { captionPresetId: preset.id });
    const t = byId(p, "cap1").text;
    assert.equal(t.anim, preset.anim);
    assert.equal(t.weight, preset.weight);
    assert.equal(warnings.some((w) => /Lite/.test(w)), preset.id === "karaoke");
    if (preset.keywords) assert.deepEqual(t.keywords, ["36"]);
  }
  assert.deepEqual(keywordsOf("we go to the bakery"), ["bakery"]);
  assert.deepEqual(keywordsOf("so we go"), []);
});

test("a branded project stays an ordinary project file", async () => {
  const kit = await brand();
  const { project: p, added } = await run(project(), kit);
  const packed = await createProjectFile({ name: "branded", createdAt: 1 }, p, [video, ...added]);
  const opened = await readProjectFile(packed);
  assert.equal(opened.project.clips.length, 4);
  assert.equal(opened.project.overlays.length, p.overlays.length);
});

test("every template is complete, uses a built-in style and names no platform", () => {
  const kit = newKit("kit_t", 1, "T");
  assert.equal(new Set(BRAND_TEMPLATES.map((t) => t.id)).size, BRAND_TEMPLATES.length);
  for (const t of BRAND_TEMPLATES) {
    assert.ok(captionPresetsOf(kit).some((p) => p.id === t.options.captionPresetId), t.id);
    assert.ok(t.options.aspect, t.id);
    assert.doesNotMatch(t.label, /youtube|tiktok|instagram|reel|shorts|watermark/i);
  }
});
