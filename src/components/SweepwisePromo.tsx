import Image from "next/image";
import Link from "next/link";
import Reveal from "./Reveal";
import { getSweepwiseRelease, SWEEPWISE_FEATURES, SWEEPWISE_IMAGES, SWEEPWISE_PATH } from "@/lib/sweepwise";

/** Homepage section for Sweepwise, the studio's free disk cleaner. English
 * only, like its page. */
export default async function SweepwisePromo() {
  const { url } = await getSweepwiseRelease();
  return (
    <section id="sweepwise" aria-labelledby="sweepwise-title" className="scroll-mt-28 py-16">
      <div className="mx-auto max-w-6xl px-6">
        <Reveal className="glass-card grid gap-10 rounded-[2rem] p-8 sm:p-12 lg:grid-cols-2 lg:items-center">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-emerald-600 dark:text-emerald-400">Also from us, free</p>
            <h2 id="sweepwise-title" className="mt-3 flex items-center gap-3 font-display text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">
              <Image src={SWEEPWISE_IMAGES.icon} alt="" width={44} height={44} className="rounded-xl" />
              Sweepwise
            </h2>
            <p className="mt-4 text-base leading-relaxed text-muted">
              A free, offline disk cleaner for Windows 11. Clear junk and caches, find large and duplicate files, and review everything before it is deleted.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              {url && (
                <a href={url} rel="noopener noreferrer" className="btn-primary inline-flex rounded-full px-6 py-3 text-sm font-semibold">
                  Download for Windows 11
                </a>
              )}
              <Link href={SWEEPWISE_PATH} className="btn-secondary inline-flex rounded-full px-6 py-3 text-sm font-semibold">
                See what it does →
              </Link>
            </div>
          </div>
          <ul className="grid gap-3 sm:grid-cols-2">
            {SWEEPWISE_FEATURES.slice(0, 6).map((f) => (
              <li key={f.title} className="rounded-2xl border border-border bg-surface-2/70 p-4">
                <h3 className="text-sm font-bold text-foreground">{f.title}</h3>
                <p className="mt-1 text-xs leading-relaxed text-muted">{f.text}</p>
              </li>
            ))}
          </ul>
        </Reveal>
      </div>
    </section>
  );
}
