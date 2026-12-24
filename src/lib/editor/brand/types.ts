/** Brand kits: a brand's look, kept on this computer and applied to
 * projects as ordinary editor items (apply.ts). A kit refers to its files
 * (logos, fonts) by id; their bytes live in the asset store (store.ts),
 * never in a kit or a project's JSON. Pure. */
import { TEXT_FONTS } from "../textRaster.ts";
import type { AnimIn, AnimOut, LoopAnim, TextAnim } from "../types.ts";

export const BRAND_SCHEMA = 1;

export class BrandError extends Error {}

/** A color of the kit by role, or a fixed "#rrggbb". */
export type ColorRef = "primary" | "secondary" | "accent" | "background" | "text" | `#${string}`;
export const COLOR_ROLES = ["primary", "secondary", "accent", "background", "text"] as const;
export type ColorRole = (typeof COLOR_ROLES)[number];

/** A built-in font (textRaster TEXT_FONTS key) or "asset:<id>". */
export type FontRef = string;

export interface CaptionPreset {
  id: string;
  name: string;
  /** "" = the kit's caption font. */
  font: FontRef;
  weight: 400 | 700 | 900;
  /** Font size as a fraction of the canvas's short side. */
  size: number;
  color: ColorRef;
  highlight: ColorRef;
  background: ColorRef;
  backgroundOpacity: number;
  strokeColor: ColorRef;
  strokeWidth: number;
  shadow: boolean;
  lineHeight: number;
  uppercase: boolean;
  /** Word-by-word or karaoke reveal (needs word timings). */
  anim: Extract<TextAnim, "none" | "words" | "karaoke">;
  animIn: AnimIn;
  /** Center height, fraction of the canvas; kept inside the safe area. */
  y: number;
  /** One key word of each caption in the highlight color. */
  keywords: boolean;
}

export type CornerPosition = "top-left" | "top-right" | "bottom-left" | "bottom-right";

/** The small logo that stays on screen. */
export interface CornerLogo {
  on: boolean;
  position: CornerPosition;
  /** Width as a fraction of the canvas's short side. */
  size: number;
  /** Extra distance from the edge, fraction of the short side; the safe
   * area of each shape applies as well. */
  margin: number;
  opacity: number;
  loop: LoopAnim;
  /** "content": not over the intro and outro. */
  visibility: "always" | "content";
}

export interface SequencePreset {
  id: string;
  name: string;
  seconds: number;
  background: ColorRef;
  showLogo: boolean;
  showName: boolean;
  showSlogan: boolean;
  /** Call to action, "" = none. */
  cta: string;
  /** Website or social handle, "" = none. */
  handle: string;
  logoIn: AnimIn;
  textIn: AnimIn;
  out: AnimOut;
  /** A music style (musicGen), "" = silent. */
  music: string;
}

export const ASSET_SLOTS = ["logo", "logoAlt", "logoLight", "logoDark", "cornerLogo"] as const;
export type AssetSlot = (typeof ASSET_SLOTS)[number];

export interface BrandKit {
  schema: typeof BRAND_SCHEMA;
  id: string;
  createdAt: number;
  updatedAt: number;
  name: string;
  description: string;
  website: string;
  category: string;
  slogan: string;
  colors: Record<ColorRole, string> & { custom: string[] };
  fonts: { heading: FontRef; body: FontRef; caption: FontRef };
  assets: Partial<Record<AssetSlot, string>> & { illustrations: string[] };
  captionPresets: CaptionPreset[];
  captionPresetId: string;
  corner: CornerLogo;
  intros: SequencePreset[];
  outros: SequencePreset[];
  /** The ones applied; "" = none. */
  introId: string;
  outroId: string;
  export: { aspect: "16:9" | "9:16" | "1:1" | "4:5" | "4:3" | "" };
}

const base = {
  font: "",
  size: 0.055,
  color: "text" as ColorRef,
  highlight: "accent" as ColorRef,
  background: "background" as ColorRef,
  backgroundOpacity: 0,
  strokeColor: "#000000" as ColorRef,
  strokeWidth: 0,
  shadow: true,
  lineHeight: 1.15,
  uppercase: false,
  anim: "none" as const,
  animIn: "none" as AnimIn,
  y: 0.82,
  keywords: false,
};

/** The reusable styles every kit can pick from; custom ones are copies. */
export const BUILT_IN_CAPTIONS: CaptionPreset[] = [
  { ...base, id: "clean", name: "Clean professional", weight: 700 },
  { ...base, id: "bold", name: "Bold social", weight: 900, size: 0.075, strokeWidth: 0.09, shadow: false, uppercase: true, animIn: "pop", y: 0.72 },
  { ...base, id: "minimal", name: "Minimal", weight: 400, size: 0.045, y: 0.88 },
  { ...base, id: "cinematic", name: "Cinematic", weight: 400, size: 0.048, font: "serif", animIn: "fade", y: 0.86 },
  { ...base, id: "keywords", name: "Highlighted keywords", weight: 900, size: 0.062, backgroundOpacity: 0.75, shadow: false, keywords: true, y: 0.78 },
  { ...base, id: "karaoke", name: "Karaoke", weight: 900, size: 0.062, backgroundOpacity: 0.6, shadow: false, anim: "karaoke", y: 0.78 },
];

const sequence = (id: string, name: string, over: Partial<SequencePreset>): SequencePreset => ({
  id,
  name,
  seconds: 3,
  background: "background",
  showLogo: true,
  showName: true,
  showSlogan: true,
  cta: "",
  handle: "",
  logoIn: "pop",
  textIn: "slideup",
  out: "fade",
  music: "",
  ...over,
});

export function newKit(id: string, now: number, name = "My brand"): BrandKit {
  return {
    schema: BRAND_SCHEMA,
    id,
    createdAt: now,
    updatedAt: now,
    name,
    description: "",
    website: "",
    category: "",
    slogan: "",
    colors: { primary: "#4f46e5", secondary: "#0f172a", accent: "#facc15", background: "#0f172a", text: "#ffffff", custom: [] },
    fonts: { heading: "montserrat", body: "inter", caption: "inter" },
    assets: { illustrations: [] },
    captionPresets: [],
    captionPresetId: "clean",
    corner: { on: true, position: "top-right", size: 0.12, margin: 0.02, opacity: 0.85, loop: "none", visibility: "content" },
    intros: [sequence("intro", "Intro", {})],
    outros: [sequence("outro", "Outro", { cta: "Thanks for watching", showSlogan: false })],
    introId: "",
    outroId: "",
    export: { aspect: "" },
  };
}

export const captionPresetsOf = (kit: BrandKit): CaptionPreset[] => [...BUILT_IN_CAPTIONS, ...kit.captionPresets];

export const isFontRef = (v: unknown): v is FontRef => typeof v === "string" && (Object.hasOwn(TEXT_FONTS, v) || /^asset:[\w-]{1,60}$/.test(v));

export const colorOf = (kit: BrandKit, ref: ColorRef): string => (ref.startsWith("#") ? ref : kit.colors[ref as ColorRole]);

/** Every asset id the kit refers to. */
export function kitAssetIds(kit: BrandKit): string[] {
  const fonts = [kit.fonts.heading, kit.fonts.body, kit.fonts.caption, ...kit.captionPresets.map((p) => p.font)];
  return [
    ...new Set([
      ...ASSET_SLOTS.flatMap((s) => (kit.assets[s] ? [kit.assets[s]!] : [])),
      ...kit.assets.illustrations,
      ...fonts.flatMap((f) => (f.startsWith("asset:") ? [f.slice(6)] : [])),
    ]),
  ];
}
