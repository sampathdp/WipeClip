#!/usr/bin/env node
// Crawls a running build of the site from its own sitemap and fails on SEO
// regressions: non-200 pages, missing or duplicate titles/descriptions,
// canonicals that don't match the sitemap, stray noindex, H1 count, invalid
// JSON-LD, a wrong <html lang>, hreflang targets that are missing from the
// sitemap or don't link back, missing share images and broken internal links.
// No third-party services.
//
//   npm run build && npm run start   (in another terminal)
//   npm run seo:check                 (defaults to http://localhost:3000)
//   SEO_BASE=https://www.wipeclip.co npm run seo:check

const BASE = (process.env.SEO_BASE || process.argv[2] || "http://localhost:3000").replace(/\/$/, "");
const PROD = "https://www.wipeclip.co";

const problems = [];
const fail = (url, msg) => problems.push(`${url}: ${msg}`);

async function get(path, redirect = "manual") {
  const res = await fetch(BASE + path, { redirect });
  return { status: res.status, location: res.headers.get("location"), text: await res.text() };
}

const all = (html, re) => [...html.matchAll(re)].map((m) => m[1]);
const decode = (s) => s.replace(/&amp;/g, "&").replace(/&#x27;/g, "'").replace(/&quot;/g, '"');

const robots = await get("/robots.txt");
if (robots.status !== 200) fail("/robots.txt", `status ${robots.status}`);
if (!/^Sitemap: https:\/\/www\.wipeclip\.co\/sitemap\.xml$/m.test(robots.text)) fail("/robots.txt", "missing Sitemap line");
if (/^Disallow: \/\s*$/m.test(robots.text)) fail("/robots.txt", "blocks the whole site");

const sitemap = await get("/sitemap.xml");
if (sitemap.status !== 200) {
  console.error(`sitemap.xml returned ${sitemap.status} from ${BASE}`);
  process.exit(1);
}
const locs = all(sitemap.text, /<loc>([^<]+)<\/loc>/g);
const inSitemap = new Set(locs);
if (inSitemap.size !== locs.length) fail("/sitemap.xml", "duplicate <loc> entries");

const titles = new Map();
const descriptions = new Map();
const internal = new Set();
const alternates = new Map(); // path -> hreflang targets
const shareImages = new Set();

for (const loc of locs) {
  if (!loc.startsWith(PROD)) {
    fail(loc, "sitemap URL is not on the production host");
    continue;
  }
  const path = loc.slice(PROD.length) || "/";
  const page = await get(path);
  if (page.status !== 200) {
    fail(path, `status ${page.status}${page.location ? ` -> ${page.location}` : ""}`);
    continue;
  }
  const html = page.text;
  const head = html.slice(0, html.indexOf("</head>"));

  const title = all(head, /<title>([^<]*)<\/title>/g);
  if (title.length !== 1) fail(path, `${title.length} <title> tags`);
  else (titles.get(title[0]) ?? titles.set(title[0], []).get(title[0])).push(path);

  const desc = all(head, /<meta name="description" content="([^"]*)"/g);
  if (desc.length !== 1) fail(path, `${desc.length} meta descriptions`);
  else (descriptions.get(desc[0]) ?? descriptions.set(desc[0], []).get(desc[0])).push(path);

  const canonical = all(head, /<link rel="canonical" href="([^"]*)"/g);
  if (canonical.length !== 1) fail(path, `${canonical.length} canonical tags`);
  else if (canonical[0].replace(/\/$/, "") !== loc.replace(/\/$/, "")) fail(path, `canonical ${canonical[0]} != sitemap ${loc}`);

  if (/<meta name="robots" content="[^"]*noindex/.test(head)) fail(path, "noindex on a sitemap URL");

  const locale = path.split("/")[1];
  const expectedLang = ["de", "fr", "es", "it", "nl", "pl"].includes(locale) ? locale : "en";
  const lang = all(html, /<html[^>]*\blang="([^"]*)"/g)[0];
  if (lang !== expectedLang) fail(path, `<html lang="${lang}">, expected ${expectedLang}`);

  for (const image of all(head, /<meta property="og:image" content="([^"]*)"/g)) shareImages.add(decode(image).replace(/^https?:\/\/[^/]+/, ""));

  const h1 = (html.match(/<h1[\s>]/g) || []).length;
  if (h1 !== 1) fail(path, `${h1} <h1> elements`);

  for (const block of all(html, /<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
    try {
      const data = JSON.parse(block);
      if (!data["@context"]) fail(path, "JSON-LD block without @context");
    } catch {
      fail(path, "JSON-LD does not parse");
    }
  }

  const targets = all(head, /<link rel="alternate" hrefLang="[^"]+" href="([^"]+)"/g);
  alternates.set(loc.replace(/\/$/, ""), targets.map((href) => href.replace(/\/$/, "")));
  for (const href of targets) {
    if (!inSitemap.has(href) && !inSitemap.has(href.replace(/\/$/, ""))) fail(path, `hreflang target ${href} is not in the sitemap`);
  }

  for (const href of all(html, /<a [^>]*href="(\/[^"#?]*)/g)) internal.add(decode(href));
}

for (const [value, paths] of titles) if (paths.length > 1) fail(paths.join(", "), `share the title "${value}"`);
for (const [, paths] of descriptions) if (paths.length > 1) fail(paths.join(", "), "share a meta description");

for (const [from, targets] of alternates) {
  for (const to of targets) {
    if (alternates.has(to) && !alternates.get(to).includes(from)) fail(from, `hreflang target ${to} does not link back`);
  }
}

for (const image of shareImages) {
  const res = await fetch(BASE + image);
  if (res.status !== 200 || !res.headers.get("content-type")?.startsWith("image/")) fail(image, `share image returns ${res.status}`);
}

for (const href of internal) {
  const res = await fetch(BASE + href, { redirect: "follow" });
  if (res.status >= 400) fail(href, `internal link returns ${res.status}`);
}

console.log(`Checked ${locs.length} sitemap URLs and ${internal.size} internal links on ${BASE}.`);
if (problems.length) {
  console.error(`\n${problems.length} problem(s):\n- ${problems.join("\n- ")}`);
  process.exit(1);
}
console.log("No problems found.");
