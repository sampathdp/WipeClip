/** The browser side of brand kits: reading a picked file into an asset
 * (an SVG becomes a PNG here, so nothing scripted is ever stored), and what
 * apply.ts needs - sources for stored files, backgrounds and music. */
import { registerFont } from "../customFonts";
import { loadAudioMeta } from "../media";
import { planSong, renderMusic, type MusicStyle } from "../musicGen";
import type { MediaSource, Project } from "../types";
import { applyBrand, type Applied, type ApplyDeps, type ApplyOptions } from "./apply";
import { MAX_IMAGE_BYTES, sniffAsset } from "./schema";
import { addAsset, getAsset, type BrandAsset } from "./store";
import { BrandError, type BrandKit } from "./types";

/** Longest side an SVG is drawn at, and a background is made at. */
const DRAW_SIDE = 1280;

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new BrandError("That picture couldn't be read."));
    el.src = url;
  });
}

const png = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new BrandError("The picture couldn't be made."))), "image/png"));

/** An SVG drawn into a PNG. Drawn as an image, its scripts don't run and it
 * can't load anything. */
async function svgToPng(file: File): Promise<Blob> {
  if (file.size > MAX_IMAGE_BYTES) throw new BrandError("That file is too large.");
  const url = URL.createObjectURL(new Blob([await file.text()], { type: "image/svg+xml" }));
  try {
    const img = await loadImage(url);
    const w = img.naturalWidth || 512;
    const h = img.naturalHeight || 512;
    const scale = DRAW_SIDE / Math.max(w, h);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await png(canvas);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Stores a picked logo, illustration or font. */
export async function addUpload(file: File, kind: "image" | "font"): Promise<BrandAsset> {
  const isSvg = file.type === "image/svg+xml" || /\.svg$/i.test(file.name);
  const blob = kind === "image" && isSvg ? await svgToPng(file) : file;
  const found = await sniffAsset(blob);
  if (found.kind !== kind) throw new BrandError(kind === "font" ? "Please choose a font file." : "Please choose a picture.");
  let size = { width: 0, height: 0 };
  if (kind === "image") {
    const url = URL.createObjectURL(blob);
    try {
      const img = await loadImage(url);
      size = { width: img.naturalWidth, height: img.naturalHeight };
    } finally {
      URL.revokeObjectURL(url);
    }
  } else {
    try {
      await new FontFace("wc-brand-check", await blob.arrayBuffer()).load();
    } catch {
      throw new BrandError("That font couldn't be read.");
    }
  }
  return addAsset(blob, file.name, size);
}

// Rendering a song takes seconds, so its file is kept. Addresses aren't: the
// editor revokes a project's when it closes it.
const songs = new Map<string, Promise<{ file: File; duration: number }>>();

function song(id: string, style: MusicStyle, seconds: number) {
  let made = songs.get(id);
  if (!made) {
    made = renderMusic(planSong(style, seconds)).then(async (file) => {
      const url = URL.createObjectURL(file);
      try {
        return { file, duration: await loadAudioMeta(url) };
      } finally {
        URL.revokeObjectURL(url);
      }
    });
    songs.set(id, made);
    made.catch(() => songs.delete(id));
  }
  return made;
}

/** The files for one apply: each becomes one source, however often it's used. */
export function brandDeps(): ApplyDeps {
  const made = new Map<string, MediaSource>();
  const source = (id: string, kind: MediaSource["kind"], file: File, more: Partial<MediaSource>): MediaSource => {
    const hit = made.get(id);
    if (hit) return hit;
    const src: MediaSource = { id, kind, file, url: URL.createObjectURL(file), duration: 0, width: 0, height: 0, fps: 0, hasAudio: false, ...more };
    made.set(id, src);
    return src;
  };
  return {
    asset: getAsset,
    source: (a, id) => source(id, a.kind, new File([a.blob], a.name, { type: a.type }), { width: a.width, height: a.height }),
    background: async (color, size, id) => {
      const scale = Math.min(1, DRAW_SIDE / Math.max(size.width, size.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(size.width * scale);
      canvas.height = Math.round(size.height * scale);
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      return source(id, "image", new File([await png(canvas)], "Brand background.png", { type: "image/png" }), { width: canvas.width, height: canvas.height });
    },
    music: async (style, seconds) => {
      const id = `snd_brand_${style}_${Math.ceil(seconds)}`;
      const { file, duration } = await song(id, style, Math.ceil(seconds));
      return source(id, "audio", file, { duration, hasAudio: true });
    },
  };
}

/** applyBrand with the real files; uploaded fonts are ready to draw with
 * when it returns. */
export async function applyKit(project: Project, sources: Record<string, MediaSource>, kit: BrandKit, options: ApplyOptions, fps: number): Promise<Applied> {
  const result = await applyBrand(project, sources, kit, options, brandDeps(), fps);
  for (const s of result.added) {
    if (s.kind !== "font") continue;
    await registerFont(s.id, () => Promise.resolve(s.file!)).catch(() => result.warnings.push("A brand font couldn't be loaded, so a standard one shows instead."));
  }
  return result;
}
