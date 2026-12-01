"use client";

/** Gaming Highlights Studio (desktop app): gameplay videos in, ranked
 * moments out, then finished videos. The videos are analyzed by the engine
 * on this machine (backend/app/pipeline/gameplay.py), scored here
 * (src/lib/editor/gameplay.ts) with the chosen game profile and priorities,
 * reviewed (keep, reject, trim, compare, look again), put in order, and
 * handed to the editor either as finished, reframed videos (reel.ts) or as
 * the whole videos with the moments as highlights (studio.ts).
 *
 * Opens over the editor like the image tools, so an open project isn't
 * lost. Nothing is uploaded: the analysis, frames and previews stay on this
 * computer, and the source files are never changed.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CATEGORY_LABELS, DURATION_PRESETS, GAME_PROFILES, MEASURED_CATEGORIES, defaultPriorities, gameProfile, type DurationPreset, type MomentCategory } from "@/lib/editor/gameProfiles";
import { DEFAULT_STUDIO, findMoments, reanalyzeMoment, refitMoment, type GameplayAnalysis, type StudioSettings } from "@/lib/editor/gameplay";
import { memoryKey } from "@/lib/editor/matte";
import { DEFAULT_REEL, type ReelOptions } from "@/lib/editor/reel";
import type { TemplateChoice } from "@/lib/editor/reelTemplates";
import { PICTURE_ONLY, applyPreference, applyReading, centroid, decode, momentTimes, preference, readMoment } from "@/lib/editor/recognition";
import { REVIEW_BATCH, REVIEW_WIDTH, applyReview, pickCandidates, reviewTimes, type ReviewResult } from "@/lib/editor/cloudReview";
import { carryStatuses, type MomentStatus, type StudioHandoff, type StudioMoment } from "@/lib/editor/studio";
import { formatTime, newId } from "@/lib/editor/timeline";
import type { DiskMedia } from "@/lib/editor/types";
import { EngineUnavailableError } from "@/lib/platform";
import { chooseVideoFolder, chooseVideoOnDisk, diskMediaUrl, openDownloadedVideo } from "@/lib/platform/media";
import { ApiError, LinkError, reviewHighlights, engineDownloadVideo, engineGameplayAnalyze, engineGameplayThumbnails, engineRecognitionStatus, engineRecognize, engineTrack, probeVideo } from "@/lib/toolsApi";
import StudioCompare from "./StudioCompare";
import StudioCreate from "./StudioCreate";
import MomentCard from "./StudioMomentCard";

export interface StudioVideo {
  id: string;
  name: string;
  input: DiskMedia | File;
  url: string;
  poster: string | null;
  duration: number;
  status: "ready" | "analyzing" | "done" | "failed";
  error?: string;
  analysis?: GameplayAnalysis;
}

const PRIORITY_STEPS = [
  { v: 0, label: "Off" },
  { v: 0.5, label: "Low" },
  { v: 1, label: "Normal" },
  { v: 1.5, label: "High" },
  { v: 2, label: "Top" },
];

const isFile = (x: DiskMedia | File): x is File => typeof File !== "undefined" && x instanceof File;
const engineInput = (v: StudioVideo) => (isFile(v.input) ? { key: memoryKey(v.input), file: v.input } : { path: v.input.path });
const thumbInput = (v: StudioVideo) => (isFile(v.input) ? { key: memoryKey(v.input) } : { path: v.input.path });
const message = (e: unknown, fallback: string) => (e instanceof ApiError || e instanceof EngineUnavailableError ? e.message : e instanceof Error && e.message ? e.message : fallback);
/** Dropped files are read into the engine once; bigger ones are picked instead (read where they are). */
const MAX_DROP_BYTES = 300 * 1024 * 1024;
const MAX_COMPARE = 3;

export default function HighlightsStudio({ onClose, onOpenInEditor }: { onClose: () => void; onOpenInEditor: (h: StudioHandoff) => void }) {
  const [videos, setVideos] = useState<StudioVideo[]>([]);
  const [settings, setSettings] = useState<StudioSettings>(() => ({ ...DEFAULT_STUDIO, priorities: defaultPriorities(gameProfile(DEFAULT_STUDIO.profile)) }));
  const [moments, setMoments] = useState<StudioMoment[]>([]);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<MomentCategory | "all">("all");
  const [sort, setSort] = useState<"score" | "time">("score");
  const [query, setQuery] = useState("");
  const [hideRejected, setHideRejected] = useState(true);
  const [selected, setSelected] = useState<string[]>([]);
  const [comparing, setComparing] = useState<string[] | null>(null);
  const [order, setOrder] = useState<string[]>([]);
  const [reel, setReel] = useState<ReelOptions>(DEFAULT_REEL);
  const [template, setTemplate] = useState<TemplateChoice | null>(null);
  const [music, setMusic] = useState<File | null>(null);
  const [logo, setLogo] = useState<File | null>(null);
  const [link, setLink] = useState("");
  /** A video site's page was given: show how to get the file instead. */
  const [siteHelp, setSiteHelp] = useState(false);
  /** Image recognition: on by default; its frame embeddings by "video|time". */
  const [recognition, setRecognition] = useState(true);
  const [embeds, setEmbeds] = useState<Record<string, string | null>>({});
  const [recBusy, setRecBusy] = useState<string | null>(null);
  /** Cloud AI review: its results by "video|peak" of the reviewed moment. */
  const [reviews, setReviews] = useState<Record<string, ReviewResult>>({});
  const [cloudBusy, setCloudBusy] = useState<string | null>(null);
  const [consentAsk, setConsentAsk] = useState(false);
  const [hideDull, setHideDull] = useState(true);
  const cloudCtrl = useRef<AbortController | null>(null);
  const cloudOn = Object.keys(reviews).length > 0 || !!cloudBusy;
  const [modelMb, setModelMb] = useState<number | null>(null);
  const recCtrl = useRef<AbortController | null>(null);
  const [downloading, setDownloading] = useState(false);
  const linkCtrl = useRef<AbortController | null>(null);
  const [previewing, setPreviewing] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const ctrl = useRef<AbortController | null>(null);
  const player = useRef<HTMLVideoElement | null>(null);
  const previewEnd = useRef<number | null>(null);
  const urls = useRef<string[]>([]);
  /** Preview frames already asked for ("video|peak"). */
  const requested = useRef(new Set<string>());

  useEffect(
    () => () => {
      ctrl.current?.abort();
      linkCtrl.current?.abort();
      recCtrl.current?.abort();
      cloudCtrl.current?.abort();
      urls.current.forEach((u) => URL.revokeObjectURL(u));
    },
    []
  );

  const profile = gameProfile(settings.profile);

  /** Adds one video after checking it; false (with the reason shown) if it can't be used. */
  const add = useCallback(async (input: DiskMedia | File): Promise<boolean> => {
    setError(null);
    if (isFile(input) && input.size > MAX_DROP_BYTES) {
      setError(`${input.name} is over 300MB. Use "Add videos" instead: picked videos are read where they are, at any size.`);
      return false;
    }
    const id = newId("gv");
    setBusy(`Checking ${input.name}…`);
    try {
      const url = isFile(input) ? URL.createObjectURL(input) : await diskMediaUrl(input.path);
      if (isFile(input)) urls.current.push(url);
      const probe = await probeVideo(input);
      urls.current.push(probe.previewUrl);
      setVideos((vs) => [...vs, { id, name: input.name, input, url, poster: probe.previewUrl, duration: probe.info.duration, status: "ready" }]);
      setSiteHelp(false);
      return true;
    } catch (e) {
      setError(`${input.name}: ${message(e, "This video can't be opened. It may be damaged or in an unsupported format.")}`);
      return false;
    } finally {
      setBusy(null);
    }
  }, []);

  const pick = async () => {
    try {
      const disk = await chooseVideoOnDisk();
      if (disk) await add(disk);
    } catch (e) {
      setError(String(e));
    }
  };

  /** Every video in a folder (and its subfolders), such as an account's data
   * export: each checked like a picked video; the ones that can't be used
   * are counted, not fatal. */
  const pickFolder = async () => {
    let found: DiskMedia[];
    try {
      found = await chooseVideoFolder();
    } catch (e) {
      setError(String(e));
      return;
    }
    if (!found.length) return;
    const known = new Set(videos.map((v) => (isFile(v.input) ? "" : v.input.path)));
    const fresh = found.filter((f) => !known.has(f.path));
    let failed = 0;
    for (const [i, f] of fresh.entries()) {
      setBusy(`Checking ${i + 1} of ${fresh.length}: ${f.name}…`);
      if (!(await add(f))) failed++;
    }
    setBusy(null);
    const skipped = found.length - fresh.length;
    if (failed || skipped)
      setError(
        [failed ? `${failed} of the folder's videos couldn't be opened.` : "", skipped ? `${skipped} ${skipped === 1 ? "was" : "were"} already added.` : ""].filter(Boolean).join(" ")
      );
  };

  /** A direct link to a video file, downloaded by the engine on this
   * computer; video-site pages and protected videos are refused with why. */
  const addLink = async () => {
    const url = link.trim();
    if (!url) return;
    setError(null);
    const c = new AbortController();
    linkCtrl.current = c;
    setDownloading(true);
    setBusy("Downloading the video…");
    try {
      const got = await engineDownloadVideo(url, (v) => setBusy(v === null ? "Downloading the video…" : `Downloading the video… ${Math.round(v * 100)}%`), c.signal);
      const disk = await openDownloadedVideo(got.path);
      setBusy(null);
      setLink("");
      await add(disk);
    } catch (e) {
      if (e instanceof LinkError && e.code === "video_site") {
        setLink("");
        setSiteHelp(true);
      } else if (!(e instanceof DOMException && e.name === "AbortError"))
        setError(`${e instanceof LinkError ? e.message : message(e, "That link couldn't be downloaded.")} You can also add a video file from this computer.`);
    } finally {
      linkCtrl.current = null;
      setDownloading(false);
      setBusy((b) => (b?.startsWith("Downloading") ? null : b));
    }
  };

  const remove = (id: string) => {
    const at = videos.findIndex((v) => v.id === id);
    if (at < 0 || busy) return;
    setVideos((vs) => vs.filter((v) => v.id !== id));
    // Moments point at videos by position.
    setMoments((ms) => ms.filter((m) => m.video !== at).map((m) => (m.video > at ? { ...m, video: m.video - 1 } : m)));
    setThumbs({});
    setSelected([]);
    setComparing(null);
    requested.current.clear();
  };

  const analyze = async () => {
    ctrl.current?.abort();
    const c = new AbortController();
    ctrl.current = c;
    setError(null);
    const todo = videos.filter((v) => !v.analysis);
    setAnalyzing(true);
    try {
      for (const [i, v] of todo.entries()) {
        const label = todo.length > 1 ? `Video ${i + 1} of ${todo.length}: ` : "";
        setVideos((vs) => vs.map((x) => (x.id === v.id ? { ...x, status: "analyzing", error: undefined } : x)));
        setBusy(`${label}reading the picture…`);
        try {
          const result = (await engineGameplayAnalyze(
            engineInput(v),
            v.duration,
            (stage, value) => setBusy(`${label}${stage === "scan" ? "reading the picture" : "listening to the sound"}… ${Math.round(value * 100)}%`),
            c.signal
          )) as GameplayAnalysis;
          setVideos((vs) => vs.map((x) => (x.id === v.id ? { ...x, status: "done", analysis: result } : x)));
        } catch (e) {
          if (e instanceof DOMException && e.name === "AbortError") throw e;
          setVideos((vs) => vs.map((x) => (x.id === v.id ? { ...x, status: "failed", error: message(e, "This video couldn't be analyzed.") } : x)));
        }
      }
    } catch {
      setVideos((vs) => vs.map((x) => (x.status === "analyzing" ? { ...x, status: "ready" } : x)));
    } finally {
      if (ctrl.current === c) ctrl.current = null;
      setAnalyzing(false);
      setBusy(null);
    }
  };

  // Level 1 (measurements), instantly, whenever the settings change.
  const measured = useMemo(() => {
    const notes: string[] = [];
    const all = videos.flatMap((v, i) => {
      if (!v.analysis) return [];
      // With the cloud review a wider search: the AI decides what's dull.
      const r = findMoments(v.analysis, i, cloudOn ? { ...settings, sensitivity: Math.max(settings.sensitivity, 0.85), perHour: Math.max(settings.perHour, 40) } : settings);
      for (const n of r.notes) {
        if (recognition && n.startsWith("Not searched")) continue;
        const text = videos.length > 1 && !n.startsWith("Not searched") ? `${v.name}: ${n}` : n;
        if (!notes.includes(text)) notes.push(text);
      }
      return r.moments;
    });
    return { all, notes };
  }, [videos, settings, recognition, cloudOn]);

  // Levels 2-3: what the picture looks like, for moments whose frames are read.
  const found = useMemo(() => {
    if (!recognition) return measured;
    const profile = gameProfile(settings.profile);
    const all = measured.all
      .map((m) => {
        const frames = momentTimes(m)
          .map((t) => embeds[`${m.video}|${t}`])
          .filter((e): e is string => !!e)
          .map(decode);
        const r = frames.length ? readMoment(frames, profile) : null;
        const read = r ? applyReading(m, r, settings.priorities) : m;
        const review = reviews[`${m.video}|${m.peak}`];
        return review ? applyReview(read, review, videos[m.video]?.duration ?? m.end) : read;
      })
      .sort((a, b) => b.score - a.score);
    return { all, notes: measured.notes };
  }, [measured, embeds, recognition, settings.profile, settings.priorities, reviews, videos]);

  /** Sends frames of the best candidates to the cloud AI, a few at a time,
   * after the user agreed once (stored on this computer). */
  const CONSENT_KEY = "wipeclip.cloudReviewConsent";
  const consented = () => {
    try {
      return localStorage.getItem(CONSENT_KEY) === "1";
    } catch {
      return false;
    }
  };
  const runCloudReview = async () => {
    if (!consented()) {
      setConsentAsk(true);
      return;
    }
    cloudCtrl.current?.abort();
    const c = new AbortController();
    cloudCtrl.current = c;
    setError(null);
    setCloudBusy("Cloud AI review: getting ready…");
    // The wider search, so the candidates include moments a stricter one leaves out.
    const wide = { ...settings, sensitivity: Math.max(settings.sensitivity, 0.85), perHour: Math.max(settings.perHour, 40) };
    const todo = videos.flatMap((v, vi) => (v.analysis ? pickCandidates(findMoments(v.analysis, vi, wide).moments).map((m) => ({ m, v, vi })) : []));
    const fresh = todo.filter(({ m }) => !reviews[`${m.video}|${m.peak}`]);
    let done = 0;
    try {
      for (let i = 0; i < fresh.length; i += REVIEW_BATCH) {
        const batch = fresh.slice(i, i + REVIEW_BATCH);
        setCloudBusy(`Cloud AI review: ${done} of ${fresh.length} moments…`);
        const candidates = [];
        for (const { m, v } of batch) {
          const times = reviewTimes(m, v.duration);
          const frames = await engineGameplayThumbnails(thumbInput(v), times, c.signal, REVIEW_WIDTH);
          if (frames.some((f) => !f)) continue;
          candidates.push({
            id: `${m.video}|${m.peak}`,
            times,
            frames: frames.map((f) => f!.replace(/^data:image\/jpeg;base64,/, "")),
            measured: { kind: m.category, description: m.description, reasons: m.reasons.map((r) => r.text).slice(0, 12), start: m.start, end: m.end },
          });
        }
        if (candidates.length) {
          const results = await reviewHighlights(gameProfile(settings.profile).label, candidates, c.signal);
          setReviews((prev) => ({ ...prev, ...Object.fromEntries(results.map((r) => [r.id, r])) }));
        }
        done += batch.length;
      }
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) {
        const msg = message(e, "The cloud AI review couldn't run.");
        setError(/sign in/i.test(msg) ? "Sign in to WipeClip (top right of the editor) to use cloud AI review." : `${msg} The moments reviewed so far are kept.`);
      }
    } finally {
      if (cloudCtrl.current === c) cloudCtrl.current = null;
      setCloudBusy(null);
    }
  };

  // Learning from choices: moments still to review that look like the kept
  // ones rise, like the rejected ones fall (this session only).
  const framesOf = useCallback(
    (m: { video: number; start: number; end: number; peak: number }) =>
      momentTimes(m as never)
        .map((t) => embeds[`${m.video}|${t}`])
        .filter((e): e is string => !!e)
        .map(decode),
    [embeds]
  );
  const taste = useMemo(() => {
    if (!recognition) return null;
    const kept = centroid(moments.filter((m) => m.status === "kept").flatMap(framesOf));
    const rejected = centroid(moments.filter((m) => m.status === "rejected").flatMap(framesOf));
    const all = centroid(moments.flatMap(framesOf));
    return kept || rejected ? { kept, rejected, all } : null;
  }, [moments, framesOf, recognition]);

  useEffect(() => {
    void engineRecognitionStatus()
      .then((s) => setModelMb(s && !s.ready ? s.sizeMb : 0))
      .catch(() => setModelMb(null));
  }, []);

  // Frames of new moments are read once each (the model downloads on first use).
  useEffect(() => {
    if (!recognition || analyzing) return;
    const byVideo = new Map<number, number[]>();
    for (const m of measured.all)
      for (const t of momentTimes(m)) {
        const k = `${m.video}|${t}`;
        if (k in embeds) continue;
        const list = byVideo.get(m.video) ?? [];
        if (!list.includes(t)) list.push(t);
        byVideo.set(m.video, list);
      }
    if (!byVideo.size || recCtrl.current) return;
    const c = new AbortController();
    recCtrl.current = c;
    void (async () => {
      try {
        for (const [vi, times] of byVideo) {
          const v = videos[vi];
          if (!v) continue;
          for (let i = 0; i < times.length; i += 300) {
            const part = times.slice(i, i + 300);
            const got = await engineRecognize(
              thumbInput(v),
              part,
              (stage, value) => setRecBusy(stage === "download" ? `Downloading image recognition… ${Math.round(value * 100)}%` : `Looking at the moments… ${Math.round(value * 100)}%`),
              c.signal
            );
            setEmbeds((e) => {
              const next = { ...e };
              part.forEach((t, j) => (next[`${vi}|${t}`] = got[j] ?? null));
              return next;
            });
          }
        }
        setModelMb(0);
      } catch (e) {
        if (!(e instanceof DOMException && e.name === "AbortError")) {
          setError(`${message(e, "Image recognition couldn't run.")} The moments are still ranked from the picture's movement and the sound.`);
          setRecognition(false);
        }
      } finally {
        recCtrl.current = null;
        setRecBusy(null);
      }
    })();
  }, [measured, embeds, recognition, analyzing, videos]);

  useEffect(() => {
    setMoments((prev) => {
      const next = carryStatuses(prev, found.all, () => newId("gm"));
      // Moments set by hand that no new moment covers are the user's own: kept.
      const lost = prev.filter((m) => (m.edited || m.status === "kept") && !next.some((n) => n.id === m.id));
      return [...next, ...lost];
    });
  }, [found]);

  // Preview frames at each moment's peak, each asked for once.
  useEffect(() => {
    const byVideo = new Map<number, number[]>();
    for (const m of moments) {
      const k = `${m.video}|${m.peak}`;
      if (requested.current.has(k)) continue;
      requested.current.add(k);
      byVideo.set(m.video, [...(byVideo.get(m.video) ?? []), m.peak]);
    }
    for (const [vi, all] of byVideo) {
      const v = videos[vi];
      if (!v) continue;
      for (let i = 0; i < all.length; i += 80) {
        const times = all.slice(i, i + 80);
        void engineGameplayThumbnails(thumbInput(v), times)
          .then((got) => {
            if (videos[vi]?.id !== v.id) return;
            setThumbs((t) => {
              const next = { ...t };
              times.forEach((time, j) => (next[`${vi}|${time}`] = got[j] ?? ""));
              return next;
            });
          })
          .catch(() => times.forEach((time) => requested.current.delete(`${vi}|${time}`)));
      }
    }
  }, [moments, videos]);

  const update = (id: string, fn: (m: StudioMoment) => StudioMoment) => setMoments((ms) => ms.map((m) => (m.id === id ? fn(m) : m)));
  const setStatus = (ids: string[], status: MomentStatus, toggle = false) =>
    setMoments((ms) => ms.map((m) => (ids.includes(m.id) ? { ...m, status: toggle && m.status === status ? "pending" : status } : m)));

  /** A range set by hand: inside the video, at least a second long. */
  const setRange = (m: StudioMoment, start: number, end: number) => {
    const d = videos[m.video]?.duration ?? m.end;
    const a = Math.max(0, Math.min(start, d - 1));
    const b = Math.min(d, Math.max(end, a + 1));
    const r = (v: number) => Math.round(v * 100) / 100;
    update(m.id, (x) => ({ ...x, start: r(a), end: r(b), peak: r(Math.min(b, Math.max(a, x.peak))), edited: true }));
  };
  const refit = (m: StudioMoment, preset: DurationPreset) => update(m.id, (x) => ({ ...refitMoment(x, preset, videos[x.video]?.duration ?? x.end), edited: true }));
  /** Follows what the user clicked in a moment's preview frame (its peak). */
  const followSubject = async (m: StudioMoment, at: [number, number] | null) => {
    if (!at) {
      update(m.id, (x) => ({ ...x, subject: undefined }));
      return;
    }
    const v = videos[m.video];
    if (!v) return;
    const [w, h] = [0.14, 0.2];
    const box: [number, number, number, number] = [Math.min(1 - w, Math.max(0, at[0] - w / 2)), Math.min(1 - h, Math.max(0, at[1] - h / 2)), w, h];
    try {
      const t = await engineTrack(thumbInput(v), m.start, m.end, m.peak, box);
      if (t.tracked < 0.3) setError("The subject was lost too soon to follow. Try clicking right on it, or pick a larger one.");
      else update(m.id, (x) => ({ ...x, subject: { times: t.times, cx: t.cx, cy: t.cy, ok: t.ok } }));
    } catch (e) {
      setError(message(e, "The subject couldn't be followed."));
    }
  };

  const lookAgain = (m: StudioMoment) => {
    const a = videos[m.video]?.analysis;
    if (!a) return;
    const again = reanalyzeMoment(a, m, settings);
    if (!again) {
      setError("Nothing measurable stands out around this moment.");
      return;
    }
    update(m.id, (x) => ({ ...again, id: x.id, status: x.status }));
  };

  const preview = (m: StudioMoment) => {
    const el = player.current;
    const v = videos[m.video];
    if (!el || !v) return;
    setPreviewing(m.id);
    previewEnd.current = m.end;
    const go = () => {
      el.currentTime = m.start;
      void el.play().catch(() => {});
    };
    if (el.src !== v.url) {
      el.src = v.url;
      el.addEventListener("loadedmetadata", go, { once: true });
    } else go();
  };
  /** The preview's position, when it shows this moment's video. */
  const playhead = (m: StudioMoment) => {
    const el = player.current;
    const v = videos[m.video];
    return el && v && el.src === v.url ? el.currentTime : null;
  };

  const q = query.trim().toLowerCase();
  const ranked = taste
    ? moments.map((m) => (m.status === "pending" ? applyPreference(m, preference(framesOf(m), taste.kept, taste.rejected, taste.all)) : m))
    : moments;
  const dullCount = ranked.filter((m) => m.dull && m.status === "pending").length;
  const shown = ranked
    .filter((m) => (filter === "all" || m.category === filter) && (!hideRejected || m.status !== "rejected"))
    .filter((m) => !hideDull || !m.dull || m.status === "kept")
    .filter((m) => !q || `${m.description} ${CATEGORY_LABELS[m.category]} ${m.reasons.map((r) => r.text).join(" ")}`.toLowerCase().includes(q))
    .sort((a, b) => (sort === "score" ? b.score - a.score : a.video - b.video || a.start - b.start));
  const counts = moments.reduce<Record<string, number>>((acc, m) => ({ ...acc, [m.category]: (acc[m.category] ?? 0) + 1 }), {});
  const analyzed = videos.some((v) => v.analysis);
  const pending = videos.some((v) => !v.analysis);
  const allShownSelected = shown.length > 0 && shown.every((m) => selected.includes(m.id));

  // The finished video's order: kept moments in the user's order, new ones at the end in time order.
  const kept = useMemo(() => {
    const list = moments.filter((m) => m.status === "kept");
    const at = (id: string) => {
      const i = order.indexOf(id);
      return i < 0 ? Infinity : i;
    };
    return list.sort((a, b) => at(a.id) - at(b.id) || a.video - b.video || a.start - b.start);
  }, [moments, order]);
  const move = (id: string, dir: -1 | 1) => {
    const ids = kept.map((m) => m.id);
    const i = ids.indexOf(id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    setOrder(ids);
  };

  const handoff = (withReel: boolean) =>
    onOpenInEditor({
      key: Date.now(),
      videos: videos.map((v) => ({
        input: v.input,
        name: v.name,
        track: v.analysis ? { times: v.analysis.picture.times, action: v.analysis.picture.action, cx: v.analysis.picture.cx, cy: v.analysis.picture.cy, spread: v.analysis.picture.spread } : null,
        content: v.analysis?.content,
        hud: v.analysis?.hud,
      })),
      moments: withReel ? kept : moments.filter((m) => m.status !== "rejected"),
      ...(withReel ? { reel, template, music, logo } : {}),
    });

  const compareList = comparing ? comparing.map((id) => moments.find((m) => m.id === id)).filter((m): m is StudioMoment => !!m) : [];

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-background" role="dialog" aria-modal="true" aria-label="Gaming Highlights Studio">
      <header className="flex items-center gap-2 border-b border-border bg-surface/80 px-3 py-2 backdrop-blur sm:px-4">
        <h1 className="text-sm font-bold text-foreground">Gaming Highlights Studio</h1>
        <span className="hidden text-xs text-muted sm:inline">Find the best moments in your gameplay, then make them into videos</span>
        <button type="button" onClick={onClose} className="btn-secondary ml-auto rounded-full px-4 py-1.5 text-xs font-semibold">
          Back to editor
        </button>
      </header>
      <main className="grid flex-1 gap-4 overflow-hidden p-4 lg:grid-cols-[21rem_1fr]">
        <section className="min-h-0 space-y-4 overflow-y-auto pr-1" aria-label="Videos and settings">
          <div
            className={`rounded-2xl border-2 border-dashed p-4 transition ${dragOver ? "border-accent-2 bg-accent-2/10" : "border-border"}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const files = Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith("video/") || /\.(mp4|mov|m4v|webm|mkv|avi)$/i.test(f.name));
              void (async () => {
                for (const f of files) await add(f);
              })();
            }}
          >
            <h2 className="text-sm font-semibold text-foreground">Gameplay videos</h2>
            <p className="mt-1 text-xs text-muted">MP4, MOV, M4V, WebM, MKV or AVI. Drop them here or add them; several videos are searched together.</p>
            <ul className="mt-3 space-y-2">
              {videos.map((v, i) => (
                <li key={v.id} className="flex items-center gap-2 rounded-xl bg-surface-2/60 p-2">
                  {v.poster ? (
                    // eslint-disable-next-line @next/next/no-img-element -- a local preview frame (blob URL)
                    <img src={v.poster} alt="" className="h-9 w-16 shrink-0 rounded object-cover" />
                  ) : (
                    <span className="h-9 w-16 shrink-0 rounded bg-surface-3" />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-semibold text-foreground" title={v.name}>
                      {videos.length > 1 ? `${i + 1}. ` : ""}
                      {v.name}
                    </span>
                    <span className="block text-[11px] text-muted">
                      {formatTime(v.duration)} ·{" "}
                      {v.status === "done" ? "analyzed" : v.status === "analyzing" ? "analyzing…" : v.status === "failed" ? <span className="text-rose-600 dark:text-rose-400">{v.error}</span> : "not analyzed yet"}
                    </span>
                  </span>
                  <button type="button" onClick={() => remove(v.id)} disabled={!!busy} className="rounded-full px-2 text-xs text-muted hover:text-foreground disabled:opacity-40" aria-label={`Remove ${v.name}`}>
                    ✕
                  </button>
                </li>
              ))}
            </ul>
            <div className="mt-3 grid grid-cols-2 gap-1.5">
              <button type="button" onClick={() => void pick()} disabled={!!busy} className="btn-secondary rounded-full px-4 py-2 text-xs font-semibold disabled:opacity-50">
                Add videos
              </button>
              <button type="button" onClick={() => void pickFolder()} disabled={!!busy} className="btn-secondary rounded-full px-4 py-2 text-xs font-semibold disabled:opacity-50" title="Every video in a folder and its subfolders, such as an account's data export">
                Add a folder
              </button>
            </div>
            <form
              className="mt-2 flex gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                void addLink();
              }}
            >
              <input
                type="url"
                value={link}
                onChange={(e) => setLink(e.target.value)}
                placeholder="Or a link to a video file (https://…)"
                aria-label="Link to a video file"
                className="min-w-0 flex-1 rounded-full border border-border bg-surface px-3 py-1.5 text-xs text-foreground"
              />
              {downloading ? (
                <button type="button" onClick={() => linkCtrl.current?.abort()} className="btn-secondary rounded-full px-3 py-1.5 text-xs font-semibold">
                  Stop
                </button>
              ) : (
                <button type="submit" disabled={!!busy || !link.trim()} className="btn-secondary rounded-full px-3 py-1.5 text-xs font-semibold disabled:opacity-50">
                  Add
                </button>
              )}
            </form>
            {siteHelp ? (
              <div className="mt-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-[11px] text-foreground" role="region" aria-label="How to add a video from a video site">
                <div className="flex items-start gap-2">
                  <p className="flex-1 font-semibold">That&apos;s a page on a video site, not a video file. WipeClip doesn&apos;t download from video sites, but you can add the video yourself:</p>
                  <button type="button" onClick={() => setSiteHelp(false)} className="text-muted hover:text-foreground" aria-label="Close">
                    ✕
                  </button>
                </div>
                <p className="mt-2 font-semibold">Your own video</p>
                <ol className="mt-1 list-decimal space-y-0.5 pl-4 text-muted">
                  <li>Sign in on that site and open your channel&apos;s video manager.</li>
                  <li>Open the video&apos;s menu (⋮) and choose Download.</li>
                  <li>Add the downloaded file here, or drop it on this box.</li>
                </ol>
                <button type="button" onClick={() => void pick()} disabled={!!busy} className="mt-2 rounded-full bg-accent px-3 py-1 text-[11px] font-semibold text-white disabled:opacity-50">
                  Choose the downloaded file
                </button>
                <p className="mt-3 font-semibold">All your uploads at once</p>
                <p className="mt-1 text-muted">Request your account&apos;s data export on that site, unzip it when it arrives, then add the whole folder.</p>
                <button type="button" onClick={() => void pickFolder()} disabled={!!busy} className="btn-secondary mt-2 rounded-full px-3 py-1 text-[11px] font-semibold disabled:opacity-50">
                  Add a folder of videos
                </button>
                <p className="mt-3 font-semibold">Someone else&apos;s video</p>
                <p className="mt-1 text-muted">Ask them for permission and the file, or a direct download link to it, which you can paste above.</p>
                <p className="mt-3 font-semibold">New gameplay</p>
                <p className="mt-1 text-muted">Record it with WipeClip&apos;s screen recorder and press the marker key at the best moments: the Studio uses your markers.</p>
              </div>
            ) : (
              <p className="mt-1 text-[11px] text-muted">Links straight to a video file only. For a video on a video site, paste its link to see how to add it.</p>
            )}
          </div>

          <div className="rounded-2xl border border-border p-4">
            <label className="block text-sm font-semibold text-foreground" htmlFor="studio-profile">
              Type of game
            </label>
            <select
              id="studio-profile"
              value={settings.profile}
              onChange={(e) => {
                const p = gameProfile(e.target.value);
                setSettings((s) => ({ ...s, profile: p.id, priorities: defaultPriorities(p) }));
                setFilter("all");
              }}
              className="mt-2 w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-foreground"
            >
              {GAME_PROFILES.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
            <p className="mt-1 text-[11px] text-muted">{profile.hint}. Pick the closest type; the app doesn&apos;t tell games apart by itself.</p>

            <h3 className="mt-4 text-xs font-semibold text-foreground">What to look for</h3>
            <ul className="mt-2 space-y-1.5">
              {profile.categories.map((k) => {
                const measured = MEASURED_CATEGORIES.includes(k) || (recognition && (PICTURE_ONLY as MomentCategory[]).includes(k));
                const v = settings.priorities[k] ?? 1;
                return (
                  <li key={k} className="flex items-center justify-between gap-2">
                    <span className={`text-xs ${measured ? "text-foreground" : "text-muted"}`}>{CATEGORY_LABELS[k]}</span>
                    {measured ? (
                      <select
                        value={v}
                        onChange={(e) => setSettings((s) => ({ ...s, priorities: { ...s.priorities, [k]: Number(e.target.value) } }))}
                        className="rounded-lg border border-border bg-surface px-2 py-1 text-xs text-foreground"
                        aria-label={`Priority of ${CATEGORY_LABELS[k]}`}
                      >
                        {PRIORITY_STEPS.map((p) => (
                          <option key={p.v} value={p.v}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="text-[11px] text-muted">turn on image recognition</span>
                    )}
                  </li>
                );
              })}
            </ul>

            <label className="mt-4 block text-xs font-semibold text-foreground" htmlFor="studio-length">
              Clip length
            </label>
            <select
              id="studio-length"
              value={settings.duration}
              onChange={(e) => setSettings((s) => ({ ...s, duration: e.target.value as DurationPreset }))}
              className="mt-1 w-full rounded-xl border border-border bg-surface px-3 py-2 text-xs text-foreground"
            >
              {(Object.keys(DURATION_PRESETS) as DurationPreset[]).map((k) => (
                <option key={k} value={k}>
                  {DURATION_PRESETS[k].label}
                </option>
              ))}
            </select>
            <p className="mt-1 text-[11px] text-muted">For new suggestions; clips you trimmed keep their length.</p>
            <label className="mt-4 block text-xs font-semibold text-foreground" htmlFor="studio-sensitivity">
              Sensitivity
            </label>
            <input
              id="studio-sensitivity"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={settings.sensitivity}
              onChange={(e) => setSettings((s) => ({ ...s, sensitivity: Number(e.target.value) }))}
              className="mt-1 w-full"
            />
            <p className="text-[11px] text-muted">Higher suggests more moments, including weaker ones.</p>
            <label className="mt-4 block text-xs font-semibold text-foreground" htmlFor="studio-count">
              How many moments
            </label>
            <select
              id="studio-count"
              value={settings.perHour}
              onChange={(e) => setSettings((s) => ({ ...s, perHour: Number(e.target.value) }))}
              className="mt-1 w-full rounded-xl border border-border bg-surface px-3 py-2 text-xs text-foreground"
            >
              <option value={20}>Fewer: the very best (about 20 an hour)</option>
              <option value={40}>Normal (about 40 an hour)</option>
              <option value={80}>More (about 80 an hour)</option>
              <option value={160}>As many as stand out (for compilations)</option>
            </select>
            <label className="mt-4 flex items-start gap-2 text-xs text-foreground">
              <input type="checkbox" checked={recognition} onChange={(e) => setRecognition(e.target.checked)} className="mt-0.5" />
              <span>
                Image recognition
                <span className="block text-[11px] text-muted">
                  Looks at a few frames of each moment on this computer: finds characters and funny moments, checks the others, skips menus.
                  {modelMb ? ` Downloads about ${modelMb} MB once.` : ""}
                </span>
              </span>
            </label>
            {recBusy && (
              <p className="mt-1 text-[11px] text-muted" role="status">
                {recBusy}
              </p>
            )}
            <div className="mt-4 rounded-xl bg-surface-2/60 p-2.5">
              <p className="text-xs font-semibold text-foreground">Cloud AI review</p>
              <p className="mt-0.5 text-[11px] text-muted">
                The strongest results: a large AI looks at frames of up to 40 moments per video, says what happens, sets better start and end points and spots the
                dull ones. Sends still frames only, after you agree. Needs internet and sign-in.
              </p>
              {cloudBusy ? (
                <div className="mt-2 flex items-center gap-2">
                  <span className="text-[11px] text-muted" role="status">
                    {cloudBusy}
                  </span>
                  <button type="button" onClick={() => cloudCtrl.current?.abort()} className="text-[11px] underline">
                    Stop
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => void runCloudReview()}
                  disabled={!!busy || !analyzed}
                  className="mt-2 w-full rounded-full bg-accent-2 px-3 py-1.5 text-xs font-semibold text-white hover:bg-accent-2/90 disabled:opacity-50"
                >
                  {Object.keys(reviews).length ? "Review new moments with cloud AI" : "Review with cloud AI"}
                </button>
              )}
              {consentAsk && (
                <div className="mt-2 rounded-lg border border-border bg-surface p-2 text-[11px] text-foreground" role="alertdialog" aria-label="Send frames to the cloud AI?">
                  <p>
                    Cloud AI review sends small still frames (10 per moment, about 512 pixels wide - no video, no sound) and the measured signals of up to 40 moments
                    per video to WipeClip&apos;s server, which passes them to an AI provider for this review only. They aren&apos;t stored. Send only footage you may
                    share this way (your own gameplay; mind faces on camera).
                  </p>
                  <div className="mt-2 flex gap-2">
                    <button
                      type="button"
                      className="rounded-full bg-accent px-3 py-1 font-semibold text-white"
                      onClick={() => {
                        try {
                          localStorage.setItem(CONSENT_KEY, "1");
                        } catch {
                          // storage unavailable: asked again next time
                        }
                        setConsentAsk(false);
                        void runCloudReview();
                      }}
                    >
                      Agree and review
                    </button>
                    <button type="button" className="btn-secondary rounded-full px-3 py-1" onClick={() => setConsentAsk(false)}>
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="space-y-2">
            {analyzing ? (
              <button type="button" onClick={() => ctrl.current?.abort()} className="btn-secondary w-full rounded-full px-4 py-2 text-sm font-semibold">
                Cancel
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void analyze()}
                disabled={!!busy || !videos.length || !pending}
                className="w-full rounded-full bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent/90 disabled:opacity-50"
              >
                {analyzed && !pending ? "All videos analyzed" : "Find highlights"}
              </button>
            )}
            {busy && (
              <p className="text-xs text-muted" role="status">
                {busy}
              </p>
            )}
            {error && (
              <p className="text-xs text-rose-600 dark:text-rose-400" role="alert">
                {error}
              </p>
            )}
            <p className="text-[11px] text-muted">
              Analyzed on this computer: nothing is uploaded and your videos aren&apos;t changed. Use footage and music you have the rights to.
            </p>
          </div>
        </section>

        <section className="flex min-h-0 flex-col gap-3 overflow-hidden" aria-label="Moments">
          {compareList.length > 1 ? (
            <StudioCompare moments={compareList} urls={compareList.map((m) => videos[m.video]?.url ?? "")} onClose={() => setComparing(null)} />
          ) : (
            <video
              ref={player}
              className={`max-h-[34vh] w-full rounded-2xl bg-black object-contain ${previewing ? "" : "hidden"}`}
              controls
              playsInline
              onTimeUpdate={(e) => {
                const end = previewEnd.current;
                if (end !== null && e.currentTarget.currentTime >= end) {
                  e.currentTarget.pause();
                  previewEnd.current = null;
                }
              }}
            />
          )}
          <div className="flex flex-wrap items-center gap-1.5">
            {(["all", ...profile.categories.filter((k) => MEASURED_CATEGORIES.includes(k) || (recognition && (PICTURE_ONLY as MomentCategory[]).includes(k))), "uncertain"] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilter(k)}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition ${filter === k ? "bg-accent-2/15 text-foreground ring-1 ring-accent-2/50" : "text-muted hover:text-foreground"}`}
              >
                {k === "all" ? `All (${moments.length})` : `${CATEGORY_LABELS[k]} (${counts[k] ?? 0})`}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search descriptions"
              aria-label="Search descriptions"
              className="w-44 rounded-lg border border-border bg-surface px-2 py-1 text-xs text-foreground"
            />
            <label className="flex items-center gap-1">
              <input
                type="checkbox"
                checked={allShownSelected}
                onChange={(e) => setSelected(e.target.checked ? [...new Set([...selected, ...shown.map((m) => m.id)])] : selected.filter((id) => !shown.some((m) => m.id === id)))}
              />
              Select all shown
            </label>
            {selected.length > 0 && (
              <>
                <span>{selected.length} selected:</span>
                <button type="button" className="font-semibold text-foreground underline" onClick={() => setStatus(selected, "kept")}>
                  Keep
                </button>
                <button type="button" className="font-semibold text-foreground underline" onClick={() => setStatus(selected, "rejected")}>
                  Reject
                </button>
                <button
                  type="button"
                  className="font-semibold text-foreground underline disabled:opacity-40"
                  disabled={selected.length < 2 || selected.length > MAX_COMPARE}
                  title={`Compare 2 to ${MAX_COMPARE} moments side by side`}
                  onClick={() => setComparing(selected)}
                >
                  Compare
                </button>
                <button type="button" className="underline" onClick={() => setSelected([])}>
                  Clear
                </button>
              </>
            )}
            <span className="ml-auto flex items-center gap-2">
              <label className="flex items-center gap-1">
                <input type="checkbox" checked={hideRejected} onChange={(e) => setHideRejected(e.target.checked)} /> Hide rejected
              </label>
              {dullCount > 0 && (
                <label className="flex items-center gap-1" title="Moments the cloud AI found not worth a clip">
                  <input type="checkbox" checked={hideDull} onChange={(e) => setHideDull(e.target.checked)} /> Hide {dullCount} dull
                </label>
              )}
              <select value={sort} onChange={(e) => setSort(e.target.value as "score" | "time")} className="rounded-lg border border-border bg-surface px-2 py-1 text-xs text-foreground" aria-label="Sort">
                <option value="score">Best first</option>
                <option value="time">In order</option>
              </select>
            </span>
          </div>
          {taste && <p className="text-[11px] text-muted">Learning from what you keep and reject: moments that look like your choices move up or down.</p>}
          {found.notes.map((n) => (
            <p key={n} className="text-[11px] text-muted">
              {n}
            </p>
          ))}
          <ul className="grid min-h-0 flex-1 auto-rows-min gap-3 overflow-y-auto pr-1 sm:grid-cols-2 xl:grid-cols-3">
            {shown.map((m) => (
              <MomentCard
                key={m.id}
                m={m}
                thumb={thumbs[`${m.video}|${m.peak}`]}
                video={videos.length > 1 ? m.video + 1 : null}
                duration={videos[m.video]?.duration ?? m.end}
                previewing={previewing === m.id}
                selected={selected.includes(m.id)}
                onSelect={(on) => setSelected((s) => (on ? [...s, m.id] : s.filter((x) => x !== m.id)))}
                onPreview={() => preview(m)}
                onStatus={(s) => setStatus([m.id], s, true)}
                onRange={(a, b) => setRange(m, a, b)}
                onRefit={(p) => refit(m, p)}
                onLookAgain={() => lookAgain(m)}
                onSubject={(at) => followSubject(m, at)}
                playhead={() => playhead(m)}
              />
            ))}
          </ul>
          {!analyzed && (
            <p className="m-auto max-w-sm text-center text-sm text-muted">
              Add your gameplay videos, choose the type of game and what matters most, then find highlights. Long recordings are fine.
            </p>
          )}
          <StudioCreate
            kept={kept}
            videoCount={videos.length}
            reel={reel}
            onReel={setReel}
            onMove={move}
            onUnkeep={(id) => setStatus([id], "pending")}
            busy={!!busy}
            suggestions={moments.filter((m) => m.status !== "rejected").length}
            onCreate={() => handoff(true)}
            onOpenAll={() => handoff(false)}
            template={template}
            onTemplate={setTemplate}
            music={music}
            onMusic={setMusic}
            logo={logo}
            onLogo={setLogo}
          />
        </section>
      </main>
    </div>
  );
}
