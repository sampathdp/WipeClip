"use client";

import { useShortcutKeys } from "@/lib/platform/keys";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { CREATOR_PRESETS, type CreatorPresetId } from "@/lib/editor/creatorPresets";
import { useClockTime, type Clock } from "@/lib/editor/clock";
import { voiceoverSupported } from "@/lib/editor/voiceover";
import { DEFAULT_KEY } from "@/lib/editor/chromaKey";
import { CLIP_MATTE_MODES, DEFAULT_MATTE, MATTE_MODE_LABELS, fullMatte, type MatteJob } from "@/lib/editor/matte";
import { DEFAULT_BEZIER, EASE_LABELS, KEYFRAME_SNAP, clipTransformAt, cubicBezier, keyframeAt, upsertKeyframe, type KeyValues } from "@/lib/editor/keyframes";
import { FILTERS, FILTER_ORDER } from "@/lib/editor/look";
import { getStickerDef } from "@/lib/editor/stickers";
import { DEFAULT_TEXT, TEXT_FONTS, TEXT_TEMPLATES, rasterizeText, type TextTemplateGroup } from "@/lib/editor/textRaster";
import {
  ANIM_IN_LABELS,
  ANIM_OUT_LABELS,
  CANVAS_PRESETS,
  EFFECT_LABELS,
  MAX_REVERSE_SECONDS,
  SPEEDS,
  MIN_SPEED,
  MAX_SPEED,
  formatTime,
  LOOPS,
} from "@/lib/editor/timeline";
import {
  FULL_CROP,
  NEUTRAL_ADJUST,
  DEFAULT_LOOK,
  type Adjustments,
  type AnimIn,
  type AnimOut,
  type AudioClip,
  type BlendMode,
  type CamLayout,
  type Canvas,
  type CanvasAspect,
  type CanvasFrame,
  type Clip,
  type Crop,
  type Curves,
  type EffectClip,
  type EffectType,
  type Keyframe,
  type KeyframeEase,
  type ColorWheel,
  type ColorWheels,
  type Look,
  type LoopAnim,
  type MediaSource,
  type Overlay,
  type ShapeMask,
  type ShapeStyle,
  type TextAnim,
  type TextStyle,
  type TonePreset,
  type VoiceFx,
  type VoiceTone,
  type WebcamMatte,
} from "@/lib/editor/types";
import { gainLabel } from "@/lib/editor/envelope";
import { NEUTRAL_TONE, TONE_MAX_DB, TONE_PRESETS, TONE_PRESET_ORDER, editTone, presetTone, toneActive } from "@/lib/editor/voiceTone";
import { TEXT_ANIM_LABELS } from "@/lib/editor/textAnim";
import { NEUTRAL_WHEEL, NEUTRAL_WHEELS, WHEEL_KEYS, WHEEL_LABELS, wheelHue, wheelsActive } from "@/lib/editor/wheels";
import { DEFAULT_DUCK_AMOUNT } from "@/lib/editor/ducking";
import { VOICE_FX_LABELS } from "@/lib/editor/voiceFx";
import { SFX, type SfxDef } from "@/lib/editor/sfx";
import { BEAT_EVERY_LABELS, type BeatEvery } from "@/lib/editor/beatSync";
import { MAX_MUSIC_SECONDS, MIN_MUSIC_SECONDS, MUSIC_STYLES, type MusicStyle } from "@/lib/editor/musicGen";
import { DEFAULT_MASK, MASK_LABELS } from "@/lib/editor/shapeMask";
import { CAM_CORNER_LABELS, CAM_SHAPE_LABELS, DEFAULT_CAM_LAYOUT } from "@/lib/editor/webcamLayout";
import { DEFAULT_CURVES, IDENTITY_CURVE, curveFn, isIdentityCurve } from "@/lib/editor/curves";
import { MAX_RAMP_SPEED, MIN_RAMP_SPEED, RAMP_PRESETS, clipTimelineLength } from "@/lib/editor/speed";
import {
  CAPTION_POSITIONS,
  CAPTION_STYLES,
  captionText,
  captionUpper,
  setSpeechCudaWanted,
  speechCudaWanted,
  type CaptionLook,
  type CaptionStyleId,
} from "@/lib/editor/captions";
import { SHAPE_LABELS } from "@/lib/editor/shapes";
import { isPremiumEffect, isPremiumFilter } from "@/lib/entitlements";
import GradeFilter from "./GradeFilter";
import PremiumBadge from "./PremiumBadge";
import { ActionButton, Field, Hint, IconAction, InfoTip, PanelShell, PanelTabs, SecondsInput, Section, Toggle, type ClipSection } from "./Inspector";
import { CopyIcon, DownloadIcon, DuplicateIcon, EyeIcon, EyeOffIcon, FilterIcon, LayersIcon, LockIcon, MicIcon, MusicIcon, PasteIcon, SparkleIcon, SpeechIcon, SplitIcon, TrashIcon, UnlockIcon, UploadIcon } from "./icons";
import { ArrangeBar, LayerFrameSection, LayerTransformSection, type ArrangeControls, type LayerEdit } from "./LayerPanels";
import type { Size } from "@/lib/editor/layerGeometry";

/** Brackets a continuous control (slider drag, color picker) as one undo step. */
export interface Gesture {
  onGestureStart: () => void;
  onGestureEnd: () => void;
}

const inputCls =
  "w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground focus:border-accent-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-2/40";

/** Whether the user's plan leaves out premium tools - set by the editor
 * around its panel, read by the premium markers below. */
export const PremiumLocked = createContext(false);

/** Crown after a premium tool's title, for plans that don't include it. */
function ProTag() {
  return useContext(PremiumLocked) ? <PremiumBadge className="ml-1.5 inline-flex align-middle" /> : null;
}

/** A label marked premium (for <option>s and plain-text labels). */
function useProLabel() {
  const locked = useContext(PremiumLocked);
  return (label: string, premium = true) => (locked && premium ? `${label} · Premium` : label);
}

/** Longest stretch the voice separator takes at once (audio_clean.MAX_HEAVY_SECONDS). */
const SEPARATE_MINUTES = 30;

/** One-line explainer under a premium item the user's plan doesn't include. */
export function PremiumNote() {
  return (
    <p className="mt-3 flex items-center gap-1.5 text-[11px] text-muted">
      <PremiumBadge className="shrink-0" />
      <span>
        Premium items are free to try. Export them with{" "}
        <a href="/pricing" target="_blank" rel="noopener" className="font-semibold text-accent underline">
          any paid plan
        </a>
        .
      </span>
    </p>
  );
}

export function SliderField({
  label,
  value,
  min,
  max,
  step = 1,
  neutral,
  format = (v) => String(Math.round(v)),
  onChange,
  gesture,
  hideLabel = false,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  neutral?: number;
  format?: (v: number) => string;
  onChange: (v: number) => void;
  gesture: Gesture;
  /** The label is only read out (the row already names it). */
  hideLabel?: boolean;
}) {
  const changed = neutral !== undefined && value !== neutral;
  // One line: label, slider, value. A changed value is a button that resets it.
  return (
    <div className="flex items-center gap-2.5 text-xs">
      {!hideLabel && (
        <span className="line-clamp-2 w-[5.5rem] shrink-0 font-medium leading-tight text-foreground" title={label}>
          {label}
        </span>
      )}
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={label}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerDown={gesture.onGestureStart}
        onPointerUp={gesture.onGestureEnd}
        onPointerCancel={gesture.onGestureEnd}
        className="h-4 min-w-0 flex-1 cursor-pointer accent-[var(--accent)]"
      />
      {changed ? (
        <button
          type="button"
          onClick={() => onChange(neutral)}
          title={`Reset to ${format(neutral)}`}
          aria-label={`Reset ${label}`}
          className="min-w-10 shrink-0 rounded px-1 text-right font-mono text-[11px] text-accent hover:bg-accent/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-2 dark:text-accent-light"
        >
          {format(value)}
        </button>
      ) : (
        <span className="min-w-10 shrink-0 px-1 text-right font-mono text-[11px] text-muted">{format(value)}</span>
      )}
    </div>
  );
}

function ColorField({ label, value, onChange, gesture }: { label: string; value: string; onChange: (v: string) => void; gesture: Gesture }) {
  return (
    <label className="flex items-center justify-between gap-2 text-xs font-medium text-foreground">
      {label}
      <input
        type="color"
        value={value}
        onFocus={gesture.onGestureStart}
        onBlur={gesture.onGestureEnd}
        onChange={(e) => onChange(e.target.value)}
        className="h-8 w-12 cursor-pointer rounded border border-border bg-surface"
      />
    </label>
  );
}

function Chips<T extends string | number>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={`rounded-md border px-2.5 py-1 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-2 ${
            o.value === value ? "border-accent/60 bg-accent/15 text-foreground" : "border-border bg-surface text-muted hover:text-foreground"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

// --- Clip: speed, volume, reverse, crop, transform, look shortcut ----------

const CROP_RATIOS: { key: string; label: string; ar: number | null }[] = [
  { key: "none", label: "None", ar: null },
  { key: "1:1", label: "1:1", ar: 1 },
  { key: "9:16", label: "9:16", ar: 9 / 16 },
  { key: "16:9", label: "16:9", ar: 16 / 9 },
  { key: "4:5", label: "4:5", ar: 4 / 5 },
  { key: "4:3", label: "4:3", ar: 4 / 3 },
];
const MIN_CROP = 0.1; // smallest kept fraction of either side

/** Largest centered crop of a `srcAr` frame with aspect `ar`. */
function centerCrop(srcAr: number, ar: number | null): Crop {
  if (ar === null) return FULL_CROP;
  const w = ar < srcAr ? ar / srcAr : 1;
  const h = ar < srcAr ? 1 : srcAr / ar;
  return { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
}

const sameCrop = (a: Crop, b: Crop) =>
  Math.abs(a.x - b.x) < 1e-3 && Math.abs(a.y - b.y) < 1e-3 && Math.abs(a.w - b.w) < 1e-3 && Math.abs(a.h - b.h) < 1e-3;

function CropSection({ crop, source, onChange, gesture }: { crop: Crop; source: MediaSource; onChange: (c: Crop) => void; gesture: Gesture }) {
  const srcAr = source.width / Math.max(1, source.height);
  const preset = CROP_RATIOS.find((r) => sameCrop(crop, centerCrop(srcAr, r.ar)))?.key ?? "custom";
  const right = 1 - crop.x - crop.w;
  const bottom = 1 - crop.y - crop.h;
  const pct = (v: number) => `${v}%`;
  const sides: { label: string; value: number; set: (v: number) => Crop }[] = [
    { label: "Left", value: crop.x, set: (v) => ({ ...crop, x: Math.min(v, 1 - right - MIN_CROP), w: 1 - Math.min(v, 1 - right - MIN_CROP) - right }) },
    { label: "Right", value: right, set: (v) => ({ ...crop, w: 1 - crop.x - Math.min(v, 1 - crop.x - MIN_CROP) }) },
    { label: "Top", value: crop.y, set: (v) => ({ ...crop, y: Math.min(v, 1 - bottom - MIN_CROP), h: 1 - Math.min(v, 1 - bottom - MIN_CROP) - bottom }) },
    { label: "Bottom", value: bottom, set: (v) => ({ ...crop, h: 1 - crop.y - Math.min(v, 1 - crop.y - MIN_CROP) }) },
  ];
  return (
    <Section title="Crop" defaultOpen={preset !== "none"}>
      <Chips
        label="Crop ratio"
        value={preset}
        onChange={(key) => onChange(centerCrop(srcAr, CROP_RATIOS.find((r) => r.key === key)?.ar ?? null))}
        options={[...CROP_RATIOS.map((r) => ({ value: r.key, label: r.label })), ...(preset === "custom" ? [{ value: "custom", label: "Custom" }] : [])]}
      />
      {sides.map((s) => (
        <SliderField
          key={s.label}
          label={s.label}
          value={Math.round(s.value * 100)}
          min={0}
          max={90}
          neutral={0}
          format={pct}
          onChange={(v) => onChange(s.set(v / 100))}
          gesture={gesture}
        />
      ))}
    </Section>
  );
}

export function ClipExtras({
  section,
  clip,
  source,
  onChange,
  onExtractAudio,
  onCleanAudio,
  onOpenLook,
  gesture,
  keys,
  attrs,
  onLift,
  background,
}: {
  /** Moves the clip onto a video layer row above the main track. */
  onLift?: () => void;
  /** Background removal behind people (matte.ts); absent = not offered. */
  background?: MatteControls;
  /** Which tab of the clip panel to render. */
  section: ClipSection;
  /** Copy this clip's look and settings / paste copied ones here or on every clip. */
  attrs: { onCopy: () => void; onPaste?: () => void; onPasteAll?: () => void };
  clip: Clip;
  source: MediaSource;
  onChange: (patch: Partial<Clip>) => void;
  onExtractAudio: () => void;
  /** Desktop only: noise reduction and levelling on the local engine. */
  onCleanAudio?: () => void;
  onOpenLook: () => void;
  gesture: Gesture;
  keys: KeyframeControls;
}) {
  const frozen = clip.freeze !== null;
  const tooLongToReverse = clip.end - clip.start > MAX_REVERSE_SECONDS + 1e-6;
  if (section === "basics") {
    return (
      <Section title="Look & settings">
        <ActionButton onClick={onOpenLook}>
          <FilterIcon width={14} height={14} /> Filters &amp; adjustments
        </ActionButton>
        <div className="flex flex-wrap items-center gap-1.5">
          <ActionButton onClick={attrs.onCopy} title="Copy this clip's filters, adjustments, LUT, curves, position, mask, speed and volume">
            <CopyIcon width={14} height={14} /> Copy settings
          </ActionButton>
          {attrs.onPaste && <ActionButton onClick={attrs.onPaste}>Paste</ActionButton>}
          {attrs.onPasteAll && <ActionButton onClick={attrs.onPasteAll}>Paste to all</ActionButton>}
        </div>
        {onLift && (
          <ActionButton onClick={onLift} title="Put this clip on a video row above the main track, at the same time; the main track closes up behind it">
            <LayersIcon width={14} height={14} /> Move to a layer row
          </ActionButton>
        )}
      </Section>
    );
  }
  if (section === "frame") {
    return (
      <div>
        <ClipTransformFields clip={clip} onChange={onChange} gesture={gesture} keys={keys} />
        <CropSection crop={clip.crop} source={source} onChange={(crop) => onChange({ crop })} gesture={gesture} />
        <MaskSection mask={clip.mask} onChange={(mask) => onChange({ mask })} gesture={gesture} />
        {background && (
          <BackgroundSection
            matte={clip.matte ?? null}
            controls={background}
            onChange={(matte) => onChange({ matte: matte ?? undefined })}
            gesture={gesture}
            modes={["original", ...CLIP_MATTE_MODES]}
            label="Background behind people"
            hint={
              clip.matte?.mode === "remove"
                ? "The canvas background shows behind the person: set a color, gradient, image or blur in Canvas."
                : "Finds the people in the clip on this computer, no green screen needed."
            }
          />
        )}
        {!frozen && (
          <Section
            title={
              <>
                Stabilize
                <ProTag />
              </>
            }
            defaultOpen={!!clip.stabilize}
            hint="Smooths out camera shake. Applied when you export (the preview shows the original). Zooms in slightly to hide the moving edges."
          >
            <Toggle label="Smooth out camera shake" checked={!!clip.stabilize} onChange={(on) => onChange({ stabilize: on ? 50 : undefined })} />
            {!!clip.stabilize && (
              <SliderField label="Strength" value={clip.stabilize} min={1} max={100} neutral={50} format={(v) => `${v}%`} onChange={(stabilize) => onChange({ stabilize })} gesture={gesture} />
            )}
          </Section>
        )}
        <EnhanceSection clip={clip} onChange={onChange} gesture={gesture} />
      </div>
    );
  }
  if (frozen) return null;
  const maxFade = Math.max(0.1, Math.min(5, clipTimelineLength(clip) / 2));
  return (
    <div>
      <Section title="Speed" aside={<span className="font-mono text-[11px] text-muted">{clip.ramp ? "Curve" : `${clip.speed}×`}</span>}>
        {!clip.ramp && (
          <>
            <Chips label="Speed" value={clip.speed} onChange={(speed) => onChange({ speed })} options={SPEEDS.map((s) => ({ value: s, label: `${s}×` }))} />
            <label className="flex items-center justify-between gap-2 text-xs text-foreground">
              <span>
                Exact speed <span className="text-[11px] text-muted">(0.1–10)</span>
              </span>
              <span className="flex items-center gap-1 text-muted">
                <input
                  type="number"
                  className={`${inputCls} w-20 py-1`}
                  min={MIN_SPEED}
                  max={MAX_SPEED}
                  step={0.05}
                  defaultValue={clip.speed}
                  key={clip.speed}
                  aria-label="Speed (0.1 to 10)"
                  onBlur={(e) => {
                    const v = Number(e.currentTarget.value);
                    if (Number.isFinite(v) && v > 0) onChange({ speed: Math.round(Math.min(MAX_SPEED, Math.max(MIN_SPEED, v)) * 100) / 100 });
                  }}
                  onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                />
                ×
              </span>
            </label>
          </>
        )}
        <SpeedCurve clip={clip} onChange={onChange} gesture={gesture} />
        {(clip.speed < 1 || !!clip.ramp?.some((v) => v < 1)) && (
          <Toggle
            label={
              <>
                Smooth slow motion
                <ProTag />
              </>
            }
            hint="Makes new in-between frames so slowed parts flow instead of stutter. Applied when you export; slower to export."
            checked={!!clip.smoothSlow}
            onChange={(on) => onChange({ smoothSlow: on || undefined })}
          />
        )}
      </Section>
      <Section
        title="Sound"
        hint={
          source.hasAudio
            ? "Volume curve: double-click this clip's sound in the Clip sound row of the timeline to add a point, drag a point up or down, double-click a point to remove it."
            : undefined
        }
        aside={
          clip.envelope?.length ? (
            <button type="button" className="text-[11px] font-semibold text-accent-2 hover:underline" onClick={() => onChange({ envelope: undefined })}>
              Clear curve
            </button>
          ) : undefined
        }
      >
        <SliderField label="Volume" value={Math.round(clip.volume * 100)} min={0} max={200} neutral={100} format={(v) => `${v}%`} onChange={(v) => onChange({ volume: v / 100 })} gesture={gesture} />
        {source.hasAudio && (
          <>
            <SliderField
              label="Fade in"
              value={Math.min(maxFade, clip.fadeIn ?? 0)}
              min={0}
              max={maxFade}
              step={0.1}
              neutral={0}
              format={(v) => `${v.toFixed(1)}s`}
              onChange={(fadeIn) => onChange({ fadeIn: fadeIn > 0 ? fadeIn : undefined })}
              gesture={gesture}
            />
            <SliderField
              label="Fade out"
              value={Math.min(maxFade, clip.fadeOut ?? 0)}
              min={0}
              max={maxFade}
              step={0.1}
              neutral={0}
              format={(v) => `${v.toFixed(1)}s`}
              onChange={(fadeOut) => onChange({ fadeOut: fadeOut > 0 ? fadeOut : undefined })}
              gesture={gesture}
            />
          </>
        )}
        {source.hasAudio && !clip.reverse && (
          <div className="flex flex-wrap gap-1.5">
            <ActionButton onClick={onExtractAudio} title="Move this clip's sound to its own audio track">
              Detach audio
            </ActionButton>
            {onCleanAudio && (
              <ActionButton onClick={onCleanAudio} title="Take background noise out of the voice and even out the loudness, on this computer">
                Clean up audio
              </ActionButton>
            )}
          </div>
        )}
      </Section>
      <Section title="Direction" hint="Reverse plays picture and sound backwards. The preview may look choppy and plays it silent; the export is smooth.">
        <Chips
          label="Direction"
          value={clip.reverse ? "on" : "off"}
          onChange={(v) => onChange({ reverse: v === "on" })}
          options={[
            { value: "off", label: "Forward" },
            ...(tooLongToReverse && !clip.reverse ? [] : [{ value: "on", label: "Reverse" }]),
          ]}
        />
        {tooLongToReverse && !clip.reverse && (
          <Hint>Clips up to {MAX_REVERSE_SECONDS}s can be reversed. Split this one into a shorter part first.</Hint>
        )}
      </Section>
    </div>
  );
}

function ClipTransformFields({ clip, onChange, gesture, keys }: { clip: Clip; onChange: (patch: Partial<Clip>) => void; gesture: Gesture; keys: KeyframeControls }) {
  const time = useClockTime(keys.clock);
  const t = clip.keyframes?.length ? clipTransformAt(clip, keys.keyTime(time)) : clip.transform;
  return (
    <Section title="Position & size">
      <SliderField label="X" value={Math.round(t.x * 100)} min={-50} max={150} neutral={50} format={(v) => `${v}%`} onChange={(v) => onChange({ transform: { ...t, x: v / 100 } })} gesture={gesture} />
      <SliderField label="Y" value={Math.round(t.y * 100)} min={-50} max={150} neutral={50} format={(v) => `${v}%`} onChange={(v) => onChange({ transform: { ...t, y: v / 100 } })} gesture={gesture} />
      <SliderField label="Scale" value={Math.round(t.scale * 100)} min={10} max={300} neutral={100} format={(v) => `${v}%`} onChange={(v) => onChange({ transform: { ...t, scale: v / 100 } })} gesture={gesture} />
      <SliderField label="Rotation" value={Math.round(t.rotation)} min={-180} max={180} neutral={0} format={(v) => `${v}°`} onChange={(v) => onChange({ transform: { ...t, rotation: v } })} gesture={gesture} />
      <KeyframeBar time={time} keys={keys} />
    </Section>
  );
}

// --- Speed curve ------------------------------------------------------------------

const RAMP_LOG = Math.log10(MAX_RAMP_SPEED);

/** Speed ramp presets plus a curve whose points drag up and down
 * (log scale, 0.1x..10x). */
function SpeedCurve({ clip, onChange, gesture }: { clip: Clip; onChange: (patch: Partial<Clip>) => void; gesture: Gesture }) {
  const proLabel = useProLabel();
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<number | null>(null);
  const points = clip.ramp;
  const W = 240;
  const H = 96;
  const yOf = (s: number) => H / 2 - (Math.log10(s) / RAMP_LOG) * (H / 2 - 6);
  const sOf = (y: number) => {
    const v = Math.pow(10, ((H / 2 - y) / (H / 2 - 6)) * RAMP_LOG);
    return Math.round(Math.min(MAX_RAMP_SPEED, Math.max(MIN_RAMP_SPEED, v)) * 100) / 100;
  };
  const xOf = (i: number, n: number) => 8 + (i / (n - 1)) * (W - 16);
  const move = (e: React.PointerEvent) => {
    if (drag.current === null || !points || !svgRef.current) return;
    const r = svgRef.current.getBoundingClientRect();
    const y = ((e.clientY - r.top) / r.height) * H;
    onChange({ ramp: points.map((p, i) => (i === drag.current ? sOf(y) : p)) });
  };
  if (clip.reverse) return <Hint className="mt-2">Speed curves don&apos;t apply to reversed clips.</Hint>;
  return (
    <div className="space-y-2">
      <Field label={proLabel("Speed curve")}>
        <select
          className={inputCls}
          value={points ? (RAMP_PRESETS.find((p) => p.points.join() === points.join())?.id ?? "custom") : "none"}
          onChange={(e) => {
            const preset = RAMP_PRESETS.find((p) => p.id === e.target.value);
            onChange({ ramp: preset ? preset.points : undefined });
          }}
        >
          <option value="none">None (constant speed)</option>
          {RAMP_PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
          {points && !RAMP_PRESETS.some((p) => p.points.join() === points.join()) && <option value="custom">Custom</option>}
        </select>
      </Field>
      {points && (
        <>
          <svg
            ref={svgRef}
            viewBox={`0 0 ${W} ${H}`}
            className="w-full touch-none select-none rounded-lg border border-border bg-surface"
            onPointerMove={move}
            onPointerUp={() => {
              if (drag.current !== null) gesture.onGestureEnd();
              drag.current = null;
            }}
            role="img"
            aria-label="Speed curve: drag the points up to speed up, down to slow down"
          >
            {[10, 1, 0.1].map((s) => (
              <g key={s}>
                <line x1={0} x2={W} y1={yOf(s)} y2={yOf(s)} stroke="currentColor" className="text-border" strokeDasharray={s === 1 ? undefined : "3 3"} />
                <text x={W - 4} y={yOf(s) + (s === 10 ? 10 : -3)} textAnchor="end" fontSize="9" className="fill-current text-muted">
                  {s}×
                </text>
              </g>
            ))}
            <polyline points={points.map((p, i) => `${xOf(i, points.length)},${yOf(p)}`).join(" ")} fill="none" stroke="currentColor" strokeWidth={2} className="text-accent-2" />
            {points.map((p, i) => (
              <circle
                key={i}
                cx={xOf(i, points.length)}
                cy={yOf(p)}
                r={6}
                className="cursor-ns-resize fill-white stroke-accent-2"
                strokeWidth={2}
                onPointerDown={(e) => {
                  (e.currentTarget.ownerSVGElement ?? e.currentTarget).setPointerCapture(e.pointerId);
                  drag.current = i;
                  gesture.onGestureStart();
                }}
              >
                <title>{`${p}×`}</title>
              </circle>
            ))}
          </svg>
          <Hint>Drag points up to speed up, down to slow down · plays {clipTimelineLength(clip).toFixed(1)}s</Hint>
        </>
      )}
    </div>
  );
}

// --- Keyframes ---------------------------------------------------------------------

/** What the keyframe controls need from the editor for one clip or layer. */
export interface KeyframeControls {
  clock: Clock;
  keyframes: Keyframe[] | undefined;
  /** Keyframe time at timeline time `t`. */
  keyTime: (t: number) => number;
  /** Moves the playhead to keyframe time `k`. */
  seekKey: (k: number) => void;
  /** Current (unanimated or animated) values at keyframe time `k`. */
  valuesAt: (k: number) => KeyValues;
  /** Keyframe times outside [min, max] can't be added (off the item). */
  range: [number, number];
  onChange: (keyframes: Keyframe[] | undefined) => void;
  /** Layers in the desktop app: motion tracking (useMotionTrack.tsx). */
  track?: { busy: boolean; picking: boolean; onTrack: () => void; onCancel: () => void };
}

function KeyframeBar({ time, keys }: { time: number; keys: KeyframeControls }) {
  const kfs = keys.keyframes ?? [];
  const k = keys.keyTime(time);
  const here = keyframeAt(kfs, k);
  const inRange = k >= keys.range[0] - KEYFRAME_SNAP && k <= keys.range[1] + KEYFRAME_SNAP;
  const prev = [...kfs].reverse().find((f) => f.t < k - KEYFRAME_SNAP);
  const next = kfs.find((f) => f.t > k + KEYFRAME_SNAP);
  const navCls = "h-7 w-7 shrink-0 rounded-md text-[10px] text-muted transition hover:bg-surface-3 hover:text-foreground disabled:opacity-30";
  return (
    <div className="space-y-2 rounded-lg bg-surface-2/50 p-2">
      <div className="flex items-center gap-1">
        <button type="button" className={navCls} disabled={!prev} onClick={() => prev && keys.seekKey(prev.t)} title="Previous keyframe" aria-label="Previous keyframe">
          ◀
        </button>
        <button
          type="button"
          disabled={!here && !inRange}
          onClick={() => keys.onChange(here ? kfs.filter((f) => f !== here) : upsertKeyframe(kfs, k, keys.valuesAt(k)))}
          className={`flex-1 rounded-md border py-1 text-xs font-semibold transition disabled:opacity-40 ${here ? "border-accent/60 bg-accent/15 text-foreground" : "border-border bg-surface text-foreground hover:border-accent/40"}`}
        >
          {here ? "◆ Remove keyframe" : "◇ Add keyframe"}
        </button>
        <button type="button" className={navCls} disabled={!next} onClick={() => next && keys.seekKey(next.t)} title="Next keyframe" aria-label="Next keyframe">
          ▶
        </button>
        <InfoTip>
          Add a keyframe, move the playhead, then change the values above: each change makes a new keyframe and the motion is animated between them.
        </InfoTip>
      </div>
      {here && (
        <Field label="Curve to the next keyframe">
          <select
            className={inputCls}
            value={here.ease}
            onChange={(e) => {
              const ek = e.target.value as KeyframeEase;
              keys.onChange(kfs.map((f) => (f === here ? { ...f, ease: ek, ...(ek === "custom" ? { bezier: f.bezier ?? EASE_BEZIERS[f.ease] ?? DEFAULT_BEZIER } : {}) } : f)));
            }}
          >
            {(Object.keys(EASE_LABELS) as KeyframeEase[]).map((ek) => (
              <option key={ek} value={ek}>
                {EASE_LABELS[ek]}
              </option>
            ))}
          </select>
        </Field>
      )}
      {here?.ease === "custom" && next && (
        <BezierEditor
          value={here.bezier ?? DEFAULT_BEZIER}
          onChange={(bezier) => keys.onChange(kfs.map((f) => (f === here ? { ...f, bezier } : f)))}
        />
      )}
      {keys.track && (
        <div className="flex items-center gap-2">
          {keys.track.busy || keys.track.picking ? (
            <>
              <span className="flex-1 text-xs text-muted">{keys.track.busy ? "Following the subject…" : "Drag a box around it on the preview"}</span>
              <button type="button" onClick={keys.track.onCancel} className="rounded-lg border border-border px-2 py-1 text-xs hover:border-accent/40">
                Cancel
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={keys.track.onTrack}
              title="Make it move with something in the video: put the playhead where it's clearly visible, then box it on the preview"
              className="flex-1 rounded-lg border border-border py-1.5 text-xs font-semibold text-foreground hover:border-accent/40"
            >
              ⌖ Track motion
            </button>
          )}
        </div>
      )}
      {kfs.length > 0 && (
        <p className="flex items-center justify-between gap-2 text-[11px] text-muted">
          {kfs.length} keyframe{kfs.length === 1 ? "" : "s"}
          <button type="button" className="font-semibold text-accent-2 hover:underline" onClick={() => keys.onChange(undefined)}>
            Remove animation
          </button>
        </p>
      )}
    </div>
  );
}

/** The named eases as bezier curves, for starting a custom one from them. */
const EASE_BEZIERS: Partial<Record<KeyframeEase, [number, number, number, number]>> = {
  linear: [0, 0, 1, 1],
  smooth: [0.42, 0, 0.58, 1],
  in: [0.42, 0, 1, 1],
  out: [0, 0, 0.58, 1],
};

const BEZIER_PRESETS: { label: string; v: [number, number, number, number] }[] = [
  { label: "Ease", v: [0.42, 0, 0.58, 1] },
  { label: "Snap", v: [0.9, 0, 0.1, 1] },
  { label: "Overshoot", v: [0.34, 1.56, 0.64, 1] },
  { label: "Anticipate", v: [0.36, -0.6, 0.6, 1] },
];

/** Graph editor for a keyframe's custom curve: progress (up) over time
 * (right), with two handles to drag (keyframes.ts cubicBezier). */
function BezierEditor({ value, onChange }: { value: [number, number, number, number]; onChange: (v: [number, number, number, number]) => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<0 | 1 | null>(null);
  // Plot area: x 0..1 across, y -0.5..1.5 so overshoot shows.
  const W = 200;
  const H = 150;
  const PAD = 10;
  const toX = (x: number) => PAD + x * (W - 2 * PAD);
  const toY = (y: number) => PAD + ((1.5 - y) / 2) * (H - 2 * PAD);
  const fromPoint = (e: React.PointerEvent): [number, number] => {
    const r = svg.current!.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const py = ((e.clientY - r.top) / r.height) * H;
    const x = Math.max(0, Math.min(1, (px - PAD) / (W - 2 * PAD)));
    const y = Math.max(-0.5, Math.min(1.5, 1.5 - ((py - PAD) / (H - 2 * PAD)) * 2));
    return [Math.round(x * 100) / 100, Math.round(y * 100) / 100];
  };
  const [x1, y1, x2, y2] = value;
  const path = Array.from({ length: 41 }, (_, i) => {
    const u = i / 40;
    return `${i ? "L" : "M"}${toX(u).toFixed(1)},${toY(cubicBezier(value, u)).toFixed(1)}`;
  }).join(" ");
  return (
    <div className="space-y-2">
      <svg
        ref={svg}
        viewBox={`0 0 ${W} ${H}`}
        className="w-full touch-none rounded-lg border border-border bg-surface"
        onPointerMove={(e) => {
          if (drag.current === null) return;
          const [x, y] = fromPoint(e);
          onChange(drag.current === 0 ? [x, y, x2, y2] : [x1, y1, x, y]);
        }}
        onPointerUp={() => (drag.current = null)}
        aria-label="Keyframe curve: drag the two handles"
      >
        <rect x={toX(0)} y={toY(1)} width={toX(1) - toX(0)} height={toY(0) - toY(1)} fill="none" stroke="currentColor" className="text-border" strokeDasharray="3 3" />
        <line x1={toX(0)} y1={toY(0)} x2={toX(x1)} y2={toY(y1)} stroke="currentColor" className="text-muted" />
        <line x1={toX(1)} y1={toY(1)} x2={toX(x2)} y2={toY(y2)} stroke="currentColor" className="text-muted" />
        <path d={path} fill="none" stroke="var(--accent)" strokeWidth={2.5} />
        {([0, 1] as const).map((h) => (
          <circle
            key={h}
            cx={toX(h === 0 ? x1 : x2)}
            cy={toY(h === 0 ? y1 : y2)}
            r={7}
            className="cursor-grab fill-accent-2 stroke-white"
            strokeWidth={2}
            onPointerDown={(e) => {
              e.stopPropagation();
              svg.current!.setPointerCapture(e.pointerId);
              drag.current = h;
            }}
          />
        ))}
      </svg>
      <div className="flex flex-wrap gap-1">
        {BEZIER_PRESETS.map((p) => (
          <button key={p.label} type="button" onClick={() => onChange(p.v)} className="rounded-full border border-border px-2 py-0.5 text-[10px] font-semibold text-foreground hover:border-accent/40">
            {p.label}
          </button>
        ))}
      </div>
      <Hint>Left to right is time to the next keyframe, bottom to top the change. Above the box overshoots.</Hint>
    </div>
  );
}

// --- Look: filters + adjustments --------------------------------------------

const ADJUST_FIELDS: { key: keyof Adjustments; label: string; min: number; max: number; neutral: number }[] = [
  { key: "brightness", label: "Brightness", min: -100, max: 100, neutral: 0 },
  { key: "contrast", label: "Contrast", min: -100, max: 100, neutral: 0 },
  { key: "saturation", label: "Saturation", min: -100, max: 100, neutral: 0 },
  { key: "exposure", label: "Exposure", min: -100, max: 100, neutral: 0 },
  { key: "temperature", label: "Temperature", min: -100, max: 100, neutral: 0 },
  { key: "tint", label: "Tint", min: -100, max: 100, neutral: 0 },
  { key: "highlights", label: "Highlights", min: -100, max: 100, neutral: 0 },
  { key: "shadows", label: "Shadows", min: -100, max: 100, neutral: 0 },
  { key: "sharpness", label: "Sharpness", min: 0, max: 100, neutral: 0 },
  { key: "blur", label: "Blur", min: 0, max: 100, neutral: 0 },
  { key: "opacity", label: "Opacity", min: 0, max: 100, neutral: 100 },
];

/** The Adjust sliders, in the order a colorist works: light, then color, then detail. */
const ADJUST_GROUPS: { title: string; keys: (keyof Adjustments)[] }[] = [
  { title: "Light", keys: ["exposure", "brightness", "contrast", "highlights", "shadows"] },
  { title: "Color", keys: ["saturation", "temperature", "tint"] },
  { title: "Detail", keys: ["sharpness", "blur", "opacity"] },
];
const adjustChanged = (look: Look) => ADJUST_FIELDS.some((f) => look.adjust[f.key] !== f.neutral) || !!look.curves || !!look.wheels;

/** Strength of a look or effect over time (strength.ts): its strength at the
 * playhead (setting it adds a point there), quick fades, and clearing. */
export interface StrengthControls {
  /** 0..1 at the playhead. */
  value: number;
  /** Points set so far (0 = full strength all along). */
  points: number;
  /** The playhead is inside the clip or effect. */
  inside: boolean;
  onSet: (v: number) => void;
  onFade: (kind: "in" | "out") => void;
  onClear: () => void;
}

export function StrengthSection({ title, what, s, gesture }: { title: string; what: string; s: StrengthControls; gesture: Gesture }) {
  return (
    <Section
      title={title}
      hint={`Move the playhead and set the strength to animate ${what.toLowerCase()}: it changes smoothly between the points you set.`}
      aside={
        s.points > 0 ? (
          <button type="button" className="text-[11px] font-semibold text-accent-2 hover:underline" onClick={s.onClear}>
            Reset ({s.points})
          </button>
        ) : undefined
      }
    >
      <SliderField
        label="At playhead"
        value={Math.round(s.value * 100)}
        min={0}
        max={100}
        neutral={100}
        format={(v) => `${v}%`}
        onChange={(v) => s.inside && s.onSet(v / 100)}
        gesture={gesture}
      />
      <div className="grid grid-cols-2 gap-2">
        <ActionButton onClick={() => s.onFade("in")} title={`${what} goes from none to full over its first second`}>
          Fade in
        </ActionButton>
        <ActionButton onClick={() => s.onFade("out")} title={`${what} goes from full to none over its last second`}>
          Fade out
        </ActionButton>
      </div>
      {!s.inside && <Hint>Move the playhead inside it to set its strength there.</Hint>}
    </Section>
  );
}

export function LookPanel({
  mode,
  look,
  clipLabel,
  thumb,
  onChange,
  onApplyAll,
  onClose,
  gesture,
  premiumLocked = false,
  onImportLut,
  strength,
  scopes,
}: {
  /** Scopes of the clip at the playhead (Adjust). */
  scopes?: React.ReactNode;
  /** The look's strength over time, at the bottom of the panel. */
  strength?: React.ReactNode;
  mode: "filters" | "adjust";
  /** Imports a .cube file as this clip's LUT. */
  onImportLut: (file: File) => void;
  look: Look;
  clipLabel: string;
  thumb?: string;
  onChange: (look: Look) => void;
  onApplyAll: () => void;
  onClose: () => void;
  gesture: Gesture;
  /** Mark premium filters (the user's plan doesn't include them). */
  premiumLocked?: boolean;
}) {
  return (
    <PanelShell
      title={`${mode === "filters" ? "Filters" : "Adjust"} · ${clipLabel}`}
      onClose={onClose}
      actions={
        <button
          type="button"
          onClick={onApplyAll}
          title={`Use this look on every clip, not only ${clipLabel}`}
          className="rounded-md px-2 py-1 text-[11px] font-semibold text-accent transition hover:bg-accent/10 dark:text-accent-light"
        >
          Apply to all
        </button>
      }
    >
      {mode === "filters" ? (
        <>
          <svg width="0" height="0" className="absolute" aria-hidden>
            <defs>
              {FILTER_ORDER.map((f) => (
                <GradeFilter key={f} id={`swatch-${f}`} look={{ filter: f, intensity: 100, adjust: NEUTRAL_ADJUST }} />
              ))}
            </defs>
          </svg>
          {look.filter !== "original" && (
            <div className="mb-3 rounded-lg border border-border bg-surface p-2.5">
              <SliderField label={FILTERS[look.filter].label} value={look.intensity} min={0} max={100} neutral={100} format={(v) => `${v}%`} onChange={(intensity) => onChange({ ...look, intensity })} gesture={gesture} />
            </div>
          )}
          <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Filter">
            {FILTER_ORDER.map((f) => {
              const on = look.filter === f;
              return (
                <button
                  key={f}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  title={FILTERS[f].label}
                  onClick={() => onChange({ ...look, filter: f, intensity: on ? look.intensity : 70 })}
                  className={`group relative aspect-square overflow-hidden rounded-lg bg-surface outline-none transition focus-visible:ring-2 focus-visible:ring-accent-2 ${
                    on ? "ring-2 ring-accent ring-offset-1 ring-offset-background" : "ring-1 ring-border hover:ring-accent/60"
                  }`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={thumb ?? SWATCH_SCENE}
                    alt=""
                    draggable={false}
                    className="absolute inset-0 h-full w-full object-cover transition duration-300 group-hover:scale-105"
                    style={{ filter: `url(#swatch-${f})` }}
                  />
                  <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-1.5 pb-1 pt-4 text-left text-[10px] font-semibold leading-tight text-white">
                    <span className="block truncate">{FILTERS[f].label}</span>
                  </span>
                  {on && (
                    <span className="absolute left-1 top-1 grid h-4 w-4 place-items-center rounded-full bg-accent text-white shadow" aria-hidden>
                      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M5 12.5l4.5 4.5L19 7.5" />
                      </svg>
                    </span>
                  )}
                  {premiumLocked && isPremiumFilter(f) && <PremiumBadge className="absolute right-1.5 top-1.5" />}
                </button>
              );
            })}
          </div>
          {premiumLocked && isPremiumFilter(look.filter) && <PremiumNote />}
          <div className="mt-3">
            <LutSection look={look} onChange={onChange} onImport={onImportLut} gesture={gesture} />
            {strength}
          </div>
        </>
      ) : (
        <div>
          {ADJUST_GROUPS.map((g) => (
            <Section
              key={g.title}
              title={g.title}
              aside={
                g.title === "Light" && adjustChanged(look) ? (
                  <button
                    type="button"
                    className="text-[11px] font-semibold text-accent-2 hover:underline"
                    onClick={() => onChange({ ...look, adjust: NEUTRAL_ADJUST, curves: undefined, wheels: undefined })}
                  >
                    Reset all
                  </button>
                ) : undefined
              }
            >
              {ADJUST_FIELDS.filter((f) => g.keys.includes(f.key)).map((f) => (
                <SliderField
                  key={f.key}
                  label={f.label}
                  value={look.adjust[f.key]}
                  min={f.min}
                  max={f.max}
                  neutral={f.neutral}
                  onChange={(v) => onChange({ ...look, adjust: { ...look.adjust, [f.key]: v } })}
                  gesture={gesture}
                />
              ))}
            </Section>
          ))}
          <CurvesEditor curves={look.curves ?? DEFAULT_CURVES} onChange={(curves) => onChange({ ...look, curves })} gesture={gesture} />
          <ColorWheelsEditor wheels={look.wheels ?? NEUTRAL_WHEELS} onChange={(wheels) => onChange({ ...look, wheels: wheelsActive(wheels) ? wheels : undefined })} gesture={gesture} />
          {scopes && (
            <Section title="Scopes" defaultOpen={false}>
              {scopes}
            </Section>
          )}
          {strength}
        </div>
      )}
    </PanelShell>
  );
}

/** Stand-in frame for filter swatches before the clip's thumbnail loads:
 * sky, sun, hills and earth, so each filter's change in color is visible. */
const SWATCH_SCENE = `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 120" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4f9fe0"/><stop offset=".65" stop-color="#f6c27a"/><stop offset="1" stop-color="#f08a5d"/></linearGradient></defs><rect width="160" height="120" fill="url(#s)"/><circle cx="112" cy="58" r="15" fill="#ffe08a"/><path d="M0 78L38 50l30 22 28-18 64 30v36H0z" fill="#3d5a99"/><path d="M0 92q40-16 80-4t80-6v38H0z" fill="#3f9b5a"/><path d="M0 106q50-10 100 0t60-2v16H0z" fill="#7a4b2f"/></svg>`,
)}`;

function LutIcon() {
  return (
    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-rose-400 via-amber-300 to-sky-400 text-black/70" aria-hidden>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
        <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z" />
        <path d="M12 12l8-4.5M12 12v9M12 12L4 7.5" />
      </svg>
    </span>
  );
}

function LutSection({ look, onChange, onImport, gesture }: { look: Look; onChange: (look: Look) => void; onImport: (file: File) => void; gesture: Gesture }) {
  const input = useRef<HTMLInputElement>(null);
  const lut = look.lut;
  return (
    <Section
      title={
        <>
          LUT
          <ProTag />
        </>
      }
      defaultOpen={!!lut}
      hint="A .cube color table, applied before the filter and adjustments."
    >
      <input
        ref={input}
        type="file"
        accept=".cube"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onImport(f);
          e.target.value = "";
        }}
      />
      {lut ? (
        <div className="space-y-2.5">
          <div className="flex items-center gap-2">
            <LutIcon />
            <p className="min-w-0 flex-1 truncate text-xs font-semibold text-foreground" title={lut.name}>
              {lut.name}
            </p>
          </div>
          <SliderField label="Strength" value={lut.intensity} min={0} max={100} neutral={100} format={(v) => `${v}%`} onChange={(intensity) => onChange({ ...look, lut: { ...lut, intensity } })} gesture={gesture} />
          <div className="flex gap-2">
            <ActionButton onClick={() => input.current?.click()}>Replace…</ActionButton>
            <ActionButton onClick={() => onChange({ ...look, lut: null })} tone="danger">
              Remove
            </ActionButton>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => input.current?.click()}
          className="flex w-full items-center gap-3 rounded-lg border border-dashed border-border p-2.5 text-left transition hover:border-accent/60 hover:bg-accent/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-2"
        >
          <LutIcon />
          <span className="min-w-0">
            <span className="block text-xs font-semibold text-foreground">Import a .cube LUT</span>
          </span>
        </button>
      )}
    </Section>
  );
}

const CURVE_CHANNELS: { key: keyof Curves; label: string; color: string }[] = [
  { key: "rgb", label: "RGB", color: "currentColor" },
  { key: "r", label: "Red", color: "#ef4444" },
  { key: "g", label: "Green", color: "#22c55e" },
  { key: "b", label: "Blue", color: "#3b82f6" },
];

/** Tone curve editor: drag points, click the curve's area to add one,
 * double-click a point to remove it. */
function CurvesEditor({ curves, onChange, gesture }: { curves: Curves; onChange: (c: Curves) => void; gesture: Gesture }) {
  const [channel, setChannel] = useState<keyof Curves>("rgb");
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<number | null>(null);
  const S = 200;
  const pts = curves[channel];
  const color = CURVE_CHANNELS.find((c) => c.key === channel)!.color;
  const fn = curveFn(pts);
  const path = Array.from({ length: 51 }, (_, i) => `${(i / 50) * S},${(1 - fn(i / 50)) * S}`).join(" ");
  const toPoint = (e: React.PointerEvent): [number, number] => {
    const r = svgRef.current!.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const y = Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / r.height));
    return [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000];
  };
  const setPts = (next: [number, number][]) => onChange({ ...curves, [channel]: next });
  return (
    <Section
      title={
        <>
          Curves
          <ProTag />
        </>
      }
      defaultOpen={false}
      hint="Click to add a point, drag to shape, double-click a point to remove it."
    >
      <div className="flex items-center justify-between">
        <div className="flex gap-1" role="tablist" aria-label="Curve channel">
          {CURVE_CHANNELS.map((c) => (
            <button
              key={c.key}
              type="button"
              role="tab"
              aria-selected={channel === c.key}
              onClick={() => setChannel(c.key)}
              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${channel === c.key ? "bg-accent-2/20 text-foreground" : "text-muted hover:text-foreground"}`}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${S} ${S}`}
        className="aspect-square w-full touch-none select-none rounded-lg border border-border bg-surface"
        onPointerDown={(e) => {
          if (e.target !== e.currentTarget) return;
          const p = toPoint(e);
          const next = [...pts, p].sort((a, b) => a[0] - b[0]);
          drag.current = next.indexOf(p);
          e.currentTarget.setPointerCapture(e.pointerId);
          gesture.onGestureStart();
          setPts(next);
        }}
        onPointerMove={(e) => {
          const i = drag.current;
          if (i === null) return;
          const [px, y] = toPoint(e);
          // End points keep their x; inner points stay between neighbors.
          const x = i === 0 || i === pts.length - 1 ? pts[i][0] : Math.min(pts[i + 1][0] - 0.01, Math.max(pts[i - 1][0] + 0.01, px));
          setPts(pts.map((p, k) => (k === i ? [x, y] : p)));
        }}
        onPointerUp={() => {
          if (drag.current !== null) gesture.onGestureEnd();
          drag.current = null;
        }}
        role="img"
        aria-label={`${channel} curve`}
      >
        {[0.25, 0.5, 0.75].map((v) => (
          <g key={v} className="text-border" stroke="currentColor" strokeWidth={0.5}>
            <line x1={v * S} x2={v * S} y1={0} y2={S} />
            <line y1={v * S} y2={v * S} x1={0} x2={S} />
          </g>
        ))}
        <line x1={0} y1={S} x2={S} y2={0} stroke="currentColor" className="text-border" strokeDasharray="3 3" />
        <polyline points={path} fill="none" stroke={color} strokeWidth={2} className="pointer-events-none text-foreground" />
        {pts.map(([x, y], i) => (
          <circle
            key={i}
            cx={x * S}
            cy={(1 - y) * S}
            r={5}
            fill="white"
            stroke={color === "currentColor" ? "#888" : color}
            strokeWidth={2}
            className="cursor-move"
            onPointerDown={(e) => {
              e.stopPropagation();
              svgRef.current!.setPointerCapture(e.pointerId);
              drag.current = i;
              gesture.onGestureStart();
            }}
            onDoubleClick={() => i > 0 && i < pts.length - 1 && setPts(pts.filter((_, k) => k !== i))}
          />
        ))}
      </svg>
      {!isIdentityCurve(pts) && (
        <button type="button" className="text-[11px] font-semibold text-accent-2 hover:underline" onClick={() => setPts(IDENTITY_CURVE)}>
          Reset {CURVE_CHANNELS.find((c) => c.key === channel)!.label}
        </button>
      )}
    </Section>
  );
}

/** Clip enhancements the export applies (backend editor.enhance_filters):
 * noise reduction for dark or low-light footage, and skin smoothing. */
function EnhanceSection({ clip, onChange, gesture }: { clip: Clip; onChange: (patch: Partial<Clip>) => void; gesture: Gesture }) {
  const rows = [
    { key: "denoise" as const, label: "Reduce video noise", hint: "Cleans grain from dark or low-light footage.", start: 40 },
    { key: "smoothSkin" as const, label: "Smooth skin", hint: "Evens out skin while keeping eyes, hair and edges sharp.", start: 35 },
  ];
  return (
    <Section
      title={
        <>
          Enhance
          <ProTag />
        </>
      }
      defaultOpen={!!(clip.denoise || clip.smoothSkin)}
      hint="Applied when you export (the preview shows the original). Sharpen is under Adjust."
    >
      {rows.map((r) => {
        const v = clip[r.key];
        return (
          <div key={r.key} className="space-y-1.5">
            <Toggle label={r.label} hint={r.hint} checked={!!v} onChange={(on) => onChange({ [r.key]: on ? r.start : undefined })} />
            {!!v && (
              <SliderField label="Strength" value={v} min={1} max={100} neutral={r.start} format={(x) => `${Math.round(x)}%`} onChange={(x) => onChange({ [r.key]: Math.round(x) })} gesture={gesture} />
            )}
          </div>
        );
      })}
    </Section>
  );
}

// --- Text: add + templates --------------------------------------------------

const TEMPLATE_GROUPS: TextTemplateGroup[] = ["Titles", "Social", "Lower thirds", "Effects"];

/** A template's tile: its preview text drawn by the text rasterizer, so the
 * tile looks exactly like what lands on the video. */
function TemplateTile({ t, onAdd }: { t: (typeof TEXT_TEMPLATES)[number]; onAdd: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    rasterizeText({ ...DEFAULT_TEXT, ...t.style, content: t.preview })
      .then((r) => {
        if (live) setUrl(r.url);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [t]);
  return (
    <button
      type="button"
      onClick={onAdd}
      className="group flex h-16 flex-col items-center justify-center gap-0.5 rounded-lg border border-transparent bg-gradient-to-br from-slate-700 to-slate-950 px-2 py-1 transition hover:border-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-2"
      title={`Add ${t.label}`}
    >
      <span className="flex min-h-0 w-full flex-1 items-center justify-center">
        {url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url} alt="" className="max-h-9 max-w-full object-contain" draggable={false} />
        ) : (
          <span className="truncate text-sm font-bold text-white/70" style={{ fontFamily: TEXT_FONTS[t.style.font ?? "jakarta"]?.css }}>
            {t.preview}
          </span>
        )}
      </span>
      <span className="text-[10px] font-medium text-muted group-hover:text-foreground">{t.label}</span>
    </button>
  );
}

export function TextAddPanel({ onAdd, onClose }: { onAdd: (style: Partial<TextStyle>, y: number) => void; onClose: () => void }) {
  return (
    <PanelShell title="Text" onClose={onClose} actions={<InfoTip>Text is added at the playhead for 3 seconds. Double-click text on the video to edit it.</InfoTip>}>
      <button type="button" onClick={() => onAdd({}, 0.5)} className="btn-primary mb-3 w-full rounded-lg py-2 text-xs font-semibold">
        + Add plain text
      </button>
      {TEMPLATE_GROUPS.map((g, i) => (
        <Section key={g} title={g} defaultOpen={i < 2}>
          <div className="grid grid-cols-2 gap-1.5">
            {TEXT_TEMPLATES.filter((t) => t.group === g).map((t) => (
              <TemplateTile key={t.label} t={t} onAdd={() => onAdd(t.style, t.y)} />
            ))}
          </div>
        </Section>
      ))}
    </PanelShell>
  );
}

// --- Auto captions ----------------------------------------------------------

export const CAPTION_LANGUAGES: { code: string; label: string }[] = [
  { code: "auto", label: "Detect automatically" },
  { code: "en", label: "English" },
  { code: "si", label: "Sinhala" },
  { code: "ta", label: "Tamil" },
  { code: "hi", label: "Hindi" },
  { code: "kn", label: "Kannada" },
  { code: "te", label: "Telugu" },
  { code: "es", label: "Spanish" },
  { code: "fr", label: "French" },
  { code: "de", label: "German" },
  { code: "it", label: "Italian" },
  { code: "pt", label: "Portuguese" },
  { code: "nl", label: "Dutch" },
  { code: "ru", label: "Russian" },
  { code: "uk", label: "Ukrainian" },
  { code: "pl", label: "Polish" },
  { code: "tr", label: "Turkish" },
  { code: "ar", label: "Arabic" },
  { code: "bn", label: "Bengali" },
  { code: "ur", label: "Urdu" },
  { code: "id", label: "Indonesian" },
  { code: "ms", label: "Malay" },
  { code: "th", label: "Thai" },
  { code: "vi", label: "Vietnamese" },
  { code: "zh", label: "Chinese" },
  { code: "ja", label: "Japanese" },
  { code: "ko", label: "Korean" },
];

export interface CaptionOptions {
  language: string;
  maxWords: number;
  style: CaptionStyleId;
  y: number;
  /** The user's font, color and outline changes on top of `style`. */
  look?: CaptionLook;
  /** Names and words to expect, spelled as they should be. */
  hint?: string;
  /** Slower, more careful speech recognition (desktop app). */
  accurate?: boolean;
  /** English words in Indic-language speech written in English (on unless false). */
  keepEnglish?: boolean;
}

/** One caption layer, as the caption list edits it. */
export interface CaptionItem {
  id: string;
  start: number;
  end: number;
  text: string;
}

/** Font, color, outline, background and letter case for every caption. */
function CaptionLookEditor({
  styleId,
  look,
  onChange,
  gesture,
}: {
  styleId: CaptionStyleId;
  look: CaptionLook;
  onChange: (look: CaptionLook) => void;
  gesture: Gesture;
}) {
  const t = captionText("", styleId, look);
  const set = (patch: CaptionLook) => onChange({ ...look, ...patch });
  const hasBox = t.backgroundOpacity > 0;
  return (
    <div className="space-y-3">
      <Field label="Font">
        <select className={inputCls} value={t.font} onChange={(e) => set({ font: e.target.value })}>
          {Object.entries(TEXT_FONTS).map(([key, f]) => (
            <option key={key} value={key}>
              {f.label}
            </option>
          ))}
        </select>
      </Field>
      <Chips
        label="Caption weight"
        value={t.weight}
        onChange={(weight) => set({ weight })}
        options={[
          { value: 400 as const, label: "Regular" },
          { value: 700 as const, label: "Bold" },
          { value: 900 as const, label: "Black" },
        ]}
      />
      <div className="flex items-center gap-1">
        <StyleToggle label="Normal case" on={!captionUpper(styleId, look)} onClick={() => set({ case: "normal" })}>
          <span className="text-xs font-semibold">Aa</span>
        </StyleToggle>
        <StyleToggle label="All capitals" on={captionUpper(styleId, look)} onClick={() => set({ case: "upper" })}>
          <span className="text-xs font-semibold">AA</span>
        </StyleToggle>
        <span className="mx-1 h-5 w-px bg-border" aria-hidden />
        <StyleToggle label="Italic" on={t.italic} onClick={() => set({ italic: !t.italic })}>
          <span className="font-serif text-sm italic">I</span>
        </StyleToggle>
        <StyleToggle label="Shadow" on={t.shadow} onClick={() => set({ shadow: !t.shadow })}>
          <span className="text-sm font-bold [text-shadow:1px_1px_0_rgba(0,0,0,.6)]">S</span>
        </StyleToggle>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <ColorSwatch label="Text" value={t.color} onChange={(color) => set({ color })} gesture={gesture} />
        {t.anim === "karaoke" && <ColorSwatch label="Spoken" value={t.highlight ?? "#facc15"} onChange={(highlight) => set({ highlight })} gesture={gesture} />}
        <ColorSwatch label="Outline" value={t.strokeColor} onChange={(strokeColor) => set({ strokeColor })} gesture={gesture} />
      </div>
      <SliderField
        label="Outline"
        value={Math.round(t.strokeWidth * 100)}
        min={0}
        max={20}
        format={(v) => (v === 0 ? "None" : `${Math.round(v)}%`)}
        onChange={(v) => set({ strokeWidth: v / 100 })}
        gesture={gesture}
      />
      <Toggle label="Background box" checked={hasBox} onChange={(on) => set({ backgroundOpacity: on ? 0.6 : 0, background: t.background || "#000000" })} />
      {hasBox && (
        <>
          <ColorField label="Box color" value={t.background || "#000000"} onChange={(background) => set({ background })} gesture={gesture} />
          <SliderField
            label="Box opacity"
            value={Math.round(t.backgroundOpacity * 100)}
            min={5}
            max={100}
            format={(v) => `${Math.round(v)}%`}
            onChange={(v) => set({ backgroundOpacity: v / 100 })}
            gesture={gesture}
          />
        </>
      )}
    </div>
  );
}

const fmtTime = (t: number) => {
  const m = Math.floor(t / 60);
  return `${m}:${(t - m * 60).toFixed(1).padStart(4, "0")}`;
};

/** Every caption's text and timing, editable in one place, with find and
 * replace for a word the speech model got wrong throughout. */
function CaptionList({
  items,
  total,
  onEdit,
  onDelete,
  onMergeNext,
  onReplaceAll,
  onSeek,
}: {
  items: CaptionItem[];
  total: number;
  onEdit: (id: string, patch: Partial<Omit<CaptionItem, "id">>) => void;
  onDelete: (id: string) => void;
  onMergeNext: (id: string) => void;
  /** Returns how many captions changed. */
  onReplaceAll: (find: string, replace: string, matchCase: boolean) => number;
  onSeek: (t: number) => void;
}) {
  const [find, setFind] = useState("");
  const [replace, setReplace] = useState("");
  const [matchCase, setMatchCase] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  // "text": every caption as one timed line, read top to bottom like the
  // full transcript; "cards": each with its timing fields and actions.
  const [view, setView] = useState<"text" | "cards">("text");
  const q = filter.trim().toLowerCase();
  const shown = q ? items.filter((c) => c.text.toLowerCase().includes(q)) : items;
  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-2">
        <input className={`${inputCls} py-1.5`} placeholder="Search captions" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Search captions" />
        <Chips
          label="Caption list view"
          value={view}
          onChange={setView}
          options={[
            { value: "text" as const, label: "Text" },
            { value: "cards" as const, label: "Timing" },
          ]}
        />
      </div>
      <details className="group rounded-lg bg-surface-2/50 px-2.5 py-2">
        <summary className="flex cursor-pointer list-none items-center gap-1.5 text-xs font-semibold text-foreground [&::-webkit-details-marker]:hidden">
          <span className="transition-transform group-open:rotate-90" aria-hidden>
            ›
          </span>
          Find and replace
        </summary>
        <div className="mt-2 space-y-2">
        <input className={inputCls} placeholder="Find (a wrong word)" value={find} onChange={(e) => setFind(e.target.value)} aria-label="Find in captions" />
        <input className={inputCls} placeholder="Replace with" value={replace} onChange={(e) => setReplace(e.target.value)} aria-label="Replace with" />
        <div className="flex items-center justify-between gap-2">
          <label className="flex items-center gap-1.5 text-xs text-muted">
            <input type="checkbox" className="accent-[var(--accent)]" checked={matchCase} onChange={(e) => setMatchCase(e.target.checked)} />
            Match case
          </label>
          <ActionButton
            disabled={!find.trim()}
            onClick={() => {
              const n = onReplaceAll(find, replace, matchCase);
              setNote(n ? `Replaced in ${n} caption${n === 1 ? "" : "s"}.` : "Not found in any caption.");
            }}
          >
            Replace all
          </ActionButton>
        </div>
        {note && <Hint>{note}</Hint>}
        </div>
      </details>
      {view === "text" ? (
        <div className="max-h-[32rem] overflow-y-auto rounded-lg border border-border bg-surface pr-1" aria-label="All caption text">
          {shown.map((c) => (
            <div key={c.id} className="flex items-start gap-1.5 border-b border-border/40 px-1.5 py-1 last:border-b-0">
              <button
                type="button"
                onClick={() => onSeek(c.start)}
                className="mt-1.5 shrink-0 rounded px-1 font-mono text-[10px] text-accent hover:bg-accent/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-2"
                title={`Go to this caption (${fmtTime(c.start)} – ${fmtTime(c.end)})`}
              >
                {fmtTime(c.start)}
              </button>
              <CaptionTextInput value={c.text} onCommit={(text) => onEdit(c.id, { text })} compact />
            </div>
          ))}
          {shown.length === 0 && <Hint className="p-2">No caption has that text.</Hint>}
        </div>
      ) : (
      <ul className="max-h-[28rem] space-y-2 overflow-y-auto pr-1">
        {shown.map((c) => {
          const i = items.indexOf(c);
          const next = items[i + 1];
          return (
            <li key={c.id} className="space-y-1.5 rounded-lg border border-border bg-surface p-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onSeek(c.start)}
                  className="rounded px-1.5 py-0.5 font-mono text-[11px] text-accent hover:bg-accent/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-2"
                  title="Go to this caption"
                >
                  {fmtTime(c.start)} – {fmtTime(c.end)}
                </button>
                <span className="flex-1" />
                {next && (
                  <button
                    type="button"
                    onClick={() => onMergeNext(c.id)}
                    className="rounded px-1.5 py-0.5 text-[11px] font-semibold text-muted hover:bg-surface-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-2"
                    title="Join with the next caption"
                  >
                    Join next
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onDelete(c.id)}
                  className="rounded p-1 text-muted hover:bg-rose-500/10 hover:text-rose-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-2"
                  aria-label="Delete caption"
                  title="Delete caption"
                >
                  <TrashIcon width={13} height={13} />
                </button>
              </div>
              <CaptionTextInput value={c.text} onCommit={(text) => onEdit(c.id, { text })} />
              <div className="grid grid-cols-2 gap-1.5">
                <SecondsInput value={c.start} min={0} max={Math.max(0, c.end - 0.1)} onCommit={(start) => onEdit(c.id, { start })} />
                <SecondsInput value={c.end} min={c.start + 0.1} max={total} onCommit={(end) => onEdit(c.id, { end })} />
              </div>
            </li>
          );
        })}
        {shown.length === 0 && <li className="text-xs text-muted">No caption has that text.</li>}
      </ul>
      )}
      <Hint>
        {view === "text"
          ? "Click a time to go there. Edit any line; Enter saves. Detailed shows each caption's timing and Join and Delete."
          : "Times and text are saved when you leave a field."}
      </Hint>
    </div>
  );
}

/** A caption's text, saved when the field loses focus (one undo step per
 * edit). Enter saves, Shift+Enter starts a second line, Escape undoes. */
function CaptionTextInput({ value, onCommit, compact = false }: { value: string; onCommit: (v: string) => void; compact?: boolean }) {
  const [draft, setDraft] = useState<string | null>(null);
  // Compact (Full text view): sized to its text, no frame, so the list
  // reads as running text.
  const rows = compact ? Math.max(1, (draft ?? value).split("\n").length) : 2;
  const commit = () => {
    if (draft !== null && draft.trim() && draft !== value) onCommit(draft);
    setDraft(null);
  };
  return (
    <textarea
      rows={rows}
      value={draft ?? value}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          e.currentTarget.blur();
        } else if (e.key === "Escape") {
          setDraft(null);
        }
      }}
      aria-label="Caption text"
      className={
        compact
          ? "field-sizing-content min-w-0 flex-1 resize-none rounded-md border border-transparent bg-transparent px-1.5 py-1 text-sm leading-snug text-foreground hover:border-border focus:border-accent-2 focus:outline-none"
          : `${inputCls} resize-y leading-snug`
      }
    />
  );
}

/** Asks before the speech model's first download, with its size and what
 * transcribing costs on this device (captions.ts speechModel). Shared by
 * auto captions and the transcript. */
export function SpeechModelNotice({
  model,
  busy,
  onConsent,
}: {
  model?: { sizeMb: number; gpu: boolean; engine?: boolean; language?: string; keptMb?: number } | null;
  busy: boolean;
  onConsent: () => void;
}) {
  return (
    <div className="space-y-2 rounded-lg bg-surface-2/50 p-2.5 text-xs text-muted">
      <p className="font-semibold text-foreground">Speech model needed (one time)</p>
      <p>
        {model?.language
          ? `${CAPTION_LANGUAGES.find((l) => l.code === model.language)?.label ?? "Language"} speech model, about ${model.sizeMb} MB to download, ${
              (model.keptMb ?? 250) < model.sizeMb ? `prepared once on this computer (about ${model.keptMb ?? 250} MB kept)` : "kept on this computer"
            }. Transcribing uses the processor and around 1 GB of memory.`
          : model?.engine
            ? `High-accuracy speech model, about ${model.sizeMb} MB, downloaded once and kept on this computer. Transcribing uses the processor and around 2 GB of memory.`
            : model?.gpu
              ? `High-accuracy speech model, about ${model.sizeMb} MB, downloaded once and kept on this device. Transcribing runs on your graphics card and uses around 2 GB of memory; a 10-minute recording takes about 3 minutes.`
              : `Speech model, about ${model?.sizeMb ?? 250} MB, downloaded once and kept on this device. Transcribing uses the CPU and around 1.5 GB of memory; a 10-minute recording takes several minutes.`}{" "}
        Your audio never leaves this device.
      </p>
      <ActionButton tone="accent" onClick={onConsent} disabled={busy}>
        Download model ({model?.sizeMb ?? 250} MB)
      </ActionButton>
    </div>
  );
}

/** Desktop app with an NVIDIA card: whether speech recognition runs on it
 * (captions.ts speechCudaWanted). Its libraries are a separate one-time
 * download, so it's the user's choice, remembered on this device. */
export function SpeechGpuChoice({ gpu, busy }: { gpu?: { available: boolean; ready: boolean; sizeMb: number } | null; busy: boolean }) {
  const [on, setOn] = useState(speechCudaWanted);
  if (!gpu?.available) return null;
  return (
    <label className="flex items-start gap-2 text-xs text-muted">
      <input
        type="checkbox"
        className="mt-0.5 accent-[var(--accent)]"
        checked={on}
        disabled={busy}
        onChange={(e) => {
          setOn(e.target.checked);
          setSpeechCudaWanted(e.target.checked);
        }}
      />
      <span>
        <span className="font-medium text-foreground">Use the graphics card</span> - about 10× faster
        {gpu.ready ? "." : `. Needs a one-time ${gpu.sizeMb} MB download of the card's libraries.`}
      </span>
    </label>
  );
}

const NO_GESTURE: Gesture = { onGestureStart: () => {}, onGestureEnd: () => {} };

export function CaptionsPanel({
  options,
  onOptions,
  count,
  busy,
  onGenerate,
  onCancel,
  onRestyle,
  onRemoveAll,
  onClose,
  modelCached = true,
  model,
  hidden = false,
  onToggleHidden,
  onExport,
  captions = [],
  total = 0,
  onEditCaption,
  onDeleteCaption,
  onMergeNext,
  onReplaceAll,
  onSeek,
  gesture = NO_GESTURE,
  initialTab = "generate",
}: {
  /** The tab it opens on (the combined captions block opens Style). */
  initialTab?: "generate" | "edit" | "style";
  /** null = still checking. When false, generating asks to download the model first. */
  modelCached?: boolean | null;
  /** The speech model this device will download (captions.ts speechModel). */
  model?: { sizeMb: number; gpu: boolean; engine?: boolean; language?: string; cuda?: { available: boolean; ready: boolean; sizeMb: number } } | null;
  /** Every caption is hidden (toggled off). */
  hidden?: boolean;
  onToggleHidden?: () => void;
  onExport?: (format: "srt" | "vtt" | "txt") => void;
  options: CaptionOptions;
  onOptions: (o: CaptionOptions) => void;
  /** Caption layers already on the timeline. */
  count: number;
  busy: boolean;
  onGenerate: () => void;
  /** Stops the model download or transcription in progress. */
  onCancel?: () => void;
  /** Applies the current style, look and position to the existing captions. */
  onRestyle: (o: CaptionOptions) => void;
  onRemoveAll: () => void;
  onClose: () => void;
  /** The caption layers, in time order, for the caption list. */
  captions?: CaptionItem[];
  /** Timeline length, seconds. */
  total?: number;
  onEditCaption?: (id: string, patch: Partial<Omit<CaptionItem, "id">>) => void;
  onDeleteCaption?: (id: string) => void;
  onMergeNext?: (id: string) => void;
  onReplaceAll?: (find: string, replace: string, matchCase: boolean) => number;
  onSeek?: (t: number) => void;
  /** Brackets a color pick or slider drag as one undo step. */
  gesture?: Gesture;
}) {
  const set = (patch: Partial<CaptionOptions>, restyle = false) => {
    const next = { ...options, ...patch };
    onOptions(next);
    if (restyle && count > 0) onRestyle(next);
  };
  const look = options.look ?? {};
  const setLook = (patch: CaptionLook) => set({ look: { ...look, ...patch } }, true);
  const [consent, setConsent] = useState(false);
  const [tab, setTab] = useState<"generate" | "edit" | "style">(initialTab);
  const needsModel = modelCached === false && !consent;
  const canEdit = count > 0 && !!onEditCaption;
  const current = canEdit ? tab : tab === "edit" ? "generate" : tab;
  const shown = captionText("", options.style, look);
  return (
    <PanelShell
      title="Captions"
      onClose={onClose}
      top={
        <PanelTabs
          label="Caption tools"
          bare
          value={current}
          onChange={setTab}
          tabs={[
            { id: "generate" as const, label: "Generate" },
            ...(canEdit ? [{ id: "edit" as const, label: `Edit (${count})` }] : []),
            { id: "style" as const, label: "Style" },
          ]}
        />
      }
    >
      <div>
        {current === "generate" && (
          <>
            <Section
              title="Speech to text"
              hint="Turns the speech in your clips, a screen recording's microphone and added voiceovers into timed text layers. Music is left out: set a track to Voice or Music in its panel if it's taken wrong. Recognition runs on your device; your audio is not uploaded."
            >
            <Field label="Spoken language">
              <select className={inputCls} value={options.language} onChange={(e) => set({ language: e.target.value })} title="Picking the spoken language instead of Auto detect gives more accurate captions.">
                {CAPTION_LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </select>
            </Field>
            <div>
              <span className="mb-1 block text-[11px] font-medium text-muted">Words per caption</span>
              <Chips
                label="Words per caption"
                value={options.maxWords}
                onChange={(maxWords) => set({ maxWords })}
                options={[
                  { value: 1, label: "1 word" },
                  { value: 3, label: "Short" },
                  { value: 5, label: "Medium" },
                  { value: 8, label: "Phrase" },
                ]}
              />
            </div>
            {needsModel ? (
              <SpeechModelNotice model={model} busy={busy} onConsent={() => setConsent(true)} />
            ) : busy && onCancel ? (
              <ActionButton onClick={onCancel}>Cancel</ActionButton>
            ) : (
              <button
                type="button"
                onClick={onGenerate}
                disabled={busy || modelCached === null}
                className="btn-primary w-full rounded-lg py-2 text-xs font-semibold disabled:opacity-50"
              >
                {busy ? "Generating…" : `${count > 0 ? "Regenerate" : "Generate"} captions · free`}
              </button>
            )}
            </Section>
            <Section title="Accuracy" defaultOpen={!!options.hint}>
            <Field label="Names and special words (optional)">
              <textarea
                rows={2}
                className={`${inputCls} resize-y`}
                placeholder="e.g. Ruwan, Kandy, TypeScript"
                value={options.hint ?? ""}
                maxLength={600}
                onChange={(e) => set({ hint: e.target.value })}
                title="People, places, products and jargon in the video, spelled the way captions should show them."
              />
            </Field>
            {model?.engine && (
              <Toggle
                label="Best accuracy"
                hint="Checks more possible wordings before choosing one. Fewer wrong words, about twice as slow."
                checked={!!options.accurate}
                onChange={(accurate) => !busy && set({ accurate })}
              />
            )}
            {options.language !== "en" && (
              <Toggle
                label="Keep English words in English"
                hint="English words said in another language (video, link, download) are written in English, not spelled out in that language's script."
                checked={options.keepEnglish !== false}
                onChange={(keepEnglish) => !busy && set({ keepEnglish })}
              />
            )}
            <SpeechGpuChoice gpu={model?.cuda} busy={busy} />
            </Section>
            {count > 0 && (
              <Section
                title={`Your captions · ${count}`}
                hint="Regenerating replaces them, along with any text you fixed. Subtitle files use your corrected text and timings; visible captions are also burned into the video export."
              >
                {onToggleHidden && <Toggle label="Show in preview and export" checked={!hidden} onChange={() => onToggleHidden()} />}
                {onExport && (
                  <div className="flex items-center gap-1.5">
                    <span className="mr-auto text-xs text-muted">Download</span>
                    <ActionButton onClick={() => onExport("srt")}>SRT</ActionButton>
                    <ActionButton onClick={() => onExport("vtt")}>VTT</ActionButton>
                    <ActionButton onClick={() => onExport("txt")}>TXT</ActionButton>
                  </div>
                )}
                <ActionButton onClick={onRemoveAll} tone="danger">
                  <TrashIcon width={14} height={14} /> Remove all captions
                </ActionButton>
              </Section>
            )}
          </>
        )}

        {current === "edit" && onEditCaption && onDeleteCaption && onMergeNext && onReplaceAll && (
          <CaptionList
            items={captions}
            total={total}
            onEdit={onEditCaption}
            onDelete={onDeleteCaption}
            onMergeNext={onMergeNext}
            onReplaceAll={onReplaceAll}
            onSeek={(t) => onSeek?.(t)}
          />
        )}

        {current === "style" && (
          <>
            <CaptionPreview shown={shown} upper={captionUpper(options.style, look)} />
            <Section title="Preset" hint={count > 0 ? `Changes apply to all ${count} captions. To style one caption on its own, click it in the preview.` : "Applied to the captions you generate."}>
              <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Caption style">
                {(Object.keys(CAPTION_STYLES) as CaptionStyleId[]).map((id) => {
                  const s = CAPTION_STYLES[id].style;
                  const active = options.style === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      // A preset starts over: the look's changes are cleared.
                      onClick={() => set({ style: id, look: {} }, true)}
                      className={`flex h-11 items-center justify-center rounded-lg border bg-neutral-700 px-2 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-2 ${
                        active ? "border-accent ring-1 ring-accent" : "border-transparent hover:border-accent/50"
                      }`}
                    >
                      <span
                        className="rounded px-1.5 py-0.5 text-sm"
                        style={{
                          color: s.color ?? "#ffffff",
                          fontWeight: s.weight ?? 700,
                          background: s.backgroundOpacity ? `rgba(0,0,0,${s.backgroundOpacity})` : undefined,
                          WebkitTextStroke: s.strokeWidth ? `1px ${s.strokeColor}` : undefined,
                          textShadow: s.shadow ? "0 1px 3px rgba(0,0,0,0.8)" : undefined,
                          textTransform: CAPTION_STYLES[id].upper ? "uppercase" : undefined,
                        }}
                      >
                        {CAPTION_STYLES[id].label}
                        {id === "karaoke" && <ProTag />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </Section>
            <Section title="Layout">
              <LabeledRow label="Position">
                <Chips
                  label="Caption position"
                  value={options.y}
                  onChange={(y) => set({ y }, true)}
                  options={CAPTION_POSITIONS.map((p) => ({ value: p.y, label: p.label }))}
                />
              </LabeledRow>
              <LabeledRow label="Size">
                <Chips
                label="Caption size"
                value={shown.size}
                onChange={(size) => setLook({ size })}
                options={[
                  { value: 0.04, label: "Small" },
                  { value: 0.055, label: "Medium" },
                  { value: 0.075, label: "Large" },
                  { value: 0.095, label: "Huge" },
                ]}
              />
              </LabeledRow>
              <LabeledRow label="Align">
                <Chips
                  label="Caption alignment"
                  value={shown.align}
                  onChange={(align) => setLook({ align })}
                  options={[
                    { value: "left" as const, label: "Left" },
                    { value: "center" as const, label: "Center" },
                    { value: "right" as const, label: "Right" },
                  ]}
                />
              </LabeledRow>
            </Section>
            <Section
              title="Font and color"
              aside={
                Object.keys(look).length > 0 ? (
                  <button type="button" onClick={() => set({ look: {} }, true)} className="text-[11px] font-semibold text-accent-2 hover:underline">
                    Reset to preset
                  </button>
                ) : undefined
              }
            >
              <CaptionLookEditor styleId={options.style} look={look} onChange={(l) => set({ look: l }, true)} gesture={gesture} />
            </Section>
          </>
        )}
      </div>
    </PanelShell>
  );
}

/** A small label over a control (chips, a select) inside a section. */
function LabeledRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <span className="mb-1 block text-[11px] font-medium text-muted">{label}</span>
      {children}
    </div>
  );
}

/** How the captions look, with the current style and changes. */
function CaptionPreview({ shown, upper }: { shown: ReturnType<typeof captionText>; upper: boolean }) {
  return (
    <div
      className="mb-3 flex min-h-14 items-center justify-center rounded-lg bg-neutral-700 px-3 py-2.5"
      aria-label="Caption preview"
      style={{ justifyContent: shown.align === "left" ? "flex-start" : shown.align === "right" ? "flex-end" : "center" }}
    >
      <span
        className="rounded px-2 py-0.5 text-lg leading-tight"
        style={{
          fontFamily: TEXT_FONTS[shown.font]?.css,
          color: shown.color,
          fontWeight: shown.weight,
          fontStyle: shown.italic ? "italic" : undefined,
          background: shown.backgroundOpacity ? `color-mix(in srgb, ${shown.background || "#000000"} ${Math.round(shown.backgroundOpacity * 100)}%, transparent)` : undefined,
          WebkitTextStroke: shown.strokeWidth ? `${Math.max(1, shown.strokeWidth * 18)}px ${shown.strokeColor}` : undefined,
          paintOrder: "stroke fill",
          textShadow: shown.shadow ? "0 1px 3px rgba(0,0,0,0.8)" : undefined,
          textTransform: upper ? "uppercase" : undefined,
        }}
      >
        Your caption {shown.anim === "karaoke" ? <span style={{ color: shown.highlight ?? "#facc15" }}>here</span> : "here"}
      </span>
    </div>
  );
}

// --- Overlay inspector (text / sticker / image) ------------------------------

type LayerTab = "basic" | "animation" | "mask";
/** The layer inspector's tabs: the look and placement, motion, and cutouts. */
const LAYER_TABS: { id: LayerTab; label: string }[] = [
  { id: "basic", label: "Basic" },
  { id: "animation", label: "Animation" },
  { id: "mask", label: "Mask & blend" },
];

export function OverlayPanel({
  overlay,
  total,
  sourceDuration,
  onChange,
  onDuplicate,
  onDelete,
  onRestack,
  onToMain,
  onClose,
  gesture,
  textAreaRef,
  keys,
  style,
  fonts,
  onCamLayout,
  background,
  natural,
  canvas,
  onEdit,
  arrange,
  defaultName,
}: {
  overlay: Overlay;
  /** The layer's picture size (raster or video frame); null until loaded. */
  natural: Size | null;
  canvas: Size;
  /** Changes the layer as a whole (crop, stretch, fit, frame, name). */
  onEdit: LayerEdit;
  /** Align / distribute over the picked layers. */
  arrange: ArrangeControls;
  /** What the layer is called until it's renamed. */
  defaultName: string;
  /** Video layers: place as a webcam (webcamLayout.ts); null = by hand. */
  onCamLayout?: (layout: CamLayout | null) => void;
  /** Video layers: webcam background removal. */
  background?: MatteControls;
  keys: KeyframeControls;
  /** Uploaded fonts to offer, and uploading another. */
  fonts: { custom: { key: string; label: string }[]; onUpload: (file: File) => void };
  /** Copy this layer's style / paste a copied one here. */
  style: { onCopy: () => void; onPaste?: () => void };
  total: number;
  /** Length of a video layer's source, to cap its end. */
  sourceDuration?: number;
  onChange: (patch: Partial<Overlay>) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onRestack: (dir: 1 | -1) => void;
  /** Video layers: moves it into the main track at its start. */
  onToMain?: () => void;
  onClose: () => void;
  gesture: Gesture;
  textAreaRef?: React.RefObject<HTMLTextAreaElement | null>;
}) {
  const o = overlay;
  const proLabel = useProLabel();
  const shortcutKeys = useShortcutKeys();
  const title =
    o.kind === "text"
      ? o.keystroke
        ? "Shortcut"
        : "Text"
      : o.kind === "image"
        ? "Image"
        : o.kind === "video"
          ? "Video layer"
          : o.kind === "shape"
            ? SHAPE_LABELS[o.shape.type]
            : `Sticker · ${getStickerDef(o.stickerId)?.label ?? ""}`;
  const setShape = (patch: Partial<ShapeStyle>) => o.kind === "shape" && onChange({ shape: { ...o.shape, ...patch } } as Partial<Overlay>);
  const setText = (patch: Partial<TextStyle>) => o.kind === "text" && onChange({ text: { ...o.text, ...patch } } as Partial<Overlay>);
  const [tab, setTab] = useState<LayerTab>("basic");
  const animated =
    (o.animIn && o.animIn !== "none") || (o.animOut && o.animOut !== "none") || (o.loop && o.loop !== "none") || (o.kind === "text" && o.text.anim && o.text.anim !== "none");
  const masked = !!o.mask || (o.blend && o.blend !== "normal");
  const tabs = LAYER_TABS.map((t) => ({ ...t, label: (t.id === "animation" && animated) || (t.id === "mask" && masked) ? `${t.label} •` : t.label }));

  return (
    <PanelShell title={title} onClose={onClose} top={<PanelTabs label="Layer settings" bare tabs={tabs} value={tab} onChange={setTab} />}>
      <div className="mb-3 flex items-center gap-0.5 rounded-lg border border-border bg-surface p-1" role="toolbar" aria-label="Layer actions">
        <IconAction label="Bring forward" onClick={() => onRestack(1)}>
          <span className="text-sm leading-none">↑</span>
        </IconAction>
        <IconAction label="Send backward" onClick={() => onRestack(-1)}>
          <span className="text-sm leading-none">↓</span>
        </IconAction>
        <IconAction label={o.hidden ? "Show" : "Hide"} onClick={() => onChange({ hidden: !o.hidden })}>
          {o.hidden ? <EyeOffIcon width={15} height={15} /> : <EyeIcon width={15} height={15} />}
        </IconAction>
        <IconAction label={o.locked ? "Unlock" : "Lock"} onClick={() => onChange({ locked: !o.locked })}>
          {o.locked ? <LockIcon width={15} height={15} /> : <UnlockIcon width={15} height={15} />}
        </IconAction>
        <IconAction label={`Duplicate (${shortcutKeys.mod}+D)`} onClick={onDuplicate}>
          <DuplicateIcon width={15} height={15} />
        </IconAction>
        <IconAction label="Copy style: the look, animation, mask and blend of this layer" onClick={style.onCopy}>
          <CopyIcon width={15} height={15} />
        </IconAction>
        {style.onPaste && (
          <IconAction label="Paste style" onClick={style.onPaste}>
            <PasteIcon width={15} height={15} />
          </IconAction>
        )}
        <span className="flex-1" />
        <IconAction label="Delete layer" onClick={onDelete} danger>
          <TrashIcon width={15} height={15} />
        </IconAction>
      </div>
      <div>
        {tab === "basic" && (
        <>
        {!o.caption && (
          <div className="mb-3">
          <Field label="Layer name">
            <input
              // Remounted when the name changes elsewhere (the Layers list), so it shows it.
              key={`${o.id}:${o.name ?? ""}`}
              type="text"
              defaultValue={o.name ?? ""}
              placeholder={defaultName}
              maxLength={60}
              aria-label="Layer name"
              onBlur={(e) => {
                const v = e.target.value.trim();
                if (v !== (o.name ?? "")) onEdit((cur) => ({ ...cur, name: v || undefined }) as Overlay);
              }}
              onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
              className={inputCls}
            />
          </Field>
          </div>
        )}
        {o.kind === "shape" && (
          <Section title="Shape">
            <ColorField label="Color" value={o.shape.color} onChange={(color) => setShape({ color })} gesture={gesture} />
            {o.shape.type !== "outline" && (
              <label className="flex items-center gap-2 text-xs font-medium text-foreground">
                <input type="checkbox" className="accent-[var(--accent)]" checked={o.shape.filled} onChange={(e) => setShape({ filled: e.target.checked })} />
                {o.shape.type === "circle" || o.shape.type === "rect" ? "Tinted fill" : "Filled"}
              </label>
            )}
            {o.shape.type !== "step" && (
              <SliderField
                label="Proportions"
                value={o.shape.aspect}
                min={o.shape.type === "arrow" ? 1.5 : 0.3}
                max={o.shape.type === "arrow" ? 6 : 4}
                step={0.05}
                format={(v) => `${v.toFixed(2)} : 1`}
                onChange={(aspect) => setShape({ aspect })}
                gesture={gesture}
              />
            )}
            {(o.shape.type === "circle" || o.shape.type === "rect" || o.shape.type === "outline" || !o.shape.filled) && (
              <SliderField label="Line width" value={o.shape.stroke} min={0.02} max={0.2} step={0.005} format={(v) => `${Math.round(v * 100)}%`} onChange={(stroke) => setShape({ stroke })} gesture={gesture} />
            )}
            {o.shape.type === "step" && (
              <SliderField label="Number" value={o.shape.number} min={1} max={99} step={1} onChange={(number) => setShape({ number })} gesture={gesture} />
            )}
            {o.shape.type === "callout" && (
              <Field label="Callout text">
                <textarea value={o.shape.text} rows={2} maxLength={120} onChange={(e) => setShape({ text: e.target.value })} className={inputCls} />
              </Field>
            )}
            {o.shape.type === "arrow" && <Hint>Rotate the layer (handle on the preview, or Rotation below) to aim the arrow.</Hint>}
          </Section>
        )}
        {o.kind === "text" && (
          <>
            <Section title="Text">
            <textarea
              ref={textAreaRef}
              value={o.text.content}
              rows={3}
              onFocus={gesture.onGestureStart}
              onBlur={gesture.onGestureEnd}
              onChange={(e) => setText({ content: e.target.value })}
              aria-label="Text content"
              className={`${inputCls} resize-y`}
            />
            <div className="grid grid-cols-[1fr_6rem] gap-2">
              <Field label="Font">
                <select className={inputCls} value={o.text.font} onChange={(e) => setText({ font: e.target.value })}>
                  {Object.entries(TEXT_FONTS).map(([k, f]) => (
                    <option key={k} value={k}>
                      {f.label}
                    </option>
                  ))}
                  {fonts.custom.length > 0 && (
                    <optgroup label="Your fonts">
                      {fonts.custom.map((f) => (
                        <option key={f.key} value={f.key}>
                          {f.label}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
                <FontUpload onUpload={fonts.onUpload} />
              </Field>
              <Field label="Weight">
                <select className={inputCls} value={o.text.weight} onChange={(e) => setText({ weight: Number(e.target.value) as TextStyle["weight"] })}>
                  <option value={400}>Regular</option>
                  <option value={700}>Bold</option>
                  <option value={900}>Black</option>
                </select>
              </Field>
            </div>
            <SliderField label="Size" value={Math.round(o.text.size * 1000) / 10} min={1.5} max={30} step={0.5} format={(v) => `${v}`} onChange={(v) => setText({ size: v / 100 })} gesture={gesture} />
            <div className="flex items-center gap-1">
              {(["left", "center", "right"] as const).map((a) => (
                <StyleToggle key={a} label={`Align ${a}`} on={o.text.align === a} onClick={() => setText({ align: a })}>
                  <AlignGlyph align={a} />
                </StyleToggle>
              ))}
              <span className="mx-1 h-5 w-px bg-border" aria-hidden />
              <StyleToggle label="Italic" on={o.text.italic} onClick={() => setText({ italic: !o.text.italic })}>
                <span className="font-serif text-sm italic">I</span>
              </StyleToggle>
              <StyleToggle label="Shadow" on={o.text.shadow} onClick={() => setText({ shadow: !o.text.shadow })}>
                <span className="text-sm font-bold [text-shadow:1px_1px_0_rgba(0,0,0,.6)]">S</span>
              </StyleToggle>
            </div>
            </Section>
            <Section title="Color">
            <div className="grid grid-cols-3 gap-2">
              <ColorSwatch label="Text" value={o.text.color} onChange={(color) => setText({ color })} gesture={gesture} />
              <ColorSwatch label="Outline" value={o.text.strokeColor} onChange={(strokeColor) => setText({ strokeColor })} gesture={gesture} />
              <ColorSwatch label="Box" value={o.text.background} onChange={(background) => setText({ background })} gesture={gesture} />
            </div>
            <SliderField label="Outline width" value={Math.round(o.text.strokeWidth * 100)} min={0} max={15} neutral={0} onChange={(v) => setText({ strokeWidth: v / 100 })} gesture={gesture} />
            <SliderField label="Box opacity" value={Math.round(o.text.backgroundOpacity * 100)} min={0} max={100} neutral={0} format={(v) => `${v}%`} onChange={(v) => setText({ backgroundOpacity: v / 100 })} gesture={gesture} />
            </Section>
            <Section title="Spacing" defaultOpen={o.text.letterSpacing !== 0 || Math.round(o.text.lineHeight * 100) !== 115}>
            <SliderField label="Letters" value={Math.round(o.text.letterSpacing * 100)} min={-10} max={50} neutral={0} onChange={(v) => setText({ letterSpacing: v / 100 })} gesture={gesture} />
            <SliderField label="Lines" value={Math.round(o.text.lineHeight * 100)} min={80} max={250} neutral={115} format={(v) => `${(v / 100).toFixed(2)}`} onChange={(v) => setText({ lineHeight: v / 100 })} gesture={gesture} />
            </Section>
            <Section title="Text effects" defaultOpen={!!(o.text.glow || o.text.gradient || o.text.curve)}>
              <label className="flex items-center justify-between text-xs font-medium text-foreground">
                Glow
                <input
                  type="checkbox"
                  className="accent-[var(--accent)]"
                  checked={!!o.text.glow}
                  onChange={(e) => setText({ glow: e.target.checked ? { color: o.text.color === "#ffffff" ? "#22d3ee" : o.text.color, size: 0.5 } : undefined })}
                />
              </label>
              {o.text.glow && (
                <div className="space-y-2.5">
                  <ColorField label="Glow color" value={o.text.glow.color} onChange={(color) => setText({ glow: { ...o.text.glow!, color } })} gesture={gesture} />
                  <SliderField label="Glow size" value={Math.round(o.text.glow.size * 100)} min={5} max={100} neutral={50} format={(v) => `${v}%`} onChange={(v) => setText({ glow: { ...o.text.glow!, size: v / 100 } })} gesture={gesture} />
                </div>
              )}
              <label className="flex items-center justify-between text-xs font-medium text-foreground">
                Gradient fill
                <input type="checkbox" className="accent-[var(--accent)]" checked={!!o.text.gradient} onChange={(e) => setText({ gradient: e.target.checked ? "#7c5cff" : undefined })} />
              </label>
              {o.text.gradient && <ColorField label="Bottom color" value={o.text.gradient} onChange={(gradient) => setText({ gradient })} gesture={gesture} />}
              <SliderField
                label="Curve"
                value={Math.round((o.text.curve ?? 0) * 100)}
                min={-100}
                max={100}
                neutral={0}
                format={(v) => (v === 0 ? "Straight" : v > 0 ? `Arch ${v}%` : `Smile ${-v}%`)}
                onChange={(v) => setText({ curve: v === 0 ? undefined : v / 100 })}
                gesture={gesture}
              />
            </Section>
          </>
        )}

        <Section title="Timing" defaultOpen={false} aside={<span className="font-mono text-[11px] text-muted">{formatTime(o.end - o.start, true)}</span>}>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Appears at">
              <SecondsInput value={o.start} min={0} max={o.end - 0.2} onCommit={(start) => onChange({ start })} />
            </Field>
            <Field label="Disappears at">
              <SecondsInput
                value={o.end}
                min={o.start + 0.2}
                max={Math.max(o.start + 0.2, o.kind === "video" && sourceDuration ? Math.min(total, o.start + sourceDuration - o.offset) : total)}
                onCommit={(end) => onChange({ end })}
              />
            </Field>
          </div>
        </Section>

        {o.kind === "video" && (
          <Section title="Sound">
            <SliderField
              label="Volume"
              value={Math.round(o.volume * 100)}
              min={0}
              max={200}
              neutral={100}
              format={(v) => `${v}%`}
              onChange={(v) => onChange({ volume: v / 100 } as Partial<Overlay>)}
              gesture={gesture}
            />
            <Hint>
              Plays from {formatTime(o.offset, true)} of its video. Drag the layer&apos;s left edge on the timeline to start later in the video.
            </Hint>
          </Section>
        )}
        {o.kind === "video" && onCamLayout && <CamLayoutSection layout={o.camLayout} onChange={onCamLayout} />}

        <OverlayTransformFields overlay={o} onChange={onChange} gesture={gesture} keys={keys} natural={natural} canvas={canvas} onEdit={onEdit} />
        {o.kind === "video" && <LayerFrameSection frame={o.frame} onChange={(frame) => onEdit((cur) => ({ ...cur, frame }) as Overlay)} gesture={gesture} />}
        {!o.locked && <ArrangeBar controls={arrange} />}
        </>
        )}

        {tab === "mask" && (
        <>
        {o.kind === "video" && background && (
          <BackgroundSection matte={o.matte ?? null} controls={background} onChange={(matte) => onChange({ matte } as Partial<Overlay>)} gesture={gesture} />
        )}
        <Section
          title={
            <>
              Blend
              <ProTag />
            </>
          }
        >
          <Field label="Blend mode">
            <select className={inputCls} value={o.blend ?? "normal"} onChange={(e) => onChange({ blend: e.target.value as BlendMode })}>
              {(Object.keys(BLEND_LABELS) as BlendMode[]).map((k) => (
                <option key={k} value={k}>
                  {BLEND_LABELS[k]}
                </option>
              ))}
            </select>
          </Field>
          {(o.kind === "image" || (o.kind === "video" && !o.matte)) && <ChromaKeySection overlay={o} onChange={onChange} gesture={gesture} />}
        </Section>
        <MaskSection mask={o.mask} onChange={(mask) => onChange({ mask })} gesture={gesture} />
        </>
        )}

        {tab === "animation" && (
        <>
        {o.kind === "text" && (
          <Section title="Text animation">
            <Field label="Style">
              <select className={inputCls} value={o.text.anim ?? "none"} onChange={(e) => setText({ anim: e.target.value as TextAnim })}>
                {(Object.keys(TEXT_ANIM_LABELS) as TextAnim[]).map((k) => (
                  <option key={k} value={k}>
                    {proLabel(TEXT_ANIM_LABELS[k], k === "karaoke")}
                  </option>
                ))}
              </select>
            </Field>
            {o.text.anim === "karaoke" && (
              <ColorField label="Highlight" value={o.text.highlight ?? "#facc15"} onChange={(highlight) => setText({ highlight })} gesture={gesture} />
            )}
            {(o.text.anim === "words" || o.text.anim === "karaoke") && (
              <Hint>
                {o.words?.length ? "Follows when each word is spoken." : "Words are spread evenly over the layer's time. Auto captions follow the speech."}
              </Hint>
            )}
          </Section>
        )}
        <Section title="In, out and loop" hint="For movement of your own, use the keyframe buttons under Position & size on the Basic tab: set the position, size or rotation at two points in time.">
        <div className="grid grid-cols-2 gap-2">
          <Field label="Entrance">
            <select className={inputCls} value={o.animIn} onChange={(e) => onChange({ animIn: e.target.value as AnimIn })}>
              {(Object.keys(ANIM_IN_LABELS) as AnimIn[]).map((k) => (
                <option key={k} value={k}>
                  {ANIM_IN_LABELS[k]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Exit">
            <select className={inputCls} value={o.animOut} onChange={(e) => onChange({ animOut: e.target.value as AnimOut })}>
              {(Object.keys(ANIM_OUT_LABELS) as AnimOut[]).map((k) => (
                <option key={k} value={k}>
                  {ANIM_OUT_LABELS[k]}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field label="Loop (repeats while it shows)">
          <select className={inputCls} value={o.loop ?? "none"} onChange={(e) => onChange({ loop: e.target.value === "none" ? undefined : (e.target.value as LoopAnim) })}>
            <option value="none">None</option>
            {(Object.keys(LOOPS) as Exclude<LoopAnim, "none">[]).map((k) => (
              <option key={k} value={k}>
                {LOOPS[k].label}
              </option>
            ))}
          </select>
        </Field>
        </Section>
        </>
        )}

        {o.kind === "video" && onToMain && (
          <div className="mt-3">
            <ActionButton onClick={onToMain} title="Put this video into the main track at its start, cutting the clip playing there">
              Move into main track
            </ActionButton>
          </div>
        )}
      </div>
    </PanelShell>
  );
}

/** A square on/off button for text styling (alignment, italic, shadow). */
function StyleToggle({ label, on, onClick, children }: { label: string; on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`grid h-7 w-7 place-items-center rounded-md border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-2 ${
        on ? "border-accent/60 bg-accent/15 text-foreground" : "border-border bg-surface text-muted hover:text-foreground"
      }`}
    >
      {children}
    </button>
  );
}

/** Three short lines, aligned left, center or right. */
function AlignGlyph({ align }: { align: "left" | "center" | "right" }) {
  const x = (w: number) => (align === "left" ? 4 : align === "right" ? 20 - w : 12 - w / 2);
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
      <path d={`M${x(16)} 6h16M${x(10)} 12h10M${x(14)} 18h14`} />
    </svg>
  );
}

/** A color well with its name under it, for a row of colors. */
function ColorSwatch({ label, value, onChange, gesture }: { label: string; value: string; onChange: (v: string) => void; gesture: Gesture }) {
  return (
    <label className="flex flex-col items-center gap-1 text-[11px] text-muted">
      <input
        type="color"
        value={value}
        onFocus={gesture.onGestureStart}
        onBlur={gesture.onGestureEnd}
        onChange={(e) => onChange(e.target.value)}
        className="h-8 w-full cursor-pointer rounded-md border border-border bg-surface"
        aria-label={`${label} color`}
      />
      {label}
    </label>
  );
}

function OverlayTransformFields({
  overlay: o,
  onChange,
  gesture,
  keys,
  natural,
  canvas,
  onEdit,
}: {
  overlay: Overlay;
  onChange: (patch: Partial<Overlay>) => void;
  gesture: Gesture;
  keys: KeyframeControls;
  natural: Size | null;
  canvas: Size;
  onEdit: LayerEdit;
}) {
  const time = useClockTime(keys.clock);
  return (
    <>
      <LayerTransformSection overlay={o} natural={natural} canvas={canvas} clock={keys.clock} onChange={onChange} onEdit={onEdit} gesture={gesture} />
      <Section title="Keyframes" defaultOpen={!!keys.keyframes?.length}>
        <KeyframeBar time={time} keys={keys} />
      </Section>
    </>
  );
}

/** Shape mask controls, shared by clips and layers. */
function MaskSection({ mask, onChange, gesture }: { mask: ShapeMask | null | undefined; onChange: (mask: ShapeMask | null) => void; gesture: Gesture }) {
  const proLabel = useProLabel();
  const m = mask;
  const set = (patch: Partial<ShapeMask>) => m && onChange({ ...m, ...patch });
  const pct = (v: number) => `${v}%`;
  return (
    <Section title="Mask" defaultOpen={!!m}>
      <Field label="Shape">
        <select
          className={inputCls}
          value={m?.shape ?? "none"}
          onChange={(e) => {
            const shape = e.target.value as ShapeMask["shape"] | "none";
            onChange(shape === "none" ? null : { ...(m ?? DEFAULT_MASK), shape, ...(shape === "linear" || shape === "mirror" ? { h: m?.h ?? 0.4 } : {}) });
          }}
        >
          <option value="none">None</option>
          {(Object.keys(MASK_LABELS) as ShapeMask["shape"][]).map((k) => (
            <option key={k} value={k}>
              {proLabel(MASK_LABELS[k], k === "linear" || k === "mirror")}
            </option>
          ))}
        </select>
      </Field>
      {m && (
        <>
          <SliderField label="Center X" value={Math.round(m.x * 100)} min={0} max={100} neutral={50} format={pct} onChange={(v) => set({ x: v / 100 })} gesture={gesture} />
          <SliderField label="Center Y" value={Math.round(m.y * 100)} min={0} max={100} neutral={50} format={pct} onChange={(v) => set({ y: v / 100 })} gesture={gesture} />
          {(m.shape === "circle" || m.shape === "rect") && (
            <SliderField label="Width" value={Math.round(m.w * 100)} min={2} max={200} neutral={60} format={pct} onChange={(v) => set({ w: v / 100 })} gesture={gesture} />
          )}
          {m.shape !== "linear" && (
            <SliderField label={m.shape === "mirror" ? "Band height" : "Height"} value={Math.round(m.h * 100)} min={2} max={200} neutral={60} format={pct} onChange={(v) => set({ h: v / 100 })} gesture={gesture} />
          )}
          <SliderField label="Rotation" value={Math.round(m.rotation)} min={-180} max={180} neutral={0} format={(v) => `${v}°`} onChange={(v) => set({ rotation: v })} gesture={gesture} />
          <SliderField label="Feather" value={Math.round(m.feather * 100)} min={0} max={100} neutral={10} format={pct} onChange={(v) => set({ feather: v / 100 })} gesture={gesture} />
          {m.shape === "rect" && (
            <SliderField label="Corner radius" value={Math.round((m.radius ?? 0) * 100)} min={0} max={100} neutral={0} format={pct} onChange={(v) => set({ radius: v / 100 })} gesture={gesture} />
          )}
          <Toggle
            label={
              <>
                Invert (show the outside)
                <ProTag />
              </>
            }
            checked={m.invert}
            onChange={(invert) => set({ invert })}
          />
        </>
      )}
    </Section>
  );
}

function FontUpload({ onUpload }: { onUpload: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        accept=".ttf,.otf,.woff,.woff2"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onUpload(f);
          e.target.value = "";
        }}
      />
      <button type="button" className="mt-1 text-[11px] font-semibold text-accent-2 hover:underline" onClick={() => input.current?.click()}>
        Upload a font…
        <ProTag />
      </button>
    </>
  );
}

const BLEND_LABELS: Record<BlendMode, string> = {
  normal: "Normal",
  multiply: "Multiply",
  screen: "Screen",
  overlay: "Overlay",
  darken: "Darken",
  lighten: "Lighten",
  add: "Add",
  difference: "Difference",
};

type EyeDropperCtor = new () => { open: () => Promise<{ sRGBHex: string }> };

export interface MatteControls {
  /** Why background removal can't run on this layer, or null. */
  unsupported: string | null;
  /** The engine's work on this layer's video. */
  job: MatteJob | null;
  /** The chosen background image or video, if it's still there. */
  bgSource: MediaSource | null;
  onPickImage: () => void;
  onPickVideo: () => void;
  onRetry: () => void;
}

const MATTE_MODES = ["original", "remove", "blur", "image", "video"] as const;

/** Webcam background removal (matte.ts): no green screen needed. The mask
 * is made on this computer the first time; switching modes or adjusting
 * the edge afterwards is instant. */
function BackgroundSection({
  matte,
  controls,
  onChange,
  gesture,
  modes = MATTE_MODES,
  label = "Webcam background",
  hint,
}: {
  matte: WebcamMatte | null;
  controls: MatteControls;
  onChange: (m: WebcamMatte | null) => void;
  gesture: Gesture;
  /** The choices offered ("original" = off). */
  modes?: readonly (typeof MATTE_MODES)[number][];
  label?: string;
  hint?: ReactNode;
}) {
  const m = matte ? fullMatte(matte) : null;
  const set = (patch: Partial<WebcamMatte>) => m && onChange({ ...m, ...patch });
  const { unsupported, job, bgSource } = controls;
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const missingBg = !!m && (m.mode === "image" || m.mode === "video") && !!m.bgSourceId && !bgSource;
  return (
    <Section title={label} defaultOpen={!!m} hint={!unsupported && hint ? hint : undefined}>
      {unsupported ? (
        <Hint>{unsupported}</Hint>
      ) : (
        <>
          <Chips
            label={label}
            value={m ? m.mode : "original"}
            onChange={(mode) => (mode === "original" ? onChange(null) : onChange({ ...(m ?? DEFAULT_MATTE), mode }))}
            options={modes.map((k) => ({ value: k, label: k === "original" ? "Original" : MATTE_MODE_LABELS[k] }))}
          />
          {m && (
            <Chips
              label="Edge detail"
              value={m.detail}
              onChange={(detail) => set({ detail })}
              options={[
                { value: "fine", label: "Fine hair" },
                { value: "fast", label: "Faster" },
              ]}
            />
          )}
          {m && job?.status === "working" && (
            <div className="space-y-1" role="status">
              <div className="h-1.5 overflow-hidden rounded-full bg-surface-3">
                <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: pct(job.progress) }} />
              </div>
              <Hint>Finding you in the video… {pct(job.progress)}. Runs on this computer; you can keep editing.</Hint>
            </div>
          )}
          {m && job?.status === "error" && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-red-500/40 bg-red-500/5 p-2 text-[11px] text-red-600 dark:text-red-400" role="alert">
              <span>{job.message}</span>
              <button type="button" onClick={controls.onRetry} className="shrink-0 rounded border border-border px-2 py-0.5 font-semibold text-foreground hover:border-accent/40">
                Try again
              </button>
            </div>
          )}
          {m?.mode === "blur" && <SliderField label="Blur" value={m.blur} min={0} max={100} neutral={DEFAULT_MATTE.blur} onChange={(blur) => set({ blur })} gesture={gesture} />}
          {m && (m.mode === "image" || m.mode === "video") && (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={m.mode === "image" ? controls.onPickImage : controls.onPickVideo}
                  className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-foreground hover:border-accent/40"
                >
                  {bgSource ? "Change…" : m.mode === "image" ? "Choose image…" : "Choose video…"}
                </button>
                <span className="min-w-0 truncate text-[11px] text-muted">
                  {missingBg ? "The background file is missing. Choose it again." : bgSource ? "Background set" : "No background chosen yet"}
                </span>
              </div>
              {bgSource && (
                <>
                  <Chips label="Background fit" value={m.fit} onChange={(fit) => set({ fit })} options={[{ value: "fill", label: "Fill" }, { value: "fit", label: "Fit" }]} />
                  <SliderField label="Zoom" value={m.scale} min={1} max={4} step={0.05} neutral={1} format={(v) => `${v.toFixed(2)}×`} onChange={(scale) => set({ scale })} gesture={gesture} />
                  <SliderField label="Left / right" value={m.x} min={0} max={1} step={0.01} neutral={0.5} format={pct} onChange={(x) => set({ x })} gesture={gesture} />
                  <SliderField label="Up / down" value={m.y} min={0} max={1} step={0.01} neutral={0.5} format={pct} onChange={(y) => set({ y })} gesture={gesture} />
                  {m.mode === "video" && <Toggle label="Loop the video" hint="Off: hold its last frame" checked={m.loop} onChange={(loop) => set({ loop })} />}
                </>
              )}
            </div>
          )}
          {m && (
            <details className="group rounded-lg bg-surface-2/50 px-2.5 py-2">
              <summary className="flex cursor-pointer list-none items-center gap-1.5 text-xs font-semibold text-foreground [&::-webkit-details-marker]:hidden">
                <span className="transition-transform group-open:rotate-90" aria-hidden>
                  ›
                </span>
                Edge
              </summary>
              <div className="mt-2.5 space-y-2.5">
                <SliderField
                  label="Outline"
                  value={m.edge}
                  min={-100}
                  max={100}
                  neutral={0}
                  format={(v) => (v === 0 ? "As found" : v < 0 ? `Tighter ${-Math.round(v)}` : `Looser ${Math.round(v)}`)}
                  onChange={(edge) => set({ edge })}
                  gesture={gesture}
                />
                <SliderField label="Softness" value={m.soft} min={0} max={100} neutral={DEFAULT_MATTE.soft} onChange={(soft) => set({ soft })} gesture={gesture} />
                <Hint>Tighter trims leftover background around hair and shoulders; looser brings back edges that were cut off.</Hint>
                <button
                  type="button"
                  onClick={() => set({ edge: DEFAULT_MATTE.edge, soft: DEFAULT_MATTE.soft, blur: DEFAULT_MATTE.blur, fit: DEFAULT_MATTE.fit, x: 0.5, y: 0.5, scale: 1, loop: true })}
                  className="text-[11px] font-semibold text-accent hover:underline dark:text-accent-light"
                >
                  Reset adjustments
                </button>
              </div>
            </details>
          )}
        </>
      )}
    </Section>
  );
}

function ChromaKeySection({ overlay: o, onChange, gesture }: { overlay: Overlay; onChange: (patch: Partial<Overlay>) => void; gesture: Gesture }) {
  const key = o.key;
  const dropper = typeof window !== "undefined" ? (window as unknown as { EyeDropper?: EyeDropperCtor }).EyeDropper : undefined;
  return (
    <div className="space-y-3 rounded-lg bg-surface-2/50 p-2.5">
      <Toggle
        label={
          <>
            Remove a color (green screen)
            <ProTag />
          </>
        }
        checked={!!key}
        onChange={(on) => onChange({ key: on ? DEFAULT_KEY : null })}
      />
      {key && (
        <>
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <ColorField label="Key color" value={key.color} onChange={(color) => onChange({ key: { ...key, color } })} gesture={gesture} />
            </div>
            {dropper && (
              <button
                type="button"
                title="Pick the color from the screen"
                className="h-8 rounded-md border border-border px-2 text-xs text-foreground hover:border-accent/50"
                onClick={() =>
                  new dropper()
                    .open()
                    .then((r) => onChange({ key: { ...key, color: r.sRGBHex.slice(0, 7) } }))
                    .catch(() => {})
                }
              >
                Pick
              </button>
            )}
          </div>
          <SliderField label="Strength" value={key.similarity} min={1} max={100} neutral={DEFAULT_KEY.similarity} onChange={(similarity) => onChange({ key: { ...key, similarity } })} gesture={gesture} />
          <SliderField label="Edge softness" value={key.smoothness} min={0} max={100} neutral={DEFAULT_KEY.smoothness} onChange={(smoothness) => onChange({ key: { ...key, smoothness } })} gesture={gesture} />
        </>
      )}
    </div>
  );
}

// --- Audio --------------------------------------------------------------------

export interface VoiceoverControls {
  /** Timeline time the take started at; null when not recording. */
  recordingFrom: number | null;
  clock: Clock;
  level: () => number;
  onStart: () => void;
  onStop: () => void;
  onCancel: () => void;
}

/** Text to speech (desktop app): what it needs from the editor. */
export interface TtsControls {
  /** Voices to learn from: "video" (the timeline's speech) and audio tracks. */
  voices: { value: string; label: string }[];
  languages: { code: string; label: string }[];
  busy: boolean;
  onSpeak: (script: string, from: string, target: string, quality: "fast" | "accurate" | "auto") => void;
}

/** Type a script; it's said in a voice from the project and added as an
 * audio track at the playhead. */
function TextToSpeechSection({ tts }: { tts: TtsControls }) {
  const [script, setScript] = useState("");
  const [from, setFrom] = useState(tts.voices[0]?.value ?? "video");
  const [target, setTarget] = useState(tts.languages[0]?.code ?? "en");
  const [quality, setQuality] = useState<"fast" | "accurate" | "auto">("auto");
  const voice = tts.voices.some((v) => v.value === from) ? from : (tts.voices[0]?.value ?? "video");
  if (tts.voices.length === 0) return <Hint>Add a video with speech or record a voiceover first: the voice is learned from it.</Hint>;
  return (
    <div className="space-y-2.5">
      <textarea
        className={`${inputCls} min-h-24 resize-y leading-snug`}
        placeholder="Type what the voice should say. A blank line makes a longer pause."
        value={script}
        maxLength={5000}
        onChange={(e) => setScript(e.target.value)}
        onKeyDown={(e) => e.stopPropagation()}
        aria-label="Script to say"
      />
      <div className="grid grid-cols-2 gap-2">
        <Field label="Voice">
          <select className={inputCls} value={voice} onChange={(e) => setFrom(e.target.value)}>
            {tts.voices.map((v) => (
              <option key={v.value} value={v.value}>
                {v.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Language">
          <select className={inputCls} value={target} onChange={(e) => setTarget(e.target.value)}>
            {tts.languages.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {target === "en" && (
        <Chips
          label="Voice quality"
          value={quality}
          onChange={setQuality}
          options={[
            { value: "auto" as const, label: "Auto" },
            { value: "fast" as const, label: "Fast" },
            { value: "accurate" as const, label: "Natural" },
          ]}
        />
      )}
      <button
        type="button"
        onClick={() => tts.onSpeak(script, voice, target, target === "en" ? quality : "fast")}
        disabled={tts.busy || !script.trim()}
        className="btn-primary w-full rounded-lg py-2 text-xs font-semibold disabled:opacity-50"
      >
        {tts.busy ? "Making the voice…" : "Say it"}
      </button>
    </div>
  );
}

export interface MusicControls {
  /** Seconds the music fills (the whole timeline). */
  seconds: number;
  busy: boolean;
  onMake: (style: MusicStyle, seed: number) => void;
}

/** Background music made on this device in a chosen style, exactly as long
 * as the video, ending on a final chord; its beats come marked. */
function MakeMusicSection({ music }: { music: MusicControls }) {
  const [style, setStyle] = useState<MusicStyle>("upbeat");
  const [seed, setSeed] = useState(1);
  const styles = Object.keys(MUSIC_STYLES) as MusicStyle[];
  if (music.seconds < MIN_MUSIC_SECONDS) return <Hint>Add some video first: the music is made as long as the video.</Hint>;
  return (
    <div className="space-y-2.5">
      <Chips label="Music style" value={style} onChange={setStyle} options={styles.map((k) => ({ value: k, label: MUSIC_STYLES[k].label }))} />
      <Hint>{MUSIC_STYLES[style].hint}</Hint>
      <button
        type="button"
        disabled={music.busy}
        onClick={() => {
          music.onMake(style, seed);
          setSeed((v) => v + 1);
        }}
        className="btn-primary w-full rounded-lg py-2 text-xs font-semibold disabled:opacity-50"
      >
        {music.busy ? "Making music…" : `Make ${formatTime(Math.min(music.seconds, MAX_MUSIC_SECONDS))} of music`}
      </button>
    </div>
  );
}

type AudioSource = "music" | "tts";

/** A square choice in the Audio panel's "Add" grid. */
function SourceTile({ icon, title, sub, onClick, active }: { icon: ReactNode; title: string; sub: string; onClick: () => void; active?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex flex-col items-start gap-1.5 rounded-lg border p-2.5 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-2 ${
        active ? "border-accent/60 bg-accent/10" : "border-border bg-surface hover:border-accent/40 hover:bg-surface-2"
      }`}
    >
      <span className={`grid h-7 w-7 place-items-center rounded-lg ${active ? "bg-accent text-white" : "bg-surface-3 text-foreground"}`}>{icon}</span>
      <span className="text-xs font-semibold text-foreground">{title}</span>
      <span className="-mt-1 text-[10px] leading-tight text-muted">{sub}</span>
    </button>
  );
}

export function AudioAddPanel({
  audio,
  onUpload,
  onSelect,
  onClose,
  voiceover,
  onAddSfx,
  mixer,
  tts,
  music,
  onOpenScript,
}: {
  /** Opens the Script page (a voiceover said line by line); absent = the
   * quick text to speech box here. */
  onOpenScript?: () => void;
  /** Music made on this device (musicGen.ts), fitted to the video. */
  music?: MusicControls;
  /** Text to speech; absent = no local engine (the website). */
  tts?: TtsControls;
  /** The mix (MixerPanel), on its own tab. */
  mixer?: ReactNode;
  audio: AudioClip[];
  onUpload: (file: File) => void;
  onAddSfx: (def: SfxDef) => void;
  onSelect: (id: string) => void;
  onClose: () => void;
  voiceover: VoiceoverControls;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [pane, setPane] = useState<"add" | "mix">("add");
  const [source, setSource] = useState<AudioSource | null>(null);
  const pick = (s: AudioSource) => setSource((cur) => (cur === s ? null : s));
  const canRecord = voiceoverSupported();
  return (
    <PanelShell
      title="Audio"
      onClose={onClose}
      top={
        mixer && (
          <PanelTabs
            label="Audio"
            bare
            value={pane}
            onChange={setPane}
            tabs={[
              { id: "add", label: "Add audio" },
              { id: "mix", label: `Mix · ${audio.length + 1} tracks` },
            ]}
          />
        )
      }
    >
      <input
        ref={input}
        type="file"
        accept="audio/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onUpload(f);
          e.target.value = "";
        }}
      />
      {pane === "mix" && mixer ? (
        mixer
      ) : (
        <>
          <VoiceoverRecording controls={voiceover} />
          <div className="grid grid-cols-2 gap-2">
            <SourceTile icon={<UploadIcon width={15} height={15} />} title="Upload" sub="MP3, WAV, M4A, OGG · 50MB" onClick={() => input.current?.click()} />
            {canRecord && (
              <SourceTile
                icon={<MicIcon width={15} height={15} />}
                title="Record voice"
                sub="Talk over the video"
                active={voiceover.recordingFrom !== null}
                onClick={voiceover.onStart}
              />
            )}
            {music && <SourceTile icon={<MusicIcon width={15} height={15} />} title="Make music" sub="Fits the video's length" active={source === "music"} onClick={() => pick("music")} />}
            {tts && (
              <SourceTile
                icon={<SpeechIcon width={15} height={15} />}
                title="Text to speech"
                sub={onOpenScript ? "Write a script, line by line" : "Type it, hear it"}
                active={source === "tts"}
                onClick={() => (onOpenScript ? onOpenScript() : pick("tts"))}
              />
            )}
          </div>
          {source === "music" && music && (
            <div className="mt-3 rounded-lg bg-surface-2/50 p-2.5">
              <SubHead
                title="Make music"
                hint="Made on this device, free to use anywhere. Fits the video exactly and ends on a final chord; its beats are marked, so you can cut clips to the beat. Make it again for a different tune."
              />
              <MakeMusicSection music={music} />
            </div>
          )}
          {source === "tts" && tts && (
            <div className="mt-3 rounded-lg bg-surface-2/50 p-2.5">
              <SubHead
                title="Text to speech"
                hint="The voice is learned from a few seconds of the one you pick and made on this computer (a one-time model download). Only use a voice you have permission to use."
              />
              <TextToSpeechSection tts={tts} />
            </div>
          )}
          <div className="mt-4">
            <Section title="Sound effects" hint="Added at the playhead, on their own track.">
              <div className="grid grid-cols-4 gap-1.5">
                {SFX.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => onAddSfx(s)}
                    title={`Add ${s.label} at the playhead`}
                    className="flex flex-col items-center gap-1 rounded-lg border border-border bg-surface px-1 py-2 text-[10px] font-medium text-muted transition hover:border-accent/40 hover:text-foreground"
                  >
                    <span className="text-base leading-none" aria-hidden>
                      {s.icon}
                    </span>
                    <span className="w-full truncate text-center">{s.label}</span>
                  </button>
                ))}
              </div>
            </Section>
            <Section title={`On the timeline · ${audio.length}`}>
              {audio.length === 0 ? (
                <Hint>No audio yet. Add some above, or select a clip and use Detach audio.</Hint>
              ) : (
                <ul className="-mx-1">
                  {audio.map((a) => (
                    <li key={a.id}>
                      <button type="button" onClick={() => onSelect(a.id)} className="flex w-full items-center gap-2 rounded-md px-1 py-1.5 text-left text-xs hover:bg-surface-3">
                        <MusicIcon width={13} height={13} className="shrink-0 text-emerald-500" />
                        <span className="min-w-0 flex-1 truncate font-medium text-foreground">{a.label}</span>
                        <span className="shrink-0 font-mono text-[11px] text-muted">{formatTime(a.duration, true)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          </div>
        </>
      )}
    </PanelShell>
  );
}

/** Title of an opened source card, with its explanation behind an ⓘ. */
function SubHead({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="mb-2.5 flex items-center justify-between gap-2">
      <p className="text-xs font-semibold text-foreground">{title}</p>
      <InfoTip>{hint}</InfoTip>
    </div>
  );
}

/** The voiceover while it records: time, level, stop or discard. Nothing
 * otherwise (the "Record voice" tile starts it). */
function VoiceoverRecording({ controls }: { controls: VoiceoverControls }) {
  const { recordingFrom, clock, level, onStop, onCancel } = controls;
  const time = useClockTime(clock);
  const [meter, setMeter] = useState(0);
  useEffect(() => {
    if (recordingFrom === null) return;
    const id = window.setInterval(() => setMeter(level()), 80);
    return () => window.clearInterval(id);
  }, [recordingFrom, level]);

  if (recordingFrom === null) return null;
  return (
    <div className="mb-3 rounded-lg border border-red-500/50 bg-red-500/10 p-3">
      <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-red-500" aria-hidden />
        Recording · <span className="font-mono">{formatTime(Math.max(0, time - recordingFrom), true)}</span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-border" aria-hidden>
        <div className="h-full bg-red-500 transition-[width] duration-75" style={{ width: `${Math.round(meter * 100)}%` }} />
      </div>
      <Hint className="mt-2">Use headphones so the video&apos;s sound isn&apos;t recorded too.</Hint>
      <div className="mt-2.5 flex gap-2">
        <button type="button" onClick={onStop} className="btn-primary flex-1 rounded-lg py-2 text-xs font-semibold">
          ■ Stop and add
        </button>
        <button type="button" onClick={onCancel} className="flex-1 rounded-lg border border-border py-2 text-xs font-semibold text-muted hover:text-foreground">
          Discard
        </button>
      </div>
    </div>
  );
}

/** Webcam layouts for a video layer: shape, size and corner, or side by
 * side with the screen. Placed again when the canvas size changes. */
function CamLayoutSection({ layout, onChange }: { layout?: CamLayout; onChange: (l: CamLayout | null) => void }) {
  const l = layout ?? DEFAULT_CAM_LAYOUT;
  const set = (patch: Partial<CamLayout>) => onChange({ ...l, ...patch });
  return (
    <Section title="Webcam layout" defaultOpen={!!layout}>
      <Chips
        label="Webcam shape"
        value={layout ? (layout.split ? "split" : layout.shape) : "free"}
        onChange={(v) => (v === "free" ? onChange(null) : v === "split" ? set({ split: true }) : set({ shape: v as CamLayout["shape"], split: false }))}
        options={[
          ...(Object.keys(CAM_SHAPE_LABELS) as CamLayout["shape"][]).map((k) => ({ value: k as string, label: CAM_SHAPE_LABELS[k] })),
          { value: "split", label: "Side by side" },
          ...(layout ? [{ value: "free", label: "Free" }] : []),
        ]}
      />
      {layout && !layout.split && (
        <>
          <Chips label="Webcam size" value={l.size} onChange={(size) => set({ size })} options={[{ value: "small", label: "S" }, { value: "medium", label: "M" }, { value: "large", label: "L" }]} />
          <Chips
            label="Webcam corner"
            value={l.corner}
            onChange={(corner) => set({ corner })}
            options={(Object.keys(CAM_CORNER_LABELS) as CamLayout["corner"][]).map((k) => ({ value: k, label: CAM_CORNER_LABELS[k] }))}
          />
        </>
      )}
      <Hint>
        {layout?.split
          ? "The screen takes the rest of the frame: beside the webcam in a landscape video, above it in a vertical one."
          : layout
            ? "Kept in place when you change the canvas size. Dragging the layer switches to free placement."
            : "Pick a shape to place this video as a webcam bubble."}
      </Hint>
    </Section>
  );
}

/** Voice tone (voiceTone.ts): one-click enhancement, presets, and the
 * settings behind them. */
function VoiceToneSection({
  tone,
  onChange,
  onEnhance,
  enhancing,
  gesture,
}: {
  tone: VoiceTone | undefined;
  onChange: (tone: VoiceTone | undefined) => void;
  /** Enhance voice: the preset plus noise reduction (desktop) and voice loudness. */
  onEnhance: () => void;
  enhancing: boolean;
  gesture: Gesture;
}) {
  const active = toneActive(tone);
  const [open, setOpen] = useState(active && !tone?.preset);
  const t = { ...NEUTRAL_TONE, ...tone };
  const set = (patch: Partial<Omit<VoiceTone, "preset">>) => onChange(editTone(tone, patch));
  const db = (v: number) => `${v > 0 ? "+" : ""}${v} dB`;
  const pct = (v: number) => (v <= 0 ? "Off" : `${Math.round(v * 100)}%`);
  return (
    <Section
      title={
        <>
          Voice tone
          <ProTag />
        </>
      }
      hint="Enhance voice: clearer, even speech in one step (tone, background noise on desktop, and voice loudness at -16 LUFS). The preview plays exactly what the export will."
      aside={
        active ? (
          <button type="button" className="text-[11px] font-semibold text-accent-2 hover:underline" onClick={() => onChange(undefined)}>
            Turn off
          </button>
        ) : undefined
      }
    >
      <ActionButton tone="accent" onClick={onEnhance} disabled={enhancing}>
        <SparkleIcon width={14} height={14} /> {enhancing ? "Enhancing…" : "Enhance voice"}
      </ActionButton>
      <Chips
        label="Tone preset"
        value={tone?.preset ?? (active ? "custom" : "none")}
        onChange={(v) => (v === "none" ? onChange(undefined) : v !== "custom" && onChange(presetTone(v as TonePreset)))}
        options={[
          { value: "none", label: "Off" },
          ...TONE_PRESET_ORDER.map((p) => ({ value: p, label: TONE_PRESETS[p].label })),
          ...(active && !tone?.preset ? [{ value: "custom", label: "Custom" }] : []),
        ]}
      />
      {tone?.preset && <Hint>{TONE_PRESETS[tone.preset].hint}</Hint>}
      <button type="button" className="text-[11px] font-semibold text-accent-2 hover:underline" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? "Hide fine-tuning" : "Fine-tune"}
      </button>
      {open && (
        <div className="space-y-2.5 rounded-lg bg-surface-2/50 p-2.5">
          <Toggle label="Cut rumble (below 80 Hz)" checked={t.lowCut} onChange={(lowCut) => set({ lowCut })} />
          <SliderField label="Bass" value={t.bass} min={-TONE_MAX_DB} max={TONE_MAX_DB} neutral={0} format={db} onChange={(bass) => set({ bass })} gesture={gesture} />
          <SliderField label="Boxiness" value={t.mid} min={-TONE_MAX_DB} max={TONE_MAX_DB} neutral={0} format={db} onChange={(mid) => set({ mid })} gesture={gesture} />
          <SliderField label="Clarity" value={t.treble} min={-TONE_MAX_DB} max={TONE_MAX_DB} neutral={0} format={db} onChange={(treble) => set({ treble })} gesture={gesture} />
          <SliderField label="Even level" value={t.compress} min={0} max={1} step={0.05} neutral={0} format={pct} onChange={(compress) => set({ compress })} gesture={gesture} />
          <SliderField label="Soften “s”" value={t.deEss} min={0} max={1} step={0.05} neutral={0} format={pct} onChange={(deEss) => set({ deEss })} gesture={gesture} />
        </div>
      )}
    </Section>
  );
}

/** Noise reduction strengths (audio_clean.py: 6..40 dB of reduction). */
const NOISE_STRENGTHS = [
  { value: 0.25, label: "Light" },
  { value: 0.5, label: "Medium" },
  { value: 0.8, label: "Strong" },
];

/** Moves every cut of the main track onto the music's beats. */
function CutToBeats({ onCut }: { onCut: (every: BeatEvery) => void }) {
  const [every, setEvery] = useState<BeatEvery>(2);
  return (
    <div className="space-y-2 rounded-lg bg-surface-2/50 p-2.5">
      <Chips label="Cut on" value={every} onChange={setEvery} options={([1, 2, 4] as BeatEvery[]).map((v) => ({ value: v, label: BEAT_EVERY_LABELS[v] }))} />
      <ActionButton onClick={() => onCut(every)} title="Lengthen or shorten each clip a little so every cut of the video lands on the beat">
        Cut clips to the beat
      </ActionButton>
      <Hint>Each clip changes length by the least that lands its cut on a beat. Undo puts them back.</Hint>
    </div>
  );
}

export function AudioPanel({
  clip,
  sourceDuration,
  total,
  onChange,
  onSplit,
  onDuplicate,
  onDelete,
  onClose,
  gesture,
  onDuck,
  onBeats,
  onCutToBeats,
  onCleanup,
  onStems,
  cleaning,
  soloed,
  onSolo,
  onEnhance,
  enhancing = false,
  onAddCurvePoint,
  onOpenCleanup,
  onDownload,
}: {
  clip: AudioClip;
  /** Desktop: saves this track's sound as an audio file; absent = hidden. */
  onDownload?: () => void;
  /** Moves the main track's cuts onto this track's beats (beatSync.ts). */
  onCutToBeats?: (every: BeatEvery) => void;
  /** Opens Clean up audio (noise, clipping, breaths, hesitations, silences...). */
  onOpenCleanup: () => void;
  /** Adds a volume curve point at the playhead, on the current curve. */
  onAddCurvePoint: () => void;
  /** Enhance voice in one step (tone preset, noise reduction, loudness). */
  onEnhance: () => void;
  enhancing?: boolean;
  sourceDuration: number;
  total: number;
  /** Makes the noise-reduced copy at a strength 0..1; absent = no local
   * engine (the browser version), so the section explains instead. */
  onCleanup?: (strength: number, repair: boolean, restore: boolean) => void;
  /** Voice and music (the separator, on this computer): keep only the voice,
   * remove the voice, or split into a voice track and a music track;
   * absent = no local engine. */
  onStems?: (mode: "voice" | "music" | "split") => void;
  /** A copy is being made for this track. */
  cleaning?: boolean;
  /** Solo for listening (preview only). */
  soloed: boolean;
  onSolo: () => void;
  /** Finds the speech to duck under and turns ducking on. */
  onDuck: () => void;
  /** Detects the track's beats (timeline markers to snap to). */
  onBeats: () => void;
  onChange: (patch: Partial<AudioClip>) => void;
  onSplit: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onClose: () => void;
  gesture: Gesture;
}) {
  const a = clip;
  const [strength, setStrength] = useState(a.clean?.strength ?? 0.5);
  const [repair, setRepair] = useState(a.clean?.repaired ?? false);
  const [restore, setRestore] = useState(a.clean?.restored ?? false);
  const [tab, setTab] = useState<"basics" | "voice" | "music">("basics");
  const toggleCls = (on: boolean, tone: string) =>
    `grid h-7 min-w-7 place-items-center rounded-md px-1.5 text-[11px] font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-2 ${on ? tone : "text-muted hover:bg-surface-3 hover:text-foreground"}`;
  return (
    <PanelShell
      title={`Audio · ${a.label}`}
      onClose={onClose}
      top={
        <PanelTabs
          label="Audio settings"
          bare
          value={tab}
          onChange={setTab}
          tabs={[
            { id: "basics", label: "Basics" },
            { id: "voice", label: "Voice" },
            { id: "music", label: "Music" },
          ]}
        />
      }
    >
      <div className="mb-3 flex items-center gap-0.5 rounded-lg border border-border bg-surface p-1" role="toolbar" aria-label="Track actions">
        <button type="button" className={toggleCls(a.muted, "bg-rose-500/20 text-rose-500")} aria-pressed={a.muted} onClick={() => onChange({ muted: !a.muted })} title={a.muted ? "Unmute" : "Mute (exported)"}>
          M
        </button>
        <button type="button" className={toggleCls(soloed, "bg-amber-500/20 text-amber-500")} aria-pressed={soloed} onClick={onSolo} title="Solo: hear only this track (preview only)">
          S
        </button>
        <span className="mx-1 h-5 w-px bg-border" aria-hidden />
        <IconAction label="Split at the playhead (S)" onClick={onSplit}>
          <SplitIcon width={15} height={15} />
        </IconAction>
        <IconAction label="Duplicate" onClick={onDuplicate}>
          <DuplicateIcon width={15} height={15} />
        </IconAction>
        {onDownload && (
          <IconAction label="Download audio (.m4a)" onClick={onDownload}>
            <DownloadIcon width={15} height={15} />
          </IconAction>
        )}
        <span className="flex-1" />
        <IconAction label="Delete track" onClick={onDelete} danger>
          <TrashIcon width={15} height={15} />
        </IconAction>
      </div>
      <div>
        {tab === "basics" && (
        <>
        <Section title="Level">
        <SliderField label="Volume" value={Math.round(a.volume * 100)} min={0} max={200} neutral={100} format={(v) => `${v}%`} onChange={(v) => onChange({ volume: v / 100 })} gesture={gesture} />
        <SliderField label="Fade in" value={a.fadeIn} min={0} max={Math.min(5, a.duration / 2)} step={0.1} neutral={0} format={(v) => `${v.toFixed(1)}s`} onChange={(fadeIn) => onChange({ fadeIn })} gesture={gesture} />
        <SliderField label="Fade out" value={a.fadeOut} min={0} max={Math.min(5, a.duration / 2)} step={0.1} neutral={0} format={(v) => `${v.toFixed(1)}s`} onChange={(fadeOut) => onChange({ fadeOut })} gesture={gesture} />
        </Section>
        <Section title="Timing" defaultOpen={false} aside={<span className="font-mono text-[11px] text-muted">{formatTime(a.duration, true)}</span>}>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Starts at">
            <SecondsInput value={a.start} min={0} max={Math.max(0, total - 0.2)} onCommit={(start) => onChange({ start })} />
          </Field>
          <Field label="Length">
            <SecondsInput value={a.duration} min={0.2} max={sourceDuration - a.offset} onCommit={(duration) => onChange({ duration })} />
          </Field>
          <Field label="From (in file)">
            <SecondsInput
              value={a.offset}
              min={0}
              max={Math.max(0, sourceDuration - 0.2)}
              onCommit={(offset) => onChange({ offset, duration: Math.min(a.duration, sourceDuration - offset) })}
            />
          </Field>
        </div>
        </Section>
        <Section title="Volume curve" defaultOpen={!!a.envelope?.length} hint="In the timeline, double-click the selected track to add a point, drag a point to change it, double-click a point to remove it. The middle line is this track's volume.">
          <div className="flex flex-wrap items-center gap-2">
            <ActionButton onClick={onAddCurvePoint} title="A point on the curve at the playhead; drag it in the timeline">
              Add point at playhead
            </ActionButton>
            {!!a.envelope?.length && (
              <button type="button" className="text-[11px] font-semibold text-accent-2 hover:underline" onClick={() => onChange({ envelope: undefined })}>
                Clear curve
              </button>
            )}
          </div>
          {!!a.envelope?.length && (
            <Hint>
              {a.envelope.length} point{a.envelope.length === 1 ? "" : "s"}, from {gainLabel(Math.min(...a.envelope.map((p) => p.v)))} to {gainLabel(Math.max(...a.envelope.map((p) => p.v)))}.
            </Hint>
          )}
        </Section>
        <Section title="Auto captions" hint="Voice is captioned, music is not. Detect tells them apart from the sound.">
          <Chips
            label="Auto captions"
            value={a.captions ?? "auto"}
            onChange={(captions) => onChange({ captions })}
            options={[
              { value: "auto", label: "Detect" },
              { value: "speech", label: "Voice" },
              { value: "music", label: "Music" },
            ]}
          />
        </Section>
        </>
        )}
        {tab === "voice" && (
        <>
        <button
          type="button"
          onClick={onOpenCleanup}
          title="Noise, clipping, mouth sounds, breaths, long silences, hesitations and filler words, in one go"
          className="mb-3 flex w-full items-center gap-2.5 rounded-lg border border-accent/30 bg-accent/10 p-2.5 text-left transition hover:bg-accent/15"
        >
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-accent text-white">
            <SparkleIcon width={14} height={14} />
          </span>
          <span className="min-w-0">
            <span className="block text-xs font-semibold text-foreground">Clean up audio</span>
            <span className="block text-[11px] text-muted">Noise, breaths, silences and “aaa”, “mmm” in one go</span>
          </span>
        </button>
        <VoiceToneSection tone={a.tone} onChange={(tone) => onChange({ tone })} onEnhance={onEnhance} enhancing={enhancing} gesture={gesture} />
        </>
        )}
        {tab === "music" && (
        <Section
          title={
            <>
              Lower under speech
              <ProTag />
            </>
          }
          hint="For background music under talking: the track turns down whenever someone speaks in the video or a voiceover. Run it again after editing the speech."
        >
          {a.duck ? (
            <>
              <SliderField
                label="Lower by"
                value={Math.round(a.duck.amount * 100)}
                min={10}
                max={100}
                neutral={Math.round(DEFAULT_DUCK_AMOUNT * 100)}
                format={(v) => `${v}%`}
                onChange={(v) => onChange({ duck: { ...a.duck!, amount: v / 100 } })}
                gesture={gesture}
              />
              <div className="flex items-center justify-between gap-2 text-[11px] text-muted">
                <span>
                  {a.duck.regions.length} stretch{a.duck.regions.length === 1 ? "" : "es"} of speech
                </span>
                <span className="flex gap-2">
                  <button type="button" className="font-semibold text-accent-2 hover:underline" onClick={onDuck}>
                    Find again
                  </button>
                  <button type="button" className="font-semibold text-accent-2 hover:underline" onClick={() => onChange({ duck: undefined })}>
                    Turn off
                  </button>
                </span>
              </div>
            </>
          ) : (
            <ActionButton onClick={onDuck}>Lower this track when someone speaks</ActionButton>
          )}
        </Section>
        )}
        {tab === "voice" && (
        <Section title="Background noise" defaultOpen={!!a.clean} hint="Takes background noise out of the voice: fans, hum, hiss, traffic, chatter, keyboards. A voice model on this computer (downloaded once, the first time); the original file isn't changed.">
          {onCleanup ? (
            <>
              <Chips
                label="Noise reduction strength"
                value={strength}
                onChange={setStrength}
                options={[{ value: 0, label: "Off" }, ...NOISE_STRENGTHS.map((s) => ({ value: s.value, label: s.label }))]}
              />
              <Toggle label="Repair distortion" hint="Redraws peaks flattened when the recording was too loud (clipping)." checked={repair} onChange={setRepair} />
              <Toggle
                label="Restore voice (AI)"
                hint="Rebuilds the voice as if recorded in a quiet studio: noise, echo and a muffled microphone fixed together (instead of the noise reduction above). Slower, about 1.5 times the track's length, with a one-time download; the voice can sound slightly different, so compare with Original."
                checked={restore}
                onChange={setRestore}
              />
              {a.clean && (
                <Chips
                  label="Compare"
                  value={a.clean.bypass ? "original" : "cleaned"}
                  onChange={(v) => onChange({ clean: { ...a.clean!, bypass: v === "original" } })}
                  options={[
                    { value: "cleaned", label: "Cleaned" },
                    { value: "original", label: "Original" },
                  ]}
                />
              )}
              <div className="flex flex-wrap items-center gap-2">
                {(!a.clean || a.clean.strength !== strength || !!a.clean.repaired !== repair || !!a.clean.restored !== restore) && (
                  <ActionButton
                    onClick={() => onCleanup(strength, repair, restore)}
                    disabled={cleaning || (strength === 0 && !repair && !restore)}
                    title="Makes a cleaned copy on this computer; the original file isn't changed"
                  >
                    {cleaning ? "Cleaning up…" : a.clean ? "Apply these settings" : strength === 0 && !repair && !restore ? "Pick something to clean up" : "Clean up this track"}
                  </ActionButton>
                )}
                {a.clean && !cleaning && (
                  <button type="button" className="text-[11px] font-semibold text-accent-2 hover:underline" onClick={() => onChange({ clean: undefined })}>
                    Remove
                  </button>
                )}
              </div>
              {a.clean && <Hint>{a.clean.bypass ? "Playing and exporting the original." : "Playing and exporting the cleaned copy."} Switch to compare while it plays.</Hint>}
            </>
          ) : (
            <Hint>Noise reduction and distortion repair run on your computer in the WipeClip desktop app, so the recording never leaves it.</Hint>
          )}
        </Section>
        )}
        {tab === "voice" && onStems && (
          <Section
            title="Separate voice and music"
            defaultOpen={!!(a.clean?.voiceRemoved || a.clean?.isolated)}
            hint={`Separated on this computer (a one-time model download); the original file isn't changed. Up to ${SEPARATE_MINUTES} minutes at a time.`}
          >
            <div className="flex flex-wrap gap-1.5">
              <ActionButton onClick={() => onStems("voice")} disabled={cleaning} title="Keep only the voice: music and background sound removed">
                Keep voice only
              </ActionButton>
              <ActionButton onClick={() => onStems("music")} disabled={cleaning} title="Remove the voice: keep the music and other sound">
                Remove voice
              </ActionButton>
              <ActionButton onClick={() => onStems("split")} disabled={cleaning} title="This track keeps the voice; a new track gets the music and other sound">
                Split into two tracks
              </ActionButton>
            </div>
            {(a.clean?.voiceRemoved || a.clean?.isolated) && <Hint>{a.clean?.voiceRemoved ? "Playing the music and sound without the voice." : "Playing only the voice."}</Hint>}
          </Section>
        )}
        {tab === "music" && (
        <Section
          title="Beats"
          hint="Marks the music's beats on the timeline; clips and layers snap to them."
          aside={
            a.beats ? (
              <button type="button" className="text-[11px] font-semibold text-accent-2 hover:underline" onClick={() => onChange({ beats: undefined })}>
                Remove
              </button>
            ) : undefined
          }
        >
          {a.beats ? (
            <>
              <p className="text-xs text-foreground">
                {Math.round(a.beats.bpm)} BPM · <span className="text-muted">{a.beats.times.length} beats marked</span>
              </p>
              {onCutToBeats && <CutToBeats onCut={onCutToBeats} />}
            </>
          ) : (
            <ActionButton onClick={onBeats}>Find the beat</ActionButton>
          )}
        </Section>
        )}
        {tab === "voice" && (
        <Section
          title={
            <>
              Voice effect
              <ProTag />
            </>
          }
          defaultOpen={!!a.voice && a.voice !== "none"}
        >
          <select className={inputCls} value={a.voice ?? "none"} onChange={(e) => onChange({ voice: e.target.value as VoiceFx })} aria-label="Voice effect">
            {(Object.keys(VOICE_FX_LABELS) as VoiceFx[]).map((k) => (
              <option key={k} value={k}>
                {VOICE_FX_LABELS[k]}
              </option>
            ))}
          </select>
        </Section>
        )}
      </div>
    </PanelShell>
  );
}

// --- Effects -----------------------------------------------------------------

const EFFECT_ICONS: Record<EffectType, string> = {
  adjust: "◧",
  blur: "◌",
  motionblur: "≋",
  glitch: "▚",
  vhs: "📼",
  grain: "░",
  noise: "▒",
  pixelate: "▦",
  rgbsplit: "◐",
  flash: "✦",
  shake: "〰",
  zoom: "⤢",
  bw: "◑",
  sepia: "☕",
  invert: "◩",
  hue: "🌈",
  vignette: "◉",
  letterbox: "▭",
  strobe: "⚡",
  mirror: "⇋",
};

export function EffectsAddPanel({
  onAdd,
  onClose,
  premiumLocked = false,
}: {
  onAdd: (type: EffectType) => void;
  onClose: () => void;
  premiumLocked?: boolean;
}) {
  return (
    <PanelShell title="Effects" onClose={onClose} actions={<InfoTip>Effects are added at the playhead for 2 seconds and only apply during their time on the effects track.</InfoTip>}>
      <div className="grid grid-cols-4 gap-1.5">
        {(Object.keys(EFFECT_LABELS) as EffectType[]).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => onAdd(t)}
            title={`Add ${EFFECT_LABELS[t]}`}
            className="relative flex min-w-0 flex-col items-center gap-1 rounded-lg border border-border bg-surface px-1 py-2.5 text-[10px] font-medium text-muted transition hover:border-accent/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-2"
          >
            <span className="text-lg leading-none text-foreground" aria-hidden>
              {EFFECT_ICONS[t]}
            </span>
            <span className="w-full truncate text-center">{EFFECT_LABELS[t]}</span>
            {premiumLocked && isPremiumEffect(t) && <PremiumBadge />}
          </button>
        ))}
      </div>
      {premiumLocked && <PremiumNote />}
    </PanelShell>
  );
}

export { EFFECT_ICONS };

/** An adjustment layer's look: filter, adjustments and curves for the main
 * video while it shows (editor.py _effect_chain; layers are composited
 * after effects, in the preview as in the export). */
function AdjustLayerLook({ look, onChange, gesture, premiumLocked }: { look: Look; onChange: (look: Look) => void; gesture: Gesture; premiumLocked: boolean }) {
  return (
    <Section title="Look" hint="Changes the look of the main video while it shows, across every clip under it. Layers, text and stickers on top keep their own look.">
      <Field label="Filter">
        <select className={inputCls} value={look.filter} onChange={(ev) => onChange({ ...look, filter: ev.target.value as Look["filter"], intensity: look.filter === "original" ? 70 : look.intensity })}>
          {FILTER_ORDER.map((f) => (
            <option key={f} value={f}>
              {FILTERS[f].label}
              {premiumLocked && isPremiumFilter(f) ? " (Premium)" : ""}
            </option>
          ))}
        </select>
      </Field>
      {look.filter !== "original" && (
        <SliderField label="Filter intensity" value={look.intensity} min={0} max={100} neutral={100} format={(v) => `${v}%`} onChange={(intensity) => onChange({ ...look, intensity })} gesture={gesture} />
      )}
      {ADJUST_FIELDS.filter((f) => f.key !== "blur" && f.key !== "opacity" && f.key !== "sharpness").map((f) => (
        <SliderField
          key={f.key}
          label={f.label}
          value={look.adjust[f.key]}
          min={f.min}
          max={f.max}
          neutral={f.neutral}
          onChange={(v) => onChange({ ...look, adjust: { ...look.adjust, [f.key]: v } })}
          gesture={gesture}
        />
      ))}
      <CurvesEditor curves={look.curves ?? DEFAULT_CURVES} onChange={(curves) => onChange({ ...look, curves })} gesture={gesture} />
      <ColorWheelsEditor wheels={look.wheels ?? NEUTRAL_WHEELS} onChange={(wheels) => onChange({ ...look, wheels: wheelsActive(wheels) ? wheels : undefined })} gesture={gesture} />
    </Section>
  );
}

/** Three color wheels (wheels.ts): drag the dot toward a hue, the slider
 * for brightness; double-click a wheel to reset it. */
function ColorWheelsEditor({ wheels, onChange, gesture }: { wheels: ColorWheels; onChange: (w: ColorWheels) => void; gesture: Gesture }) {
  return (
    <Section title="Color wheels" defaultOpen={wheelsActive(wheels)} hint="Drag a dot toward a color, use the slider under it for brightness; double-click a wheel to reset it.">
      <div className="grid grid-cols-3 gap-2">
        {WHEEL_KEYS.map((k) => (
          <ColorWheelControl key={k} label={WHEEL_LABELS[k]} wheel={wheels[k]} onChange={(w) => onChange({ ...wheels, [k]: w })} gesture={gesture} />
        ))}
      </div>
    </Section>
  );
}

function ColorWheelControl({ label, wheel, onChange, gesture }: { label: string; wheel: ColorWheel; onChange: (w: ColorWheel) => void; gesture: Gesture }) {
  const ref = useRef<HTMLDivElement>(null);
  const move = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    let x = ((e.clientX - r.left) / r.width) * 2 - 1;
    let y = ((e.clientY - r.top) / r.height) * 2 - 1;
    const d = Math.hypot(x, y);
    if (d > 1) {
      x /= d;
      y /= d;
    }
    onChange({ ...wheel, x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 });
  };
  return (
    <div className="flex flex-col items-center gap-1">
      <div
        ref={ref}
        role="slider"
        aria-label={`${label} color`}
        aria-valuenow={Math.round(Math.hypot(wheel.x, wheel.y) * 100)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuetext={wheel.x || wheel.y ? `hue ${Math.round(wheelHue(wheel.x, wheel.y))} degrees, ${Math.round(Math.hypot(wheel.x, wheel.y) * 100)}%` : "neutral"}
        tabIndex={0}
        className="relative aspect-square w-full max-w-[84px] cursor-crosshair touch-none rounded-full ring-1 ring-border"
        style={{ background: "radial-gradient(circle, rgba(128,128,128,1) 0%, rgba(128,128,128,0) 70%), conic-gradient(#f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)" }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          gesture.onGestureStart();
          move(e);
        }}
        onPointerMove={(e) => e.buttons === 1 && move(e)}
        onPointerUp={() => gesture.onGestureEnd()}
        onDoubleClick={() => onChange(NEUTRAL_WHEEL)}
        onKeyDown={(e) => {
          const step = 0.05;
          const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
          if (!d) return;
          e.preventDefault();
          onChange({ ...wheel, x: Math.max(-1, Math.min(1, wheel.x + d[0])), y: Math.max(-1, Math.min(1, wheel.y + d[1])) });
        }}
        title="Drag toward a color; double-click to reset"
      >
        <span
          className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-black/40 shadow"
          style={{ left: `${(wheel.x + 1) * 50}%`, top: `${(wheel.y + 1) * 50}%` }}
        />
      </div>
      <span className="text-[10px] font-semibold text-muted">{label}</span>
      <input
        type="range"
        min={-100}
        max={100}
        value={Math.round(wheel.lum * 100)}
        aria-label={`${label} brightness`}
        className="w-full accent-[var(--accent)]"
        onPointerDown={() => gesture.onGestureStart()}
        onPointerUp={() => gesture.onGestureEnd()}
        onChange={(e) => onChange({ ...wheel, lum: Number(e.target.value) / 100 })}
        onDoubleClick={() => onChange({ ...wheel, lum: 0 })}
      />
    </div>
  );
}

export function EffectPanel({
  effect,
  total,
  onChange,
  onDuplicate,
  onDelete,
  onClose,
  gesture,
  premiumLocked = false,
  strength,
  onLook,
}: {
  /** Adjustment layers: changes their look. */
  onLook?: (look: Look) => void;
  /** The effect's strength over time. */
  strength?: React.ReactNode;
  effect: EffectClip;
  total: number;
  onChange: (patch: Partial<EffectClip>) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onClose: () => void;
  gesture: Gesture;
  premiumLocked?: boolean;
}) {
  const e = effect;
  return (
    <PanelShell title={`Effect · ${EFFECT_LABELS[e.type]}`} onClose={onClose}>
      <div className="mb-3 flex items-center gap-0.5 rounded-lg border border-border bg-surface p-1" role="toolbar" aria-label="Effect actions">
        <IconAction label="Duplicate" onClick={onDuplicate}>
          <DuplicateIcon width={15} height={15} />
        </IconAction>
        <span className="flex-1" />
        <IconAction label="Delete effect" onClick={onDelete} danger>
          <TrashIcon width={15} height={15} />
        </IconAction>
      </div>
      <Section title="Effect">
        <Field label="Type">
          <select className={inputCls} value={e.type} onChange={(ev) => onChange({ type: ev.target.value as EffectType })}>
            {(Object.keys(EFFECT_LABELS) as EffectType[]).map((t) => (
              <option key={t} value={t}>
                {EFFECT_LABELS[t]}
                {premiumLocked && isPremiumEffect(t) ? " (Premium)" : ""}
              </option>
            ))}
          </select>
        </Field>
        {premiumLocked && isPremiumEffect(e.type) && <PremiumNote />}
        {e.type === "adjust" && onLook && <AdjustLayerLook look={e.look ?? DEFAULT_LOOK} onChange={onLook} gesture={gesture} premiumLocked={premiumLocked} />}
        <SliderField label={e.type === "adjust" ? "Strength" : "Intensity"} value={e.intensity} min={0} max={100} neutral={50} format={(v) => `${v}%`} onChange={(intensity) => onChange({ intensity })} gesture={gesture} />
      </Section>
      <Section title="Timing" aside={<span className="font-mono text-[11px] text-muted">{formatTime(e.end - e.start, true)}</span>}>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Starts at">
            <SecondsInput value={e.start} min={0} max={e.end - 0.1} onCommit={(start) => onChange({ start })} />
          </Field>
          <Field label="Ends at">
            <SecondsInput value={e.end} min={e.start + 0.1} max={Math.max(total, e.start + 0.1)} onCommit={(end) => onChange({ end })} />
          </Field>
        </div>
      </Section>
      {strength}
    </PanelShell>
  );
}

// --- Canvas --------------------------------------------------------------------

/** A small rectangle in the canvas shape ("original" draws a dashed frame). */
function AspectShape({ aspect, active }: { aspect: CanvasAspect; active: boolean }) {
  const [w, h] = aspect === "original" ? [36, 24] : aspect.split(":").map(Number);
  const s = 28 / Math.max(w, h);
  return (
    <span
      className={`block rounded-[3px] border-2 ${active ? "border-accent-2" : "border-current"} ${aspect === "original" ? "border-dashed" : ""}`}
      style={{ width: Math.round(w * s), height: Math.round(h * s) }}
    />
  );
}

export function CanvasPanel({
  canvas,
  onChange,
  onUploadBackground,
  onClose,
  gesture,
  onPreset,
}: {
  canvas: Canvas;
  onChange: (c: Canvas) => void;
  onUploadBackground: (file: File) => void;
  onClose: () => void;
  gesture: Gesture;
  /** Creator presets (creatorPresets.ts); absent = not offered. */
  onPreset?: (id: CreatorPresetId) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const bg = canvas.background;
  return (
    <PanelShell title="Canvas" onClose={onClose}>
      <Section title="Size">
      <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Canvas size">
        {CANVAS_PRESETS.map((p) => {
          const on = canvas.aspect === p.aspect;
          return (
            <button
              key={p.aspect}
              type="button"
              role="radio"
              aria-checked={on}
              title={p.hint}
              onClick={() => onChange({ ...canvas, aspect: p.aspect })}
              className={`flex flex-col items-center gap-1 rounded-lg border px-1 pb-1.5 pt-2 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-2 ${
                on ? "border-accent/60 bg-accent/10 text-foreground" : "border-border bg-surface text-muted hover:border-accent/40 hover:text-foreground"
              }`}
            >
              <span className="grid h-8 w-10 place-items-center">
                <AspectShape aspect={p.aspect} active={on} />
              </span>
              <span className="text-[11px] font-semibold">{p.label}</span>
            </button>
          );
        })}
      </div>
      <Chips
        label="Fit mode"
        value={canvas.fit}
        onChange={(fit) => onChange({ ...canvas, fit })}
        options={[
          { value: "fit", label: "Fit (show all)" },
          { value: "fill", label: "Fill (crop edges)" },
        ]}
      />
      </Section>
      {onPreset && (
        <Section title="Quick setups" defaultOpen={false} hint="Sets size, fit and background in one step.">
          <div className="-mx-1.5 space-y-0.5">
            {CREATOR_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onPreset(p.id)}
                className="block w-full rounded-lg px-2 py-1.5 text-left transition hover:bg-surface-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-2"
              >
                <span className="block text-xs font-semibold text-foreground">{p.label}</span>
                <span className="block text-[11px] text-muted">{p.hint}</span>
              </button>
            ))}
          </div>
        </Section>
      )}

      <Section title="Background" hint="The background shows wherever the video doesn't cover the canvas.">
      <Chips
        label="Background"
        value={bg.type}
        onChange={(type) => {
          if (type === "color") onChange({ ...canvas, background: { type, color: "color" in bg ? bg.color : "#000000" } });
          if (type === "gradient") onChange({ ...canvas, background: { type, color: "#7c5cff", color2: "#22d3ee" } });
          if (type === "blur") onChange({ ...canvas, background: { type } });
          if (type === "image") input.current?.click();
        }}
        options={[
          { value: "color", label: "Color" },
          { value: "gradient", label: "Gradient" },
          { value: "blur", label: "Blur" },
          { value: "image", label: "Image" },
        ]}
      />
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onUploadBackground(f);
          e.target.value = "";
        }}
      />
      <div className="space-y-2">
        {bg.type === "color" && <ColorField label="Color" value={bg.color} onChange={(color) => onChange({ ...canvas, background: { type: "color", color } })} gesture={gesture} />}
        {bg.type === "gradient" && (
          <>
            <ColorField label="Top" value={bg.color} onChange={(color) => onChange({ ...canvas, background: { ...bg, color } })} gesture={gesture} />
            <ColorField label="Bottom" value={bg.color2} onChange={(color2) => onChange({ ...canvas, background: { ...bg, color2 } })} gesture={gesture} />
          </>
        )}
        {bg.type === "image" && <ActionButton onClick={() => input.current?.click()}>Change image…</ActionButton>}
      </div>
      </Section>

      <Section title="Frame" defaultOpen={!!canvas.frame} hint="Shows the video as a card on the background: great for screen recordings with a gradient or image behind them.">
      <Chips
        label="Frame"
        value={framePreset(canvas.frame)}
        onChange={(preset) => {
          if (preset === "custom") return;
          const next: Canvas = { ...canvas, frame: preset === "none" ? undefined : FRAME_PRESETS[preset] };
          if (!next.frame) delete next.frame;
          onChange(next);
        }}
        options={[
          { value: "none", label: "None" },
          { value: "subtle", label: "Subtle" },
          { value: "card", label: "Card" },
          { value: "floating", label: "Floating" },
          ...(framePreset(canvas.frame) === "custom" ? [{ value: "custom" as const, label: "Custom" }] : []),
        ]}
      />
      {canvas.frame && (
        <div className="space-y-2.5">
          <SliderField
            label="Padding"
            value={Math.round(canvas.frame.padding * 100)}
            min={0}
            max={20}
            neutral={0}
            format={(v) => `${v}%`}
            onChange={(v) => onChange({ ...canvas, frame: { ...canvas.frame!, padding: v / 100 } })}
            gesture={gesture}
          />
          <SliderField
            label="Corners"
            value={Math.round(canvas.frame.radius * 1000)}
            min={0}
            max={100}
            neutral={0}
            format={(v) => `${v}`}
            onChange={(v) => onChange({ ...canvas, frame: { ...canvas.frame!, radius: v / 1000 } })}
            gesture={gesture}
          />
          <SliderField
            label="Shadow"
            value={Math.round(canvas.frame.shadow * 100)}
            min={0}
            max={100}
            neutral={0}
            format={(v) => `${v}%`}
            onChange={(v) => onChange({ ...canvas, frame: { ...canvas.frame!, shadow: v / 100 } })}
            gesture={gesture}
          />
        </div>
      )}
      </Section>
    </PanelShell>
  );
}

const FRAME_PRESETS = {
  subtle: { padding: 0.05, radius: 0.02, shadow: 0.4 },
  card: { padding: 0.08, radius: 0.035, shadow: 0.7 },
  floating: { padding: 0.12, radius: 0.05, shadow: 1 },
} satisfies Record<string, CanvasFrame>;

function framePreset(f: CanvasFrame | undefined): "none" | "custom" | keyof typeof FRAME_PRESETS {
  if (!f || (f.padding === 0 && f.radius === 0 && f.shadow === 0)) return "none";
  const hit = (Object.keys(FRAME_PRESETS) as (keyof typeof FRAME_PRESETS)[]).find((k) => {
    const p = FRAME_PRESETS[k];
    return p.padding === f.padding && p.radius === f.radius && p.shadow === f.shadow;
  });
  return hit ?? "custom";
}

// --- Layers ---------------------------------------------------------------------
