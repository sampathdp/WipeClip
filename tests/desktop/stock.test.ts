// Run with: npm run desktop:test:js
// The stock library's provider adapters (src/lib/stock.ts), with the
// provider's API replaced by canned answers.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { searchStock, stockConfigured, stockFile } from "../../src/lib/stock.ts";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  delete process.env.STOCK_PROVIDER;
  delete process.env.STOCK_API_KEY;
});

function answer(fn: (url: string, init?: RequestInit) => unknown) {
  const seen: { url: string; init?: RequestInit }[] = [];
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    seen.push({ url, init });
    const body = fn(url, init);
    return new Response(JSON.stringify(body), { status: body === null ? 404 : 200 });
  }) as typeof fetch;
  return seen;
}

test("not configured without a known provider and a key", () => {
  assert.equal(stockConfigured(), false);
  process.env.STOCK_PROVIDER = "nope";
  process.env.STOCK_API_KEY = "k";
  assert.equal(stockConfigured(), false);
  process.env.STOCK_PROVIDER = "pexels";
  assert.equal(stockConfigured(), true);
});

test("provider one: videos with credits, the file at most 1080p wide", async () => {
  process.env.STOCK_PROVIDER = "pexels";
  process.env.STOCK_API_KEY = "secret";
  const files = [
    { quality: "uhd", file_type: "video/mp4", width: 3840, height: 2160, link: "https://v/4k.mp4" },
    { quality: "hd", file_type: "video/mp4", width: 1920, height: 1080, link: "https://v/1080.mp4" },
    { quality: "sd", file_type: "video/mp4", width: 640, height: 360, link: "https://v/360.mp4" },
  ];
  const video = { id: 7, width: 3840, height: 2160, duration: 12, url: "https://page/7", image: "https://img/7.jpg", user: { name: "Ana", url: "https://u/ana" }, video_files: files };
  const seen = answer((url) => (url.includes("/videos/videos/") ? video : { videos: [video], next_page: "x" }));
  const page = await searchStock("video", "ocean", 1);
  assert.equal(page.next, 2);
  assert.deepEqual(page.items[0], { id: "7", kind: "video", thumb: "https://img/7.jpg", preview: "https://v/360.mp4", width: 3840, height: 2160, duration: 12, credit: "Ana", creditUrl: "https://u/ana", pageUrl: "https://page/7" });
  assert.equal((seen[0].init?.headers as Record<string, string>).Authorization, "secret");
  assert.match(seen[0].url, /query=ocean/);
  const file = await stockFile("video", "7");
  assert.equal(file?.url, "https://v/1080.mp4");
  assert.equal(await stockFile("video", "../etc"), null, "ids are numbers only");
});

test("provider two: photos, safe search, the end of the results", async () => {
  process.env.STOCK_PROVIDER = "pixabay";
  process.env.STOCK_API_KEY = "secret";
  const hit = { id: 3, pageURL: "https://page/3", webformatURL: "https://img/3_640.jpg", largeImageURL: "https://img/3_1280.jpg", imageWidth: 4000, imageHeight: 3000, user: "Bo", user_id: 9 };
  const seen = answer(() => ({ hits: [hit], totalHits: 1 }));
  const page = await searchStock("photo", "", 1);
  assert.equal(page.next, null);
  assert.equal(page.items[0].credit, "Bo");
  assert.match(seen[0].url, /safesearch=true/);
  assert.match(seen[0].url, /order=popular/);
  assert.equal((await stockFile("photo", "3"))?.url, "https://img/3_1280.jpg");
});
