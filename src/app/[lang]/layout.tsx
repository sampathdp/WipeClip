import { notFound } from "next/navigation";
import RootDocument, { siteMetadata, siteViewport } from "@/components/RootDocument";
import { I18nProvider } from "@/i18n/client";
import { getDict } from "@/i18n";
import { isLocale, LOCALES } from "@/lib/i18n";

export const metadata = siteMetadata;
export const viewport = siteViewport;

// Only the listed languages exist; anything else at /<x> is a 404.
export const dynamicParams = false;

export function generateStaticParams() {
  return LOCALES.map((lang) => ({ lang }));
}

/** Root layout of the translated pages: the same pages as the English ones,
 * with this language's strings for the client components inside them. */
export default async function LangLayout({ children, params }: LayoutProps<"/[lang]">) {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();
  return (
    <RootDocument lang={lang}>
      <I18nProvider lang={lang} messages={getDict(lang).client}>
        {children}
      </I18nProvider>
    </RootDocument>
  );
}
