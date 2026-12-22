import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/seo";
import { LATEST_RELEASE } from "@/lib/releases";
import { AI_CLEANUP_ENABLED } from "@/lib/features";
import { languageAlternates, localeHref, LOCALES } from "@/lib/i18n";

const siteUrl = SITE_URL;

/** When the titles, descriptions or copy of the main pages last changed. */
const CONTENT_UPDATED = "2026-12-19";

// Pages that 404 while the AI cleanup feature is switched off.
const CLEANUP_PATHS = [
  "/image-cleanup",
  "/video-inpainting",
  "/guides",
  "/guides/does-ai-cleanup-reduce-video-quality",
  "/guides/how-ai-video-inpainting-works",
];

export default function sitemap(): MetadataRoute.Sitemap {
  const entries: MetadataRoute.Sitemap = [
    {
      url: siteUrl,
      lastModified: CONTENT_UPDATED,
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: `${siteUrl}/pricing`,
      lastModified: CONTENT_UPDATED,
      changeFrequency: "weekly",
      priority: 0.9,
    },
    {
      url: `${siteUrl}/about`,
      lastModified: CONTENT_UPDATED,
      changeFrequency: "monthly",
      priority: 0.8,
    },
    {
      url: `${siteUrl}/download`,
      lastModified: CONTENT_UPDATED,
      changeFrequency: "weekly",
      priority: 0.9,
    },
    {
      url: `${siteUrl}/auto-captions`,
      lastModified: CONTENT_UPDATED,
      changeFrequency: "monthly",
      priority: 0.8,
    },
    {
      url: `${siteUrl}/sinhala-subtitles`,
      lastModified: CONTENT_UPDATED,
      changeFrequency: "monthly",
      priority: 0.8,
    },
    {
      url: `${siteUrl}/translate-video-to-english`,
      lastModified: CONTENT_UPDATED,
      changeFrequency: "monthly",
      priority: 0.8,
    },
    {
      url: `${siteUrl}/whats-new`,
      lastModified: LATEST_RELEASE.date,
      changeFrequency: "weekly",
      priority: 0.7,
    },
    {
      url: `${siteUrl}/colorbloom`,
      lastModified: "2026-11-09",
      changeFrequency: "monthly",
      priority: 0.6,
    },
    {
      url: `${siteUrl}/sweepwise`,
      lastModified: "2026-12-21",
      changeFrequency: "monthly",
      priority: 0.6,
    },
    {
      url: `${siteUrl}/tools`,
      lastModified: CONTENT_UPDATED,
      changeFrequency: "weekly",
      priority: 0.8,
    },
    {
      url: `${siteUrl}/guides`,
      lastModified: CONTENT_UPDATED,
      changeFrequency: "monthly",
      priority: 0.6,
    },
    {
      url: `${siteUrl}/image-cleanup`,
      lastModified: CONTENT_UPDATED,
      changeFrequency: "weekly",
      priority: 0.8,
    },
    {
      url: `${siteUrl}/video-inpainting`,
      lastModified: CONTENT_UPDATED,
      changeFrequency: "monthly",
      priority: 0.8,
    },
    {
      url: `${siteUrl}/remove-background`,
      lastModified: CONTENT_UPDATED,
      changeFrequency: "weekly",
      priority: 0.8,
    },
    {
      url: `${siteUrl}/extract-video-frame`,
      lastModified: CONTENT_UPDATED,
      changeFrequency: "weekly",
      priority: 0.8,
    },
    {
      url: `${siteUrl}/sharpen-image`,
      lastModified: CONTENT_UPDATED,
      changeFrequency: "weekly",
      priority: 0.8,
    },
    {
      url: `${siteUrl}/guides/does-ai-cleanup-reduce-video-quality`,
      lastModified: CONTENT_UPDATED,
      changeFrequency: "monthly",
      priority: 0.6,
    },
    {
      url: `${siteUrl}/guides/how-ai-video-inpainting-works`,
      lastModified: CONTENT_UPDATED,
      changeFrequency: "monthly",
      priority: 0.6,
    },
    {
      url: `${siteUrl}/feedback`,
      lastModified: CONTENT_UPDATED,
      changeFrequency: "monthly",
      priority: 0.4,
    },
    {
      url: `${siteUrl}/terms`,
      lastModified: "2026-10-21",
      changeFrequency: "yearly",
      priority: 0.3,
    },
    {
      url: `${siteUrl}/refund-policy`,
      lastModified: "2026-10-01",
      changeFrequency: "yearly",
      priority: 0.3,
    },
    {
      url: `${siteUrl}/privacy`,
      lastModified: "2026-10-21",
      changeFrequency: "yearly",
      priority: 0.3,
    },
    {
      url: `${siteUrl}/dmca`,
      lastModified: "2026-08-19",
      changeFrequency: "yearly",
      priority: 0.3,
    },
  ];
  const live = AI_CLEANUP_ENABLED ? entries : entries.filter((e) => !CLEANUP_PATHS.some((p) => e.url === `${siteUrl}${p}`));
  // Every translated page is listed once per language, and each version
  // lists all of them (hreflang).
  return live.flatMap((entry) => {
    const enPath = entry.url.slice(siteUrl.length) || "/";
    const languages = languageAlternates(enPath);
    if (!languages) return [entry];
    const alternates = {
      languages: Object.fromEntries(Object.entries(languages).map(([l, path]) => [l, `${siteUrl}${path}`])),
    };
    return [
      { ...entry, alternates },
      ...LOCALES.map((l) => ({ ...entry, url: `${siteUrl}${localeHref(l, enPath)}`, alternates })),
    ];
  });
}
