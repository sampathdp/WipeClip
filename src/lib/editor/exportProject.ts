import { toneActive, toneWire } from "./voiceTone";
import { envelopeWire } from "./envelope";
import { exportEditorProject, type RenderedFile, type RenderProgress, type Resolution } from "@/lib/toolsApi";
import { loadRaster, rasterKey } from "./rasters";
import { overlayWidth } from "./textRaster";
import { canvasSize, layout, videoBox } from "./timeline";
import { layerMaskBlob, shapeMaskBlob } from "./shapeMask";
import { FRAME_PAD, frameActive, frameBlobs } from "./layerFrame";
import { isCropped, layerAspect } from "./layerGeometry";
import { lookTables } from "./wheels";
import { EXPORT_LUT_SIZE, loadLut, resampleLut } from "./lut";
import { sourceFile } from "./sourceFile";
import { cameraPayload, pointerRows } from "./focusExport";
import { maskRows } from "./masks";
import { RING_SPRITE_R, pointerSprites } from "./pointerDraw";
import type { Clip, MediaSource, Overlay, Project } from "./types";
import type { Tier } from "@/lib/entitlements";
import { sourceInput } from "./sourceFile";
import { clipKeyTimeToLocal, expandCustomEases } from "./keyframes";
import { clipSoundWire } from "./clipSound";
import { clipLookWire, effectMixWire } from "./strength";
import { activeRamp, rampSegments } from "./speed";
import { clipMatteUnsupported, ensureMatte, fullMatte, matteUnsupported } from "./matte";
import { IS_DESKTOP } from "../platform/env";
import { cleanGain, clipMixVolume, masterGainDb, partFades, playedSourceId, smoothCutsOn } from "./mix";

/** What file the export makes: an MP4 (at a quality and, optionally, a
 * frame rate), an animated GIF, or the sound alone (M4A). */
export interface ExportOutput {
  format: "mp4" | "gif" | "audio" | "webm" | "hevc" | "prores";
  quality: "standard" | "high" | "max";
  /** Frames per second; null = the original's. */
  fps: number | null;
}

export const DEFAULT_OUTPUT: ExportOutput = { format: "mp4", quality: "standard", fps: null };

export const OUTPUT_EXT: Record<ExportOutput["format"], string> = { mp4: "mp4", gif: "gif", audio: "m4a", webm: "webm", hevc: "mp4", prores: "mov" };
/** Formats with a picture at a chosen quality (the others: GIF, audio). */
export const VIDEO_OUTPUTS: ReadonlySet<ExportOutput["format"]> = new Set(["mp4", "webm", "hevc", "prores"]);

/** Serializes the project into the backend's export payload (see
 * api_video_export in backend/app/main.py):
 *  - `sources`: videos, original first (it sets frame rate and canvas
 *    size); only ones a clip or an extracted-audio track uses are sent.
 *  - `overlays`: one PNG per distinct sticker/text/image raster - the same
 *    PNGs the preview draws - referenced by index. Video layers reference a
 *    source video instead.
 *  - `audios`: uploaded audio files.
 *  - `background`: the canvas background image, if one is set.
 * Hidden layers and muted audio are left out entirely.
 *
 * Focus zooms travel as per-clip `camera` rows and pointer effects as
 * `pointer` (rows + sprite PNGs in `overlays`), both evaluated here with
 * the preview's own functions (focusExport.ts).
 */
export async function exportProject(
  project: Project,
  sources: Record<string, MediaSource>,
  originalId: string,
  resolution: Resolution,
  signal?: AbortSignal,
  onProgress?: (p: RenderProgress) => void,
  output: ExportOutput = DEFAULT_OUTPUT,
  /** Desktop: leave the result on disk (a RenderedFile). */
  keep = false,
  /** A paid tier unlocked for this export with AI credits. */
  unlock?: Exclude<Tier, "free">
): Promise<Blob | RenderedFile> {
  const original = sources[originalId];
  const canvas = canvasSize(project.canvas.aspect, original.width, original.height);

  const sourceIds = [originalId];
  const addSourceRef = (id: string) => {
    if (!sourceIds.includes(id)) sourceIds.push(id);
    return sourceIds.indexOf(id);
  };
  for (const clip of project.clips) addSourceRef(clip.sourceId);

  const overlays = project.overlays.filter((o) => !o.hidden);
  // Raster key -> index in imageBlobs (which also holds mask PNGs).
  const imageIndex = new Map<string, number>();
  const imageBlobs: Blob[] = [];
  const overlayPayload = [];
  for (const o of overlays) {
    if (o.kind === "video") {
      // Sent as a source video; the backend plays it (and its sound) itself.
      if (!sources[o.sourceId]) continue;
      // The box's proportions in canvas pixels (cropped, or stretched): the
      // mask and the frame are drawn for it, as the preview draws them.
      const boxAspect = layerAspect(o, sources[o.sourceId]);
      const mask = await layerMaskBlob(o.mask, o.frame?.radius ?? 0, boxAspect);
      const art = frameActive(o.frame) ? await frameBlobs(o.frame, boxAspect) : null;
      overlayPayload.push({
        video: addSourceRef(o.sourceId),
        offset: round(o.offset),
        volume: o.volume,
        start: round(o.start),
        end: round(o.end),
        x: o.x,
        y: o.y,
        width: o.width,
        rotation: o.rotation,
        opacity: o.opacity,
        animIn: o.animIn,
        animOut: o.animOut,
        ...(o.loop && o.loop !== "none" ? { loop: o.loop } : {}),
        ...blendKey(o),
        ...(o.key ? { key: o.key } : {}),
        ...(await mattePayload(o, sources, imageBlobs, addSourceRef)),
        ...overlayKeyframes(o),
        ...planHints(o),
        // Shape mask and rounded corners as one PNG at the box's proportions.
        ...(mask ? { mask: imageBlobs.push(mask) - 1 } : {}),
        ...(o.crop && isCropped(o.crop) ? { crop: o.crop } : {}),
        ...(o.aspect ? { aspect: o.aspect } : {}),
        // Shadow under the picture, border over it (layerFrame.ts).
        ...(art && (art.under || art.over)
          ? {
              frame: {
                ...(art.under ? { under: imageBlobs.push(art.under) - 1, pad: FRAME_PAD } : {}),
                ...(art.over ? { over: imageBlobs.push(art.over) - 1 } : {}),
              },
            }
          : {}),
      });
      continue;
    }
    const key = rasterKey(o);
    const raster = await loadRaster(o, sources);
    if (!imageIndex.has(key)) imageIndex.set(key, imageBlobs.push(await fitForExport(raster.blob)) - 1);
    overlayPayload.push({
      image: imageIndex.get(key)!,
      start: round(o.start),
      end: round(o.end),
      x: o.x,
      y: o.y,
      width: overlayWidth(o, raster, canvas),
      rotation: o.rotation,
      opacity: o.opacity,
      animIn: o.animIn,
      animOut: o.animOut,
      ...(o.loop && o.loop !== "none" ? { loop: o.loop } : {}),
      // Keyed images arrive already keyed (rasters.ts), so only the blend goes.
      ...blendKey(o),
      ...planHints(o),
      // Animated text: the PNG is a grid of states (textAnim.ts).
      ...(raster.sprite
        ? {
            sprite: {
              cols: raster.sprite.cols,
              rows: raster.sprite.rows,
              times: raster.sprite.times.map((t) => round(o.start + t)),
              ...(raster.sprite.cells ? { cells: raster.sprite.cells } : {}),
            },
          }
        : {}),
      ...overlayKeyframes(o),
    });
  }

  const audioIds: string[] = [];
  const audioPayload = [];
  for (const a of project.audio) {
    if (a.muted || a.volume === 0) continue;
    // The cleaned copy unless bypassed (mix.ts), like the preview plays.
    const src = sources[playedSourceId(a, sources)];
    if (!src) continue;
    const ref =
      src.kind === "audio"
        ? { audio: audioIds.includes(src.id) ? audioIds.indexOf(src.id) : audioIds.push(src.id) - 1 }
        : { video: addSourceRef(src.id) };
    audioPayload.push({
      ...ref,
      start: round(a.start),
      offset: round(a.offset),
      duration: round(a.duration),
      // A repaired copy plays at its make-up gain (mix.ts cleanGain).
      volume: Math.round(a.volume * cleanGain(a) * 10000) / 10000,
      // Smooth cuts: at least a few ms of fade at each edge (mix.ts).
      ...partFades(a, smoothCutsOn(project)),
      ...(a.duck && a.duck.amount > 0 && a.duck.regions.length ? { duck: a.duck } : {}),
      ...(a.voice && a.voice !== "none" ? { voice: a.voice } : {}),
      ...(toneActive(a.tone) ? { tone: toneWire(a.tone) } : {}),
      ...(envelopeWire(a) ? { envelope: envelopeWire(a) } : {}),
      ...(a.breaths?.length ? { breaths: a.breaths } : {}),
      // For the plan check only (entitlements.ts dubSeconds); the renderer ignores it.
      ...(a.dub ? { dub: true } : {}),
    });
  }

  // Imported LUTs, resampled small enough for the project data.
  const luts = new Map<string, { size: number; data: number[] }>();
  for (const c of project.clips) {
    const ref = c.look.lut;
    const src = ref ? sources[ref.sourceId] : undefined;
    if (!ref || !src || luts.has(src.id)) continue;
    const lut = resampleLut(await loadLut(src.id, () => sourceFile(src)), EXPORT_LUT_SIZE);
    luts.set(src.id, { size: lut.size, data: Array.from(lut.data, (v) => Math.round(v * 10000) / 10000) });
  }

  // Clip shape masks as PNGs at their boxes' proportions.
  const clipMasks: (number | undefined)[] = [];
  for (const c of project.clips) {
    const src = sources[c.sourceId];
    if (!c.mask || !src) {
      clipMasks.push(undefined);
      continue;
    }
    const box = videoBox(c, src, canvas, project.canvas);
    clipMasks.push(imageBlobs.push(await shapeMaskBlob(c.mask, (box.w * canvas.width) / Math.max(1, box.h * canvas.height))) - 1);
  }

  const bg = project.canvas.background;
  const bgSource = bg.type === "image" ? sources[bg.sourceId] : undefined;

  const lay = layout(project, original.fps);
  const camera = cameraPayload(project, lay, sources, canvas);
  // Background removal on main clips: their matted files (made now if not yet).
  const clipMattes = await Promise.all(project.clips.map((c, i) => clipMattePayload(c, sources, !!camera[i])));
  const rows = pointerRows(project, lay, sources, canvas);
  // Privacy masks: the rectangles the preview draws, per frame where they move.
  const masks = (project.masks ?? [])
    .filter((m) => m.enabled && m.end > m.start)
    .map((m) => ({ m, rows: maskRows(m, lay, project, sources, canvas) }))
    .filter(({ rows }) => rows.some((r) => r[3] > 0 && r[4] > 0))
    .map(({ m, rows }) => ({ mode: m.mode, start: round(m.start), end: round(m.end), strength: m.strength, color: m.color, rows }));
  let pointer = null;
  if (rows && project.pointer) {
    const sprites = await pointerSprites(project.pointer, canvas.height, rows.cursorUsed, rows.cursorScale);
    const addImage = (blob: Blob) => imageBlobs.push(blob) - 1;
    pointer = {
      cursor: sprites.cursor
        ? {
            image: addImage(sprites.cursor.blob),
            // Sizes as fractions of the canvas height; hotspot as fractions of the sprite.
            width: sprites.cursor.width / canvas.height,
            height: sprites.cursor.height / canvas.height,
            hotX: sprites.cursor.hotX / sprites.cursor.width,
            hotY: sprites.cursor.hotY / sprites.cursor.height,
          }
        : null,
      rings: rows.ringsUsed ? sprites.rings.map((r) => ({ image: addImage(r.blob), size: r.size / RING_SPRITE_R })) : [],
      cursorRows: rows.cursor,
      ringRows: rows.rings,
    };
  }

  const payload = {
    canvas: {
      aspect: project.canvas.aspect,
      fit: project.canvas.fit,
      ...(project.canvas.frame ? { frame: project.canvas.frame } : {}),
      background: {
        type: bg.type === "image" && !bgSource ? "color" : bg.type,
        color: bg.type === "color" || bg.type === "gradient" ? bg.color : "#000000",
        color2: bg.type === "gradient" ? bg.color2 : "#000000",
      },
    },
    clips: project.clips.map((c, i) => ({
      source: sourceIds.indexOf(c.sourceId),
      start: round(c.start),
      end: round(c.end),
      freeze: c.freeze === null ? null : round(c.freeze),
      reverse: c.reverse,
      crop: c.crop,
      transition: c.transition ? { type: c.transition.type, duration: c.transition.duration } : null,
      speed: c.speed,
      volume: clipMixVolume(project, c),
      transform: c.transform,
      look: {
        filter: c.look.filter,
        intensity: c.look.intensity,
        adjust: c.look.adjust,
        // Curves as sampled tables, the LUT as its data (look.py bakes both).
        ...(lookTables(c.look) ? { curve: lookTables(c.look) } : {}),
        ...(c.look.lut && luts.has(c.look.lut.sourceId) && c.look.lut.intensity > 0
          ? { lut: { ...luts.get(c.look.lut.sourceId)!, intensity: c.look.lut.intensity } }
          : {}),
      },
      ...(camera[i] ? { camera: camera[i] } : {}),
      ...clipKeyframes(c),
      ...(clipMasks[i] !== undefined ? { mask: clipMasks[i], maskStyle: { shape: c.mask!.shape, invert: c.mask!.invert } } : {}),
      ...(c.stabilize && c.freeze === null ? { stabilize: c.stabilize } : {}),
      ...(c.denoise ? { denoise: c.denoise } : {}),
      ...(c.smoothSlow && c.freeze === null && (c.speed < 1 || (activeRamp(c) ?? []).some((v) => v < 1)) ? { smoothSlow: true } : {}),
      ...(c.smoothSkin ? { smoothSkin: c.smoothSkin } : {}),
      // Speed curve as its constant-speed pieces (speed.ts).
      ...(activeRamp(c) ? { ramp: rampSegments(activeRamp(c)!) } : {}),
      // Its own sound's fades and volume curve (clipSound.ts).
      ...(lay.clips[i] ? clipSoundWire(lay.clips[i]) : {}),
      // Its look's strength over time (strength.ts).
      ...(lay.clips[i] && clipLookWire(lay.clips[i]) ? { lookMix: clipLookWire(lay.clips[i]) } : {}),
      ...clipMattes[i],
    })),
    overlays: overlayPayload,
    audio: audioPayload,
    effects: project.effects.map((e) => ({
      type: e.type,
      start: round(e.start),
      end: round(e.end),
      intensity: e.intensity,
      ...(effectMixWire(e) ? { mix: effectMixWire(e) } : {}),
      ...(e.type === "adjust" && e.look
        ? {
            look: {
              filter: e.look.filter,
              intensity: e.look.intensity,
              adjust: e.look.adjust,
              ...(lookTables(e.look) ? { curve: lookTables(e.look) } : {}),
            },
          }
        : {}),
    })),
    ...(pointer ? { pointer } : {}),
    ...(masks.length ? { masks } : {}),
    // Screen recordings are variable frame rate: the server's probe would
    // see their average (often ~15 fps) instead of the capture rate the
    // preview, zooms and click rings run at.
    ...(output.fps ? { fps: output.fps } : original.recording && lay.fps > 0 ? { fps: lay.fps } : {}),
    format: output.format,
    quality: output.quality,
    fpsChosen: output.fps !== null,
    // Loudness normalization (loudness.ts), the same gain the preview plays.
    ...(masterGainDb(project) ? { masterGain: masterGainDb(project) } : {}),
  };

  return exportEditorProject(
    payload,
    sourceIds.map((id) => sourceInput(sources[id])),
    imageBlobs,
    audioIds.map((id) => sourceInput(sources[id])),
    bgSource?.file ? new File([await fitForExport(bgSource.file)], bgSource.file.name) : null,
    resolution,
    signal,
    onProgress,
    keep,
    unlock
  );
}

/** Webcam background removal (matte.ts): the matted file the preview draws
 * from (made now if it isn't yet) and the background, sent as an image or
 * a source video. A background that's gone exports clear, as the preview
 * shows it. Layers it can't run on (not a disk video, the website) export
 * their original picture, as the preview shows them. */
async function mattePayload(o: Overlay & { kind: "video" }, sources: Record<string, MediaSource>, imageBlobs: Blob[], addSourceRef: (id: string) => number) {
  const src = sources[o.sourceId];
  if (!o.matte || matteUnsupported(src, IS_DESKTOP)) return {};
  const m = fullMatte(o.matte);
  const { path } = await ensureMatte(src, m.detail);
  const bg = m.bgSourceId ? sources[m.bgSourceId] : undefined;
  let mode = m.mode;
  let bgRef = {};
  if (mode === "image" && bg?.kind === "image") bgRef = { image: imageBlobs.push(await fitForExport(await sourceFile(bg))) - 1 };
  else if (mode === "video" && bg && bg.duration > 0) bgRef = { video: addSourceRef(bg.id) };
  else if (mode === "image" || mode === "video") mode = "remove";
  return {
    matte: { mode, path, edge: m.edge, soft: m.soft, blur: m.blur, fit: m.fit, x: m.x, y: m.y, scale: m.scale, loop: m.loop, ...bgRef },
  };
}

/** Background removal on a main clip (matte.ts): its matted file and the
 * mask settings. Clips it can't run on (the website, focus-zoomed clips)
 * export their original picture, as the preview shows them. */
async function clipMattePayload(c: Clip, sources: Record<string, MediaSource>, zoomed: boolean) {
  const src = sources[c.sourceId];
  if (!c.matte || clipMatteUnsupported(c, src, IS_DESKTOP, zoomed)) return {};
  const m = fullMatte(c.matte);
  if (m.mode !== "remove" && m.mode !== "blur") return {};
  const { path } = await ensureMatte(src, m.detail);
  return { matte: { mode: m.mode, path, edge: m.edge, soft: m.soft, blur: m.blur } };
}

/** Layer keyframes in timeline seconds. */
function overlayKeyframes(o: Overlay) {
  if (!o.keyframes?.length) return {};
  return { keyframes: expandCustomEases(o.keyframes).map((k) => ({ ...k, t: round(o.start + k.t) })) };
}

const MIRROR_EASE = { linear: "linear", smooth: "smooth", in: "out", out: "in", custom: "linear" } as const;

/** Clip keyframes in clip-local seconds (the export's clip time). A
 * reversed clip plays them backwards: the curve between two keyframes then
 * runs from the later one, mirrored. */
function clipKeyframes(c: Clip) {
  if (!c.keyframes?.length) return {};
  let kfs = expandCustomEases(c.keyframes).map((k) => ({ t: round(clipKeyTimeToLocal(c, k.t)), x: k.x, y: k.y, scale: k.scale, rotation: k.rotation, ease: k.ease }));
  if (c.reverse && c.freeze === null) {
    kfs = kfs.reverse().map((k, i, all) => ({ ...k, ease: i + 1 < all.length ? MIRROR_EASE[all[i + 1].ease] : k.ease }));
  }
  return { keyframes: kfs };
}

/** What the plan check (entitlements.ts premiumFeaturesUsed) can't read
 * from the rendered layer: its mask's shape, a keyed image, the text
 * animation and an uploaded font. The backend ignores these. */
function planHints(o: Overlay) {
  return {
    ...(o.mask ? { maskStyle: { shape: o.mask.shape, invert: o.mask.invert } } : {}),
    ...(o.kind === "image" && o.key ? { keyed: true } : {}),
    ...(o.kind === "text" && o.text.anim && o.text.anim !== "none" ? { textAnim: o.text.anim } : {}),
    ...(o.kind === "text" && o.text.font.startsWith("src:") ? { customFont: true } : {}),
  };
}

function blendKey(o: Overlay): { blend?: string } {
  return o.blend && o.blend !== "normal" ? { blend: o.blend } : {};
}

/** Largest image side the export takes (EDITOR_MAX_STICKER_DIMENSION in
 * backend/app/config.py), the same cap as animated text's sheets (textAnim.ts). */
const EXPORT_IMAGE_MAX = 2048;

/** `blob`, scaled down to fit EXPORT_IMAGE_MAX if it's larger. Caption and
 * text lines are drawn at a 160 px font, so a long line is 2000-3500 px wide
 * and the export refused it ("An image has an unsupported size"); the layer
 * is drawn at most canvas-wide anyway. Same proportions, so it is placed and
 * sized exactly as before (overlayWidth). */
async function fitForExport(blob: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(blob);
  try {
    const f = EXPORT_IMAGE_MAX / Math.max(bitmap.width, bitmap.height);
    if (f >= 1) return blob;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(2, Math.round(bitmap.width * f));
    canvas.height = Math.max(2, Math.round(bitmap.height * f));
    const ctx = canvas.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not prepare an image for export"))), "image/png")
    );
  } finally {
    bitmap.close();
  }
}

function round(n: number) {
  return Math.round(n * 1000) / 1000;
}
