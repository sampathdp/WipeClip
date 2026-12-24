import type { RasterSticker } from "./stickers";
import type { Overlay, TextStyle } from "./types";
import { customFontFamily, fontReady, fontSourceId } from "./customFonts.ts";

/** Text layers are rasterized in the browser to a PNG - the same PNG the
 * preview shows and the export composites - so fonts, outline, shadow and
 * background look identical in both, whatever fonts the server has.
 */

export const TEXT_FONTS: Record<string, { label: string; css: string }> = {
  inter: { label: "Inter", css: "var(--font-inter), Arial, sans-serif" },
  jakarta: { label: "Jakarta", css: "var(--font-jakarta), Arial, sans-serif" },
  impact: { label: "Impact", css: "Impact, 'Arial Black', sans-serif" },
  serif: { label: "Serif", css: "Georgia, 'Times New Roman', serif" },
  mono: { label: "Mono", css: "ui-monospace, Menlo, Consolas, monospace" },
  rounded: { label: "Rounded", css: "'Arial Rounded MT Bold', 'Trebuchet MS', sans-serif" },
  hand: { label: "Handwritten", css: "'Segoe Print', 'Comic Sans MS', 'Bradley Hand', cursive" },
  // Self-hosted (src/components/editor/editorFonts.ts).
  montserrat: { label: "Montserrat", css: "var(--font-montserrat), Arial, sans-serif" },
  poppins: { label: "Poppins", css: "var(--font-poppins), Arial, sans-serif" },
  bebas: { label: "Bebas Neue", css: "var(--font-bebas), Impact, sans-serif" },
  anton: { label: "Anton", css: "var(--font-anton), Impact, sans-serif" },
  oswald: { label: "Oswald", css: "var(--font-oswald), Arial, sans-serif" },
  spacegrotesk: { label: "Space Grotesk", css: "var(--font-space-grotesk), Arial, sans-serif" },
  playfair: { label: "Playfair", css: "var(--font-playfair), Georgia, serif" },
  robotoslab: { label: "Roboto Slab", css: "var(--font-roboto-slab), Georgia, serif" },
  lobster: { label: "Lobster", css: "var(--font-lobster), cursive" },
  pacifico: { label: "Pacifico", css: "var(--font-pacifico), cursive" },
  marker: { label: "Marker", css: "var(--font-marker), cursive" },
  bangers: { label: "Comic", css: "var(--font-bangers), Impact, sans-serif" },
  caveat: { label: "Caveat", css: "var(--font-caveat), cursive" },
  dancing: { label: "Script", css: "var(--font-dancing), cursive" },
  righteous: { label: "Retro", css: "var(--font-righteous), Arial, sans-serif" },
  pixel: { label: "Pixel", css: "var(--font-pixel), monospace" },
};

/** CSS font-family of a text style's font: a built-in one, or an uploaded
 * font (customFonts.ts). */
export function fontCss(key: string): string {
  const id = fontSourceId(key);
  if (id) return `"${customFontFamily(id)}", Arial, sans-serif`;
  return (TEXT_FONTS[key] ?? TEXT_FONTS.inter).css;
}

/** Font px the raster is drawn at; display size scales from this. */
export const TEXT_RASTER_PX = 160;

export const DEFAULT_TEXT: TextStyle = {
  content: "Your text",
  font: "jakarta",
  size: 0.08,
  weight: 900,
  italic: false,
  color: "#ffffff",
  background: "#000000",
  backgroundOpacity: 0,
  strokeColor: "#000000",
  strokeWidth: 0,
  shadow: true,
  align: "center",
  letterSpacing: 0,
  lineHeight: 1.15,
};

export type TextTemplateGroup = "Titles" | "Social" | "Lower thirds" | "Effects";

/** Ready-made text looks in the Text panel, by group. `preview` is the
 * short text its tile shows (drawn by the same rasterizer as the video). */
export const TEXT_TEMPLATES: { label: string; group: TextTemplateGroup; preview: string; style: Partial<TextStyle>; y: number }[] = [
  // Titles
  { label: "Title", group: "Titles", preview: "Big Title", style: { content: "Big Title", size: 0.11, weight: 900, font: "jakarta" }, y: 0.4 },
  { label: "Subtitle", group: "Titles", preview: "Subtitle", style: { content: "A short subtitle", size: 0.05, weight: 700, font: "inter" }, y: 0.55 },
  {
    label: "Headline",
    group: "Titles",
    preview: "HEADLINE",
    style: { content: "HEADLINE", size: 0.13, weight: 400, font: "anton", color: "#facc15", strokeColor: "#000000", strokeWidth: 0.05, shadow: true },
    y: 0.4,
  },
  {
    label: "Cinematic",
    group: "Titles",
    preview: "CINEMA",
    style: { content: "CINEMATIC", size: 0.06, weight: 400, font: "montserrat", letterSpacing: 0.4, shadow: true },
    y: 0.5,
  },
  {
    label: "Elegant",
    group: "Titles",
    preview: "Elegant",
    style: { content: "Elegant title", size: 0.09, weight: 700, font: "playfair", italic: true, shadow: true },
    y: 0.45,
  },
  {
    label: "Chapter",
    group: "Titles",
    preview: "CHAPTER 1",
    style: { content: "CHAPTER 1\nThe beginning", size: 0.055, weight: 700, font: "oswald", letterSpacing: 0.12, lineHeight: 1.3, shadow: true },
    y: 0.5,
  },
  // Social
  {
    label: "Caption",
    group: "Social",
    preview: "Caption",
    style: { content: "Caption text goes here", size: 0.045, weight: 700, font: "inter", background: "#000000", backgroundOpacity: 0.6, shadow: false },
    y: 0.85,
  },
  {
    label: "Hook",
    group: "Social",
    preview: "WAIT FOR IT",
    style: { content: "WAIT FOR IT...", size: 0.07, weight: 900, font: "montserrat", color: "#000000", background: "#facc15", backgroundOpacity: 1, shadow: false },
    y: 0.2,
  },
  {
    label: "Follow",
    group: "Social",
    preview: "Follow for more",
    style: { content: "Follow for more", size: 0.05, weight: 900, font: "poppins", background: "#ef4444", backgroundOpacity: 1, shadow: false },
    y: 0.8,
  },
  {
    label: "Question",
    group: "Social",
    preview: "Did you know?",
    style: { content: "Did you know?", size: 0.08, weight: 400, font: "bangers", color: "#ffffff", strokeColor: "#000000", strokeWidth: 0.07, letterSpacing: 0.03, shadow: false },
    y: 0.25,
  },
  {
    label: "Quote",
    group: "Social",
    preview: "“Quote”",
    style: { content: "“Your quote here”", size: 0.065, weight: 400, font: "playfair", italic: true, lineHeight: 1.3, shadow: true },
    y: 0.45,
  },
  {
    label: "Note",
    group: "Social",
    preview: "note to self",
    style: { content: "note to self", size: 0.08, weight: 700, font: "caveat", color: "#fde047", shadow: true },
    y: 0.3,
  },
  // Lower thirds
  {
    label: "Lower third",
    group: "Lower thirds",
    preview: "Your Name",
    style: { content: "Your Name\nTitle or handle", size: 0.045, weight: 700, font: "inter", align: "left", background: "#7c5cff", backgroundOpacity: 0.9, shadow: false },
    y: 0.8,
  },
  {
    label: "Clean",
    group: "Lower thirds",
    preview: "Your Name",
    style: { content: "Your Name\nTitle or handle", size: 0.042, weight: 700, font: "jakarta", align: "left", color: "#0f172a", background: "#ffffff", backgroundOpacity: 0.95, shadow: false },
    y: 0.8,
  },
  {
    label: "Minimal",
    group: "Lower thirds",
    preview: "Your Name",
    style: { content: "Your Name\nTitle or handle", size: 0.045, weight: 700, font: "spacegrotesk", align: "left", shadow: true },
    y: 0.82,
  },
  {
    label: "Dark glass",
    group: "Lower thirds",
    preview: "@yourhandle",
    style: { content: "@yourhandle", size: 0.045, weight: 700, font: "poppins", background: "#0f172a", backgroundOpacity: 0.7, shadow: false },
    y: 0.85,
  },
  // Effects
  {
    label: "Outline",
    group: "Effects",
    preview: "OUTLINE",
    style: { content: "OUTLINE", size: 0.1, weight: 900, font: "impact", color: "#ffffff", strokeColor: "#000000", strokeWidth: 0.08, shadow: false },
    y: 0.5,
  },
  {
    label: "Neon",
    group: "Effects",
    preview: "NEON",
    style: { content: "NEON", size: 0.1, weight: 900, font: "jakarta", color: "#ecfeff", glow: { color: "#22d3ee", size: 0.7 }, shadow: false },
    y: 0.5,
  },
  {
    label: "Sunset",
    group: "Effects",
    preview: "SUNSET",
    style: { content: "SUNSET", size: 0.11, weight: 400, font: "anton", color: "#fde047", gradient: "#f43f5e", shadow: true },
    y: 0.45,
  },
  {
    label: "Arch",
    group: "Effects",
    preview: "ARCH TITLE",
    style: { content: "ARCH TITLE", size: 0.08, weight: 900, font: "montserrat", letterSpacing: 0.08, curve: 0.45, strokeColor: "#000000", strokeWidth: 0.05, shadow: false },
    y: 0.4,
  },
  {
    label: "Comic",
    group: "Effects",
    preview: "POW!",
    style: { content: "POW!", size: 0.14, weight: 400, font: "bangers", color: "#facc15", strokeColor: "#000000", strokeWidth: 0.09, letterSpacing: 0.04, shadow: true },
    y: 0.4,
  },
  {
    label: "Retro",
    group: "Effects",
    preview: "RETRO",
    style: { content: "RETRO", size: 0.11, weight: 400, font: "righteous", color: "#fb923c", strokeColor: "#4c0519", strokeWidth: 0.06, shadow: true },
    y: 0.45,
  },
  {
    label: "Pixel",
    group: "Effects",
    preview: "LEVEL UP",
    style: { content: "LEVEL UP", size: 0.07, weight: 400, font: "pixel", color: "#4ade80", strokeColor: "#052e16", strokeWidth: 0.06, shadow: false },
    y: 0.3,
  },
  {
    label: "Marker",
    group: "Effects",
    preview: "Marker",
    style: { content: "Look here!", size: 0.09, weight: 400, font: "marker", color: "#f43f5e", shadow: false },
    y: 0.35,
  },
  {
    label: "Script",
    group: "Effects",
    preview: "Script",
    style: { content: "With love", size: 0.1, weight: 700, font: "dancing", color: "#ffffff", shadow: true },
    y: 0.45,
  },
  {
    label: "Terminal",
    group: "Effects",
    preview: "> run_",
    style: { content: "> hello world_", size: 0.05, weight: 700, font: "mono", color: "#4ade80", background: "#000000", backgroundOpacity: 0.8, shadow: false },
    y: 0.5,
  },
];

function resolveFamily(css: string): string {
  // next/font exposes its generated family names as CSS variables; canvas
  // can't read var(), so resolve them first.
  return css.replace(/var\((--[\w-]+)\)/g, (_, name) => {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || "sans-serif";
  });
}

function hexToRgba(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

const cache = new Map<string, Promise<RasterSticker>>();

export function textKey(style: TextStyle): string {
  return JSON.stringify(style);
}

export function rasterizeText(style: TextStyle): Promise<RasterSticker> {
  const key = textKey(style);
  const hit = cache.get(key);
  if (hit) return hit;
  const p = draw(style);
  cache.set(key, p);
  // Keep the cache small - text is re-rasterized as the user types. The
  // evicted URL isn't revoked: the preview may still show it (a 2-minute
  // video has well over 80 caption layers, which showed as broken images),
  // and the preview's rasters keep the blob alive anyway.
  if (cache.size > 80) {
    const first = cache.keys().next().value;
    if (first !== undefined) cache.delete(first);
  }
  p.catch(() => cache.delete(key));
  return p;
}

async function draw(s: TextStyle): Promise<RasterSticker> {
  const canvas = await drawTextCanvas(s);
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not render text"))), "image/png")
  );
  return { blob, url: URL.createObjectURL(blob), width: canvas.width, height: canvas.height };
}

/** One letter's pose in a frame of a text animation: moved up/down and
 * sideways (em), faded, scaled about its center. */
export interface GlyphPose {
  dx?: number;
  dy?: number;
  alpha?: number;
  scale?: number;
}

/** What part of the text a frame of a text animation shows (textAnim.ts):
 * only the first `chars` characters (typewriter, word by word), word
 * number `highlight` in the highlight color (karaoke), and/or each letter
 * posed (`glyphs`, by letter index without line breaks: pop, wave...). The
 * layout - and so the canvas size - is the same for every state. */
export interface TextState {
  chars?: number;
  highlight?: number;
  glyphs?: GlyphPose[];
}

/** Animations that move letters: the canvas leaves room for them. */
const MOTION_ANIMS = new Set(["pop", "rise", "bounce", "wave", "jitter"]);

/** The text drawn on a canvas at TEXT_RASTER_PX. */
export async function drawTextCanvas(s: TextStyle, state: TextState = {}): Promise<HTMLCanvasElement> {
  const px = TEXT_RASTER_PX;
  await fontReady(s.font).catch(() => {});
  const family = resolveFamily(fontCss(s.font));
  const font = `${s.italic ? "italic " : ""}${s.weight} ${px}px ${family}`;
  try {
    await document.fonts.load(font, s.content || "A");
  } catch {
    // fall back to whatever the browser has
  }

  const measureCanvas = document.createElement("canvas");
  const m = measureCanvas.getContext("2d")!;
  m.font = font;
  (m as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = `${s.letterSpacing * px}px`;
  const lines = (s.content || " ").split("\n");
  const widths = lines.map((l) => Math.max(1, m.measureText(l).width));
  const blockW = Math.max(...widths);
  const lineH = px * s.lineHeight;
  const hasBg = s.backgroundOpacity > 0;
  const pad = hasBg ? px * 0.35 : 0;
  const glow = s.glow && s.glow.size > 0 ? s.glow : null;
  const glowBlur = glow ? px * (0.08 + 0.42 * Math.min(1, glow.size)) : 0;
  const motion = !!s.anim && MOTION_ANIMS.has(s.anim);
  // Curved text: each line bent along a circle; `bend` is the angle the
  // widest line spans (up to 180 degrees), the same radius for every line.
  const curve = Math.max(-1, Math.min(1, s.curve ?? 0));
  const bend = Math.abs(curve) * Math.PI;
  const radius = bend > 0.01 ? blockW / bend : 0;
  const sag = radius ? radius * (1 - Math.cos(bend / 2)) : 0;
  const margin = px * (s.strokeWidth + (s.shadow ? 0.2 : 0)) + glowBlur * 1.5 + 4;
  const mx = margin + (motion ? px * 0.25 : 0);
  const my = margin + (motion ? px * 0.6 : 0);
  const w = Math.ceil(blockW + 2 * (pad + mx));
  const h = Math.ceil(lines.length * lineH + sag + 2 * (pad + my));

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.font = font;
  (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = `${s.letterSpacing * px}px`;
  ctx.textBaseline = "middle";

  if (hasBg) {
    ctx.fillStyle = hexToRgba(s.background, s.backgroundOpacity);
    const r = px * 0.25;
    ctx.beginPath();
    ctx.roundRect(mx, my, w - 2 * mx, h - 2 * my, r);
    ctx.fill();
  }

  /** Fill for text centered on `y`: the color, or top-to-bottom gradient. */
  const fillAt = (color: string, y: number, plain: boolean): string | CanvasGradient => {
    if (!s.gradient || plain) return color;
    const g = ctx.createLinearGradient(0, y - px * 0.45, 0, y + px * 0.45);
    g.addColorStop(0, color);
    g.addColorStop(1, s.gradient);
    return g;
  };
  /** Glow, shadow, outline and fill of `text` at (at, y), aligned by the
   * context's textAlign. `plain`: the karaoke highlight (no gradient). */
  const paint = (text: string, at: number, y: number, color: string, plain = false) => {
    if (!text) return;
    if (glow) {
      ctx.save();
      ctx.shadowColor = glow.color;
      ctx.shadowBlur = glowBlur;
      ctx.fillStyle = glow.color;
      ctx.fillText(text, at, y);
      ctx.fillText(text, at, y);
      ctx.restore();
    }
    if (s.shadow) {
      ctx.shadowColor = "rgba(0,0,0,0.55)";
      ctx.shadowBlur = px * 0.15;
      ctx.shadowOffsetY = px * 0.04;
    }
    if (s.strokeWidth > 0) {
      ctx.strokeStyle = s.strokeColor;
      ctx.lineWidth = s.strokeWidth * px * 2;
      ctx.strokeText(text, at, y);
      ctx.shadowColor = "transparent";
    }
    ctx.fillStyle = fillAt(color, y, plain);
    ctx.fillText(text, at, y);
    ctx.shadowColor = "transparent";
  };

  const left = mx + pad;
  const top = my + pad + (curve < 0 ? sag : 0);
  ctx.lineJoin = "round";
  let charsLeft = state.chars ?? Infinity;
  let wordIndex = 0;
  let glyphIndex = 0;
  const perGlyph = !!state.glyphs || radius > 0;
  lines.forEach((line, i) => {
    const lw = widths[i];
    const x = s.align === "left" ? left : s.align === "right" ? left + blockW - lw : left + (blockW - lw) / 2;
    const y = top + lineH * (i + 0.5);
    // Partial lines keep the full line's position, so text appears in place.
    const glyphs = Array.from(line);
    if (!perGlyph) {
      const shown = charsLeft >= glyphs.length ? line : glyphs.slice(0, Math.max(0, charsLeft)).join("");
      charsLeft -= glyphs.length;
      ctx.textAlign = "left";
      paint(shown, x, y, s.color);
      // Karaoke: the current word again, on top, in the highlight color.
      for (const mm of line.matchAll(/\S+/g)) {
        if ((wordIndex === state.highlight || s.keywords?.includes(mm[0])) && mm.index! < shown.length) {
          paint(mm[0], x + ctx.measureText(line.slice(0, mm.index)).width, y, s.highlight ?? "#facc15", true);
        }
        wordIndex++;
      }
      return;
    }
    // Letter by letter: each one at its place in the line (or on the
    // curve), then posed.
    ctx.textAlign = "center";
    const mid = x + lw / 2;
    let prefix = "";
    let inWord = false;
    for (const g of glyphs) {
      const space = /\s/.test(g);
      if (!space && !inWord) inWord = true;
      if (space && inWord) {
        inWord = false;
        wordIndex++;
      }
      const a = ctx.measureText(prefix).width;
      prefix += g;
      const b = ctx.measureText(prefix).width;
      const k = glyphIndex++;
      if (charsLeft-- <= 0 || space) continue;
      const pose = state.glyphs?.[k] ?? {};
      const alpha = Math.max(0, Math.min(1, pose.alpha ?? 1));
      const scale = pose.scale ?? 1;
      if (alpha <= 0 || scale <= 0) continue;
      let gx = x + (a + b) / 2;
      let gy = y;
      let rot = 0;
      if (radius) {
        const ang = (gx - mid) / radius;
        gx = mid + radius * Math.sin(ang);
        gy = curve > 0 ? y + radius * (1 - Math.cos(ang)) : y - radius * (1 - Math.cos(ang));
        rot = curve > 0 ? ang : -ang;
      }
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(gx + (pose.dx ?? 0) * px, gy + (pose.dy ?? 0) * px);
      if (rot) ctx.rotate(rot);
      if (scale !== 1) ctx.scale(scale, scale);
      const hl = inWord && wordIndex === state.highlight;
      paint(g, 0, 0, hl ? (s.highlight ?? "#facc15") : s.color, hl);
      ctx.restore();
    }
    if (inWord) wordIndex++;
  });
  return canvas;
}

/** On-canvas width of an overlay as a fraction of canvas width. Stickers
 * and images store it directly; text derives it from its font size (a
 * fraction of canvas height) and its raster's proportions. Used by both
 * the preview and the export payload, so they size text identically.
 */
export function overlayWidth(o: Overlay, raster: { width: number; height: number }, canvas: { width: number; height: number }): number {
  if (o.kind !== "text") return o.width;
  return ((raster.width / TEXT_RASTER_PX) * o.text.size * canvas.height) / canvas.width;
}
