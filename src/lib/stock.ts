/** The stock library (server only): free photos and videos from a stock
 * provider's API, for the editor's Elements > Stock. The provider and its
 * key come from the environment (STOCK_PROVIDER, STOCK_API_KEY), so the key
 * never reaches the browser or the desktop app. Items are passed on with
 * the creator's name and the item's page (credited in the editor), and the
 * files are fetched through /api/stock/file by id only - never by a URL
 * the client sends - so the route can't be used to fetch anything else.
 */

export type StockKind = "photo" | "video";

export interface StockItem {
  /** The provider's id, opaque to the client. */
  id: string;
  kind: StockKind;
  /** Small preview image. */
  thumb: string;
  /** A short preview clip (videos), when the provider has one. */
  preview?: string;
  width: number;
  height: number;
  /** Seconds (videos). */
  duration?: number;
  credit: string;
  creditUrl: string;
  /** The item's page at the provider. */
  pageUrl: string;
}

export interface StockPage {
  items: StockItem[];
  /** The next page number, or null at the end. */
  next: number | null;
}

/** A file to download: its URL at the provider and the type to save. */
interface StockFile {
  url: string;
  type: string;
  name: string;
}

interface Provider {
  search(kind: StockKind, query: string, page: number): Promise<StockPage>;
  file(kind: StockKind, id: string): Promise<StockFile | null>;
}

export const PER_PAGE = 24;
/** Videos up to this width are fetched (1080p); larger ones are scaled. */
const MAX_VIDEO_WIDTH = 1920;
const TIMEOUT_MS = 15_000;

function key(): string | null {
  return process.env.STOCK_API_KEY?.trim() || null;
}

function providerName(): string {
  return (process.env.STOCK_PROVIDER ?? "").trim().toLowerCase();
}

export function stockConfigured(): boolean {
  return !!key() && providerName() in PROVIDERS;
}

async function getJson(url: string, headers: Record<string, string> = {}): Promise<unknown> {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`stock provider answered ${res.status}`);
  return res.json();
}

const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const safeId = (id: string) => /^\d{1,20}$/.test(id);

// --- Provider "pexels" --------------------------------------------------------

type PxPhoto = { id: number; width: number; height: number; url: string; photographer: string; photographer_url: string; src: Record<string, string> };
type PxVideoFile = { quality: string; file_type: string; width: number | null; height: number | null; link: string };
type PxVideo = { id: number; width: number; height: number; duration: number; url: string; image: string; user: { name: string; url: string }; video_files: PxVideoFile[] };

const pexels: Provider = {
  async search(kind, query, page) {
    const base = "https://api.pexels.com";
    const q = encodeURIComponent(query);
    const url =
      kind === "photo"
        ? query
          ? `${base}/v1/search?query=${q}&per_page=${PER_PAGE}&page=${page}`
          : `${base}/v1/curated?per_page=${PER_PAGE}&page=${page}`
        : query
          ? `${base}/videos/search?query=${q}&per_page=${PER_PAGE}&page=${page}`
          : `${base}/videos/popular?per_page=${PER_PAGE}&page=${page}`;
    const data = (await getJson(url, { Authorization: key()! })) as { photos?: PxPhoto[]; videos?: PxVideo[]; next_page?: string } | null;
    const items: StockItem[] =
      kind === "photo"
        ? (data?.photos ?? []).map((p) => ({
            id: String(p.id),
            kind,
            thumb: str(p.src?.medium) || str(p.src?.small),
            width: num(p.width),
            height: num(p.height),
            credit: str(p.photographer),
            creditUrl: str(p.photographer_url),
            pageUrl: str(p.url),
          }))
        : (data?.videos ?? []).map((v) => ({
            id: String(v.id),
            kind,
            thumb: str(v.image),
            preview: v.video_files?.filter((f) => f.file_type === "video/mp4" && (f.width ?? 9999) <= 640).sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0]?.link,
            width: num(v.width),
            height: num(v.height),
            duration: num(v.duration),
            credit: str(v.user?.name),
            creditUrl: str(v.user?.url),
            pageUrl: str(v.url),
          }));
    return { items: items.filter((i) => i.thumb), next: data?.next_page ? page + 1 : null };
  },
  async file(kind, id) {
    if (!safeId(id)) return null;
    if (kind === "photo") {
      const p = (await getJson(`https://api.pexels.com/v1/photos/${id}`, { Authorization: key()! })) as PxPhoto | null;
      const url = str(p?.src?.large2x) || str(p?.src?.large) || str(p?.src?.original);
      return url ? { url, type: "image/jpeg", name: `stock-photo-${id}.jpg` } : null;
    }
    const v = (await getJson(`https://api.pexels.com/videos/videos/${id}`, { Authorization: key()! })) as PxVideo | null;
    const mp4 = (v?.video_files ?? []).filter((f) => f.file_type === "video/mp4" && f.link);
    const fit = mp4.filter((f) => (f.width ?? 0) <= MAX_VIDEO_WIDTH).sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0] ?? mp4.sort((a, b) => (a.width ?? 0) - (b.width ?? 0))[0];
    return fit ? { url: fit.link, type: "video/mp4", name: `stock-video-${id}.mp4` } : null;
  },
};

// --- Provider "pixabay" -------------------------------------------------------

type PbImage = { id: number; pageURL: string; webformatURL: string; largeImageURL: string; imageWidth: number; imageHeight: number; user: string; user_id: number };
type PbVideoSize = { url: string; width: number; height: number; thumbnail?: string };
type PbVideo = { id: number; pageURL: string; duration: number; videos: Record<"large" | "medium" | "small" | "tiny", PbVideoSize>; user: string; user_id: number };

const pixabay: Provider = {
  async search(kind, query, page) {
    const base = kind === "photo" ? "https://pixabay.com/api/" : "https://pixabay.com/api/videos/";
    const params = new URLSearchParams({ key: key()!, per_page: String(PER_PAGE), page: String(page), safesearch: "true", ...(query ? { q: query } : { order: "popular" }) });
    if (kind === "photo") params.set("image_type", "photo");
    const data = (await getJson(`${base}?${params}`)) as { hits?: (PbImage | PbVideo)[]; totalHits?: number } | null;
    const profile = (user: string, id: number) => `https://pixabay.com/users/${encodeURIComponent(user)}-${id}/`;
    const items: StockItem[] = (data?.hits ?? []).map((h) => {
      if (kind === "photo") {
        const p = h as PbImage;
        return { id: String(p.id), kind, thumb: str(p.webformatURL), width: num(p.imageWidth), height: num(p.imageHeight), credit: str(p.user), creditUrl: profile(p.user, p.user_id), pageUrl: str(p.pageURL) };
      }
      const v = h as PbVideo;
      const big = v.videos?.large?.width ? v.videos.large : v.videos?.medium;
      return {
        id: String(v.id),
        kind,
        thumb: str(v.videos?.medium?.thumbnail) || str(v.videos?.tiny?.thumbnail),
        preview: str(v.videos?.tiny?.url) || undefined,
        width: num(big?.width),
        height: num(big?.height),
        duration: num(v.duration),
        credit: str(v.user),
        creditUrl: profile(v.user, v.user_id),
        pageUrl: str(v.pageURL),
      };
    });
    const total = num(data?.totalHits);
    return { items: items.filter((i) => i.thumb), next: page * PER_PAGE < total ? page + 1 : null };
  },
  async file(kind, id) {
    if (!safeId(id)) return null;
    const base = kind === "photo" ? "https://pixabay.com/api/" : "https://pixabay.com/api/videos/";
    const data = (await getJson(`${base}?${new URLSearchParams({ key: key()!, id })}`)) as { hits?: (PbImage | PbVideo)[] } | null;
    const hit = data?.hits?.[0];
    if (!hit) return null;
    if (kind === "photo") {
      const url = str((hit as PbImage).largeImageURL) || str((hit as PbImage).webformatURL);
      return url ? { url, type: "image/jpeg", name: `stock-photo-${id}.jpg` } : null;
    }
    const sizes = (hit as PbVideo).videos ?? {};
    const pick = (["large", "medium", "small", "tiny"] as const).map((k) => sizes[k]).find((s) => s?.url && s.width > 0 && s.width <= MAX_VIDEO_WIDTH);
    return pick ? { url: pick.url, type: "video/mp4", name: `stock-video-${id}.mp4` } : null;
  },
};

const PROVIDERS: Record<string, Provider> = { pexels, pixabay };

function provider(): Provider {
  const p = PROVIDERS[providerName()];
  if (!p || !key()) throw new Error("stock library not configured");
  return p;
}

export function searchStock(kind: StockKind, query: string, page: number): Promise<StockPage> {
  return provider().search(kind, query.trim().slice(0, 100), Math.max(1, Math.min(50, Math.floor(page) || 1)));
}

export function stockFile(kind: StockKind, id: string): Promise<StockFile | null> {
  return provider().file(kind, id);
}
