# WipeClip: off-site and manual SEO tasks

These need your accounts or your judgement, so none of them were done for you.

## This week

- [ ] Deploy the `seo-overhaul` branch, then run `npm run indexnow`.
- [ ] Google Search Console (already verified by DNS): resubmit `https://www.wipeclip.co/sitemap.xml`, then "Request indexing" for `/`, `/remove-background`, `/fr/remove-background`, `/es/remove-background` and `/about`.
- [ ] Bing Webmaster Tools: add the site (importing from Search Console is quickest). If it asks for a meta tag, put the code in the Vercel variable `BING_SITE_VERIFICATION` and redeploy. Submit the sitemap.
- [ ] Cloudflare: redirect `http://wipeclip.co/*` straight to `https://www.wipeclip.co/$1` with one 301, so it is one hop instead of two.
- [ ] Check in Cloudflare that "Block AI bots" and managed `robots.txt` are off.

## Brand facts to use everywhere

Copy these word for word into every profile and listing, so search engines and AI assistants see one consistent entity.

| Field | Value |
|---|---|
| Name | WipeClip (also written Wipe Clip) |
| Website | https://www.wipeclip.co |
| Maker | Codeplay Studios, Sri Lanka |
| One line | Free video editor and screen recorder for Windows and Mac. |
| Description | WipeClip is a video editor and screen recorder for Windows and Mac with automatic zooms, pause cutting, captions in 26 languages generated on your computer, and free browser photo tools. |
| Price | Free to record and edit. Optional plans from $4.99 a month. |
| Contact | support@wipeclip.co |

Once you have official profiles (YouTube, X, LinkedIn, GitHub, Product Hunt), add their URLs as `sameAs` on the Organization block in `src/components/RootDocument.tsx`. None are listed now, because I found none to verify.

## Listings

Describe WipeClip as a video editor and screen recorder. Do not list it under watermark removal (see the Paddle note in `SEO_AUDIT.md`).

- [ ] AlternativeTo: list as an alternative to other screen recorders and video editors.
- [ ] Product Hunt: launch with a 30–60 second demo of automatic zooms and pause cutting. Ask for feedback, not votes.
- [ ] There's An AI For That, Futurepedia: under video editing, captions and background removal.
- [ ] G2 and Capterra: create the profile; ask real users for reviews. Never write or buy them.
- [ ] Software directories for Windows and Mac (for example Softpedia, MacUpdate).

## Reddit and YouTube

Answer the question first; mention WipeClip once, and say you make it.

- YouTube: "How to add Sinhala subtitles to a video for free". Little competition and a clear fit.
- YouTube: "Record a tutorial with automatic zoom on Windows".
- YouTube: "Translate a Hindi video to English in your own voice".
- YouTube (French): "Créer des sous-titres automatiques hors ligne".
- Reddit: take part in subreddits about screen recording, teaching online and video editing. Read each one's rules on self-promotion first.

## Outreach angles

1. **Offline captions, measured.** Publish accuracy and processing time for captions on an ordinary laptop, per language, with the test clips and method. Only publish numbers you have measured.
2. **Privacy: what leaves your computer.** A plain table of which features run locally and which upload, for teachers, clinics and companies.
3. **Sinhala and Tamil captioning.** Under-served languages; offer the story to Sri Lankan tech media and creator communities.
4. **Re-encoding and video quality.** A reproducible test of what one export does to bitrate and sharpness across settings.
5. **A small studio in Sri Lanka shipping desktop AI.** A founder story for regional startup and developer media.

## Wikipedia and Wikidata

WipeClip is **not** ready for a Wikipedia article: that needs significant coverage in independent, reliable sources. Do not write one yourself. Collect independent reviews and press first. A Wikidata item has a lower bar but still needs a verifiable public reference; the facts in the table above are the ones to record when you have one.
