import Link from "next/link";
import Reveal from "./Reveal";
import AssistantMascot from "./editor/AssistantMascot";
import { localeHref, type Lang } from "@/lib/i18n";
import { getDict } from "@/i18n";

// The mock editor's rail: one color per section, as in the app.
const RAIL = [
  { color: "bg-sky-400", n: 3 },
  { color: "bg-emerald-400", n: 3 },
  { color: "bg-pink-400", n: 4 },
  { color: "bg-amber-400", n: 2 },
  { color: "bg-violet-400", n: 3 },
];

// Timeline rows: [left %, width %] per clip.
const TRACKS: { color: string; clips: [number, number][] }[] = [
  { color: "bg-sky-500/70", clips: [[6, 18], [40, 22], [72, 14]] },
  { color: "bg-accent/80", clips: [[0, 34], [35, 30], [66, 34]] },
  { color: "bg-emerald-500/70", clips: [[10, 26], [44, 40]] },
];

/** Homepage launch section for the redesigned editor (desktop 1.2): a small
 * live editor - rail, folding panel, preview with a caption, a timeline with
 * its playhead - with Clappy, the assistant's mascot, walking along it, then
 * what's new. CSS-animated only (globals.css "Editor launch"), held still
 * under prefers-reduced-motion. */
export default function EditorLaunch({ lang = "en" }: { lang?: Lang }) {
  const t = getDict(lang).editorLaunch;
  return (
    <section id="editor" aria-labelledby="editor-title" className="relative scroll-mt-28 overflow-hidden py-24 sm:py-32">
      <div
        aria-hidden
        className="animate-blob pointer-events-none absolute -right-32 top-16 -z-10 h-[520px] w-[520px] rounded-full bg-accent/10 blur-[140px] dark:bg-accent/25"
      />
      <div
        aria-hidden
        className="animate-blob pointer-events-none absolute -left-24 bottom-10 -z-10 h-[460px] w-[460px] rounded-full bg-cyan-500/10 blur-[130px] [animation-delay:-6s] dark:bg-cyan-500/20"
      />

      <div className="mx-auto max-w-7xl px-6">
        <Reveal className="mx-auto max-w-4xl text-center">
          <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-accent/30 bg-surface-2/90 py-1 pl-1.5 pr-4 text-xs font-semibold text-foreground shadow-[0_0_40px_rgba(124,92,255,0.3)]">
            <span className="relative flex h-5 items-center rounded-full bg-gradient-to-r from-accent to-cyan-500 px-2 text-[10px] font-black uppercase tracking-wider text-white">
              <span className="absolute inset-0 animate-ping rounded-full bg-accent/50 motion-reduce:hidden" />
              <span className="relative">{t.badge}</span>
            </span>
            {t.kicker}
          </div>
          <h2 id="editor-title" className="font-display text-4xl font-extrabold tracking-tight text-foreground sm:text-6xl">
            {t.title}
            <span className="text-gradient">{t.titleHighlight}</span>
          </h2>
          <p className="mx-auto mt-6 max-w-2xl text-base leading-relaxed text-muted sm:text-lg">{t.intro}</p>
        </Reveal>

        {/* A small editor, with Clappy walking along its timeline. */}
        <Reveal className="mt-14" delay={100}>
          <div className="border-glow relative mx-auto max-w-5xl rounded-[2.5rem] p-3 sm:p-5">
            <div aria-hidden className="relative flex h-[340px] flex-col overflow-hidden rounded-[1.75rem] bg-[#0b0e1a] text-white sm:h-[420px]">
              <div className="flex h-9 shrink-0 items-center gap-1.5 border-b border-white/5 px-4">
                <span className="h-2.5 w-2.5 rounded-full bg-rose-400/70" />
                <span className="h-2.5 w-2.5 rounded-full bg-amber-400/70" />
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/70" />
              </div>
              <div className="flex min-h-0 flex-1">
                {/* Rail */}
                <div className="flex w-12 shrink-0 flex-col gap-2.5 border-r border-white/5 px-2 py-3 sm:w-14">
                  {RAIL.map((g, i) => (
                    <div key={i} className="flex flex-col gap-1.5 border-t border-white/5 pt-2 first:border-0 first:pt-0">
                      {Array.from({ length: g.n }, (_, k) => (
                        <span key={k} className={`h-2.5 rounded ${i === 2 && k === 1 ? "bg-white/25" : "bg-white/[0.06]"}`}>
                          <span className={`block h-2.5 w-2.5 rounded ${g.color} opacity-80`} />
                        </span>
                      ))}
                    </div>
                  ))}
                </div>
                {/* Folding panel */}
                <div className="hidden w-48 shrink-0 space-y-3 border-r border-white/5 p-3 sm:block">
                  <div className="h-2.5 w-20 rounded bg-white/40" />
                  {["w-16", "w-12", "w-20"].map((w, s) => (
                    <div key={s} className="space-y-2 border-t border-white/5 pt-2.5">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[9px] text-white/40">{s === 2 ? "›" : "⌄"}</span>
                        <span className={`h-1.5 rounded bg-white/30 ${w}`} />
                      </div>
                      {s < 2 &&
                        [0, 1].map((r) => (
                          <div key={r} className="flex items-center gap-2">
                            <span className="h-1.5 w-8 rounded bg-white/15" />
                            <span className="relative h-1 flex-1 rounded-full bg-white/10">
                              <span className="el-knob absolute -top-[3px] h-2.5 w-2.5 rounded-full bg-accent shadow" style={{ left: `${30 + s * 25 + r * 15}%`, animationDelay: `${-(s * 2 + r)}s` }} />
                            </span>
                          </div>
                        ))}
                    </div>
                  ))}
                  <div className="flex items-center justify-between border-t border-white/5 pt-2.5">
                    <span className="h-1.5 w-14 rounded bg-white/15" />
                    <span className="relative h-3.5 w-6 rounded-full bg-accent">
                      <span className="absolute right-0.5 top-0.5 h-2.5 w-2.5 rounded-full bg-white" />
                    </span>
                  </div>
                </div>
                {/* Preview */}
                <div className="flex min-w-0 flex-1 items-center justify-center p-4">
                  <div className="relative aspect-video w-full max-w-md overflow-hidden rounded-xl bg-gradient-to-br from-indigo-500 via-fuchsia-500 to-amber-300">
                    <div className="absolute bottom-[18%] left-[12%] h-[38%] w-[30%] rounded-full bg-black/20 blur-xl" />
                    <div className="absolute inset-x-0 bottom-4 flex justify-center">
                      <span className="el-caption rounded-md bg-black/55 px-3 py-1 text-xs font-bold text-white sm:text-sm">{t.mockCaption}</span>
                    </div>
                  </div>
                </div>
              </div>
              {/* Timeline */}
              <div className="relative h-24 shrink-0 space-y-1.5 border-t border-white/5 px-3 py-2.5 sm:h-28">
                {TRACKS.map((tr, i) => (
                  <div key={i} className="relative h-4 sm:h-5">
                    {tr.clips.map(([l, w], k) => (
                      <span key={k} className={`absolute inset-y-0 rounded ${tr.color}`} style={{ left: `${l}%`, width: `${w}%` }} />
                    ))}
                  </div>
                ))}
                <span className="el-playhead absolute inset-y-1 w-0.5 rounded bg-white/90 shadow-[0_0_8px_rgba(255,255,255,.7)]" />
              </div>
              {/* Clappy, walking along the bottom */}
              <div className="el-walker absolute bottom-0">
                <div className="el-face">
                  <AssistantMascot mood="walking" size={78} still={false} talk={false} />
                </div>
              </div>
            </div>
          </div>
        </Reveal>

        <ul className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {t.features.map((f, i) => (
            <Reveal key={f.title} as="li" delay={Math.min(i % 3, 2) * 100} className="glass-card relative overflow-hidden rounded-[2rem] p-7">
              <span aria-hidden className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-accent/25 to-cyan-500/20 text-xl">
                {f.icon}
              </span>
              <h3 className="mt-4 font-display text-lg font-bold text-foreground">{f.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">{f.text}</p>
            </Reveal>
          ))}
        </ul>

        <Reveal className="mx-auto mt-12 max-w-3xl text-center" delay={100}>
          <div className="flex flex-wrap items-center justify-center gap-4">
            <Link
              href={localeHref(lang, "/download")}
              className="btn-primary inline-flex items-center gap-2 rounded-full px-7 py-3.5 text-sm font-bold shadow-[0_0_35px_rgba(124,92,255,0.45)] transition-transform hover:scale-[1.03]"
            >
              {t.download}
            </Link>
            <Link href="/whats-new" className="btn-secondary inline-flex rounded-full px-6 py-3.5 text-sm font-semibold">
              {t.changelog} →
            </Link>
          </div>
          <p className="mt-6 text-xs text-muted">{t.footnote}</p>
        </Reveal>
      </div>
    </section>
  );
}
