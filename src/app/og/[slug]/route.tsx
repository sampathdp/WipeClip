import { ImageResponse } from "next/og";
import { notFound } from "next/navigation";
import { getDict } from "@/i18n";
import { fmt } from "@/i18n/format";
import { PLANS } from "@/lib/credits";
import { FEATURE_PAGES } from "@/lib/feature-pages";
import { LANGS, type Lang } from "@/lib/i18n";
import { BRAND, OG_PAGES } from "@/lib/seo";
import { getGuide } from "@/lib/site-pages";

/** One 1200x630 share image per key page and language, at
 * /og/<lang>-<page>, carrying that page's own headline. Built ahead of time. */

export const dynamic = "force-static";
export const dynamicParams = false;

const lowestPrice = Object.values(PLANS)
  .filter((p) => p.tier)
  .reduce((a, b) => (b.usdCents < a.usdCents ? b : a)).priceLabel;

// Headlines of the translated pages, from their dictionaries.
function localized(lang: Lang, key: string): string | undefined {
  const d = getDict(lang);
  const headlines: Record<string, string> = {
    home: d.meta.home.title,
    download: d.downloadPage.meta.title,
    pricing: fmt(d.pricingPage.title, { price: lowestPrice }),
    about: d.about.meta.title,
    tools: d.toolsPage.title,
    "remove-background": d.toolPages.removeBackground.title,
    "sharpen-image": d.toolPages.sharpenImage.title,
    "extract-video-frame": d.toolPages.extractVideoFrame.title,
  };
  return headlines[key];
}

// Pages that exist in English only.
function englishOnly(path: string): string | undefined {
  const feature = FEATURE_PAGES.find((p) => p.path === path);
  if (feature) return `${feature.h1} ${feature.h1Accent}`;
  if (path === "/image-cleanup") return "Remove objects from your own photos";
  if (path === "/video-inpainting") return "AI video inpainting";
  if (path.startsWith("/guides/")) return getGuide(path).title;
  return undefined;
}

function headlines(): Map<string, { lang: Lang; headline: string }> {
  const out = new Map<string, { lang: Lang; headline: string }>();
  for (const [path, key] of Object.entries(OG_PAGES)) {
    for (const lang of LANGS) {
      const headline = localized(lang, key) ?? (lang === "en" ? englishOnly(path) : undefined);
      if (headline) out.set(`${lang}-${key}`, { lang, headline: headline.replace(/^WipeClip\s*:\s*/, "") });
    }
  }
  return out;
}

export function generateStaticParams() {
  return [...headlines().keys()].map((slug) => ({ slug }));
}

export async function GET(_request: Request, { params }: RouteContext<"/og/[slug]">) {
  const page = headlines().get((await params).slug);
  if (!page) notFound();

  return new ImageResponse(
    (
      <div
        lang={page.lang}
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: 80,
          background: "#05060a",
          backgroundImage:
            "radial-gradient(circle at 20% 20%, rgba(124,92,255,0.4), transparent 55%), radial-gradient(circle at 85% 85%, rgba(34,211,238,0.3), transparent 50%)",
          color: "#ffffff",
        }}
      >
        <div style={{ display: "flex", fontSize: 40, fontWeight: 700 }}>{BRAND}</div>
        <div style={{ display: "flex", fontSize: page.headline.length > 45 ? 64 : 78, fontWeight: 800, lineHeight: 1.15 }}>
          {page.headline}
        </div>
        <div style={{ display: "flex", fontSize: 30, color: "#a5f3fc" }}>www.wipeclip.co</div>
      </div>
    ),
    { width: 1200, height: 630 },
  );
}
