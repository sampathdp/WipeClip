import type { Metadata } from "next";
import Link from "next/link";
import RootDocument from "@/components/RootDocument";
import { SITE_URL } from "@/lib/seo";

export const metadata: Metadata = { metadataBase: new URL(SITE_URL), title: "Page not found | WipeClip" };

/** 404 for URLs that match no route. With two root layouts there is no
 * single layout to draw it in, so it brings its own document. */
export default function GlobalNotFound() {
  return (
    <RootDocument lang="en">
      <main className="flex flex-1 flex-col items-center justify-center gap-4 px-6 py-32 text-center">
        <h1 className="font-display text-4xl font-extrabold tracking-tight text-foreground">Page not found</h1>
        <p className="text-muted">This page does not exist or has moved.</p>
        <p className="flex flex-wrap justify-center gap-4 text-sm font-semibold">
          <Link href="/" className="text-cyan-600 underline">Home</Link>
          <Link href="/tools" className="text-cyan-600 underline">All tools</Link>
          <Link href="/download" className="text-cyan-600 underline">Download</Link>
        </p>
      </main>
    </RootDocument>
  );
}
