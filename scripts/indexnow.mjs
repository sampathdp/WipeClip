#!/usr/bin/env node
// Tells IndexNow search engines (Bing, Yandex, Seznam, Naver) that pages
// changed. Run after a deploy is live:
//
//   npm run indexnow                        every URL in the live sitemap
//   npm run indexnow -- /pricing /fr        only these paths
//   npm run indexnow -- --dry-run           list the URLs, send nothing
//
// The key is public by design: the site serves it at /<key>.txt to prove that
// whoever submits these URLs controls the host.

const SITE = "https://www.wipeclip.co";
const KEY = "0a8c19957d9a8a46d3dcc4ca9da6eda6";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
let urls = args.filter((a) => a.startsWith("/")).map((path) => SITE + path);

if (!urls.length) {
  const res = await fetch(`${SITE}/sitemap.xml`);
  if (!res.ok) throw new Error(`sitemap.xml returned ${res.status}`);
  urls = [...(await res.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
}

if (dryRun) {
  console.log(urls.join("\n"));
} else {
  const keyFile = await fetch(`${SITE}/${KEY}.txt`);
  if (!keyFile.ok || (await keyFile.text()).trim() !== KEY) throw new Error(`The key file is not live yet at ${SITE}/${KEY}.txt: deploy first.`);
  const res = await fetch("https://api.indexnow.org/indexnow", {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({ host: new URL(SITE).host, key: KEY, keyLocation: `${SITE}/${KEY}.txt`, urlList: urls }),
  });
  if (!res.ok) throw new Error(`IndexNow returned ${res.status}: ${await res.text()}`);
  console.log(`Submitted ${urls.length} URLs (HTTP ${res.status}).`);
}
