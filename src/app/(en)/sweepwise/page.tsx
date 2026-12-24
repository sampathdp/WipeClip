import type { Metadata } from "next";
import Image from "next/image";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import Breadcrumbs from "@/components/Breadcrumbs";
import { buildPageMetadata, jsonLdString, SITE_URL } from "@/lib/seo";
import {
  getSweepwiseRelease,
  SWEEPWISE_FAQ,
  SWEEPWISE_FEATURES,
  SWEEPWISE_IMAGES,
  SWEEPWISE_PATH,
  SWEEPWISE_SAFETY,
  SWEEPWISE_STEPS,
} from "@/lib/sweepwise";

const title = "Sweepwise: Free Disk Cleaner for Windows 11";
const description =
  "Sweepwise by Codeplay Studios, the makers of WipeClip, is a free offline disk cleaner for Windows 11. Clear junk and caches, find large and duplicate files, and review everything before it is deleted.";

export const metadata: Metadata = buildPageMetadata({ title, description, path: SWEEPWISE_PATH });

function DownloadButton({ url, className = "" }: { url: string; className?: string }) {
  if (!url) {
    return (
      <span className={`inline-flex rounded-full border border-border px-6 py-3.5 text-sm font-semibold text-muted ${className}`}>
        Coming soon
      </span>
    );
  }
  return (
    <a
      href={url}
      rel="noopener noreferrer"
      className={`inline-flex items-center gap-3 rounded-full bg-gradient-to-r from-emerald-500 to-lime-500 px-6 py-3.5 text-sm font-semibold text-emerald-950 shadow-[0_10px_30px_-10px_rgba(16,185,129,0.7)] transition hover:opacity-95 ${className}`}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M12 3v12M7 10l5 5 5-5M5 21h14" />
      </svg>
      Download for Windows 11
    </a>
  );
}

/** Landing page for Sweepwise, the studio's free Windows disk cleaner. English only. */
export default async function SweepwisePage() {
  const release = await getSweepwiseRelease();
  const pageUrl = `${SITE_URL}${SWEEPWISE_PATH}`;
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "SoftwareApplication",
        "@id": `${pageUrl}#app`,
        name: "Sweepwise",
        operatingSystem: "Windows 11",
        applicationCategory: "UtilitiesApplication",
        applicationSubCategory: "Disk cleaner",
        url: pageUrl,
        downloadUrl: release.url || pageUrl,
        softwareVersion: release.version,
        image: `${SITE_URL}${SWEEPWISE_IMAGES.icon}`,
        isAccessibleForFree: true,
        description:
          "A free, offline disk cleaner for Windows 11 that clears junk and application caches, shows where your space goes, finds large and duplicate files and manages startup programs.",
        featureList: SWEEPWISE_FEATURES.map((f) => f.title),
        offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
        author: { "@id": `${SITE_URL}/#organization` },
      },
      {
        "@type": "FAQPage",
        mainEntity: SWEEPWISE_FAQ.map((f) => ({
          "@type": "Question",
          name: f.q,
          acceptedAnswer: { "@type": "Answer", text: f.a },
        })),
      },
    ],
  };

  return (
    <div className="flex flex-1 flex-col">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(jsonLd) }} />
      <Navbar />
      <Breadcrumbs items={[{ label: "Home", href: "/" }, { label: "Sweepwise" }]} />
      <main className="flex-1">
        <section className="relative overflow-hidden pt-8 pb-12">
          <div
            aria-hidden
            className="pointer-events-none absolute -top-48 left-1/4 -z-10 h-[650px] w-[950px] rounded-full bg-gradient-to-b from-emerald-500/10 via-lime-500/5 to-transparent blur-[140px] dark:from-emerald-500/25 dark:via-lime-500/10"
          />
          <div className="mx-auto max-w-4xl px-6 text-center">
            <div className="mb-6 flex items-center justify-center gap-3">
              <Image src={SWEEPWISE_IMAGES.icon} alt="Sweepwise app icon" width={64} height={64} className="rounded-2xl shadow-lg" priority />
              <span className="rounded-full border border-emerald-400/40 bg-emerald-500/10 px-3.5 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                New from Codeplay Studios
              </span>
            </div>
            <h1 className="font-display text-4xl font-extrabold tracking-tight text-foreground text-balance sm:text-6xl">
              Sweep
              <span className="bg-gradient-to-r from-emerald-400 via-teal-400 to-lime-400 bg-clip-text text-transparent">wise</span>
              <span className="mt-3 block text-2xl font-semibold text-muted sm:text-3xl">The free disk cleaner for Windows 11</span>
            </h1>
            <p className="mx-auto mt-6 max-w-2xl text-base leading-relaxed text-muted sm:text-lg">
              Get your space back without guessing. Sweepwise finds real junk and application caches, shows where your
              storage goes, and lets you review every item before anything is deleted. Free, offline and ad free, from
              the team that makes WipeClip.
            </p>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <DownloadButton url={release.url} />
              <a href="#features" className="btn-secondary inline-flex rounded-full px-6 py-3.5 text-sm font-semibold">
                See what it does
              </a>
            </div>
            <p className="mt-4 text-xs text-muted">
              Version {release.version} &middot; Windows 11 (64-bit) &middot; no account needed
            </p>
          </div>
        </section>

        <section id="features" className="scroll-mt-28 py-12">
          <div className="mx-auto max-w-6xl px-6">
            <h2 className="font-display text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">
              Everything for a lighter drive
            </h2>
            <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {SWEEPWISE_FEATURES.map((f) => (
                <div key={f.title} className="glass-card rounded-2xl p-6">
                  <h3 className="font-display text-base font-bold text-foreground">{f.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted">{f.text}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="py-12">
          <div className="mx-auto max-w-6xl px-6">
            <h2 className="font-display text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">How it works</h2>
            <ol className="mt-8 grid gap-5 md:grid-cols-3">
              {SWEEPWISE_STEPS.map((s, i) => (
                <li key={s.title} className="glass-card rounded-2xl p-6">
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-emerald-400 to-lime-400 text-sm font-extrabold text-emerald-950">
                    {i + 1}
                  </span>
                  <h3 className="mt-4 font-display text-lg font-bold text-foreground">{s.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted">{s.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="py-12">
          <div className="mx-auto max-w-6xl px-6">
            <div className="grid items-start gap-8 lg:grid-cols-2">
              <div>
                <h2 className="font-display text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">
                  Built to be careful
                </h2>
                <p className="mt-4 text-base leading-relaxed text-muted">
                  A cleaner is only useful if you can trust it. Sweepwise is designed so it cannot remove something you
                  did not approve.
                </p>
              </div>
              <ul className="glass-card space-y-3 rounded-2xl p-6">
                {SWEEPWISE_SAFETY.map((s) => (
                  <li key={s} className="flex gap-3 text-sm leading-relaxed text-foreground">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="mt-0.5 shrink-0 text-emerald-500" aria-hidden>
                      <path d="M20 6 9 17l-5-5" />
                    </svg>
                    {s}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        <section className="py-12">
          <div className="mx-auto max-w-3xl px-6">
            <h2 className="font-display text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">Questions</h2>
            <div className="mt-8 space-y-3">
              {SWEEPWISE_FAQ.map((f) => (
                <details key={f.q} className="glass-card group rounded-2xl p-5">
                  <summary className="cursor-pointer list-none font-display text-base font-bold text-foreground">{f.q}</summary>
                  <p className="mt-3 text-sm leading-relaxed text-muted">{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="py-16">
          <div className="mx-auto max-w-4xl px-6">
            <div className="border-glow rounded-3xl p-8 text-center sm:p-12">
              <h2 className="font-display text-3xl font-extrabold tracking-tight text-foreground">Give your drive some room</h2>
              <p className="mx-auto mt-3 max-w-xl text-muted">Free to download. No account, no ads, no tracking.</p>
              <DownloadButton url={release.url} className="mt-7" />
            </div>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
