import { SITE_URL, SUPPORT_EMAIL } from "@/lib/seo";
import { PLANS } from "@/lib/credits";
import { DESKTOP_DOWNLOADS } from "@/lib/download";
import { LATEST_RELEASE } from "@/lib/releases";
import { GUIDES } from "@/lib/site-pages";

export const dynamic = "force-static";

/** /llms.txt (llmstxt.org): a plain summary of the site for AI assistants
 * and answer engines, so they describe WipeClip from facts rather than
 * guesses. Prices and requirements come from the same data as the site. */
export function GET() {
  const plans = (["lite", "starter", "pro"] as const)
    .map((k) => `${PLANS[k].label} ${PLANS[k].priceLabel} a month or ${PLANS[`${k}_yearly`].priceLabel} a year`)
    .join("; ");
  const page = (path: string, title: string, about: string) => `- [${title}](${SITE_URL}${path}): ${about}`;

  const body = `# WipeClip

> WipeClip (also written Wipe Clip) is a free screen recorder and video editor for Windows and Mac. It records the screen, system audio, microphone and webcam as separate tracks, adds automatic zooms on clicks, finds pauses and retakes to cut, writes captions on the user's own computer, and exports at the original quality in landscape, vertical or square.

Key facts:

- Latest version: ${LATEST_RELEASE.version} (${LATEST_RELEASE.date}).
- Captions: generated on the user's computer in 26 languages, including English, Sinhala, Tamil, Hindi, Kannada, Telugu, Spanish, French, German, Italian, Dutch, Polish, Arabic, Japanese and Korean, with automatic language detection; exports .srt and .vtt.
- Voice translation: speech in English, French, German, Spanish, Italian, Sinhala, Tamil, Hindi, Kannada or Telugu is said again in English, French, German, Spanish or Italian in the speaker's own voice, over the video's original music and sounds.
- Runs on: ${DESKTOP_DOWNLOADS.map((d) => `${d.label} (${d.requirements})`).join(", ")}.
- Price: free to download, record and edit, with 2 free credits a day. Optional plans, billed monthly or yearly and cancellable at any time: ${plans}. Plans add premium transitions, filters and effects, exports up to 4K and more credits. 14-day refunds.
- Privacy: recordings and projects stay on the user's computer; files uploaded for processing are deleted after the result is returned and are never used to train models.
- Free browser tools: background remover, photo sharpener and video frame grabber. Images up to 25MB (JPG, PNG, WebP); videos for frame grabbing up to 500MB (MP4, WebM).
- Website languages: English, German, French, Spanish, Italian, Dutch and Polish.
- Intended for content the user owns or has permission to edit.
- Made by Codeplay Studios, Sri Lanka. Contact: ${SUPPORT_EMAIL}.

## Product

${page("/download", "Download the app", "features, system requirements and installers for Windows and macOS")}
${page("/auto-captions", "Auto captions", "free on-device captions in 26 languages, six styles, SRT and WebVTT export")}
${page("/sinhala-subtitles", "Sinhala subtitles", "automatic Sinhala captions that keep mixed-in English words in English letters")}
${page("/translate-video-to-english", "Translate video to English", "speech in Hindi, Tamil, Sinhala, French, Spanish and other languages said again in English in the speaker's own voice")}
${page("/pricing", "Pricing", "free plan, monthly and yearly plans and what each includes")}
${page("/about", "About", "what WipeClip is, who makes it and how files are handled")}
${page("/whats-new", "What's new", "release notes for every desktop app version")}
${page("/colorbloom", "ColorBloom", "the studio's free mindful coloring app for Android phones")}
${page("/sweepwise", "Sweepwise", "the studio's free offline disk cleaner for Windows 11")}

## Guides

${GUIDES.map((g) => page(g.href, g.title, g.description)).join("\n")}

## Full text

${page("/llms-full.txt", "llms-full.txt", "the same facts with every how-to step and FAQ")}

## Free tools

${page("/tools", "All tools", "every tool, what it does and whether it runs in the browser or the desktop app")}
${page("/remove-background", "Remove background from image", "transparent PNG from a photo; one free reduced-size result a day, full resolution for 1 credit")}
${page("/sharpen-image", "Sharpen a photo", "restores detail in soft photos; light, standard or strong; one free reduced-size result a day, full resolution for 1 credit")}
${page("/extract-video-frame", "Extract a frame from video", "PNG frames, runs in the browser with no upload; one free reduced-size download a day, full resolution for 1 credit")}

## Policies

${page("/terms", "Terms of Service", "acceptable use, plans and refunds, liability")}
${page("/privacy", "Privacy Policy", "what data is collected, retention and rights")}
${page("/refund-policy", "Refund Policy", "14-day refunds on any purchase")}
${page("/dmca", "Copyright policy", "how to report infringement")}
`;

  return new Response(body, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=86400" },
  });
}
