import { getDict } from "@/i18n";
import { fmt } from "@/i18n/format";
import { systemsAnswer } from "@/components/Faq";
import { PLANS } from "@/lib/credits";
import { FEATURE_PAGES } from "@/lib/feature-pages";
import { SITE_URL, SUPPORT_EMAIL } from "@/lib/seo";
import { getToolContent } from "@/i18n/tool-content";

export const dynamic = "force-static";

/** /llms-full.txt: the long form of /llms.txt, with every how-to and FAQ in
 * one file. Built from the same strings the pages show, so it can't drift. */
export function GET() {
  const d = getDict("en");
  const lowest = Object.values(PLANS)
    .filter((p) => p.tier)
    .reduce((a, b) => (b.usdCents < a.usdCents ? b : a));
  const values = { price: lowest.priceLabel, days: lowest.days ?? "", systems: systemsAnswer(d) };
  const qa = (faqs: { q: string; a: string }[]) => faqs.map((f) => `### ${f.q}\n\n${fmt(f.a, values)}`).join("\n\n");
  const numbered = (steps: string[]) => steps.map((s, i) => `${i + 1}. ${s}`).join("\n");

  const c = getToolContent("en");
  const tools = (
    [
      ["/remove-background", d.toolPages.removeBackground, c.removeBackground],
      ["/sharpen-image", d.toolPages.sharpenImage, c.sharpenImage],
      ["/extract-video-frame", d.toolPages.extractVideoFrame, c.extractVideoFrame],
    ] as const
  ).map(
    ([path, t, more]) => `## ${t.guideTitle}

${SITE_URL}${path}

${more.answer}

${numbered(t.steps)}

${t.facts.map((f) => `- ${f.label}: ${f.value}`).join("\n")}

### ${more.limits.title}

${more.limits.items.map((i) => `- ${i}`).join("\n")}

${qa([...t.faqs, ...more.faqs])}`,
  );

  const features = FEATURE_PAGES.map(
    (p) => `## ${p.h1} ${p.h1Accent}

${SITE_URL}${p.path}

${p.intro}

${numbered(p.steps.map((s) => `${s.title}: ${s.text}`))}

${p.highlights.map((h) => `- ${h.title}: ${h.text}`).join("\n")}

${qa(p.faqs)}`,
  );

  const body = `# WipeClip

${fmt(d.definition.text, values)}

Website: ${SITE_URL}
Contact: ${SUPPORT_EMAIL}

## Questions about WipeClip

${qa(d.homeFaq.items)}

${[...features, ...tools].join("\n\n")}
`;

  return new Response(body, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=86400" },
  });
}
