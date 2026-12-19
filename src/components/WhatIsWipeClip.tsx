import { getDict } from "@/i18n";
import { fmt } from "@/i18n/format";
import { PLANS } from "@/lib/credits";
import type { Lang } from "@/lib/i18n";

const lowestPrice = Object.values(PLANS)
  .filter((p) => p.tier)
  .reduce((a, b) => (b.usdCents < a.usdCents ? b : a)).priceLabel;

/** The short definition of the product: who makes it, what it does, who it is
 * for and what is free. Visible, self-contained text that search engines and
 * AI assistants can quote as it stands. */
export default function WhatIsWipeClip({ lang }: { lang: Lang }) {
  const t = getDict(lang).definition;
  return (
    <section className="py-12">
      <div className="mx-auto max-w-3xl px-6 text-center">
        <h2 className="font-display text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">{t.title}</h2>
        <p className="mt-4 text-base leading-relaxed text-muted">{fmt(t.text, { price: lowestPrice })}</p>
      </div>
    </section>
  );
}
