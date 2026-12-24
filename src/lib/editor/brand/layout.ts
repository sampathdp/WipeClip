/** Where brand elements go in each shape of picture: safe areas (kept
 * clear of the edges and, in tall shapes, of the buttons and text players
 * draw over a video), sizes measured against the short side so they read
 * the same everywhere, and line wrapping. Pure. */
import type { CornerLogo } from "./types.ts";

export interface Size {
  width: number;
  height: number;
}

export interface Safe {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/** Fractions of the canvas, by its width / height. */
export function safeArea({ width, height }: Size): Safe {
  const r = width / height;
  if (r < 0.7) return { top: 0.09, bottom: 0.2, left: 0.05, right: 0.12 }; // 9:16
  if (r < 0.9) return { top: 0.06, bottom: 0.1, left: 0.05, right: 0.05 }; // 4:5
  if (r <= 1.4) return { top: 0.05, bottom: 0.07, left: 0.05, right: 0.05 }; // 1:1, 4:3
  return { top: 0.05, bottom: 0.07, left: 0.04, right: 0.04 }; // 16:9
}

const short = (c: Size) => Math.min(c.width, c.height);

/** A size given against the short side, as a fraction of canvas height
 * (what TextStyle.size is). */
export const textSize = (c: Size, ofShort: number) => (ofShort * short(c)) / c.height;

export interface Box {
  /** Center and size, fractions of the canvas. */
  x: number;
  y: number;
  width: number;
  height: number;
}

/** An image of `image`'s proportions, `width` (fraction of canvas width)
 * wide: its height as a fraction of canvas height. */
export const heightFor = (c: Size, image: Size, width: number) => (width * c.width * (image.height / image.width)) / c.height;

/** The corner logo's box, inside the safe area, proportions kept. A very
 * tall logo is held to 1.5 times the chosen size in height. */
export function cornerBox(c: Size, image: Size, corner: Pick<CornerLogo, "position" | "size" | "margin">): Box {
  const safe = safeArea(c);
  const ratio = image.height / image.width;
  const px = corner.size * short(c) * Math.min(1, 1.5 / ratio);
  const width = px / c.width;
  const height = heightFor(c, image, width);
  const mx = (corner.margin * short(c)) / c.width;
  const my = (corner.margin * short(c)) / c.height;
  const [v, h] = corner.position.split("-");
  return {
    width,
    height,
    x: h === "left" ? safe.left + mx + width / 2 : 1 - safe.right - mx - width / 2,
    y: v === "top" ? safe.top + my + height / 2 : 1 - safe.bottom - my - height / 2,
  };
}

/** A caption's center height: the wanted one, kept inside the safe area
 * and clear of a logo in a bottom corner. */
export function captionY(c: Size, wanted: number, size: number, logo: Box | null): number {
  const safe = safeArea(c);
  const half = size * 1.3;
  let max = 1 - safe.bottom - half;
  if (logo && logo.y > 0.5) max = Math.min(max, logo.y - logo.height / 2 - half - 0.01);
  return Math.min(Math.max(wanted, safe.top + half), max);
}

/** Roughly how many characters fit on a line at font size `size`. */
export function lineChars(c: Size, size: number): number {
  const safe = safeArea(c);
  const room = c.width * (1 - 2 * Math.max(safe.left, safe.right));
  return Math.max(8, Math.floor(room / (size * c.height * 0.58)));
}

/** Lines of at most `chars` characters; words are never split, and the
 * words and their order stay the same. */
export function wrap(text: string, chars: number): string {
  const lines: string[] = [];
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const last = lines[lines.length - 1];
    if (last !== undefined && last.length + 1 + word.length <= chars) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines.join("\n");
}

const luminance = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

export const isDark = (hex: string) => luminance(hex) < 0.18;

export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

/** `wanted` if it reads on `behind`, else white or black. */
export function readable(wanted: string, behind: string): string {
  if (contrast(wanted, behind) >= 3) return wanted;
  return contrast("#ffffff", behind) >= contrast("#000000", behind) ? "#ffffff" : "#000000";
}
