import type { Metadata } from "next";
import { PLANS } from "./credits";
import { LANG_INFO, languageAlternates, localeHref, type Lang } from "./i18n";
import { LATEST_RELEASE } from "./releases";

export const SITE_URL = "https://www.wipeclip.co";
/** The brand as written in titles, structured data and share cards. */
export const BRAND = "WipeClip";
export const SUPPORT_EMAIL = "support@wipeclip.co";

/** The desktop app's schema.org node. One @id everywhere it appears (home,
 * download), so search engines and AI answer engines read one product. */
export function softwareAppJsonLd(extra: Record<string, unknown> = {}) {
  const paid = Object.values(PLANS).map((p) => p.usdCents / 100);
  return {
    "@type": "SoftwareApplication",
    "@id": `${SITE_URL}/#app`,
    name: "WipeClip",
    url: `${SITE_URL}/download`,
    downloadUrl: `${SITE_URL}/download`,
    applicationCategory: "MultimediaApplication",
    applicationSubCategory: "Video editor and screen recorder",
    operatingSystem: "Windows 10, Windows 11, macOS 11+",
    isAccessibleForFree: true,
    softwareVersion: LATEST_RELEASE.version,
    dateModified: LATEST_RELEASE.date,
    releaseNotes: `${SITE_URL}/whats-new`,
    offers: {
      "@type": "AggregateOffer",
      priceCurrency: "USD",
      lowPrice: "0",
      highPrice: Math.max(...paid).toFixed(2),
      offerCount: paid.length + 1,
      url: `${SITE_URL}/pricing`,
    },
    publisher: { "@id": `${SITE_URL}/#organization` },
    ...extra,
  };
}

/** A browser tool page's schema.org node. `free` adds a $0 offer, true of
 * the free daily result on the photo and frame tools. */
export function webApplicationJsonLd({
  name,
  path,
  description,
  free,
}: {
  name: string;
  path: string;
  description: string;
  free: boolean;
}) {
  return {
    "@type": "WebApplication",
    "@id": `${SITE_URL}${path}#app`,
    name,
    url: `${SITE_URL}${path}`,
    description,
    applicationCategory: "MultimediaApplication",
    operatingSystem: "Any (web browser)",
    isAccessibleForFree: free,
    ...(free ? { offers: { "@type": "Offer", price: "0", priceCurrency: "USD" } } : {}),
    publisher: { "@id": `${SITE_URL}/#organization` },
  };
}

/** FAQPage JSON-LD from the same question list the page shows. */
export function faqJsonLd(faqs: { q: string; a: string }[]) {
  return {
    "@type": "FAQPage",
    mainEntity: faqs.map((f) => ({
      "@type": "Question",
      name: f.q,
      acceptedAnswer: { "@type": "Answer", text: f.a },
    })),
  };
}

/** HowTo JSON-LD from the same steps the page lists. */
export function howToJsonLd(name: string, steps: string[]) {
  return {
    "@type": "HowTo",
    name,
    step: steps.map((text, i) => ({ "@type": "HowToStep", position: i + 1, text })),
  };
}

/** Serialises JSON-LD for a <script> tag, escaping "<" so content can't
 * close the tag early. */
export function jsonLdString(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

/** Pages with their own 1200x630 share image (src/app/og). Every other page
 * uses the site-wide one. */
export const OG_PAGES: Record<string, string> = {
  "/": "home",
  "/download": "download",
  "/pricing": "pricing",
  "/about": "about",
  "/tools": "tools",
  "/remove-background": "remove-background",
  "/sharpen-image": "sharpen-image",
  "/extract-video-frame": "extract-video-frame",
  "/image-cleanup": "image-cleanup",
  "/video-inpainting": "video-inpainting",
  "/auto-captions": "auto-captions",
  "/sinhala-subtitles": "sinhala-subtitles",
  "/translate-video-to-english": "translate-video-to-english",
  "/guides/how-ai-video-inpainting-works": "how-ai-video-inpainting-works",
  "/guides/does-ai-cleanup-reduce-video-quality": "does-ai-cleanup-reduce-video-quality",
};

const DEFAULT_OG_IMAGE = "/opengraph-image";

/**
 * Builds a consistent title/description/canonical/OpenGraph/Twitter metadata
 * object for a public page. `path` is the English path, root-relative (e.g.
 * "/pricing"); `lang` picks which language version this is for. It is
 * resolved against the root layout's `metadataBase` (SITE_URL) and must
 * never be a vercel.app, preview, or localhost URL.
 */
export function buildPageMetadata({
  title,
  description,
  path,
  ogTitle,
  ogDescription,
  lang = "en",
}: {
  title: string;
  description: string;
  path: string;
  ogTitle?: string;
  ogDescription?: string;
  /** Set on translated pages; English when omitted. */
  lang?: Lang;
}): Metadata {
  const socialTitle = ogTitle ?? title;
  const socialDescription = ogDescription ?? description;
  const url = localeHref(lang, path);
  const image = OG_PAGES[path] ? `/og/${lang}-${OG_PAGES[path]}` : DEFAULT_OG_IMAGE;

  return {
    // A title that already names the brand doesn't get it appended again.
    title: title.includes(BRAND) ? { absolute: title } : title,
    description,
    alternates: { canonical: url, languages: languageAlternates(path) },
    openGraph: {
      type: "website",
      url,
      siteName: BRAND,
      title: socialTitle,
      description: socialDescription,
      locale: LANG_INFO[lang].ogLocale,
      images: [{ url: image, width: 1200, height: 630, alt: socialTitle }],
    },
    twitter: {
      card: "summary_large_image",
      title: socialTitle,
      description: socialDescription,
      images: [image],
    },
  };
}
