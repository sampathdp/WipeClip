/** Reading a kit from outside (a package file, or stored data): every field
 * checked and rebuilt, so nothing unknown gets in. Also what kind of file
 * an asset really is, from its first bytes. Pure. */
import {
  ASSET_SLOTS,
  BRAND_SCHEMA,
  BrandError,
  BUILT_IN_CAPTIONS,
  COLOR_ROLES,
  isFontRef,
  newKit,
  type BrandKit,
  type CaptionPreset,
  type ColorRef,
  type SequencePreset,
} from "./types.ts";

type Raw = Record<string, unknown>;

const obj = (v: unknown): Raw => (v && typeof v === "object" && !Array.isArray(v) ? (v as Raw) : {});
const list = (v: unknown, max: number): unknown[] => (Array.isArray(v) ? v.slice(0, max) : []);
const str = (v: unknown, max: number, fallback = ""): string => (typeof v === "string" ? v.slice(0, max) : fallback);
const num = (v: unknown, min: number, max: number, fallback: number): number =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
const bool = (v: unknown, fallback: boolean) => (typeof v === "boolean" ? v : fallback);
const oneOf = <T>(v: unknown, all: readonly T[], fallback: T): T => (all.includes(v as T) ? (v as T) : fallback);
export const isId = (v: unknown): v is string => typeof v === "string" && /^[\w-]{1,60}$/.test(v);
export const isHex = (v: unknown): v is `#${string}` => typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v);

const ANIM_IN = ["none", "fade", "pop", "slideup", "slidedown", "slideleft", "slideright", "zoomin", "bounce"] as const;
const ANIM_OUT = ["none", "fade", "pop", "slideup", "slidedown", "slideleft", "slideright", "zoomout"] as const;
const LOOPS = ["none", "pulse", "float", "wiggle", "swing", "heartbeat"] as const;
const ASPECTS = ["", "16:9", "9:16", "1:1", "4:5", "4:3"] as const;

const color = (v: unknown, fallback: ColorRef): ColorRef => (isHex(v) || (COLOR_ROLES as readonly unknown[]).includes(v) ? (v as ColorRef) : fallback);

/** An http(s) address, or "". */
export function webAddress(v: unknown): string {
  const s = str(v, 200).trim();
  return /^https?:\/\/[^\s"'<>]+$/i.test(s) ? s : "";
}

function captionPreset(raw: unknown): CaptionPreset | null {
  const p = obj(raw);
  const d = BUILT_IN_CAPTIONS[0];
  if (!isId(p.id) || BUILT_IN_CAPTIONS.some((b) => b.id === p.id)) return null;
  return {
    id: p.id,
    name: str(p.name, 60, "Custom style"),
    font: isFontRef(p.font) ? p.font : "",
    weight: oneOf(p.weight, [400, 700, 900] as const, d.weight),
    size: num(p.size, 0.02, 0.15, d.size),
    color: color(p.color, d.color),
    highlight: color(p.highlight, d.highlight),
    background: color(p.background, d.background),
    backgroundOpacity: num(p.backgroundOpacity, 0, 1, 0),
    strokeColor: color(p.strokeColor, d.strokeColor),
    strokeWidth: num(p.strokeWidth, 0, 0.2, 0),
    shadow: bool(p.shadow, true),
    lineHeight: num(p.lineHeight, 0.8, 2, d.lineHeight),
    uppercase: bool(p.uppercase, false),
    anim: oneOf(p.anim, ["none", "words", "karaoke"] as const, "none"),
    animIn: oneOf(p.animIn, ANIM_IN, "none"),
    y: num(p.y, 0.1, 0.92, d.y),
    keywords: bool(p.keywords, false),
  };
}

function sequencePreset(raw: unknown): SequencePreset | null {
  const p = obj(raw);
  if (!isId(p.id)) return null;
  return {
    id: p.id,
    name: str(p.name, 60, "Sequence"),
    seconds: num(p.seconds, 1, 10, 3),
    background: color(p.background, "background"),
    showLogo: bool(p.showLogo, true),
    showName: bool(p.showName, true),
    showSlogan: bool(p.showSlogan, false),
    cta: str(p.cta, 120),
    handle: str(p.handle, 100),
    logoIn: oneOf(p.logoIn, ANIM_IN, "pop"),
    textIn: oneOf(p.textIn, ANIM_IN, "fade"),
    out: oneOf(p.out, ANIM_OUT, "fade"),
    music: str(p.music, 30).replace(/[^\w-]/g, ""),
  };
}

/** A kit from untrusted data. `assets`: the asset ids that exist; other
 * references are dropped. */
export function parseKit(raw: unknown, assets?: Set<string>): BrandKit {
  const k = obj(raw);
  if (k.schema !== BRAND_SCHEMA) {
    throw new BrandError(typeof k.schema === "number" && k.schema > BRAND_SCHEMA ? "This brand kit was made by a newer version of WipeClip." : "This isn't a WipeClip brand kit.");
  }
  if (!isId(k.id)) throw new BrandError("The brand kit is damaged.");
  const d = newKit(k.id, 0);
  const colors = obj(k.colors);
  const fonts = obj(k.fonts);
  const own = obj(k.assets);
  const corner = obj(k.corner);
  const has = (v: unknown): v is string => isId(v) && (!assets || assets.has(v));
  const font = (v: unknown, fallback: string) => (isFontRef(v) && (!v.startsWith("asset:") || has(v.slice(6))) ? v : fallback);
  const captionPresets = list(k.captionPresets, 100).flatMap((p) => captionPreset(p) ?? []);
  const intros = list(k.intros, 50).flatMap((p) => sequencePreset(p) ?? []);
  const outros = list(k.outros, 50).flatMap((p) => sequencePreset(p) ?? []);
  const picked = (v: unknown, from: { id: string }[], fallback: string) => (from.some((x) => x.id === v) ? (v as string) : fallback);
  return {
    schema: BRAND_SCHEMA,
    id: k.id,
    createdAt: num(k.createdAt, 0, Number.MAX_SAFE_INTEGER, 0),
    updatedAt: num(k.updatedAt, 0, Number.MAX_SAFE_INTEGER, 0),
    name: str(k.name, 80).trim() || "Brand",
    description: str(k.description, 500),
    website: webAddress(k.website),
    category: str(k.category, 60),
    slogan: str(k.slogan, 120),
    colors: {
      ...(Object.fromEntries(COLOR_ROLES.map((r) => [r, isHex(colors[r]) ? colors[r] : d.colors[r]])) as Record<(typeof COLOR_ROLES)[number], string>),
      custom: list(colors.custom, 40).filter(isHex),
    },
    fonts: { heading: font(fonts.heading, d.fonts.heading), body: font(fonts.body, d.fonts.body), caption: font(fonts.caption, d.fonts.caption) },
    assets: {
      ...Object.fromEntries(ASSET_SLOTS.flatMap((s) => (has(own[s]) ? [[s, own[s]]] : []))),
      illustrations: list(own.illustrations, 40).filter(has),
    },
    captionPresets,
    captionPresetId: picked(k.captionPresetId, [...BUILT_IN_CAPTIONS, ...captionPresets], "clean"),
    corner: {
      on: bool(corner.on, true),
      position: oneOf(corner.position, ["top-left", "top-right", "bottom-left", "bottom-right"] as const, "top-right"),
      size: num(corner.size, 0.04, 0.35, d.corner.size),
      margin: num(corner.margin, 0, 0.15, d.corner.margin),
      opacity: num(corner.opacity, 0.1, 1, d.corner.opacity),
      loop: oneOf(corner.loop, LOOPS, "none"),
      visibility: oneOf(corner.visibility, ["always", "content"] as const, "content"),
    },
    intros,
    outros,
    introId: picked(k.introId, intros, ""),
    outroId: picked(k.outroId, outros, ""),
    export: { aspect: oneOf(obj(k.export).aspect, ASPECTS, "") },
  };
}

export type AssetKind = "image" | "font";
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_FONT_BYTES = 20 * 1024 * 1024;

const SIGNATURES: { kind: AssetKind; type: string; ext: string; at: number; bytes: number[] }[] = [
  { kind: "image", type: "image/png", ext: "png", at: 0, bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { kind: "image", type: "image/jpeg", ext: "jpg", at: 0, bytes: [0xff, 0xd8, 0xff] },
  { kind: "image", type: "image/webp", ext: "webp", at: 8, bytes: [0x57, 0x45, 0x42, 0x50] },
  { kind: "font", type: "font/ttf", ext: "ttf", at: 0, bytes: [0x00, 0x01, 0x00, 0x00] },
  { kind: "font", type: "font/otf", ext: "otf", at: 0, bytes: [0x4f, 0x54, 0x54, 0x4f] },
  { kind: "font", type: "font/woff", ext: "woff", at: 0, bytes: [0x77, 0x4f, 0x46, 0x46] },
  { kind: "font", type: "font/woff2", ext: "woff2", at: 0, bytes: [0x77, 0x4f, 0x46, 0x32] },
];

/** What a file is by its content (its name and claimed type aren't
 * trusted). Throws for anything else, SVG included: the app turns an SVG
 * the user picks into a PNG before it is stored (media.ts). */
export async function sniffAsset(blob: Blob): Promise<{ kind: AssetKind; type: string; ext: string }> {
  const head = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
  const hit = SIGNATURES.find((s) => s.bytes.every((b, i) => head[s.at + i] === b));
  if (!hit) throw new BrandError("That file isn't a PNG, JPEG, WebP, TTF, OTF or WOFF.");
  const max = hit.kind === "image" ? MAX_IMAGE_BYTES : MAX_FONT_BYTES;
  if (blob.size > max) throw new BrandError(`That file is over the ${max / 1024 / 1024} MB limit.`);
  return { kind: hit.kind, type: hit.type, ext: hit.ext };
}
