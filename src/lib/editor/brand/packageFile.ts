/** A brand kit as one file, for backup and moving to another computer: a
 * ZIP of brand.json and the kit's files. Reading it takes only what
 * brand.json names, at paths of one fixed shape, checked by content; it
 * holds data only, nothing that runs. */
import { newId } from "../timeline.ts";
import { buildZip, readZip } from "../zip.ts";
import { isId, parseKit, sniffAsset } from "./schema.ts";
import { addAsset, getAsset, removeUnusedAssets, saveKit } from "./store.ts";
import { BrandError, kitAssetIds, type BrandKit } from "./types.ts";

export const PACKAGE_EXT = "wipeclipbrand";
const FORMAT = "wipeclip.brand";
const MAX_PACKAGE_BYTES = 200 * 1024 * 1024;
const MAX_JSON_BYTES = 1024 * 1024;

interface Entry {
  id: string;
  name: string;
  path: string;
  width: number;
  height: number;
}

export async function exportKit(kit: BrandKit): Promise<Blob> {
  const assets: Entry[] = [];
  const files: { name: string; data: Blob }[] = [];
  for (const id of kitAssetIds(kit)) {
    const a = await getAsset(id);
    if (!a) continue;
    const path = `assets/${id}.${(await sniffAsset(a.blob)).ext}`;
    assets.push({ id, name: a.name, path, width: a.width, height: a.height });
    files.push({ name: path, data: a.blob });
  }
  const json = JSON.stringify({ format: FORMAT, kit, assets }, null, 2);
  return buildZip([{ name: "brand.json", data: new Blob([json]) }, ...files]);
}

/** Adds the package's kit as a new one; nothing existing is replaced. */
export async function importKit(file: Blob): Promise<BrandKit> {
  if (file.size > MAX_PACKAGE_BYTES) throw new BrandError("That file is too large to be a brand kit.");
  let entries: Map<string, Blob>;
  let data: { format?: unknown; kit?: Record<string, unknown>; assets?: unknown };
  try {
    entries = await readZip(file);
    const json = entries.get("brand.json");
    if (!json || json.size > MAX_JSON_BYTES) throw new Error();
    data = JSON.parse(await json.text());
  } catch {
    throw new BrandError("This isn't a WipeClip brand kit file.");
  }
  if (data?.format !== FORMAT || !data.kit || !Array.isArray(data.assets) || data.assets.length > 100) throw new BrandError("This isn't a WipeClip brand kit file.");
  // Checked before anything is stored.
  const wanted: { entry: Entry; blob: Blob }[] = [];
  for (const e of data.assets as Partial<Entry>[]) {
    const ok = isId(e?.id) && typeof e.path === "string" && new RegExp(`^assets/${e.id}\\.(png|jpg|webp|ttf|otf|woff|woff2)$`).test(e.path);
    const blob = ok ? entries.get(e.path!) : undefined;
    if (!blob) throw new BrandError("The brand kit file is damaged or contains a file it shouldn't.");
    await sniffAsset(blob);
    wanted.push({ entry: e as Entry, blob });
  }
  parseKit(data.kit);

  const ids = new Map<string, string>();
  try {
    for (const { entry, blob } of wanted) {
      const size = { width: Number(entry.width) || 0, height: Number(entry.height) || 0 };
      ids.set(entry.id, (await addAsset(blob, String(entry.name ?? "file"), size, newId("ast"))).id);
    }
    // Old asset ids become the new ones wherever the kit refers to them.
    const renamed = JSON.parse(JSON.stringify(data.kit), (_, v) => {
      if (typeof v !== "string") return v;
      if (v.startsWith("asset:")) return ids.has(v.slice(6)) ? `asset:${ids.get(v.slice(6))}` : v;
      return ids.get(v) ?? v;
    });
    const kit = parseKit({ ...renamed, id: newId("kit"), createdAt: Date.now() }, new Set(ids.values()));
    return await saveKit(kit);
  } catch (e) {
    await removeUnusedAssets();
    throw e;
  }
}
