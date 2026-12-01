"use client";

import { learnChoice } from "@/lib/assistant/memory";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  canExportAt,
  featuresAboveTier,
  maxResolutionFor,
  TIER_LABELS,
  TIER_LIMITS,
  tierForFeatures,
  tierForResolution,
  type Tier,
} from "@/lib/entitlements";
import { trackEvent } from "@/lib/analytics";
import { EXPORT_UNLOCK_CREDITS } from "@/lib/credits";
import { DEFAULT_OUTPUT, exportProject, OUTPUT_EXT, VIDEO_OUTPUTS, type ExportOutput } from "@/lib/editor/exportProject";
import { saveLastExport } from "@/lib/editor/projectStore";
import { canvasSize, formatTime } from "@/lib/editor/timeline";
import type { MediaSource, Project } from "@/lib/editor/types";
import { ApiError, ContentBlockedError, PlanRequiredError, type RenderedFile, type RenderProgress, type Resolution } from "@/lib/toolsApi";
import {
  apiFetch,
  discardRenderedExport,
  EngineUnavailableError,
  IS_DESKTOP,
  notifyIfAway,
  renderedExportUrl,
  revealExport,
  saveExportFile,
  saveRenderedExport,
  type SaveResult,
} from "@/lib/platform";
import Dialog from "./Dialog";
import { ExportIcon } from "./icons";
import PremiumBadge from "./PremiumBadge";
import ToolFeedback from "@/components/ToolFeedback";
import ExportFeedbackGate, { exportFeedbackGiven } from "./ExportFeedbackGate";
import { sourceName } from "@/lib/editor/sourceFile";

const TOOL = "video_editor";
const TIERS: { key: Resolution; short: number }[] = [
  { key: "720p", short: 720 },
  { key: "1080p", short: 1080 },
  { key: "4k", short: 2160 },
];

const GIF_MAX_SECONDS = 60; // EDITOR_MAX_GIF_SECONDS in backend/app/config.py

/** File type, quality and frame rate of the export. */
function OutputOptions({ output, onChange, total, locked }: { output: ExportOutput; onChange: (o: ExportOutput) => void; total: number; locked: boolean }) {
  const select = "w-full rounded-lg border border-border bg-surface px-2 py-1.5 text-sm text-foreground";
  // Premium choices are marked for plans without them (entitlements.ts PREMIUM).
  const pro = (label: string) => (locked ? `${label} · Premium` : label);
  return (
    <div className="grid grid-cols-3 gap-2 text-xs">
      <label className="space-y-1">
        <span className="font-semibold uppercase tracking-wider text-muted">Format</span>
        <select className={select} value={output.format} onChange={(e) => onChange({ ...output, format: e.target.value as ExportOutput["format"] })}>
          <option value="mp4">MP4 video</option>
          <option value="gif" disabled={total > GIF_MAX_SECONDS}>
            {pro("GIF")}
            {total > GIF_MAX_SECONDS ? ` (max ${GIF_MAX_SECONDS}s)` : ""}
          </option>
          <option value="audio">{pro("Audio only (M4A)")}</option>
          <option value="webm">{pro("WebM (VP9)")}</option>
          <option value="hevc">{pro("HEVC / H.265 (smaller MP4)")}</option>
          <option value="prores">{pro("ProRes 422 HQ (for editing)")}</option>
        </select>
      </label>
      <label className="space-y-1">
        <span className="font-semibold uppercase tracking-wider text-muted">Quality</span>
        <select className={select} value={output.quality} disabled={!VIDEO_OUTPUTS.has(output.format) || output.format === "prores"} onChange={(e) => onChange({ ...output, quality: e.target.value as ExportOutput["quality"] })}>
          <option value="standard">Standard</option>
          <option value="high">{pro("High")}</option>
          <option value="max">{pro("Best (bigger file)")}</option>
        </select>
      </label>
      <label className="space-y-1">
        <span className="font-semibold uppercase tracking-wider text-muted">Frame rate</span>
        <select
          className={select}
          value={output.fps ?? ""}
          disabled={!VIDEO_OUTPUTS.has(output.format)}
          onChange={(e) => onChange({ ...output, fps: e.target.value ? Number(e.target.value) : null })}
        >
          <option value="">Original</option>
          {[24, 25, 30, 50, 60].map((f) => (
            <option key={f} value={f}>
              {f > 30 ? pro(`${f} fps`) : `${f} fps`}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

/** Output size for a tier - mirrors api_video_export: short side set to
 * the tier (scaled up when the tier is above the video's own size), even
 * dimensions.
 */
function outputSize(w: number, h: number, short: number) {
  const scale = short / Math.min(w, h);
  return { w: Math.floor((w * scale) / 2) * 2, h: Math.floor((h * scale) / 2) * 2 };
}

export default function ExportDialog({
  project,
  sources,
  originalId,
  total,
  isSignedIn,
  tier,
  initialResult,
  onClose,
  onSignIn,
  title = "Export video",
  nameSuffix = "edit",
}: {
  /** "Export highlight" etc. */
  title?: string;
  /** End of the suggested file name ("edit", "highlight-1"). */
  nameSuffix?: string;
  project: Project;
  sources: Record<string, MediaSource>;
  originalId: string;
  total: number;
  isSignedIn: boolean;
  tier: Tier;
  initialResult: Blob | null;
  onClose: () => void;
  onSignIn: () => void;
}) {
  const original = sources[originalId];
  // Output follows the canvas (its aspect at the original's short side).
  const canvas = canvasSize(project.canvas.aspect, original.width, original.height);
  const shortSide = Math.min(canvas.width, canvas.height);
  // Every size is offered; one above the video's own is scaled up. The
  // video's own size is the smallest tier that holds it (a 720p phone video
  // is 720p), and the export starts there, or at the plan's highest below it.
  const available = TIERS;
  const native = TIERS.find((t) => shortSide <= t.short) ?? TIERS[TIERS.length - 1];
  /** More pixels than the video has (a few rows of slack: 1078 is 1080p). */
  const upscaled = (t: (typeof TIERS)[number]) => t.short > shortSide + 8;
  const allowed = (r: Resolution) => (isSignedIn ? canExportAt(tier, r, IS_DESKTOP) : r === "720p");
  const [output, setOutput] = useState<ExportOutput>(DEFAULT_OUTPUT);
  const [resolution, setResolution] = useState<Resolution>(
    () => [...available].reverse().find((t) => t.short <= native.short && allowed(t.key))?.key ?? "720p"
  );
  const limits = TIER_LIMITS[tier];
  const maxResolution = maxResolutionFor(tier, IS_DESKTOP);
  const locked = featuresAboveTier(
    { ...project, format: output.format, quality: output.quality, fps: output.fps ?? undefined, fpsChosen: output.fps !== null },
    tier
  );
  const premium = locked.map((f) => f.name);
  const neededTier = tierForFeatures(locked);
  // The plan's export length in the desktop app; the website's cloud render
  // is capped at 10 minutes for everyone (MAX_VIDEO_DURATION_SECONDS).
  const maxSeconds = IS_DESKTOP ? limits.maxExportSeconds : 10 * 60;
  const tooLong = maxSeconds !== null && total > maxSeconds + 0.5;
  // Without the plan, AI credits can unlock this one export: the tier its
  // premium features need, or Lite for its length in the desktop app (the
  // website's 10-minute cloud limit is the same on every plan).
  const needsPlan = premium.length > 0 || (tooLong && IS_DESKTOP);
  const unlockTier: Exclude<Tier, "free"> | null = needsPlan
    ? neededTier !== "free"
      ? neededTier
      : "lite"
    : null;
  const canUnlock = isSignedIn && unlockTier !== null && !(tooLong && !IS_DESKTOP);
  const unlockCost = unlockTier ? EXPORT_UNLOCK_CREDITS[unlockTier] : 0;
  /** The account's AI credits, read when an unlock is on offer; null until known. */
  const [balance, setBalance] = useState<number | null>(null);
  useEffect(() => {
    if (!canUnlock) return;
    let live = true;
    apiFetch("/api/credits")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (live && d && typeof d.total === "number") setBalance(d.total);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [canUnlock]);
  /** The unlock the last export asked for, so "Try again" keeps it. */
  const unlockRef = useRef<Exclude<Tier, "free"> | undefined>(undefined);
  const [state, setState] = useState<"setup" | "rendering" | "done" | "error">(initialResult ? "done" : "setup");
  const [error, setError] = useState<{ message: string; upgrade?: boolean } | null>(null);
  // A blob in memory, or (desktop, signed in) a file the engine left on disk.
  const [result, setResult] = useState<{ blob: Blob; url: string } | { file: RenderedFile; url: string } | null>(() =>
    initialResult ? { blob: initialResult, url: URL.createObjectURL(initialResult) } : null
  );
  const [elapsed, setElapsed] = useState(0);
  /** The feedback step: asked on every export until it has been sent once. */
  const [askFeedback, setAskFeedback] = useState(false);
  /** Progress the local engine reports (desktop); null = unknown. */
  const [render, setRender] = useState<RenderProgress | null>(null);
  /** `elapsed` when rendering proper began, for the time-left estimate. */
  const [renderFrom, setRenderFrom] = useState<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const cancelledRef = useRef(false);

  useEffect(() => () => abortRef.current?.abort(), []);
  useEffect(() => {
    return () => {
      if (result && "blob" in result) URL.revokeObjectURL(result.url);
      else if (result) discardRenderedExport(result.file.path);
    };
  }, [result]);

  const start = async (unlock?: Exclude<Tier, "free">) => {
    unlockRef.current = unlock;
    setState("rendering");
    if (!exportFeedbackGiven()) setAskFeedback(true);
    setError(null);
    setRender(null);
    setRenderFrom(null);
    cancelledRef.current = false;
    const started = Date.now();
    const timer = setInterval(() => setElapsed(Date.now() - started), 500);
    const controller = new AbortController();
    abortRef.current = controller;
    // The website's cloud render has a time limit; the desktop engine renders
    // as long as the video needs (Cancel still stops it).
    const hardStop = IS_DESKTOP ? undefined : setTimeout(() => controller.abort(), 20 * 60 * 1000);
    trackEvent("processing_started", { tool: TOOL, resolution });
    learnChoice("resolution", resolution);
    learnChoice("export", output.format);
    try {
      const out = await exportProject(
        project,
        sources,
        originalId,
        isSignedIn ? resolution : "720p",
        controller.signal,
        (p) => {
          setRender(p);
          if (p.phase === "rendering") setRenderFrom((from) => from ?? Date.now() - started);
        },
        output,
        // Kept on disk, so a long export never has to fit in memory. Signed
        // out it stays a blob, which saveLastExport keeps across the sign-in.
        IS_DESKTOP && isSignedIn,
        unlock
      );
      if (unlock) setBalance((b) => (b === null ? b : Math.max(0, b - unlockCost)));
      setResult(out instanceof Blob ? { blob: out, url: URL.createObjectURL(out) } : { file: out, url: await renderedExportUrl(out.path) });
      setState("done");
      void notifyIfAway("Export finished", `"${filename}" is ready to save in WipeClip.`);
      trackEvent("processing_completed", { tool: TOOL, resolution });
      // Survives a sign-in redirect, so an anonymous export isn't lost
      // (and re-rendered) just to download it.
      if (!isSignedIn && out instanceof Blob) void saveLastExport(out);
    } catch (e) {
      if (cancelledRef.current) {
        setState("setup");
        return;
      }
      console.error("[editor] export failed", e);
      void notifyIfAway("Export failed", "Open WipeClip to see why. Your project is safe.");
      if (controller.signal.aborted) {
        setError({ message: "Export took too long. Try a shorter video or a lower resolution. Your project is safe." });
      } else if (e instanceof PlanRequiredError) {
        setError({ message: e.message, upgrade: true });
      } else if (e instanceof ContentBlockedError || e instanceof EngineUnavailableError) {
        setError({ message: e.message });
      } else if (e instanceof TypeError) {
        setError({ message: "Network problem during export. Check your connection and try again. Your project is safe." });
      } else {
        // The server and engine word their refusals for people (e.g. "An audio
        // file could not be read"), so show them: a bare "Export failed" left
        // users and support with nothing to go on.
        const msg = e instanceof Error ? e.message : "";
        const fallback = "Export failed. Your original video is safe. Please try exporting again.";
        const shown = (e instanceof ApiError || /limit|sign in|too long|too large|upgrade/i.test(msg)) && !!msg && msg.length < 200;
        setError({ message: shown ? msg : fallback });
      }
      setState("error");
      trackEvent("processing_failed", { tool: TOOL, error_category: "export_error" });
    } finally {
      clearInterval(timer);
      clearTimeout(hardStop);
    }
  };

  const filename = `wipeclip-${sourceName(original).replace(/\.[^.]+$/, "")}-${nameSuffix}.${OUTPUT_EXT[output.format]}`;

  return (
    <Dialog title={title} onClose={state === "rendering" ? undefined : onClose}>
      {state === "setup" && (
        <div className="space-y-5">
          <div className="grid grid-cols-3 gap-2 rounded-xl border border-border bg-surface-2/60 p-3 text-center text-xs">
            <div>
              <p className="text-muted">Length</p>
              <p className="font-mono font-semibold text-foreground">{formatTime(total, true)}</p>
            </div>
            <div>
              <p className="text-muted">Clips</p>
              <p className="font-semibold text-foreground">{project.clips.length}</p>
            </div>
            <div>
              <p className="text-muted">Layers</p>
              <p className="font-semibold text-foreground">{project.overlays.length + project.audio.length + project.effects.length}</p>
            </div>
          </div>
          <div>
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted">Resolution</p>
            <div className="grid gap-2" role="radiogroup" aria-label="Export resolution">
              {available.map((t) => {
                const size = outputSize(canvas.width, canvas.height, t.short);
                const locked = !allowed(t.key);
                const lockLabel = !isSignedIn ? "sign in" : `${TIER_LABELS[tierForResolution(t.key, IS_DESKTOP)]} plan`;
                return (
                  <button
                    key={t.key}
                    type="button"
                    role="radio"
                    aria-checked={resolution === t.key}
                    disabled={locked}
                    onClick={() => setResolution(t.key)}
                    className={`flex items-center justify-between rounded-xl border px-4 py-3 text-left text-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-2 disabled:cursor-not-allowed disabled:opacity-40 ${
                      resolution === t.key ? "border-accent-2 bg-accent-2/10" : "border-border bg-surface hover:border-accent/50"
                    }`}
                  >
                    <span>
                      <span className="font-semibold text-foreground">{t.key === "4k" ? "4K" : t.key}</span>
                      <span className="ml-2 font-mono text-xs text-muted">
                        {size.w}×{size.h}
                      </span>
                    </span>
                    <span className="text-xs text-muted">
                      {locked ? lockLabel : isSignedIn ? (upscaled(t) ? "upscaled" : "included") : "free preview"}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-xs text-muted">
              Frame rate matches your original; the aspect ratio follows your canvas.
              {available.some(upscaled) &&
                ` Your video is ${shortSide}p: a larger size is scaled up to fill a bigger screen, but it can't add detail the video doesn't have.`}
            </p>
            {isSignedIn && maxResolution !== "4k" && (
              <p className="mt-2 text-xs text-muted">
                Your {TIER_LABELS[tier]} plan exports up to {maxResolution}
                {IS_DESKTOP ? "" : " on the website"}.{" "}
                <Link href="/pricing" className="font-semibold text-accent underline">
                  Upgrade
                </Link>{" "}
                for {maxResolution === "720p" ? "1080p or 4K" : "4K"}.
              </p>
            )}
            {!isSignedIn && (
              <p className="mt-2 text-xs text-muted">
                Export a free 720p preview without an account.{" "}
                <button type="button" onClick={onSignIn} className="font-semibold text-accent underline">
                  Sign in
                </button>{" "}
                for full resolution and to download.
              </p>
            )}
          </div>
          <OutputOptions output={output} onChange={setOutput} total={total} locked={!limits.proTools} />
          {limits.exportBranding && premium.length === 0 && (
            <p className="text-xs text-muted">
              Free exports include a small &quot;Made with WipeClip&quot; mark in the corner.{" "}
              <Link href="/pricing" className="font-semibold text-accent underline">
                Upgrade
              </Link>{" "}
              to remove it.
            </p>
          )}
          {premium.length > 0 && (
            <div className="rounded-xl border border-amber-400/50 bg-amber-400/10 p-3 text-xs">
              <p className="flex items-center gap-1.5 font-semibold text-foreground">
                <PremiumBadge className="shrink-0" /> This project uses premium features
              </p>
              <ul className="mt-2 list-disc space-y-0.5 pl-5 text-muted">
                {premium.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
              <p className="mt-2 text-muted">
                {neededTier === "lite"
                  ? "Any paid plan, from Lite, exports them."
                  : `The ${TIER_LABELS[neededTier]} plan exports them.`}{" "}
                Or swap them for free ones{canUnlock ? ", or use AI credits for this one export" : ""}.
              </p>
            </div>
          )}
          {tooLong && (
            <div className="rounded-xl border border-amber-400/50 bg-amber-400/10 p-3 text-xs">
              <p className="flex items-center gap-1.5 font-semibold text-foreground">
                {IS_DESKTOP && <PremiumBadge className="shrink-0" />} This video is {clock(total * 1000)} long
              </p>
              <p className="mt-2 text-muted">
                {IS_DESKTOP
                  ? `The free plan exports videos up to ${Math.round(maxSeconds / 60)} minutes. Any paid plan, from Lite, exports any length. Or trim it.`
                  : `Exports on the website are up to ${Math.round(maxSeconds / 60)} minutes. Trim it, or use the free desktop app, where paid plans export any length.`}
              </p>
            </div>
          )}
          {needsPlan ? (
            <div className="space-y-2">
              {canUnlock && unlockTier && (
                <>
                  <button
                    type="button"
                    onClick={() => start(unlockTier)}
                    disabled={balance !== null && balance < unlockCost}
                    className="btn-primary flex w-full items-center justify-center gap-2 rounded-full py-3 text-sm font-semibold disabled:opacity-50"
                  >
                    <ExportIcon width={16} height={16} /> Export with {unlockCost} credits
                  </button>
                  <p className="text-center text-xs text-muted">
                    Unlocks {TIER_LABELS[unlockTier]} tools for this video only; exporting it again today is free.
                    {balance !== null && ` You have ${balance} credit${balance === 1 ? "" : "s"}.`}
                    {balance !== null && balance < unlockCost && (
                      <>
                        {" "}
                        <Link href="/pricing" className="font-semibold text-accent underline">
                          Get more credits
                        </Link>
                      </>
                    )}
                  </p>
                </>
              )}
              <Link
                href="/pricing"
                className={`${canUnlock ? "btn-secondary" : "btn-primary"} flex w-full items-center justify-center gap-2 rounded-full py-3 text-sm font-semibold`}
              >
                See plans
              </Link>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => start()}
              disabled={tooLong}
              className="btn-primary flex w-full items-center justify-center gap-2 rounded-full py-3 text-sm font-semibold disabled:opacity-50"
            >
              <ExportIcon width={16} height={16} /> Export
            </button>
          )}
        </div>
      )}

      {state === "rendering" && (
        <div className="space-y-3 py-8 text-center" role="status" aria-live="polite">
          <div
            className="mx-auto h-2 w-full max-w-sm overflow-hidden rounded-full bg-surface-3"
            role="progressbar"
            aria-label="Export progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={render?.progress != null ? Math.round(render.progress * 100) : undefined}
          >
            {render?.progress != null ? (
              <div className="h-full rounded-full bg-gradient-to-r from-accent to-accent-2 transition-[width] duration-500" style={{ width: `${Math.max(2, render.progress * 100)}%` }} />
            ) : (
              <div className="h-full w-1/3 animate-[editor-indeterminate_1.4s_ease-in-out_infinite] rounded-full bg-gradient-to-r from-accent to-accent-2" />
            )}
          </div>
          <p className="text-sm font-medium text-foreground">
            {render?.phase === "checking"
              ? "Checking your videos…"
              : render?.progress != null
                ? `Rendering your video… ${Math.floor(render.progress * 100)}%`
                : "Rendering your video…"}
          </p>
          <p className="font-mono text-xs text-muted">
            {clock(elapsed)}
            {render?.progress != null && renderFrom !== null && render.progress > 0.03 && (
              <> · about {clock(((elapsed - renderFrom) * (1 - render.progress)) / render.progress)} left</>
            )}
          </p>
          <p className="text-xs text-muted">
            {IS_DESKTOP ? "Rendering on this computer. Keep WipeClip open; you'll get a notification when it's done." : "Uploading, then applying every cut, transition and sticker. Keep this tab open."}
          </p>
          <button
            type="button"
            onClick={() => {
              cancelledRef.current = true;
              abortRef.current?.abort();
            }}
            className="btn-secondary rounded-full px-4 py-2 text-xs font-semibold"
          >
            Cancel export
          </button>
        </div>
      )}

      {state === "done" && result && (
        <div className="space-y-4">
          {output.format === "gif" ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={result.url} alt="Exported GIF" className="max-h-[50dvh] w-full rounded-xl bg-black object-contain" />
          ) : output.format === "audio" ? (
            <audio src={result.url} controls className="w-full" />
          ) : output.format === "prores" ? (
            <p className="rounded-xl bg-surface-2 p-4 text-sm text-muted">Your ProRes file is ready. It plays in editing apps; save it to use it there.</p>
          ) : (
            <video src={result.url} controls playsInline className="max-h-[50dvh] w-full rounded-xl bg-black" />
          )}
          {askFeedback ? null : isSignedIn && IS_DESKTOP ? (
            <DesktopSaveButton
              save={() => ("blob" in result ? saveExportFile(result.blob, filename) : saveRenderedExport(result.file.path, filename))}
            />
          ) : isSignedIn ? (
            <a
              href={result.url}
              download={filename}
              onClick={() => trackEvent("download_clicked", { tool: TOOL })}
              className="flex w-full items-center justify-center gap-2 rounded-full bg-emerald-500 py-3 text-sm font-bold text-black hover:bg-emerald-400"
            >
              <ExportIcon width={16} height={16} /> Download MP4
            </a>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              className="flex w-full items-center justify-center gap-2 rounded-full bg-emerald-500 py-3 text-sm font-bold text-black hover:bg-emerald-400"
            >
              Sign in to download
            </button>
          )}
          {!askFeedback && (
            <>
              <button type="button" onClick={() => setState("setup")} className="btn-secondary w-full rounded-full py-2.5 text-sm font-semibold">
                Export again
              </button>
              {!exportFeedbackGiven() && <ToolFeedback tool={TOOL} className="" />}
            </>
          )}
        </div>
      )}

      {/* One spot for both states, so its skip countdown carries on from
          rendering into done instead of starting over. */}
      {askFeedback && (state === "rendering" || (state === "done" && result)) && (
        <ExportFeedbackGate tool={TOOL} onDone={() => setAskFeedback(false)} />
      )}

      {state === "error" && error && (
        <div className="space-y-4 py-4 text-center">
          <p className="text-sm font-semibold text-rose-600 dark:text-rose-400" role="alert">
            {error.message}
          </p>
          <div className="flex justify-center gap-2">
            {error.upgrade ? (
              <Link href="/pricing" className="btn-primary rounded-full px-5 py-2.5 text-sm font-semibold">
                See plans
              </Link>
            ) : (
              <button type="button" onClick={() => start(unlockRef.current)} className="btn-primary rounded-full px-5 py-2.5 text-sm font-semibold">
                Try again
              </button>
            )}
            <button type="button" onClick={() => setState("setup")} className="btn-secondary rounded-full px-5 py-2.5 text-sm font-semibold">
              Back
            </button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

/** Desktop app: "Save MP4" opens the OS save dialog instead of a browser
 * download (see saveExportFile in src/lib/platform). */
function DesktopSaveButton({ save: saveFile }: { save: () => Promise<SaveResult> }) {
  const [state, setState] = useState<{ kind: "idle" | "saving" } | { kind: "saved"; path: string } | { kind: "error"; message: string }>({
    kind: "idle",
  });

  const save = async () => {
    setState({ kind: "saving" });
    trackEvent("download_clicked", { tool: TOOL });
    try {
      const res = await saveFile();
      setState(res.status === "saved" ? { kind: "saved", path: res.path } : { kind: "idle" });
    } catch (e) {
      console.error("[editor] save failed", e);
      setState({ kind: "error", message: typeof e === "string" ? e : e instanceof Error ? e.message : "Couldn't save the file." });
    }
  };

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={save}
        disabled={state.kind === "saving"}
        className="flex w-full items-center justify-center gap-2 rounded-full bg-emerald-500 py-3 text-sm font-bold text-black hover:bg-emerald-400 disabled:opacity-60"
      >
        <ExportIcon width={16} height={16} /> {state.kind === "saving" ? "Saving…" : "Save MP4…"}
      </button>
      {state.kind === "saved" && (
        <p className="text-center text-xs text-muted" role="status">
          Saved to <span className="break-all font-mono">{state.path}</span>{" "}
          <button type="button" onClick={() => void revealExport(state.path)} className="font-semibold text-accent underline">
            Show in folder
          </button>
        </p>
      )}
      {state.kind === "error" && (
        <p className="text-center text-xs font-semibold text-rose-600 dark:text-rose-400" role="alert">
          {state.message} Your export is still here - try another folder.
        </p>
      )}
    </div>
  );
}

/** m:ss for a duration in milliseconds. */
function clock(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
