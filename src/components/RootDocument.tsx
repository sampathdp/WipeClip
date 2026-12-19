import type { Metadata, Viewport } from "next";
import { Inter, Plus_Jakarta_Sans } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import ReferralCapture from "@/components/ReferralCapture";
import ServiceBanner from "@/components/ServiceBanner";
import InlineScript from "@/components/InlineScript";
import ColorBloomPopup from "@/components/ColorBloomPopup";
import { BRAND, jsonLdString, SITE_URL, SUPPORT_EMAIL } from "@/lib/seo";
import type { Lang } from "@/lib/i18n";
import "@/app/globals.css";

/** The <html> document shared by the two root layouts: (en) for English and
 * [lang] for the translations, so each page declares its own language in the
 * HTML the server sends. */

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
  variable: "--font-jakarta",
  display: "swap",
});

const bing = process.env.BING_SITE_VERIFICATION;

// No canonical here: every public page sets its own, and a site-wide one
// would be inherited by pages that are kept out of search.
export const siteMetadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: `${BRAND}: Free Video Editor & Screen Recorder for PC, Mac`,
    template: `%s | ${BRAND}`,
  },
  description:
    "WipeClip (Wipe Clip) is a free video editor and screen recorder for Windows and Mac, with auto captions in 26 languages and voice translation to English.",
  // Share-card defaults for pages that set none of their own. The image is
  // named here so it resolves against metadataBase.
  openGraph: {
    type: "website",
    siteName: BRAND,
    images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: `${BRAND} video editor for Windows and Mac` }],
  },
  twitter: { card: "summary_large_image", images: ["/opengraph-image"] },
  authors: [{ name: BRAND }],
  creator: BRAND,
  publisher: BRAND,
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/icon.svg", type: "image/svg+xml" },
    ],
    apple: "/apple-icon",
    shortcut: "/favicon.ico",
  },
  // Bing Webmaster Tools: set BING_SITE_VERIFICATION to the code it shows.
  ...(bing ? { verification: { other: { "msvalidate.01": bing } } } : {}),
};

export const siteViewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#05060a",
  colorScheme: "light dark",
};

const themeInitScript = `(function(){document.documentElement.classList.add("js-reveal");try{var t=localStorage.getItem("theme");if(t!=="light"){document.documentElement.setAttribute("data-theme","dark");}else{var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute("content","#ffffff");}}catch(e){}})();`;

const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
      name: BRAND,
      alternateName: ["Wipe Clip", "WipeClip.co"],
      legalName: "Codeplay Studios",
      url: SITE_URL,
      logo: `${SITE_URL}/logo.webp`,
      email: SUPPORT_EMAIL,
      address: { "@type": "PostalAddress", addressCountry: "LK" },
      areaServed: ["Europe", "United Kingdom", "North America", "Asia", "Oceania"],
      contactPoint: {
        "@type": "ContactPoint",
        contactType: "customer support",
        email: SUPPORT_EMAIL,
        availableLanguage: ["English"],
      },
    },
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      url: SITE_URL,
      name: BRAND,
      alternateName: "Wipe Clip",
      publisher: { "@id": `${SITE_URL}/#organization` },
    },
  ],
};

export default function RootDocument({ lang, children }: { lang: Lang; children: React.ReactNode }) {
  return (
    <html
      lang={lang}
      className={`h-full antialiased ${inter.variable} ${jakarta.variable}`}
      suppressHydrationWarning
    >
      {/* This component is the root layout's document, where <head> is right. */}
      {/* eslint-disable-next-line @next/next/no-head-element */}
      <head>
        <InlineScript html={themeInitScript} />
        <link rel="alternate" type="application/rss+xml" title={`${BRAND} guides`} href="/guides/feed.xml" />
        <link rel="alternate" type="application/rss+xml" title={`${BRAND} release notes`} href="/whats-new/feed.xml" />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(jsonLd) }} />
      </head>
      <body className="min-h-full flex flex-col bg-background text-foreground font-sans">
        <ServiceBanner />
        <ReferralCapture />
        {children}
        <ColorBloomPopup />
        <Analytics />
        <SpeedInsights />
      </body>
    </html>
  );
}
