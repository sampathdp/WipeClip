import { SITE_URL } from "./seo";

export type FeedItem = { title: string; path: string; date: string; description: string };

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** An RSS 2.0 response. Dates are ISO days, newest item first. */
export function rssResponse({ title, description, path, items }: { title: string; description: string; path: string; items: FeedItem[] }): Response {
  const entries = [...items]
    .sort((a, b) => b.date.localeCompare(a.date))
    .map(
      (i) => `    <item>
      <title>${escape(i.title)}</title>
      <link>${SITE_URL}${escape(i.path)}</link>
      <guid>${SITE_URL}${escape(i.path)}</guid>
      <pubDate>${new Date(`${i.date}T00:00:00Z`).toUTCString()}</pubDate>
      <description>${escape(i.description)}</description>
    </item>`,
    )
    .join("\n");
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>${escape(title)}</title>
    <link>${SITE_URL}${path}</link>
    <description>${escape(description)}</description>
    <language>en</language>
${entries}
  </channel>
</rss>
`;
  return new Response(body, {
    headers: { "Content-Type": "application/rss+xml; charset=utf-8", "Cache-Control": "public, max-age=86400" },
  });
}
