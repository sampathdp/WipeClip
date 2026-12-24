/** Brand kits and their files on this computer, in a database of their own
 * (the projects' database is untouched). Assets are read one at a time,
 * only when needed. */
import { newId } from "../timeline.ts";
import { isId, parseKit, sniffAsset, type AssetKind } from "./schema.ts";
import { BrandError, kitAssetIds, newKit, type BrandKit } from "./types.ts";

export interface BrandAsset {
  id: string;
  kind: AssetKind;
  name: string;
  type: string;
  width: number;
  height: number;
  blob: Blob;
}

const DB = "wipeclip-brand";
const KITS = "kits";
const ASSETS = "assets";
const META = "meta";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(KITS);
      req.result.createObjectStore(ASSETS);
      req.result.createObjectStore(META);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(store: string, mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(store, mode);
      const req = op(tx.objectStore(store));
      tx.oncomplete = () => resolve(req.result as T);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/** Newest first. A record that can't be read is left out, not deleted. */
export async function listKits(): Promise<BrandKit[]> {
  const all = await run<unknown[]>(KITS, "readonly", (s) => s.getAll());
  return all
    .flatMap((r) => {
      try {
        return [parseKit(r)];
      } catch {
        return [];
      }
    })
    .sort((a, b) => b.createdAt - a.createdAt);
}

export async function getKit(id: string): Promise<BrandKit | null> {
  const r = await run<unknown>(KITS, "readonly", (s) => s.get(id));
  return r ? parseKit(r) : null;
}

export async function saveKit(kit: BrandKit, now = Date.now()): Promise<BrandKit> {
  const clean = parseKit({ ...kit, updatedAt: now });
  await run(KITS, "readwrite", (s) => s.put(clean, clean.id));
  return clean;
}

export async function createKit(name?: string): Promise<BrandKit> {
  return saveKit(newKit(newId("kit"), Date.now(), name));
}

/** A copy with its own id. The files are shared: they're never changed,
 * and are removed only when no kit uses them. */
export async function duplicateKit(id: string): Promise<BrandKit> {
  const kit = await getKit(id);
  if (!kit) throw new BrandError("That brand kit no longer exists.");
  return saveKit({ ...structuredClone(kit), id: newId("kit"), name: `${kit.name} (copy)`, createdAt: Date.now() });
}

export async function deleteKit(id: string): Promise<void> {
  await run(KITS, "readwrite", (s) => s.delete(id));
  if ((await defaultKitId()) === id) await setDefaultKit(null);
  await removeUnusedAssets();
}

export async function removeUnusedAssets(): Promise<void> {
  const used = new Set((await listKits()).flatMap(kitAssetIds));
  // A kit that can't be read still owns its files.
  const stored = await run<unknown[]>(KITS, "readonly", (s) => s.getAll());
  if (stored.length !== (await listKits()).length) return;
  for (const key of await run<string[]>(ASSETS, "readonly", (s) => s.getAllKeys())) {
    if (!used.has(key)) await run(ASSETS, "readwrite", (s) => s.delete(key));
  }
}

export async function defaultKitId(): Promise<string | null> {
  return (await run<string | undefined>(META, "readonly", (s) => s.get("default"))) ?? null;
}

export async function setDefaultKit(id: string | null): Promise<void> {
  await run(META, "readwrite", (s) => (id ? s.put(id, "default") : s.delete("default")));
}

export async function defaultKit(): Promise<BrandKit | null> {
  const id = await defaultKitId();
  return id ? getKit(id) : null;
}

/** Stores a checked file under a new id; an existing asset is never
 * overwritten. */
export async function addAsset(file: Blob, name: string, size = { width: 0, height: 0 }, id = newId("ast")): Promise<BrandAsset> {
  if (!isId(id)) throw new BrandError("The file has an invalid name.");
  const found = await sniffAsset(file);
  const asset: BrandAsset = { id, kind: found.kind, name: name.slice(0, 200), type: found.type, width: size.width, height: size.height, blob: new Blob([file], { type: found.type }) };
  await run(ASSETS, "readwrite", (s) => s.add(asset, id));
  return asset;
}

export async function getAsset(id: string): Promise<BrandAsset | null> {
  return (await run<BrandAsset | undefined>(ASSETS, "readonly", (s) => s.get(id))) ?? null;
}
