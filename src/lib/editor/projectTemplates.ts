/** Video templates: a finished style for whatever clips are on the timeline
 * - a look on every clip, transitions between them, an opening title, a
 * name label, an ending with an animated sticker, and timed effects. Every
 * result is an ordinary clip setting, layer or effect, so it stays editable;
 * applying another template replaces the previous one's layers and effects
 * (their ids start with TEMPLATE_PREFIX). No footage or music ships with a
 * template. Pure - see tests/desktop/projectTemplates.test.ts.
 */
import { getStickerDef } from "./stickers.ts";
import type { CanvasAspect, EffectClip, EffectType, FilterId, LoopAnim, Overlay, Project, TextStyle, TransitionType } from "./types.ts";

export const TEMPLATE_PREFIX = "tpl";

type TextPart = { content: string; style: Partial<TextStyle>; y: number; animIn?: Overlay["animIn"]; animOut?: Overlay["animOut"]; loop?: LoopAnim };

export interface ProjectTemplate {
  id: string;
  label: string;
  hint: string;
  /** Changes the canvas to this shape (filled) when set. */
  aspect?: CanvasAspect;
  filter: FilterId;
  /** Look strength, 0..100. */
  intensity?: number;
  transition: TransitionType | null;
  /** The opening title, shown for the first seconds. */
  title?: TextPart;
  /** A name label (lower third) after the title. */
  nameLabel?: TextPart;
  /** The ending line, shown for the last seconds, with an animated sticker. */
  outro?: TextPart & { sticker?: { id: string; x: number; y: number; width: number } };
  /** Effects at the start, the end or over the whole video. */
  effects?: { type: EffectType; at: "start" | "end" | "all"; seconds?: number; intensity: number }[];
  /** Colors for the gallery card. */
  swatch: [string, string];
}

/** The text style every part starts from (textRaster.ts DEFAULT_TEXT). */
const BASE_TEXT: TextStyle = {
  content: "",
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

const NAME_LABEL: TextPart = {
  content: "Your Name\nTitle or handle",
  style: { size: 0.042, weight: 700, font: "jakarta", align: "left", color: "#0f172a", background: "#ffffff", backgroundOpacity: 0.95, shadow: false },
  y: 0.8,
  animIn: "slideright",
  animOut: "fade",
};

export const PROJECT_TEMPLATES: ProjectTemplate[] = [
  {
    id: "vlog",
    label: "Vlog",
    hint: "Warm look, soft crossfades, a handwritten title and a thank-you ending",
    filter: "warm",
    transition: "crossfade",
    title: { content: "A day in my life", style: { font: "dancing", size: 0.1, weight: 700 }, y: 0.45, animIn: "pop", animOut: "fade" },
    nameLabel: { ...NAME_LABEL, content: "Your Name\n@yourhandle", style: { ...NAME_LABEL.style, font: "spacegrotesk", color: "#ffffff", backgroundOpacity: 0, shadow: true } },
    outro: { content: "Thanks for watching!", style: { font: "caveat", size: 0.085, weight: 700, color: "#fde047" }, y: 0.42, animIn: "bounce", sticker: { id: "anim-heartbeat", x: 0.5, y: 0.62, width: 0.12 } },
    swatch: ["#f59e0b", "#7c2d12"],
  },
  {
    id: "promo",
    label: "Product promo",
    hint: "Punchy colors, zoom transitions, a bold hook and a call to action",
    filter: "vibrant",
    transition: "zoom",
    title: { content: "NEW DROP", style: { font: "montserrat", size: 0.09, weight: 900, color: "#000000", background: "#facc15", backgroundOpacity: 1, shadow: false }, y: 0.3, animIn: "bounce", animOut: "pop", loop: "pulse" },
    outro: { content: "Shop now · link in bio", style: { font: "poppins", size: 0.055, weight: 900, background: "#ef4444", backgroundOpacity: 1, shadow: false }, y: 0.5, animIn: "pop", sticker: { id: "anim-arrow-down", x: 0.5, y: 0.68, width: 0.12 } },
    effects: [{ type: "flash", at: "start", seconds: 0.4, intensity: 70 }],
    swatch: ["#facc15", "#ef4444"],
  },
  {
    id: "tutorial",
    label: "How-to",
    hint: "Clean and clear: a chapter title, a name label and slide transitions",
    filter: "original",
    transition: "slideleft",
    title: { content: "HOW TO\nin 3 easy steps", style: { font: "oswald", size: 0.06, weight: 700, letterSpacing: 0.1, lineHeight: 1.3, background: "#0f172a", backgroundOpacity: 0.75, shadow: false }, y: 0.45, animIn: "fade", animOut: "fade" },
    nameLabel: NAME_LABEL,
    outro: { content: "Follow for more tips", style: { font: "poppins", size: 0.05, weight: 900, background: "#7c5cff", backgroundOpacity: 1, shadow: false }, y: 0.5, animIn: "slideup", sticker: { id: "anim-follow", x: 0.5, y: 0.66, width: 0.3 } },
    swatch: ["#7c5cff", "#0f172a"],
  },
  {
    id: "cinematic",
    label: "Cinematic",
    hint: "Film look, black bars, slow fades through black and a spaced-out title",
    filter: "cinematic",
    transition: "dipblack",
    title: { content: "THE JOURNEY", style: { font: "montserrat", size: 0.06, weight: 400, letterSpacing: 0.4 }, y: 0.5, animIn: "fade", animOut: "fade" },
    outro: { content: "THE END", style: { font: "playfair", size: 0.07, weight: 400, italic: true, letterSpacing: 0.2 }, y: 0.5, animIn: "fade" },
    effects: [
      { type: "letterbox", at: "all", intensity: 60 },
      { type: "vignette", at: "all", intensity: 40 },
    ],
    swatch: ["#0f766e", "#f97316"],
  },
  {
    id: "short",
    label: "Vertical short",
    hint: "Vertical, filled, quick zooms, a hook at the top and a follow ending",
    aspect: "9:16",
    filter: "vibrant",
    transition: "zoom",
    title: { content: "WAIT FOR IT...", style: { font: "montserrat", size: 0.055, weight: 900, color: "#000000", background: "#facc15", backgroundOpacity: 1, shadow: false }, y: 0.14, animIn: "pop", animOut: "pop" },
    outro: { content: "Follow for part 2", style: { font: "anton", size: 0.07, weight: 400, color: "#ffffff", strokeColor: "#000000", strokeWidth: 0.06 }, y: 0.4, animIn: "bounce", sticker: { id: "anim-follow", x: 0.5, y: 0.55, width: 0.4 } },
    swatch: ["#ec4899", "#facc15"],
  },
  {
    id: "gaming",
    label: "Gaming",
    hint: "Dramatic look, a glitch open, a pixel title and a fiery ending",
    filter: "dramatic",
    transition: "zoom",
    title: { content: "LEVEL UP", style: { font: "pixel", size: 0.09, weight: 400, color: "#4ade80", strokeColor: "#052e16", strokeWidth: 0.06, shadow: false }, y: 0.42, animIn: "zoomin", animOut: "fade", loop: "pulse" },
    outro: { content: "GG", style: { font: "bangers", size: 0.16, weight: 400, color: "#facc15", strokeColor: "#000000", strokeWidth: 0.09, letterSpacing: 0.04 }, y: 0.42, animIn: "bounce", sticker: { id: "anim-fire", x: 0.5, y: 0.66, width: 0.14 } },
    effects: [
      { type: "glitch", at: "start", seconds: 0.6, intensity: 70 },
      { type: "rgbsplit", at: "end", seconds: 0.5, intensity: 60 },
    ],
    swatch: ["#22c55e", "#111827"],
  },
  {
    id: "travel",
    label: "Travel",
    hint: "Warm, smooth slides, an elegant title and a place label",
    filter: "warm",
    transition: "smoothleft",
    title: { content: "Adventure awaits", style: { font: "playfair", size: 0.09, weight: 700, italic: true }, y: 0.45, animIn: "fade", animOut: "fade", loop: "float" },
    nameLabel: { ...NAME_LABEL, content: "Lisbon\nPortugal", style: { ...NAME_LABEL.style, font: "montserrat", color: "#ffffff", background: "#0f172a", backgroundOpacity: 0.6 } },
    outro: { content: "See you on the next trip", style: { font: "dancing", size: 0.08, weight: 700 }, y: 0.45, animIn: "fade", sticker: { id: "anim-rocket", x: 0.5, y: 0.62, width: 0.1 } },
    swatch: ["#0ea5e9", "#f59e0b"],
  },
  {
    id: "podcast",
    label: "Podcast clip",
    hint: "Soft look, crossfades, a quote up top and the guest's name",
    filter: "soft",
    transition: "crossfade",
    title: { content: "“The best advice I ever got”", style: { font: "playfair", size: 0.055, weight: 400, italic: true, lineHeight: 1.3, background: "#000000", backgroundOpacity: 0.5, shadow: false }, y: 0.16, animIn: "fade", animOut: "fade" },
    nameLabel: { ...NAME_LABEL, content: "Guest Name\nWhat they do", style: { ...NAME_LABEL.style, font: "poppins", color: "#ffffff", background: "#0f172a", backgroundOpacity: 0.7 } },
    outro: { content: "Full episode: link in bio", style: { font: "poppins", size: 0.05, weight: 900, background: "#0f172a", backgroundOpacity: 0.8, shadow: false }, y: 0.5, animIn: "slideup", sticker: { id: "anim-point", x: 0.5, y: 0.64, width: 0.1 } },
    swatch: ["#a855f7", "#0f172a"],
  },
];

const textLayer = (id: string, start: number, end: number, part: TextPart): Overlay => ({
  id,
  start,
  end,
  x: part.style.align === "left" ? 0.3 : 0.5,
  y: part.y,
  width: 0.8,
  rotation: 0,
  opacity: 1,
  animIn: part.animIn ?? "fade",
  animOut: part.animOut ?? "fade",
  ...(part.loop ? { loop: part.loop } : {}),
  hidden: false,
  locked: false,
  kind: "text",
  text: { ...BASE_TEXT, ...part.style, content: part.content },
});

/** `template` applied to `project`, whose timeline is `total` seconds long.
 * `ids(prefix)` makes new ids; the template's own layers and effects get
 * TEMPLATE_PREFIX ids, and any from an earlier template are replaced. */
export function applyTemplate(project: Project, total: number, t: ProjectTemplate, ids: (prefix: string) => string): Project {
  const own = (id: string) => id.startsWith(`${TEMPLATE_PREFIX}_`);
  const id = () => ids(TEMPLATE_PREFIX);
  const n = project.clips.length;
  const clips = project.clips.map((c, i) => {
    const len = (c.end - c.start) / (c.speed || 1);
    const next = project.clips[i + 1];
    const nextLen = next ? (next.end - next.start) / (next.speed || 1) : 0;
    const transition = t.transition && i < n - 1 ? { type: t.transition, duration: Math.round(Math.min(0.5, len / 4, nextLen / 4) * 1000) / 1000 } : null;
    return {
      ...c,
      look: { ...c.look, filter: t.filter, intensity: t.intensity ?? 100 },
      transition: transition && transition.duration >= 0.1 ? transition : null,
    };
  });

  const overlays: Overlay[] = [];
  const titleEnd = t.title ? Math.min(total, 3) : 0;
  if (t.title && total > 0.5) overlays.push(textLayer(id(), 0, titleEnd, t.title));
  const outroLen = Math.min(3, total / 3);
  const outroStart = total - outroLen;
  if (t.nameLabel && total > titleEnd + 2) {
    const start = titleEnd + 0.3;
    overlays.push(textLayer(id(), start, Math.min(start + 4, t.outro ? Math.max(start + 1.5, outroStart - 0.2) : total), t.nameLabel));
  }
  if (t.outro && total >= 4) {
    overlays.push(textLayer(id(), outroStart, total, t.outro));
    const s = t.outro.sticker;
    if (s)
      overlays.push({
        id: id(),
        start: outroStart + 0.2,
        end: total,
        x: s.x,
        y: s.y,
        width: s.width,
        rotation: 0,
        opacity: 1,
        animIn: "pop",
        animOut: "none",
        hidden: false,
        locked: false,
        kind: "sticker",
        stickerId: s.id,
      });
  }
  // Animated stickers bring their motion along (stickers.ts ANIMATED).
  const withLoops = overlays.map((o) => {
    const loop = o.kind === "sticker" ? getStickerDef(o.stickerId)?.loop : undefined;
    return loop ? { ...o, loop } : o;
  });

  const effects: EffectClip[] = (t.effects ?? [])
    .map((e) => {
      const seconds = Math.min(e.seconds ?? total, total);
      const [start, end] = e.at === "all" ? [0, total] : e.at === "start" ? [0, seconds] : [total - seconds, total];
      return { id: id(), type: e.type, start, end, intensity: e.intensity };
    })
    .filter((e) => e.end - e.start >= 0.1);

  return {
    ...project,
    clips,
    overlays: [...project.overlays.filter((o) => !own(o.id)), ...withLoops],
    effects: [...project.effects.filter((e) => !own(e.id)), ...effects],
    ...(t.aspect ? { canvas: { ...project.canvas, aspect: t.aspect, fit: "fill" as const } } : {}),
  };
}
