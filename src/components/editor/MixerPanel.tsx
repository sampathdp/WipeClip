"use client";

import { useEffect, useState } from "react";
import { previewMixer } from "@/lib/editor/audioMixer";
import { LIMIT_CEILING, LOUDNESS_TARGETS } from "@/lib/editor/loudness";
import { MAX_VIDEO_VOLUME, VIDEO_TRACK, loudnessStale, masterOf, meterFraction, type MeterLevel } from "@/lib/editor/mix";
import type { AudioClip, LoudnessTarget, MasterAudio, Project } from "@/lib/editor/types";
import { SliderField, type Gesture } from "./Panels";
import { Section } from "./Inspector";

/** The mix: the clips' own sound and every audio track as rows with a
 * level meter, volume, mute and solo, and the master with loudness
 * normalization. Meters read the preview's mixer (audioMixer.ts) while
 * this panel is open, so they show what is heard - after volume, fades,
 * ducking and the master gain. */
export default function MixerPanel({
  project,
  solo,
  onSolo,
  onMaster,
  onTrack,
  onMeasure,
  measuring,
  gesture,
}: {
  project: Project;
  solo: ReadonlySet<string>;
  onSolo: (key: string) => void;
  onMaster: (patch: Partial<MasterAudio>) => void;
  onTrack: (id: string, patch: Partial<AudioClip>) => void;
  /** Measures the mix's loudness and sets the target and its gain. */
  onMeasure: (target: Exclude<LoudnessTarget, "off">) => void;
  measuring: boolean;
  gesture: Gesture;
}) {
  const m = masterOf(project);
  const levels = useLevels();
  const stale = loudnessStale(project);
  const target = m.loudness === "off" ? null : LOUDNESS_TARGETS[m.loudness];

  return (
    <div>
      <Section title="Tracks" hint="M mutes a track in the export too. S solos it: you hear only that track while editing; the export still includes every track that isn't muted.">
        <div className="-mt-1 divide-y divide-border">
          <TrackRow
            label="Video sound"
            level={levels.tracks.get(VIDEO_TRACK)}
            volume={m.videoVolume}
            max={MAX_VIDEO_VOLUME}
            muted={m.videoMuted}
            soloed={solo.has(VIDEO_TRACK)}
            onVolume={(v) => onMaster({ videoVolume: v })}
            onMute={() => onMaster({ videoMuted: !m.videoMuted })}
            onSolo={() => onSolo(VIDEO_TRACK)}
            gesture={gesture}
          />
          {project.audio.map((a) => (
            <TrackRow
              key={a.id}
              label={a.label}
              level={levels.tracks.get(a.id)}
              volume={a.volume}
              max={2}
              muted={a.muted}
              soloed={solo.has(a.id)}
              onVolume={(v) => onTrack(a.id, { volume: v })}
              onMute={() => onTrack(a.id, { muted: !a.muted })}
              onSolo={() => onSolo(a.id)}
              gesture={gesture}
            />
          ))}
        </div>
        {solo.size > 0 && <p className="text-[11px] text-amber-500">Solo is on: you hear only the soloed tracks. The export includes all unmuted tracks.</p>}
      </Section>

      <Section
        title="Master"
        hint="A limiter keeps the export just under full scale (-1 dBFS), so the mix never clips. The preview plays the same gain."
        aside={<Meter level={levels.master} />}
      >
        <label className="flex items-center justify-between gap-3 text-xs font-medium text-foreground">
          Loudness
          <select
            className="min-w-0 max-w-[11rem] rounded-md border border-border bg-surface px-2 py-1.5 text-xs text-foreground focus:border-accent-2 focus:outline-none"
            value={m.loudness}
            onChange={(e) => {
              const loudness = e.target.value as LoudnessTarget;
              if (loudness === "off") onMaster({ loudness, gainDb: 0 });
              else onMeasure(loudness);
            }}
            aria-label="Loudness"
            title={target ? `${target.hint}.` : "Leave the level as it is"}
          >
            <option value="off">Off</option>
            {(Object.keys(LOUDNESS_TARGETS) as (keyof typeof LOUDNESS_TARGETS)[]).map((k) => (
              <option key={k} value={k}>
                {LOUDNESS_TARGETS[k].label} ({LOUDNESS_TARGETS[k].lufs} LUFS)
              </option>
            ))}
          </select>
        </label>
        {target && (
          <div className="flex items-start justify-between gap-2 rounded-lg bg-surface-2/60 px-2.5 py-2 text-[11px] text-muted" role="status">
            <span className="min-w-0">
              {measuring ? (
                "Measuring the mix…"
              ) : m.measured ? (
                <>
                  {m.measured.lufs.toFixed(1)} LUFS · gain {m.gainDb >= 0 ? "+" : ""}
                  {m.gainDb.toFixed(1)} dB · now about {(m.measured.lufs + m.gainDb).toFixed(1)} LUFS
                  {m.measured.lufs + m.gainDb < target.lufs - 0.5 ? " (as loud as the peaks allow)" : ""}
                  {stale && <span className="mt-0.5 block font-semibold text-amber-500">The mix changed since then.</span>}
                </>
              ) : (
                "Not measured yet."
              )}
            </span>
            {!measuring && (
              <button type="button" className="shrink-0 font-semibold text-accent-2 hover:underline" onClick={() => m.loudness !== "off" && onMeasure(m.loudness)}>
                {m.measured ? "Re-measure" : "Measure"}
              </button>
            )}
          </div>
        )}
      </Section>
    </div>
  );
}

function TrackRow({
  label,
  level,
  volume,
  max,
  muted,
  soloed,
  onVolume,
  onMute,
  onSolo,
  gesture,
}: {
  label: string;
  level?: Held;
  volume: number;
  max: number;
  muted: boolean;
  soloed: boolean;
  onVolume: (v: number) => void;
  onMute: () => void;
  onSolo: () => void;
  gesture: Gesture;
}) {
  const toggle = (on: boolean, tone: string) =>
    `grid h-6 w-6 shrink-0 place-items-center rounded-md text-[10px] font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-2 ${
      on ? tone : "text-muted hover:bg-surface-3 hover:text-foreground"
    }`;
  return (
    <div className={`space-y-1 py-2.5 ${muted ? "opacity-60" : ""}`}>
      <div className="flex items-center gap-1">
        <span className="min-w-0 flex-1 truncate text-xs font-medium text-foreground" title={label}>
          {label}
        </span>
        <button type="button" className={toggle(muted, "bg-rose-500/20 text-rose-500")} onClick={onMute} aria-pressed={muted} title={muted ? "Unmute (exported)" : "Mute (exported)"}>
          M
        </button>
        <button type="button" className={toggle(soloed, "bg-amber-500/20 text-amber-500")} onClick={onSolo} aria-pressed={soloed} title="Solo: hear only this (preview only)">
          S
        </button>
      </div>
      <SliderField
        label={`${label} volume`}
        hideLabel
        value={Math.round(volume * 100)}
        min={0}
        max={max * 100}
        neutral={100}
        format={(v) => `${v}%`}
        onChange={(v) => onVolume(v / 100)}
        gesture={gesture}
      />
      <Meter level={muted ? undefined : level} full />
    </div>
  );
}

/** A peak meter with an RMS bar, -60..0 dBFS; red at -1 dBFS and above
 * (where the limiter works), with a short peak hold. */
function Meter({ level, full = false }: { level?: Held | null; full?: boolean }) {
  const peak = level?.peak ?? 0;
  const held = level?.hold ?? 0;
  const hot = held >= LIMIT_CEILING;
  const db = peak > 0 ? 20 * Math.log10(peak) : -Infinity;
  return (
    <span
      className={`relative block overflow-hidden rounded-full bg-surface-3 ${full ? "h-1 w-full" : "h-1.5 w-24"}`}
      role="meter"
      aria-label="Level"
      aria-valuemin={-60}
      aria-valuemax={0}
      aria-valuenow={Number.isFinite(db) ? Math.round(db) : -60}
      title={Number.isFinite(db) ? `${db.toFixed(1)} dBFS peak` : "Silent"}
    >
      <span className="absolute inset-y-0 left-0 bg-emerald-500/50" style={{ width: `${meterFraction(level?.rms ?? 0) * 100}%` }} />
      <span className="absolute inset-y-0 left-0 bg-emerald-500" style={{ width: `${meterFraction(peak) * 100}%`, opacity: 0.6 }} />
      <span className={`absolute inset-y-0 w-0.5 ${hot ? "bg-rose-500" : "bg-foreground/70"}`} style={{ left: `calc(${meterFraction(held) * 100}% - 1px)` }} />
    </span>
  );
}

/** A meter reading plus the highest peak of the last HOLD_MS. */
type Held = MeterLevel & { hold: number };
const HOLD_MS = 1200;

/** Levels from the preview mixer, refreshed every animation frame. */
function useLevels(): { tracks: Map<string, Held>; master: Held | null } {
  const [levels, setLevels] = useState<{ tracks: Map<string, Held>; master: Held | null }>({ tracks: new Map(), master: null });
  useEffect(() => {
    let raf = 0;
    const holds = new Map<string, { value: number; at: number }>();
    const held = (key: string, l: MeterLevel, now: number): Held => {
      const h = holds.get(key);
      const next = !h || l.peak >= h.value || now - h.at > HOLD_MS ? { value: l.peak, at: now } : h;
      holds.set(key, next);
      return { ...l, hold: next.value };
    };
    const tick = (now: number) => {
      const mixer = previewMixer();
      if (mixer.engaged) {
        const { tracks, master } = mixer.levels();
        setLevels({
          tracks: new Map([...tracks].map(([k, l]) => [k, held(k, l, now)])),
          master: master ? held("master", master, now) : null,
        });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return levels;
}
