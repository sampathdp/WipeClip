# WipeClip SEO report

Date: 19 December 2026. Branch: `seo-overhaul` (not pushed, nothing deployed). Audit: `SEO_AUDIT.md`. Manual tasks: `SEO_TODO_OFFSITE.md`.

All five phases are done.

## What changed

### Technical (Phase 1)

- **Translated pages no longer mix in English marketing copy** when AI cleanup is on. The six translated About pages had been sharing the English title and description.
- **Each page now declares its language in the server HTML.** English and translated routes have their own root layouts. English pages moved to `src/app/(en)/`; no URL changed.
- **Titles and descriptions** for home, About, Download, Pricing, Tools and the three tool pages rewritten in all seven languages, plus the English-only pages.
- **Own share image (1200x630)** for the key pages in each language, at `/og/<lang>-<page>`.
- **Tool pages** have visible breadcrumbs, BreadcrumbList and HowTo markup matching the steps on the page.
- **Brand:** the name is "WipeClip" in titles and structured data, with "Wipe Clip" as alternate name; a "What is WipeClip?" block on home and About; a ClipWipe FAQ entry in every language.
- **301 redirects** for the four removed guide and research URLs. The two watermark tool URLs still return 404 on purpose.
- Removed the site-wide canonical that noindex pages inherited; fixed the Apple touch icon link, which pointed to a missing file.
- `npm run seo:check` now also verifies the page language, reciprocal hreflang and share images.

### Content (Phase 2)

- **Three free tool pages, all seven languages:** an answer-first opening, a comparison table (against cropping, blurring, manual editing, screenshots or upscaling), use cases, honest limitations, two more FAQs and a descriptive link to the next tool.
- **New page `/video-inpainting`** (English): what it is, how it works, limits and prices, comparison, FAQ. It 404s when AI cleanup is off. Linked from the footer, the guides list, both guides, the image tools and `llms.txt`.
- **Deeper English pages:** `/image-cleanup`, `/auto-captions`, `/sinhala-subtitles`, `/translate-video-to-english`.
- **Corrections found while checking the code.** The video guide said every clip borrows pixels from nearby frames; only Pro quality does. The photo cleanup FAQ said it uses the video method; it does not. The translation page listed five source languages; the app has nine for English output.
- **Left out on purpose:** watermark and Kapwing pages (Paddle merchant risk), a separate Hindi page (the translation page now covers Hindi, so two pages do not compete), a separate PNG page, and "test results", because no tests were run for this.

### AI search and discovery (Phase 3)

- `robots.txt` already allowed the AI crawlers; added a code comment on training versus search.
- `llms.txt` corrected (26 caption languages, file limits, site languages) and `llms-full.txt` added.
- RSS feeds at `/guides/feed.xml` and `/whats-new/feed.xml`.
- IndexNow: key file plus `npm run indexnow`, to run after a deploy is live.

### Measurement (Phase 4)

- Google verification exists (DNS). Bing: set `BING_SITE_VERIFICATION` in Vercel if Bing asks for a tag.
- No new analytics events: upload, processing start, download click and sign-up are already tracked through Vercel Analytics. Export happens in the desktop app, not on the website.

## Checks

| Check | Result |
|---|---|
| Production build (flag as on the live site) | Passes. Six `metadataBase` warnings remain; no prerendered page carries a localhost share image |
| ESLint | No errors or warnings in the changed code |
| JavaScript tests | 522 passed, 0 failed |
| `npm run seo:check` on 101 sitemap URLs | No problems (108 internal links also checked) |

Rust tests (`desktop:test`) were not run: no desktop code changed.

## Lighthouse (local build, mobile)

| Page | Performance before → after | Accessibility | SEO |
|---|---|---|---|
| Home `/` | 85 → 91 | 93 → 93 | 100 → 100 |
| Tool `/remove-background` | 80 → 95 | 96 → 96 | 100 → 100 |
| Localized `/fr/remove-background` | 99 → 99–100 | 96 → 96 | 100 → 100 |
| Guide `/guides/how-ai-video-inpainting-works` | 99 → 99 | 96 → 96 | 100 → 100 |

After Phase 2 (same build settings):

| Page | Performance | Accessibility | SEO |
|---|---|---|---|
| Home `/` | 86–92 over three runs (one earlier run 70) | 93 | 100 |
| Tool `/remove-background` | 99 | 97 | 100 |
| Localized `/fr/remove-background` | 99 | 97 | 100 |
| Guide `/guides/how-ai-video-inpainting-works` | 96 | 96 | 100 |
| New `/video-inpainting` | 97 | 97 | 100 |

Do not read the home and tool gains as real: blocking time swings between runs on this machine (the French page scored 88 once, then 99, 100, 100). No performance work was done beyond not regressing it. Remaining accessibility items, both older than this change: small tap targets on all four pages and low colour contrast on home.

## Target keyword per page

| Page | Primary target | Also |
|---|---|---|
| `/` | free video editor and screen recorder for Windows and Mac | wipeclip, wipe clip |
| `/fr`, `/es`, `/de`, `/it`, `/nl`, `/pl` | the same, in that language | |
| `/remove-background` | remove background from image, free PNG | png background remover |
| `/es/remove-background` | quitar fondo PNG | eliminar el fondo |
| `/fr/remove-background` | supprimer l'arrière-plan d'une image | PNG transparent |
| `/de/remove-background` | Hintergrund entfernen | transparentes PNG |
| `/it/remove-background` | rimuovere sfondo PNG | scontorno |
| `/nl/remove-background` | achtergrond verwijderen | transparante PNG |
| `/pl/remove-background` | usuń tło ze zdjęcia | przezroczysty PNG |
| `/sharpen-image` | image sharpener | picture sharpener |
| `/es/sharpen-image` | aclarar imagen borrosa online | enfocar foto |
| `/fr/sharpen-image` | améliorer la netteté d'une photo en ligne | photo floue |
| `/de/sharpen-image` | unscharfe Bilder schärfen | |
| `/it/sharpen-image` | rendere nitida una foto sfocata | |
| `/nl/sharpen-image` | foto verscherpen gratis | |
| `/pl/sharpen-image` | wyostrzanie zdjęć online | |
| `/extract-video-frame` | video to frame | save a still from video |
| `/fr`, `/es`, `/it` `/extract-video-frame` | extraire une image d'une vidéo; sacar una foto de un video; estrarre foto da video | |
| `/image-cleanup` | AI photo cleanup | remove objects from photos |
| `/auto-captions` | auto captions | |
| `/sinhala-subtitles` | Sinhala subtitle generator | sinhala captions |
| `/translate-video-to-english` | translate video to English | from Hindi |
| `/video-inpainting` | video inpainting | video inpainting AI |
| `/guides/how-ai-video-inpainting-works` | how AI video inpainting works | |
| `/about` | what is WipeClip | |
| `/download`, `/pricing`, `/tools` | brand plus download, pricing, free tools | |

## What to watch in Search Console (next 4–8 weeks)

| When | Look at | Good sign |
|---|---|---|
| Week 1 | URL inspection of `/fr/about`, `/es/remove-background` | Google-selected canonical matches the page |
| Week 1–2 | Pages report, "Not found (404)" | The four redirected URLs drop out |
| Week 2 | Sitemap status | 101 URLs discovered, no errors |
| Week 3–8 | Queries with "video inpainting" | Impressions for `/video-inpainting` |
| Week 2–4 | Query `wipe clip`, `clip wipe`, `clipwipe` | Position near 1, first clicks on the misspellings |
| Week 2–6 | CTR of `/download`, `/tools`, `/about`, `/pricing` | Above the current 0–2% (these are mostly sitelinks, so expect little) |
| Week 4–8 | Position of the `fr` and `es` remove-background and sharpen pages | Moving up, then first clicks |
| Weekly | Brand clicks per day | Stable. A further fall is not explained by this audit |

Compare position **per query or per page**, not the site average, which falls whenever new pages start appearing.

## Not verified or not done

- Nothing is deployed, so live behaviour after the change is untested. Check `/`, `/fr`, one tool page and `/nope` right after deploying.
- All translated copy, including the new tool page text, is mine. Have a native speaker read it, French and Spanish first.
- Tool behaviour was checked in the code, not by running sample images through each tool.
- Ranking and AI citation effects cannot be predicted or measured before deployment.
- No keyword volume data was available; targets come from your Search Console export.
- Core Web Vitals field data (CrUX) was not checked.
- Still in English on translated pages: release notes on the home page, text inside app screenshots on Download, the AI cleanup lines and footnote on Pricing (left alone because they state plan limits and billing terms), and the upload tool on the translated home pages.
- Legal pages keep short titles and descriptions; no legal text was touched.
- The home page card still says "Version 1.2" while the latest release is 1.1.4. Tell me which is right.
- `sameAs` social links: none added, because I found no official profiles.
