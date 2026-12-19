import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AI_CLEANUP_ENABLED } from "@/lib/features";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import ImageEditorDemo from "@/components/ImageEditorDemo";
import RelatedTools from "@/components/RelatedTools";
import Breadcrumbs from "@/components/Breadcrumbs";
import ToolDetails from "@/components/ToolDetails";
import type { ToolContent } from "@/i18n/tool-content";
import { buildPageMetadata, faqJsonLd, webApplicationJsonLd } from "@/lib/seo";
import { PLANS } from "@/lib/credits";

const title = "AI Photo Cleanup: Remove Objects From Photos";
const description =
  "AI photo cleanup for your own pictures: box an unwanted object and WipeClip rebuilds that spot from its surroundings. PNG output, on the Pro plan.";

export const metadata: Metadata = buildPageMetadata({
  title,
  description,
  path: "/image-cleanup",
});

const faqs = [
  {
    q: "Why is this a Pro-only feature when the video tool has a free tier?",
    a: `The video tool's free preview covers casual, occasional use. Image object removal shares the same reconstruction engine but is bundled into the Pro plan (${PLANS.pro.priceLabel} a month) alongside 4K video, unattended auto-enhance, and batch upload.`,
  },
  {
    q: "How is this different from WipeClip.co's free background remover or sharpener?",
    a: "Those tools run automatically with no region to mark - background removal cuts out the whole subject, and sharpening enhances the whole image. This tool reconstructs a specific region you mark yourself, the same way as the video cleanup tool, just applied to one still image instead of every frame of a clip.",
  },
  {
    q: "Is this a PNG eraser?",
    a: "No. It fills the marked area with picture that matches the surroundings; it does not make pixels transparent. To get a transparent PNG with the background gone, use the background remover.",
  },
  {
    q: "How much does one photo cost?",
    a: "The tool needs the Pro plan, and each processed image uses 1 AI credit.",
  },
  {
    q: "What image formats are supported?",
    a: "PNG, JPG, and WebP up to 25MB. Output is always a PNG so the reconstructed region keeps full quality with no re-compression artifacts.",
  },
];

const details: Pick<ToolContent, "compare" | "useCases" | "limits" | "next"> = {
  compare: {
    title: "Object removal vs. cropping, blurring or cloning by hand",
    head: ["Method", "What you see afterwards", "Trade-off"],
    rows: [
      ["AI photo cleanup (this tool)", "The marked area rebuilt from what surrounds it", "Works best on small objects over simple backgrounds"],
      ["Cropping", "A smaller picture without that edge", "Only works for objects near the border"],
      ["Blurring", "A soft patch", "Viewers can see something was hidden"],
      ["Clone stamp in a photo editor", "Whatever you paint yourself", "Most control, takes practice and time"],
    ],
  },
  useCases: {
    title: "Good jobs for it",
    items: [
      { title: "Sensor dust and specks", text: "Small spots on sky or walls." },
      { title: "Power lines and cables", text: "Thin items crossing a plain area." },
      { title: "A passer-by far away", text: "A small figure in the background of a travel photo." },
      { title: "Clutter on a product shot", text: "A crumb or tag on a plain surface." },
    ],
  },
  limits: {
    title: "Where it struggles",
    items: [
      "Large areas come out smooth and blurry, because only the surroundings are there to work from.",
      "Faces, lettering and regular patterns such as brickwork are rarely rebuilt convincingly.",
      "The selection is a rectangle, so a little good picture around the object is redrawn too.",
      "PNG, JPG or WebP only, up to 25 MB and 6,000 pixels on the longest side.",
    ],
  },
  next: { text: "Need the whole background gone instead?", path: "/remove-background", label: "Remove the background from a picture" },
};

export default function Page() {
  if (!AI_CLEANUP_ENABLED) notFound();

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      faqJsonLd(faqs),
      webApplicationJsonLd({ name: "AI Image Cleanup", path: "/image-cleanup", description, free: false }),
    ],
  };

  return (
    <div className="flex flex-1 flex-col">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
      />
      <Navbar />
      <Breadcrumbs items={[{ label: "Home", href: "/" }, { label: "All tools", href: "/tools" }, { label: "AI Image Cleanup" }]} />
      <main className="flex-1">
        <section className="relative overflow-hidden pt-8 pb-16 md:pt-14">
          <div
            aria-hidden
            className="pointer-events-none absolute -top-48 left-1/3 h-[650px] w-[950px] rounded-full bg-gradient-to-b from-accent/6 via-cyan-500/4 to-transparent blur-[140px] -z-10 dark:from-accent/25 dark:via-cyan-500/15"
          />
          <div className="mx-auto max-w-3xl px-6 text-center">
            <div className="mb-6 inline-flex items-center gap-1.5 rounded-full bg-surface-2/90 border border-cyan-500/30 px-3.5 py-1 text-xs font-semibold text-cyan-600">
              Pro Tool
            </div>
            <h1 className="font-display text-4xl font-extrabold tracking-tight sm:text-5xl text-foreground text-balance">
              Remove objects from <span className="text-gradient">your own photos</span>
            </h1>
            <p className="mx-auto mt-6 max-w-xl text-base leading-relaxed text-muted sm:text-lg">
              Mark a passer-by, a power line or a dust spot once and WipeClip.co reconstructs the
              pixels behind it, same reconstruction engine as the video tool, applied to a single
              frame. For photos you took or have the rights to edit.
            </p>
          </div>
        </section>

        <section className="pb-24">
          <div className="px-6">
            <ImageEditorDemo />
          </div>
        </section>

        <ToolDetails content={details} lang="en" />

        <section className="py-16">
          <div className="mx-auto max-w-3xl px-6">
            <h2 className="text-center font-display text-3xl font-extrabold tracking-tight sm:text-4xl text-foreground">
Image cleanup: FAQ
            </h2>
            <div className="mt-10 space-y-4">
              {faqs.map((f) => (
                <details
                  key={f.q}
                  className="glass-card group rounded-2xl p-6 transition-all duration-200 border border-border/80 hover:border-cyan-500/30 open:border-cyan-500/40"
                >
                  <summary className="flex cursor-pointer list-none items-center justify-between font-semibold text-base text-foreground">
                    <span>{f.q}</span>
                    <span className="ml-4 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-surface-3 border border-border text-cyan-600 transition-transform duration-300 group-open:rotate-45">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                        <path d="M12 5v14M5 12h14" />
                      </svg>
                    </span>
                  </summary>
                  <p className="mt-4 text-sm text-muted leading-relaxed border-t border-border/50 pt-4">{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>
        <RelatedTools current="/image-cleanup" />
      </main>
      <Footer />
    </div>
  );
}
