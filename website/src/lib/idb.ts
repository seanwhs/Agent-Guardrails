// lib/idb.ts — IndexedDB persistence for user-uploaded content.
// Items live in the browser; the Export button produces a JSON manifest that
// can be committed back to the repo (seeded content = manifest.json items).

export type UploadKind = "book" | "doc" | "comic" | "video" | "story";

export interface LibraryItem {
  id: string;            // uuid-ish
  kind: UploadKind;      // catalog category
  title: string;
  description?: string;
  tags?: string[];
  createdAt: number;
  /** For seeded items: path under content/. For uploads: a blob: or data: URL. */
  source?: string;
  download?: string;     // pdf/docx direct download (seeded books)
  poster?: string;       // video poster image
  /** Uploads persist the raw payload here so export/import round-trips. */
  blob?: Blob;
  mime?: string;
  fileName?: string;
  uploaded?: boolean;    // true for user-added items
}

const DB_NAME = "gatehouse-content";
const STORE = "items";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const os = db.createObjectStore(STORE, { keyPath: "id" });
        os.createIndex("kind", "kind", { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    t.oncomplete = () => db.close();
  });
}

export const idb = {
  async put(item: LibraryItem) {
    await tx("readwrite", (s) => s.put(item));
  },
  async all(): Promise<LibraryItem[]> {
    return tx("readonly", (s) => s.getAll());
  },
  async get(id: string): Promise<LibraryItem | undefined> {
    return tx("readonly", (s) => s.get(id));
  },
  async remove(id: string) {
    await tx("readwrite", (s) => s.delete(id));
  },
};

export function uid(): string {
  return "u-" + Math.random().toString(36).slice(2, 10) + "-" + Date.now().toString(36);
}

/** Export user items as a JSON manifest string (seeding round-trip). */
export async function exportManifest(): Promise<string> {
  const items = (await idb.all()).filter((i) => i.uploaded);
  const serialisable = await Promise.all(
    items.map(async (i) => ({
      ...i,
      // Blobs become base64 so the manifest is one portable JSON file.
      blob: i.blob ? Array.from(new Uint8Array(await i.blob.arrayBuffer())) : undefined,
    })),
  );
  return JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), items: serialisable }, null, 2);
}

/** Import items from an exported manifest. */
export async function importManifest(text: string): Promise<number> {
  const data = JSON.parse(text) as { items: (LibraryItem & { blob?: number[] })[] };
  let n = 0;
  for (const raw of data.items) {
    const item: LibraryItem = {
      ...raw,
      createdAt: raw.createdAt ?? Date.now(),
      blob: raw.blob ? new Blob([new Uint8Array(raw.blob)], { type: raw.mime }) : undefined,
      uploaded: true,
    };
    await idb.put(item);
    n++;
  }
  return n;
}
