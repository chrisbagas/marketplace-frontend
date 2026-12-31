import type { BackgroundPlacement, Shading, Side } from "./types";

// Autosave in IndexedDB: one design document plus its image assets (Blobs).
const DB_NAME = "karyakita-editor";
const DOC_KEY = "kaos";

export interface SavedBackground { assetId: string; name: string; placement: BackgroundPlacement }
export interface SavedDesign {
  v: 1;
  side: Side;
  /** Per side: the JSON array of layer objects (same format as history snapshots). */
  sides: Record<Side, string>;
  backgrounds: Partial<Record<Side, SavedBackground>>;
  /** Missing in designs saved before the cloth effect existed. */
  shading?: Shading;
  savedAt: number;
}
export interface SavedAsset { id: string; blob: Blob; name?: string }

let opening: Promise<IDBDatabase> | null = null;
function db() {
  if (opening) return opening;
  const { promise, resolve, reject } = Promise.withResolvers<IDBDatabase>();
  const req = indexedDB.open(DB_NAME, 1);
  req.onupgradeneeded = () => {
    req.result.createObjectStore("docs");
    req.result.createObjectStore("assets");
  };
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
  opening = promise;
  promise.catch(() => { opening = null; });
  return promise;
}

function done(tx: IDBTransaction) {
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  tx.oncomplete = () => resolve();
  tx.onerror = tx.onabort = () => reject(tx.error);
  return promise;
}

function request<T>(req: IDBRequest<T>) {
  const { promise, resolve, reject } = Promise.withResolvers<T>();
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
  return promise;
}

export async function loadDesign(): Promise<{ doc: SavedDesign; assets: SavedAsset[] } | null> {
  const d = await db();
  const tx = d.transaction(["docs", "assets"], "readonly");
  const [doc, assets] = await Promise.all([
    request(tx.objectStore("docs").get(DOC_KEY) as IDBRequest<SavedDesign | undefined>),
    request(tx.objectStore("assets").getAll() as IDBRequest<SavedAsset[]>),
  ]);
  return doc?.v === 1 ? { doc, assets } : null;
}

/** Stores the document, adds `added` assets and deletes the `removed` ones in one transaction. */
export async function saveDesign(doc: SavedDesign, added: SavedAsset[], removed: string[]) {
  const d = await db();
  const tx = d.transaction(["docs", "assets"], "readwrite");
  const assets = tx.objectStore("assets");
  for (const a of added) assets.put(a, a.id);
  for (const id of removed) assets.delete(id);
  tx.objectStore("docs").put(doc, DOC_KEY);
  await done(tx);
}

export async function clearDesign() {
  const d = await db();
  const tx = d.transaction(["docs", "assets"], "readwrite");
  tx.objectStore("docs").clear();
  tx.objectStore("assets").clear();
  await done(tx);
}
