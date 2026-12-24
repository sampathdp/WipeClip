"use client";

/** AI Auto Creator (desktop app): footage in, three editable versions out.
 * Analysis and editing decisions are src/lib/editor/autoCreator, all on this
 * computer. It opens over the editor like the Studio and stays mounted while
 * hidden, so the versions can be compared again after looking at one. */
import { useEffect, useRef, useState } from "react";
import { CAPTION_LANGUAGES } from "@/components/editor/Panels";
import { allOptions } from "@/lib/editor/brand/apply";
import { applyKit } from "@/lib/editor/brand/media";
import { defaultKitId, getKit, listKits } from "@/lib/editor/brand/store";
import type { BrandKit } from "@/lib/editor/brand/types";
import { CAPTION_POSITIONS, CAPTION_STYLES, speechModel, speechModelCached, setSpeechCudaWanted, type CaptionStyleId } from "@/lib/editor/captions";
import { analyzeFootage, generateVariations, type AnalysisResult, type Footage, type Generated, type Progress, type SourceResult } from "@/lib/editor/autoCreator/job";
import { cancelSpeechOn, chooseVideoOnDisk, footageFromProject, generateDeps, mediaDeps, openFootage, openRecording, speechCudaWanted } from "@/lib/editor/autoCreator/media";
import { defaultPreferences, PLATFORMS, STYLE_LABELS } from "@/lib/editor/autoCreator/plan";
import type { ContentType, Intensity, Platform, Preferences } from "@/lib/editor/autoCreator/types";
import { MUSIC_STYLES, type MusicStyle } from "@/lib/editor/musicGen";
import { listProjects, type ProjectSummary } from "@/lib/editor/projectStore";
import { formatTime } from "@/lib/editor/timeline";
import type { CanvasAspect, DiskMedia } from "@/lib/editor/types";
import PlanPreview from "./PlanPreview";

const CONTENT: Record<ContentType | "auto", string> = {
  auto: "Detect",
  "talking-head": "Talking head",
  interview: "Interview or podcast",
  vlog: "Vlog or travel",
  tutorial: "Tutorial or lesson",
  product: "Product or promotion",
  general: "General footage",
};
const STAGES: Record<Progress["stage"], string> = {
  sound: "Reading the sound",
  speech: "Transcribing speech",
  picture: "Checking the picture",
  understand: "Finding the important moments",
  plan: "Planning the edits",
  save: "Saving the projects",
};
const select = "mt-1 w-full rounded-lg border border-border bg-surface px-2 py-1.5 text-xs text-foreground";
const label = "block text-xs font-semibold text-foreground";
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function AutoCreator({ hidden, onClose, onOpenProject }: { hidden: boolean; onClose: () => void; onOpenProject: (id: string) => void }) {
  const [footage, setFootage] = useState<Footage[]>([]);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [prefs, setPrefs] = useState<Preferences>(() => defaultPreferences());
  const [language, setLanguage] = useState("auto");
  const [model, setModel] = useState<{ sizeMb: number; cached: boolean; gpu: boolean; gpuSizeMb: number; vramMb?: number; freeMb?: number } | null>(null);
  const [useGpu, setUseGpu] = useState(() => speechCudaWanted());
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [generated, setGenerated] = useState<Generated | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [kits, setKits] = useState<BrandKit[]>([]);
  const [kitId, setKitId] = useState("");
  const kitChosen = useRef(false);
  const run = useRef<AbortController | null>(null);
  const done = useRef(new Map<string, SourceResult>());

  useEffect(() => {
    if (!hidden) void listProjects().then(setProjects);
  }, [hidden]);
  useEffect(() => {
    if (hidden) return;
    // The default kit is preselected until the user picks otherwise.
    void Promise.all([listKits(), defaultKitId()]).then(
      ([all, def]) => {
        setKits(all);
        if (!kitChosen.current) setKitId(def ?? "");
      },
      () => setKits([])
    );
  }, [hidden]);
  useEffect(() => () => run.current?.abort(), []);
  useEffect(() => {
    let live = true;
    void Promise.all([speechModel(language), speechModelCached(language)]).then(
      ([m, cached]) => live && setModel({ sizeMb: m.sizeMb, cached, gpu: !!m.cuda?.available, gpuSizeMb: m.cuda?.ready ? 0 : (m.cuda?.sizeMb ?? 0), vramMb: m.cuda?.vramMb, freeMb: m.cuda?.freeMb }),
      () => live && setModel(null)
    );
    return () => {
      live = false;
    };
  }, [language, result]);

  const change = (next: Footage[]) => {
    setFootage(next);
    setResult(null);
    setGenerated(null);
    setError(null);
  };
  const set = (patch: Partial<Preferences>) => setPrefs((p) => ({ ...p, ...patch }));

  /** One job at a time, cancellable; errors are shown, never swallowed. */
  const job = async (work: (signal: AbortSignal) => Promise<void>) => {
    const ctrl = new AbortController();
    run.current = ctrl;
    setBusy(true);
    setError(null);
    try {
      await work(ctrl.signal);
    } catch (e) {
      if (!ctrl.signal.aborted) setError(message(e));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const add = (inputs: (File | DiskMedia)[]) =>
    job(async () => {
      const added: Footage[] = [];
      try {
        for (const input of inputs) added.push(await openFootage(input));
      } finally {
        if (added.length) change([...footage, ...added]);
      }
    });

  const analyze = () =>
    job(async (signal) => {
      cancelSpeechOn(signal);
      setGenerated(null);
      setResult(await analyzeFootage(footage, mediaDeps(language), signal, setProgress, done.current));
    });

  const generate = () =>
    job(async (signal) => {
      const name = footage[0].name.replace(/\.[^.]+$/, "") || "Video";
      const kit = kitId ? await getKit(kitId) : null;
      if (kitId && !kit) throw new Error("That brand kit couldn't be read. Choose another, or None.");
      const deps = generateDeps(footage);
      // The version's shape stays as chosen above; the kit brings the look.
      if (kit) deps.brand = (project, sources, fps) => applyKit(project, sources, kit, allOptions(kit), fps);
      setGenerated(await generateVariations(footage, result!, prefs, name, deps, signal, setProgress));
    });

  const sources = Object.fromEntries(footage.map((f) => [f.source.id, f.source]));
  const analysis = result?.analysis;

  return (
    <div className={`fixed inset-0 z-[65] flex-col bg-background ${hidden ? "hidden" : "flex"}`} role="dialog" aria-modal="true" aria-label="AI Auto Creator">
      <header className="flex items-center gap-2 border-b border-border bg-surface/80 px-4 py-2">
        <h1 className="text-sm font-bold text-foreground">AI Auto Creator</h1>
        <span className="hidden text-xs text-muted sm:inline">Three editable versions of your footage, made on this computer</span>
        <button type="button" onClick={onClose} className="btn-secondary ml-auto rounded-full px-4 py-1.5 text-xs font-semibold">
          Back to editor
        </button>
      </header>

      <main className="grid flex-1 gap-4 overflow-y-auto p-4 lg:grid-cols-[20rem_1fr] lg:overflow-hidden">
        <section className="space-y-4 lg:min-h-0 lg:overflow-y-auto lg:pr-1" aria-label="Footage and preferences">
          <div className="rounded-2xl border border-border p-3">
            <h2 className={label}>1. Footage</h2>
            <ul className="mt-2 space-y-1">
              {footage.map((f) => (
                <li key={f.source.id} className="flex items-center gap-2 text-xs text-foreground">
                  <span className="min-w-0 flex-1 truncate">{f.name}</span>
                  <span className="text-muted">{formatTime(f.source.duration)}</span>
                  <button type="button" disabled={busy} onClick={() => change(footage.filter((x) => x !== f))} className="text-muted underline" aria-label={`Remove ${f.name}`}>
                    Remove
                  </button>
                </li>
              ))}
            </ul>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void chooseVideoOnDisk().then((m) => m && add([m]), (e) => setError(message(e)))}
                className="btn-primary rounded-full px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
              >
                Add video
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void job(async () => {
                  const picked = await openRecording();
                  if (picked) change([...footage, picked]);
                })}
                className="btn-secondary rounded-full px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
                title="Pick a recording's recording.json, to include its microphone and system audio"
              >
                Add recording
              </button>
              <label className="btn-secondary cursor-pointer rounded-full px-3 py-1.5 text-xs font-semibold">
                Drop-in file
                <input
                  type="file"
                  accept="video/*"
                  multiple
                  disabled={busy}
                  className="sr-only"
                  data-testid="auto-creator-files"
                  onChange={(e) => {
                    void add(Array.from(e.target.files ?? []));
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
            {footage.some((f) => f.source.disk?.name.toLowerCase() === "screen.mp4" && !f.companions) && (
              <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">For a WipeClip recording use &quot;Add recording&quot;, or its sound is left out.</p>
            )}
            {projects.length > 0 && (
              <label className="mt-2 block text-xs text-muted">
                Or use a project&apos;s videos
                <select
                  className={select}
                  disabled={busy}
                  value=""
                  onChange={(e) => {
                    const id = e.target.value;
                    if (id) void job(async () => change(await footageFromProject(id)));
                  }}
                >
                  <option value="">Choose a project</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id} disabled={!!p.problem}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <div className="space-y-3 rounded-2xl border border-border p-3">
            <h2 className={label}>2. Preferences</h2>
            {kits.length > 0 && (
              <label className={label}>
                Brand kit
                <select
                  className={select}
                  value={kitId}
                  onChange={(e) => {
                    kitChosen.current = true;
                    setKitId(e.target.value);
                  }}
                >
                  <option value="">None</option>
                  {kits.map((k) => (
                    <option key={k.id} value={k.id}>
                      {k.name}
                    </option>
                  ))}
                </select>
                {kitId && <span className="mt-1 block font-normal text-muted">Its caption style, fonts, colors, logo, intro and outro are added. See them in the editor.</span>}
              </label>
            )}
            <label className={label}>
              Content type
              <select className={select} value={prefs.contentType} onChange={(e) => set({ contentType: e.target.value as Preferences["contentType"] })}>
                {Object.entries(CONTENT).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label className={label}>
              Platform
              <select
                className={select}
                value={prefs.platform}
                onChange={(e) => {
                  const platform = e.target.value as Platform;
                  set({ platform, aspect: PLATFORMS[platform].aspect });
                }}
              >
                {Object.entries(PLATFORMS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.label}
                  </option>
                ))}
              </select>
            </label>
            <label className={label}>
              Format
              <select className={select} value={prefs.aspect} onChange={(e) => set({ aspect: e.target.value as CanvasAspect })}>
                {["16:9", "9:16", "1:1", "4:5", "4:3"].map((a) => (
                  <option key={a}>{a}</option>
                ))}
              </select>
            </label>
            <label className={label}>
              If the shape differs
              <select className={select} value={prefs.fit} onChange={(e) => set({ fit: e.target.value as Preferences["fit"] })}>
                <option value="fit">Show all of the picture</option>
                <option value="fill">Crop the centre (not face aware)</option>
              </select>
            </label>
            <label className={label}>
              Target length
              <select className={select} value={prefs.targetSeconds ?? ""} onChange={(e) => set({ targetSeconds: e.target.value ? Number(e.target.value) : null })}>
                <option value="">Automatic</option>
                {[15, 30, 60, 90, 180, 300, 600].map((s) => (
                  <option key={s} value={s}>
                    {s < 120 ? `${s} seconds` : `${s / 60} minutes`}
                  </option>
                ))}
              </select>
            </label>
            <label className={label}>
              Editing intensity
              <select className={select} value={prefs.intensity} onChange={(e) => set({ intensity: e.target.value as Intensity })}>
                <option value="light">Light</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>
            </label>
            <label className={label}>
              Captions
              <select
                className={select}
                value={prefs.captions.on ? prefs.captions.style : ""}
                onChange={(e) => set({ captions: { ...prefs.captions, on: !!e.target.value, style: (e.target.value || "clean") as CaptionStyleId } })}
              >
                <option value="">None</option>
                {(["clean", "boxed", "bold", "yellow"] as const).map((k) => (
                  <option key={k} value={k}>
                    {CAPTION_STYLES[k].label}
                  </option>
                ))}
              </select>
            </label>
            {prefs.captions.on && (
              <label className={label}>
                Caption position
                <select className={select} value={prefs.captions.y} onChange={(e) => set({ captions: { ...prefs.captions, y: Number(e.target.value) } })}>
                  {CAPTION_POSITIONS.map((p) => (
                    <option key={p.label} value={p.y}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className={label}>
              Background music
              <select
                className={select}
                value={prefs.music.on ? prefs.music.style : ""}
                onChange={(e) => set({ music: { on: !!e.target.value, style: (e.target.value || "auto") as MusicStyle | "auto" } })}
              >
                <option value="">None</option>
                <option value="auto">Suggested for each version</option>
                {Object.entries(MUSIC_STYLES).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.label}
                  </option>
                ))}
              </select>
            </label>
            <label className={label}>
              Spoken language
              <select className={select} disabled={busy} value={language} onChange={(e) => setLanguage(e.target.value)}>
                {CAPTION_LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </select>
            </label>
            {model?.gpu && (
              <label className="flex items-start gap-2 text-xs text-muted">
                <input
                  type="checkbox"
                  checked={useGpu}
                  onChange={(e) => {
                    setUseGpu(e.target.checked);
                    setSpeechCudaWanted(e.target.checked);
                  }}
                />
                <span>
                  Use the graphics card{model.gpuSizeMb ? ` (${model.gpuSizeMb} MB download)` : ""}
                  {model.vramMb ? `, ${((model.freeMb ?? 0) / 1024).toFixed(1)} of ${(model.vramMb / 1024).toFixed(1)} GB free` : ""}. If it fails, the processor is used.
                </span>
              </label>
            )}
          </div>
        </section>

        <section className="space-y-4 lg:min-h-0 lg:overflow-y-auto" aria-label="Analysis and versions">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" disabled={busy || !footage.length} onClick={() => void analyze()} className="btn-primary rounded-full px-4 py-2 text-xs font-semibold disabled:opacity-50">
              {model && !model.cached ? `Download the speech model (${model.sizeMb} MB) and analyze` : "Analyze footage"}
            </button>
            <button type="button" disabled={busy || !result} onClick={() => void generate()} className="btn-primary rounded-full px-4 py-2 text-xs font-semibold disabled:opacity-50">
              Generate three versions
            </button>
            {busy && (
              <button type="button" onClick={() => run.current?.abort()} className="btn-secondary rounded-full px-4 py-2 text-xs font-semibold">
                Cancel
              </button>
            )}
          </div>
          {progress && (
            <div role="status" className="text-xs text-muted">
              {STAGES[progress.stage]}
              {progress.sources > 1 ? ` (${progress.source + 1} of ${progress.sources})` : ""}
              <progress className="mt-1 block h-1.5 w-full" max={1} value={progress.value || undefined} />
            </div>
          )}
          {error && (
            <p role="alert" className="text-sm font-medium text-rose-600">
              {error}
            </p>
          )}

          {analysis && (
            <div className="rounded-2xl border border-border p-3 text-xs text-muted">
              <h2 className="text-sm font-semibold text-foreground">What was found</h2>
              <p className="mt-1">
                {formatTime(analysis.totalSeconds)} of footage, {formatTime(analysis.speechSeconds)} of speech. Looks like: {CONTENT[analysis.contentType].toLowerCase()} (
                {analysis.contentTypeConfidence} confidence). {analysis.sources.reduce((n, s) => n + s.disfluencies.length, 0)} filler or restart findings,{" "}
                {analysis.sources.reduce((n, s) => n + s.sceneCuts.length, 0)} scene changes.
              </p>
              {analysis.warnings.map((w) => (
                <p key={w} className="mt-1 text-amber-700 dark:text-amber-300">
                  {w}
                </p>
              ))}
              {(
                [
                  ["Suggested hooks", analysis.hooks],
                  ["Highlights", analysis.highlights],
                ] as const
              ).map(([title, list]) => (
                <details key={title} open={title === "Suggested hooks"} className="mt-2">
                  <summary className="cursor-pointer font-semibold text-foreground">{title}</summary>
                  <ul className="mt-1 space-y-1">
                    {list.map((m) => (
                      <li key={m.id}>
                        <span className="tabular-nums">{formatTime(m.start)}</span> {m.text || "Footage without speech"}{" "}
                        <span className="opacity-70">
                          ({m.confidence} confidence{m.why.length ? `: ${m.why.join(", ")}` : ""})
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              ))}
            </div>
          )}

          {generated && (
            <>
              <div className="grid gap-3 xl:grid-cols-3">
                {generated.variations.map(({ plan, info }) => (
                  <article key={info.id} className="rounded-2xl border border-border p-3 text-xs text-muted">
                    <h3 className="text-sm font-semibold text-foreground">{STYLE_LABELS[plan.style]}</h3>
                    <p className="mb-2">
                      {formatTime(plan.duration)} · {plan.clips.length} clips · {plan.aspect} · {plan.removed.length} {plan.removed.length === 1 ? "stretch" : "stretches"} left out
                      {plan.music ? ` · ${MUSIC_STYLES[plan.music.style].label} music` : ""}
                    </p>
                    <PlanPreview plan={plan} sources={sources} />
                    <p className="mt-2">
                      <span className="font-semibold text-foreground">Title:</span> {plan.title}
                    </p>
                    {plan.hook && (
                      <p>
                        <span className="font-semibold text-foreground">Hook:</span> {plan.hook}
                      </p>
                    )}
                    {plan.warnings.map((w) => (
                      <p key={w} className="mt-1 text-amber-700 dark:text-amber-300">
                        {w}
                      </p>
                    ))}
                    <details className="mt-2">
                      <summary className="cursor-pointer font-semibold text-foreground">What was left out</summary>
                      <ul className="mt-1 max-h-40 overflow-y-auto">
                        {plan.removed.map((r) => (
                          <li key={`${r.sourceId}-${r.start}`}>
                            {formatTime(r.start)}-{formatTime(r.end)} {r.kind.replace("-", " ")}
                            {r.text ? `: "${r.text}"` : ""}
                          </li>
                        ))}
                      </ul>
                    </details>
                    <button type="button" onClick={() => onOpenProject(info.id)} className="btn-primary mt-3 w-full rounded-full px-3 py-1.5 font-semibold">
                      Open in editor
                    </button>
                  </article>
                ))}
              </div>
              <p className="text-xs text-muted">
                All three are saved in Recent projects, with your footage as &quot;{generated.original.name}&quot;. Previews are rough: music, transitions and exact caption
                styling show in the editor.
              </p>
            </>
          )}
        </section>
      </main>
    </div>
  );
}
