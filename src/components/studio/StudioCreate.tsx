"use client";

/** Gaming Highlights Studio: the kept moments in order (move up and down,
 * take out), and how to make them into videos - one video of all of them,
 * one per moment, or the best ones for a length - in which shape, with
 * which framing, and from which template (titles, look, zoom, slow motion,
 * music under the game's sound, the user's logo). Opens the result in the
 * editor, where everything stays editable. */
import { useState } from "react";
import { CATEGORY_LABELS } from "@/lib/editor/gameProfiles";
import { REEL_TEMPLATES, choiceFrom, reelTemplate, type TemplateChoice } from "@/lib/editor/reelTemplates";
import { FRAMING_LABELS, type Framing } from "@/lib/editor/reframe";
import { REEL_ASPECTS, REEL_MODES, pickForLength, type ReelMode, type ReelOptions } from "@/lib/editor/reel";
import type { StudioMoment } from "@/lib/editor/studio";
import { formatTime } from "@/lib/editor/timeline";

const TRANSITIONS: { id: ReelOptions["transition"]; label: string }[] = [
  { id: "fade", label: "Crossfade" },
  { id: "dipblack", label: "Dip to black" },
  { id: "slideleft", label: "Slide" },
  { id: "none", label: "Straight cut" },
];
const LENGTHS = [15, 30, 45, 60, 90, 120, 180];

export default function StudioCreate({
  kept,
  videoCount,
  reel,
  onReel,
  onMove,
  onUnkeep,
  busy,
  suggestions,
  onCreate,
  onOpenAll,
  template,
  onTemplate,
  music,
  onMusic,
  logo,
  onLogo,
}: {
  template: TemplateChoice | null;
  onTemplate: (t: TemplateChoice | null) => void;
  music: File | null;
  onMusic: (f: File | null) => void;
  logo: File | null;
  onLogo: (f: File | null) => void;
  kept: StudioMoment[];
  videoCount: number;
  reel: ReelOptions;
  onReel: (r: ReelOptions) => void;
  onMove: (id: string, dir: -1 | 1) => void;
  onUnkeep: (id: string) => void;
  busy: boolean;
  /** Moments not rejected (for opening the whole videos). */
  suggestions: number;
  onCreate: () => void;
  onOpenAll: () => void;
}) {
  const set = (patch: Partial<ReelOptions>) => onReel({ ...reel, ...patch });
  const [style, setStyle] = useState(false);
  const tpl = reelTemplate(template?.id);
  const setT = (patch: Partial<TemplateChoice>) => template && onTemplate({ ...template, ...patch });
  const used = reel.mode === "fit" ? pickForLength(kept, reel.targetLength) : kept;
  const total = used.reduce((s, m) => s + (m.end - m.start), 0);
  return (
    <div className="border-t border-border pt-3">
      <div className="grid gap-3 lg:grid-cols-[1fr_auto]">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-foreground">
            Your video{kept.length ? ` · ${kept.length} kept` : ""}
          </h2>
          {kept.length === 0 ? (
            <p className="mt-1 text-xs text-muted">Keep the moments you want; they line up here in the order they&apos;ll play.</p>
          ) : (
            <ol className="mt-1 flex gap-2 overflow-x-auto pb-1">
              {kept.map((m, i) => (
                <li key={m.id} className={`shrink-0 rounded-xl border px-2 py-1 text-[11px] ${used.some((u) => u.id === m.id) ? "border-border" : "border-dashed border-border opacity-50"}`}>
                  <span className="font-semibold text-foreground">
                    {i + 1}. {CATEGORY_LABELS[m.category]}
                  </span>
                  <span className="ml-1 text-muted">
                    {videoCount > 1 ? `V${m.video + 1} ` : ""}
                    {formatTime(m.start)} · {Math.round(m.end - m.start)} s
                  </span>
                  <span className="ml-1 inline-flex gap-0.5">
                    <button type="button" onClick={() => onMove(m.id, -1)} disabled={i === 0} className="px-1 text-muted hover:text-foreground disabled:opacity-30" aria-label="Move earlier">
                      ←
                    </button>
                    <button type="button" onClick={() => onMove(m.id, 1)} disabled={i === kept.length - 1} className="px-1 text-muted hover:text-foreground disabled:opacity-30" aria-label="Move later">
                      →
                    </button>
                    <button type="button" onClick={() => onUnkeep(m.id)} className="px-1 text-muted hover:text-foreground" aria-label="Take out">
                      ✕
                    </button>
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>
        <div className="flex flex-wrap items-end gap-2 text-xs">
          <label className="text-[11px] text-muted">
            Make
            <select value={reel.mode} onChange={(e) => set({ mode: e.target.value as ReelMode })} className="mt-0.5 block rounded-lg border border-border bg-surface px-2 py-1 text-xs text-foreground" title={REEL_MODES[reel.mode].hint}>
              {(Object.keys(REEL_MODES) as ReelMode[]).map((k) => (
                <option key={k} value={k}>
                  {REEL_MODES[k].label}
                </option>
              ))}
            </select>
          </label>
          {reel.mode === "fit" && (
            <label className="text-[11px] text-muted">
              Up to
              <select value={reel.targetLength} onChange={(e) => set({ targetLength: Number(e.target.value) })} className="mt-0.5 block rounded-lg border border-border bg-surface px-2 py-1 text-xs text-foreground">
                {LENGTHS.map((s) => (
                  <option key={s} value={s}>
                    {formatTime(s)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="text-[11px] text-muted">
            Shape
            <select value={reel.aspect} onChange={(e) => set({ aspect: e.target.value as ReelOptions["aspect"] })} className="mt-0.5 block rounded-lg border border-border bg-surface px-2 py-1 text-xs text-foreground">
              {REEL_ASPECTS.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </select>
          </label>
          <label className="text-[11px] text-muted">
            Framing
            <select value={reel.framing} onChange={(e) => set({ framing: e.target.value as Framing })} className="mt-0.5 block rounded-lg border border-border bg-surface px-2 py-1 text-xs text-foreground">
              {(Object.keys(FRAMING_LABELS) as Framing[]).map((k) => (
                <option key={k} value={k}>
                  {FRAMING_LABELS[k]}
                </option>
              ))}
            </select>
          </label>
          {reel.framing === "fit-color" && (
            <label className="text-[11px] text-muted">
              Color
              <input type="color" value={reel.color} onChange={(e) => set({ color: e.target.value })} className="mt-0.5 block h-7 w-10 rounded border border-border bg-surface" />
            </label>
          )}
          <label className="flex items-center gap-1 pb-1 text-[11px] text-muted" title="When a fixed panel such as a map is found in a corner, it stays visible as a small inset">
            <input type="checkbox" checked={reel.inset} onChange={(e) => set({ inset: e.target.checked })} disabled={reel.framing === "fit-blur" || reel.framing === "fit-color"} />
            Keep the map as an inset
          </label>
          {reel.mode !== "separate" && (
            <label className="text-[11px] text-muted">
              Between moments
              <select value={reel.transition} onChange={(e) => set({ transition: e.target.value as ReelOptions["transition"] })} className="mt-0.5 block rounded-lg border border-border bg-surface px-2 py-1 text-xs text-foreground">
                {TRANSITIONS.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-end gap-2 text-xs">
        <label className="text-[11px] text-muted">
          Template
          <select
            value={template?.id ?? ""}
            onChange={(e) => {
              const t = reelTemplate(e.target.value);
              onTemplate(t ? { ...choiceFrom(t), label: template?.label ?? "" } : null);
              if (t) onReel({ ...reel, ...t.reel });
            }}
            className="mt-0.5 block rounded-lg border border-border bg-surface px-2 py-1 text-xs text-foreground"
          >
            <option value="">None</option>
            {REEL_TEMPLATES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        {tpl && <span className="pb-1 text-[11px] text-muted">{tpl.hint}{tpl.kinds.length ? ` · made for ${tpl.kinds.map((k) => CATEGORY_LABELS[k]).join(", ")}` : ""}</span>}
        <button type="button" onClick={() => setStyle((v) => !v)} className="pb-1 text-[11px] font-semibold text-muted underline hover:text-foreground" aria-expanded={style}>
          {style ? "Hide titles, music and logo" : "Titles, music and logo"}
        </button>
      </div>
      {style && (
        <div className="mt-2 grid gap-2 rounded-xl bg-surface-2/60 p-2 text-[11px] text-muted sm:grid-cols-2 lg:grid-cols-4">
          {template ? (
            <>
              <label>
                Opening title
                <input value={template.title} onChange={(e) => setT({ title: e.target.value })} maxLength={60} className="mt-0.5 block w-full rounded border border-border bg-surface px-2 py-1 text-xs text-foreground" />
              </label>
              <label>
                Ending
                <input value={template.outro} onChange={(e) => setT({ outro: e.target.value })} maxLength={60} className="mt-0.5 block w-full rounded border border-border bg-surface px-2 py-1 text-xs text-foreground" />
              </label>
              <label>
                Game name label
                <input value={template.label} onChange={(e) => setT({ label: e.target.value })} maxLength={40} placeholder="Shown in a corner" className="mt-0.5 block w-full rounded border border-border bg-surface px-2 py-1 text-xs text-foreground" />
              </label>
              <span className="space-y-1">
                <label className="flex items-center gap-1">
                  <input type="checkbox" checked={template.nameMoments} onChange={(e) => setT({ nameMoments: e.target.checked })} /> Name each moment
                </label>
                <label className="flex items-center gap-1">
                  <input type="checkbox" checked={template.slow} onChange={(e) => setT({ slow: e.target.checked })} /> Slow motion on the key moment
                </label>
                <label className="flex items-center gap-1">
                  <input type="checkbox" checked={template.punch > 1.001} onChange={(e) => setT({ punch: e.target.checked ? (tpl && tpl.punch > 1 ? tpl.punch : 1.1) : 1 })} /> Zoom on the key moment
                </label>
              </span>
            </>
          ) : (
            <p className="sm:col-span-2">Choose a template for an opening title, an ending, a look, zoom and slow motion. Music and a logo work with or without one.</p>
          )}
          <label>
            Music (optional)
            <input key={music ? "music" : "none"} type="file" accept="audio/*" onChange={(e) => onMusic(e.target.files?.[0] ?? null)} className="mt-0.5 block w-full text-xs" />
            {music && (
              <span className="mt-1 flex items-center gap-1">
                Volume
                <input
                  type="range"
                  min={0.05}
                  max={1}
                  step={0.05}
                  value={template?.musicVolume ?? 0.3}
                  onChange={(e) => (template ? setT({ musicVolume: Number(e.target.value) }) : onTemplate({ id: "", title: "", outro: "", label: "", nameMoments: false, look: "original", punch: 1, slow: false, musicVolume: Number(e.target.value) }))}
                />
                <button type="button" onClick={() => onMusic(null)} className="underline hover:text-foreground">
                  Remove
                </button>
              </span>
            )}
          </label>
          <label>
            Your logo (optional)
            <input key={logo ? "logo" : "none"} type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => onLogo(e.target.files?.[0] ?? null)} className="mt-0.5 block w-full text-xs" />
            {logo && (
              <button type="button" onClick={() => onLogo(null)} className="mt-1 underline hover:text-foreground">
                Remove the logo
              </button>
            )}
          </label>
          <p className="sm:col-span-2">Music goes under the game&apos;s sound, which is kept, and dips at each key moment. Use music and images you have the rights to.</p>
        </div>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <span className="text-[11px] text-muted">
          {kept.length
            ? reel.mode === "separate"
              ? `${used.length} videos, ${formatTime(total)} in all. Game sound is kept as it is.`
              : `About ${formatTime(total)}. Game sound is kept as it is.`
            : "Nothing kept yet."}
        </span>
        <button type="button" onClick={onOpenAll} disabled={!suggestions || busy} className="btn-secondary ml-auto rounded-full px-4 py-2 text-xs font-semibold disabled:opacity-50" title="The whole videos, with every moment you didn't reject as a highlight to review">
          Open whole videos in editor
        </button>
        <button type="button" onClick={onCreate} disabled={!used.length || busy} className="rounded-full bg-accent px-5 py-2 text-sm font-semibold text-white hover:bg-accent/90 disabled:opacity-50">
          Create in editor
        </button>
      </div>
    </div>
  );
}
