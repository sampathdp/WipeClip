import { rssResponse } from "@/lib/rss";
import { GUIDES } from "@/lib/site-pages";

export const dynamic = "force-static";

export function GET() {
  return rssResponse({
    title: "WipeClip guides",
    description: "Guides to AI video cleanup from WipeClip.",
    path: "/guides",
    items: GUIDES.map((g) => ({ title: g.title, path: g.href, date: g.updated, description: g.description })),
  });
}
