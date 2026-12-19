import { RELEASES } from "@/lib/releases";
import { rssResponse } from "@/lib/rss";

export const dynamic = "force-static";

export function GET() {
  return rssResponse({
    title: "WipeClip release notes",
    description: "Every update to the WipeClip desktop app for Windows and Mac.",
    path: "/whats-new",
    items: RELEASES.map((r) => ({ title: `WipeClip ${r.version}`, path: `/whats-new#v${r.version}`, date: r.date, description: r.notes.join(" ") })),
  });
}
