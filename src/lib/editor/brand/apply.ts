/** A brand kit put onto a project: captions, titles and shapes restyled,
 * a corner logo, and intro and outro sequences - all ordinary clips,
 * layers and audio, so they stay editable and the export draws them like
 * any other. What the kit added has ids starting "brd_", so applying again
 * (or another kit) replaces it. Pure: files and music come from `deps`. */
import type { MusicStyle } from "../musicGen.ts";
import { rippleCut, rippleInsert } from "../ripple.ts";
import { DEFAULT_TEXT } from "../textRaster.ts";
import { canvasSize, layout, newId } from "../timeline.ts";
import { newClip, type CanvasAspect, type MediaSource, type Overlay, type Project, type TextStyle } from "../types.ts";
import { captionY, contrast, cornerBox, heightFor, isDark, lineChars, readable, safeArea, textSize, wrap, type Box, type Size } from "./layout.ts";
import type { BrandAsset } from "./store.ts";
import { captionPresetsOf, colorOf, type AssetSlot, type BrandKit, type CaptionPreset, type FontRef, type SequencePreset } from "./types.ts";

export const BRAND_PREFIX = "brd_";
const own = (id: string) => id.startsWith(BRAND_PREFIX);
const bid = (kind: string) => `${BRAND_PREFIX}${newId(kind)}`;

export interface ApplyOptions {
  captions: boolean;
  titles: boolean;
  cornerLogo: boolean;
  intro: boolean;
  outro: boolean;
  /** Changes the canvas shape; absent = keep the project's. */
  aspect?: CanvasAspect;
  /** A caption style instead of the kit's chosen one. */
  captionPresetId?: string;
}

export const allOptions = (kit: BrandKit): ApplyOptions => ({
  captions: true,
  titles: true,
  cornerLogo: kit.corner.on,
  intro: !!kit.introId,
  outro: !!kit.outroId,
});

export interface ApplyDeps {
  asset: (id: string) => Promise<BrandAsset | null>;
  /** A source for a stored image or font. */
  source: (asset: BrandAsset, id: string) => MediaSource;
  /** A plain PNG of one color, for a sequence's background. */
  background: (color: string, size: Size, id: string) => Promise<MediaSource>;
  /** Music of at least `seconds`; absent = sequences are silent. */
  music?: (style: MusicStyle, seconds: number) => Promise<MediaSource>;
}

export interface Applied {
  project: Project;
  /** Sources the project now needs that it didn't have. */
  added: MediaSource[];
  warnings: string[];
}

/** Without what a kit added: its sequences are cut out and everything
 * after moves back. Restyled captions and titles keep their look. */
export function stripBrand(project: Project, fps: number): { project: Project; warnings: string[] } {
  let p: Project = { ...project, overlays: project.overlays.filter((o) => !own(o.id)), audio: project.audio.filter((a) => !own(a.id)) };
  const warnings: string[] = [];
  for (let i = p.clips.length - 1; i >= 0; i--) {
    if (!own(p.clips[i].id)) continue;
    const lay = layout(p, fps);
    const at = lay.clips[i];
    const cut = rippleCut(p, lay, at.start, at.start + at.duration);
    if (cut.ok) p = cut.project;
    else warnings.push(`The earlier brand intro or outro couldn't be removed: ${cut.error}`);
  }
  return { project: p, warnings };
}

export async function applyBrand(input: Project, sources: Record<string, MediaSource>, kit: BrandKit, options: ApplyOptions, deps: ApplyDeps, fps = 30): Promise<Applied> {
  const stripped = stripBrand(input, fps);
  const warnings = stripped.warnings;
  let project = stripped.project;
  if (!project.clips.length) return { project: input, added: [], warnings: ["Add a video to the project first."] };
  if (options.aspect) project = { ...project, canvas: { ...project.canvas, aspect: options.aspect } };
  const first = sources[project.clips[0].sourceId];
  const size: Size = canvasSize(project.canvas.aspect, first?.width || 1920, first?.height || 1080);

  const added = new Map<string, MediaSource>();
  const keep = (s: MediaSource) => {
    if (!sources[s.id]) added.set(s.id, s);
    return s.id;
  };
  const assets = new Map<string, Promise<BrandAsset | null>>();
  const asset = (id: string) => assets.get(id) ?? assets.set(id, deps.asset(id)).get(id)!;

  /** A TextStyle font key for a kit font, adding its file if uploaded. */
  const font = async (ref: FontRef): Promise<string> => {
    if (!ref.startsWith("asset:")) return ref;
    const a = await asset(ref.slice(6));
    if (a?.kind !== "font") {
      warnings.push("A font of this brand kit is missing, so Inter is used instead.");
      return "inter";
    }
    return `src:${keep(deps.source(a, `font_brand_${a.id}`))}`;
  };

  /** The first of these logos the kit has; warns once if a chosen file is gone. */
  const logo = async (slots: AssetSlot[]): Promise<{ id: string; size: Size } | null> => {
    for (const slot of slots) {
      const id = kit.assets[slot];
      if (!id) continue;
      const a = await asset(id);
      if (a?.kind === "image" && a.width > 0 && a.height > 0) return { id: keep(deps.source(a, `img_brand_${a.id}`)), size: { width: a.width, height: a.height } };
      warnings.push(`The brand kit's ${slot === "cornerLogo" ? "corner logo" : "logo"} file is missing or unreadable.`);
    }
    return null;
  };

  const headingFont = await font(kit.fonts.heading);
  const bodyFont = await font(kit.fonts.body);

  // The corner logo's place comes first: captions keep clear of it.
  const corner = options.cornerLogo ? await logo(["cornerLogo", "logoAlt", "logo"]) : null;
  if (options.cornerLogo && !corner && !kit.assets.cornerLogo && !kit.assets.logo && !kit.assets.logoAlt) warnings.push("This brand kit has no logo, so no corner logo was added.");
  const cornerAt: Box | null = corner ? cornerBox(size, corner.size, kit.corner) : null;

  let overlays = project.overlays;
  if (options.captions) {
    const presets = captionPresetsOf(kit);
    const preset = presets.find((p) => p.id === (options.captionPresetId ?? kit.captionPresetId)) ?? presets[0];
    const look = captionLook(kit, preset, await font(preset.font || kit.fonts.caption), size);
    const y = captionY(size, preset.y, look.size, cornerAt);
    overlays = overlays.map((o) => {
      if (o.kind !== "text" || !o.caption) return o;
      const flat = o.text.content.replace(/\n/g, " ");
      const content = wrap(preset.uppercase ? flat.toUpperCase() : flat, lineChars(size, look.size));
      return { ...o, y, animIn: preset.animIn, text: { ...o.text, ...look, content, keywords: preset.keywords ? keywordsOf(content) : undefined } };
    });
  }
  if (options.titles) {
    overlays = overlays.map((o) => {
      if (o.kind === "shape") return { ...o, shape: { ...o.shape, color: kit.colors.accent } };
      if (o.kind !== "text" || o.caption || o.keystroke) return o;
      const boxed = o.text.backgroundOpacity > 0;
      return {
        ...o,
        text: {
          ...o.text,
          content: wrap(o.text.content.replace(/\n/g, " "), lineChars(size, o.text.size)),
          font: headingFont,
          color: boxed ? readable(kit.colors.text, kit.colors.primary) : kit.colors.text,
          highlight: kit.colors.accent,
          ...(boxed ? { background: kit.colors.primary } : { shadow: true }),
        },
      };
    });
  }
  project = { ...project, overlays };

  const sequence = async (p: Project, preset: SequencePreset, at: "intro" | "outro"): Promise<{ project: Project; seconds: number }> => {
    const lay = layout(p, fps);
    const seconds = Math.round(preset.seconds * fps) / fps;
    const from = at === "intro" ? 0 : lay.total;
    const edge = at === "intro" ? lay.clips[0] : lay.clips[lay.clips.length - 1];
    const video = sources[edge.clip.sourceId];
    // The clip under the sequence holds one frame; the background covers it.
    const frame = edge.clip.freeze ?? (at === "intro" ? edge.clip.start : Math.max(edge.clip.start, edge.clip.end - 1 / fps));
    const clip = { ...newClip(bid("clip"), edge.clip.sourceId, 0, Math.min(seconds, video?.duration || seconds)), freeze: frame, volume: 0 };
    const length = clip.end;
    const color = colorOf(kit, preset.background);
    const bg = keep(await deps.background(color, size, `img_brand_bg_${color.slice(1)}_${size.width}x${size.height}`));
    const mark = preset.showLogo ? await logo(isDark(color) ? ["logoDark", "logo", "logoAlt"] : ["logoLight", "logo", "logoAlt"]) : null;

    const layer = (name: string, y: number, animIn: Overlay["animIn"]) => ({
      id: bid("ovl"),
      name: `Brand ${at}: ${name}`,
      start: from,
      end: from + length,
      x: 0.5,
      y,
      rotation: 0,
      opacity: 1,
      animIn,
      animOut: preset.out,
      hidden: false,
      locked: false,
    });
    const items: { height: number; make: (y: number) => Overlay }[] = [];
    if (mark) {
      // At most half the width and a third of the height.
      const width = Math.min(0.5, (0.34 * Math.min(size.width, size.height)) / size.width, (0.33 * size.height * mark.size.width) / (mark.size.height * size.width));
      items.push({ height: heightFor(size, mark.size, width), make: (y) => ({ ...layer("logo", y, preset.logoIn), kind: "image", sourceId: mark.id, width }) });
    }
    const line = (name: string, text: string, ofShort: number, style: Partial<TextStyle>) => {
      if (!text.trim()) return;
      const s = textSize(size, ofShort);
      const content = wrap(text.trim(), lineChars(size, s));
      items.push({
        height: content.split("\n").length * s * 1.25,
        make: (y) => ({ ...layer(name, y, preset.textIn), kind: "text", width: 0.8, text: { ...DEFAULT_TEXT, shadow: false, ...style, content, size: s } }),
      });
    };
    if (preset.showName) line("name", kit.name, 0.085, { font: headingFont, weight: 900, color: readable(kit.colors.text, color) });
    if (preset.showSlogan) line("slogan", kit.slogan, 0.045, { font: bodyFont, weight: 400, color: readable(kit.colors.text, color) });
    const button = readable(kit.colors.accent, color);
    line("call to action", preset.cta, 0.05, { font: headingFont, weight: 700, background: button, backgroundOpacity: 1, color: readable(kit.colors.secondary, button) });
    line("handle", preset.handle, 0.036, { font: bodyFont, weight: 400, color: readable(kit.colors.text, color) });

    // Stacked and centered in the safe area.
    const gap = 0.025;
    const safe = safeArea(size);
    const total = items.reduce((n, i) => n + i.height, 0) + gap * Math.max(0, items.length - 1);
    let y = Math.max(safe.top, safe.top + (1 - safe.top - safe.bottom - total) / 2);
    const layers: Overlay[] = [{ ...layer("background", 0.5, at === "intro" ? "none" : "fade"), kind: "image", sourceId: bg, width: 1 }];
    for (const item of items) {
      layers.push(item.make(y + item.height / 2));
      y += item.height + gap;
    }

    const audio: Project["audio"] = [];
    if (preset.music && deps.music) {
      try {
        const song = keep(await deps.music(preset.music as MusicStyle, length));
        audio.push({ id: bid("aud"), sourceId: song, label: `Brand ${at} music`, start: from, offset: 0, duration: length, volume: 0.6, fadeIn: 0.2, fadeOut: 0.5, muted: false, captions: "music" });
      } catch {
        warnings.push(`The ${at}'s music couldn't be made.`);
      }
    }
    const done = rippleInsert(p, lay, from, [clip], length, { overlays: layers, audio });
    if (!done.ok) {
      warnings.push(`The ${at} wasn't added: ${done.error}`);
      return { project: p, seconds: 0 };
    }
    return { project: done.project, seconds: length };
  };

  const intro = options.intro ? kit.intros.find((s) => s.id === kit.introId) ?? kit.intros[0] : undefined;
  const outro = options.outro ? kit.outros.find((s) => s.id === kit.outroId) ?? kit.outros[0] : undefined;
  let before = 0;
  let after = 0;
  if (intro) ({ project, seconds: before } = await sequence(project, intro, "intro"));
  if (outro) ({ project, seconds: after } = await sequence(project, outro, "outro"));

  if (corner && cornerAt) {
    const total = layout(project, fps).total;
    const whole = kit.corner.visibility === "always";
    const mark: Overlay = {
      id: bid("ovl"),
      name: "Brand logo",
      kind: "image",
      sourceId: corner.id,
      start: whole ? 0 : before,
      end: whole ? total : total - after,
      x: cornerAt.x,
      y: cornerAt.y,
      width: cornerAt.width,
      rotation: 0,
      opacity: kit.corner.opacity,
      animIn: "fade",
      animOut: "none",
      ...(kit.corner.loop !== "none" ? { loop: kit.corner.loop } : {}),
      hidden: false,
      locked: false,
    };
    project = { ...project, overlays: [...project.overlays, mark] };
  }

  const uses = JSON.stringify(project.overlays);
  if (uses.includes('"font":"src:')) warnings.push("Uploaded fonts need the Pro plan to export.");
  if (uses.includes('"anim":"karaoke"')) warnings.push("Karaoke captions need the Lite plan or higher to export.");
  return { project, added: [...added.values()], warnings: [...new Set(warnings)] };
}

/** The TextStyle fields a caption preset sets. */
export function captionLook(kit: BrandKit, p: CaptionPreset, font: string, canvas: Size) {
  const background = colorOf(kit, p.background);
  const wanted = colorOf(kit, p.color);
  const boxed = p.backgroundOpacity >= 0.5;
  const color = boxed ? readable(wanted, background) : wanted;
  const highlight = colorOf(kit, p.highlight);
  // Over footage nothing is known about what's behind: an outline or a
  // shadow keeps the text readable.
  const strokeColor = contrast(color, colorOf(kit, p.strokeColor)) < 3 ? readable("#000000", color) : colorOf(kit, p.strokeColor);
  return {
    font,
    weight: p.weight,
    size: textSize(canvas, p.size),
    color,
    highlight: contrast(highlight, color) < 1.2 ? kit.colors.primary : highlight,
    background,
    backgroundOpacity: p.backgroundOpacity,
    strokeColor,
    strokeWidth: p.strokeWidth,
    shadow: p.shadow || (!boxed && p.strokeWidth === 0),
    lineHeight: p.lineHeight,
    italic: false,
    anim: p.anim,
  };
}

/** The word of a caption to color: a number, else the longest word of six
 * letters or more. None is better than a random one. */
export function keywordsOf(content: string): string[] {
  const words = content.split(/\s+/).filter(Boolean);
  const bare = (w: string) => w.replace(/[^\p{L}\p{N}]/gu, "");
  const pick = words.find((w) => /\d/.test(w)) ?? words.filter((w) => bare(w).length >= 6).sort((a, b) => bare(b).length - bare(a).length)[0];
  return pick ? [pick] : [];
}
