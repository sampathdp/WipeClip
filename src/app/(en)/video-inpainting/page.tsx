import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import Breadcrumbs from "@/components/Breadcrumbs";
import ToolDetails from "@/components/ToolDetails";
import RelatedGuides from "@/components/guides/RelatedGuides";
import type { ToolContent } from "@/i18n/tool-content";
import { AI_CLEANUP_ENABLED } from "@/lib/features";
import { formatCleanupLimit, FREE_DAILY_CREDITS, MAX_CLEANUP_SECONDS, RESOLUTION_CREDIT_COST } from "@/lib/credits";
import { buildPageMetadata, faqJsonLd, howToJsonLd, jsonLdString, webApplicationJsonLd } from "@/lib/seo";

// Every claim on this page describes backend/app/pipeline/video.py and the
// limits in lib/credits.ts. Change them together.
const path = "/video-inpainting";
const description =
  "Video inpainting rebuilds a marked area of a clip so an unwanted object disappears. See how it works, where it fails, and try it on your own footage.";

export const metadata: Metadata = buildPageMetadata({
  title: "AI Video Inpainting: Remove Objects From Video",
  description,
  path,
});

const limit = (tier: keyof typeof MAX_CLEANUP_SECONDS) => formatCleanupLimit(MAX_CLEANUP_SECONDS[tier]);

const steps = [
  "Upload an MP4, MOV or WebM clip of up to 300 MB that you filmed or have the rights to edit.",
  "Draw a box around the unwanted object on a preview frame.",
  "Choose the output resolution: 720p, 1080p or 4K, as far as your source allows.",
  "WipeClip rebuilds the boxed area in every frame and returns the finished video with its audio.",
];

const facts: [string, string][] = [
  ["Input", "MP4, MOV or WebM, up to 300 MB"],
  ["Selection", "One rectangle, which stays in the same place for the whole clip"],
  ["Free preview without an account", `Clips up to ${limit("anon")}, at 720p`],
  ["Clip length with an account", `${limit("free")} on Free, ${limit("lite")} on Lite, ${limit("starter")} on Starter, ${limit("pro")} on Pro`],
  [
    "Credits per started minute",
    `${RESOLUTION_CREDIT_COST["720p"]} at 720p, ${RESOLUTION_CREDIT_COST["1080p"]} at 1080p, ${RESOLUTION_CREDIT_COST["4k"]} at 4K`,
  ],
  ["Free credits", `${FREE_DAILY_CREDITS} a day with an account`],
];

const details: Pick<ToolContent, "compare" | "useCases" | "limits" | "next"> = {
  compare: {
    title: "Video inpainting vs. blur, crop and frame-by-frame editing",
    head: ["Method", "What you see afterwards", "Trade-off"],
    rows: [
      ["AI video inpainting", "A rebuilt background where the object was", "An estimate: busy or fast-moving backgrounds can show traces"],
      ["Blur or pixelate", "A soft or blocky patch", "Predictable, but viewers can tell something was hidden"],
      ["Crop", "A smaller picture without the edge that held the object", "Loses framing, and only works near the border"],
      ["Frame-by-frame painting in an editor", "Whatever you paint, frame by frame", "Full control, but hours of work: 10 seconds at 30 fps is 300 frames"],
    ],
  },
  useCases: {
    title: "What people use it for",
    items: [
      { title: "A stray object in the shot", text: "A cable, a microphone tip or a bin that sits still in the corner of the frame." },
      { title: "Dust or a smudge on the lens", text: "A spot that stays put in every frame of the recording." },
      { title: "A date stamp from your own camera", text: "Text burned into the corner of old family footage." },
      { title: "A detail on a locked-off shot", text: "Something in the background of a tripod recording that pulls the eye." },
    ],
  },
  limits: {
    title: "Where video inpainting struggles",
    items: [
      "The box does not follow the object. Something that moves across the frame needs a box covering its whole path, and large boxes look soft.",
      "Boxes beyond roughly 360 × 360 pixels are filled with a simpler method that gives a smoother, blurrier patch.",
      "Standard quality rebuilds each frame from the picture around the box, so moving, detailed backgrounds can shimmer.",
      "Borrowing real pixels from neighbouring frames is part of Pro quality, and only helps where movement reveals what was hidden.",
      "The result is a reconstruction, not the original picture behind the object.",
    ],
  },
  next: { text: "Working with a photo instead of a video?", path: "/image-cleanup", label: "Remove an object from a photo" },
};

const faqs = [
  {
    q: "What is video inpainting?",
    a: "Video inpainting is filling a chosen area of a video with newly generated picture that matches what surrounds it, so that an object in that area is no longer visible.",
  },
  {
    q: "Is WipeClip's video inpainting free?",
    a: `You can preview it without an account on clips up to ${limit("anon")}. With a free account you get ${FREE_DAILY_CREDITS} credits a day, and one credit covers one started minute at 720p.`,
  },
  {
    q: "Can it remove a person who walks through the shot?",
    a: "Only with limits. The selection is a fixed rectangle, so it has to cover everywhere the person goes, and a large area is rebuilt with much less detail. Small objects that stay in place give far better results.",
  },
  {
    q: "Does video inpainting lower the video quality?",
    a: "The video is encoded again, and the rebuilt area is an estimate. Choose an output resolution that matches your source to keep as much detail as possible.",
  },
  {
    q: "Is the audio kept?",
    a: "Yes. The picture is rebuilt and the clip's own audio is carried into the result.",
  },
  {
    q: "Am I allowed to remove anything from any video?",
    a: "Use it on videos you made or have permission to change. Removing elements from other people's work can break copyright and the terms of service.",
  },
];

const HEADING = "font-display text-2xl font-extrabold tracking-tight sm:text-3xl text-foreground";

export default function Page() {
  if (!AI_CLEANUP_ENABLED) notFound();

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      faqJsonLd(faqs),
      howToJsonLd("How to remove an object from a video with inpainting", steps),
      webApplicationJsonLd({ name: "WipeClip video inpainting", path, description, free: true }),
    ],
  };

  return (
    <div className="flex flex-1 flex-col">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(jsonLd) }} />
      <Navbar />
      <Breadcrumbs items={[{ label: "Home", href: "/" }, { label: "All tools", href: "/tools" }, { label: "Video inpainting" }]} />
      <main className="flex-1">
        <section className="pt-8 pb-4 md:pt-14">
          <div className="mx-auto max-w-3xl px-6 text-center">
            <h1 className="font-display text-4xl font-extrabold tracking-tight sm:text-5xl text-foreground text-balance">
              AI <span className="text-gradient">video inpainting</span>
            </h1>
            <p className="mx-auto mt-6 max-w-2xl text-base leading-relaxed text-muted sm:text-lg">
              Video inpainting removes an unwanted object by rebuilding the area it covers, using the picture around it. In
              WipeClip you upload your own clip, draw a box over the object and download the result. A short preview is free
              without an account.
            </p>
            <Link href="/#upload" className="btn-primary mt-8 inline-block rounded-full px-6 py-3 text-sm font-semibold">
              Try it on your clip
            </Link>
          </div>
        </section>

        <section className="py-12">
          <div className="mx-auto max-w-3xl px-6">
            <h2 className={HEADING}>How it works</h2>
            <ol className="mt-6 list-decimal space-y-3 pl-5 text-sm leading-relaxed text-muted sm:text-base">
              {steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            <h2 className={`${HEADING} mt-12`}>Formats, limits and cost</h2>
            <dl className="mt-6 divide-y divide-border/60 rounded-2xl border border-border/80 text-sm">
              {facts.map(([label, value]) => (
                <div key={label} className="grid gap-1 p-4 sm:grid-cols-[14rem_1fr] sm:gap-4">
                  <dt className="font-semibold text-foreground">{label}</dt>
                  <dd className="text-muted">{value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <ToolDetails content={details} lang="en" />

        <section className="py-12">
          <div className="mx-auto max-w-3xl px-6">
            <h2 className={HEADING}>Video inpainting: questions</h2>
            <div className="mt-6 space-y-4">
              {faqs.map((f) => (
                <details key={f.q} className="glass-card rounded-2xl border border-border/80 p-6">
                  <summary className="cursor-pointer font-semibold text-foreground">{f.q}</summary>
                  <p className="mt-4 border-t border-border/50 pt-4 text-sm leading-relaxed text-muted">{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <RelatedGuides
          links={[
            {
              href: "/guides/how-ai-video-inpainting-works",
              label: "How AI video inpainting works, step by step",
              desc: "What happens between drawing the box and getting the clip back.",
            },
            {
              href: "/guides/does-ai-cleanup-reduce-video-quality",
              label: "Does AI cleanup reduce video quality?",
              desc: "Resolution, encoding and reconstructed pixels, explained.",
            },
          ]}
        />
      </main>
      <Footer />
    </div>
  );
}
