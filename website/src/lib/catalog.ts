// lib/catalog.ts — the merged catalog: seeded manifest (from content/) + uploads (IndexedDB).
import { useEffect, useState } from "react";
import { idb, type LibraryItem, type UploadKind } from "./idb";
import { withBase } from "./utils";

export interface CatalogItem {
  id: string;
  kind: UploadKind | "checklist";
  title: string;
  description: string;
  tags: string[];
  source?: string;
  download?: string;
  poster?: string;
  cover?: string;
  minutes?: number;
  uploaded?: boolean;
}

interface Manifest {
  version: number;
  items: CatalogItem[];
}

let manifestCache: CatalogItem[] | null = null;

async function loadManifest(): Promise<CatalogItem[]> {
  if (manifestCache) return manifestCache;
  const res = await fetch(withBase("content/manifest.json"));
  if (!res.ok) throw new Error(`manifest.json ${res.status}`);
  const m = (await res.json()) as Manifest;
  manifestCache = m.items;
  return manifestCache;
}

/** React hook: seeded catalog merged with user uploads, refreshed on each mount. */
export function useCatalog(): { items: CatalogItem[]; loading: boolean; error: string | null; refresh: () => void } {
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        setLoading(true);
        const seeded = await loadManifest();
        let uploads: LibraryItem[] = [];
        try {
          uploads = await idb.all();
        } catch {
          uploads = []; // private-mode browsers: seeded content still works
        }
        const uploadItems: CatalogItem[] = uploads.map((u) => ({
          id: u.id,
          kind: u.kind,
          title: u.title,
          description: u.description ?? u.fileName ?? "Uploaded content",
          tags: ["uploaded", ...(u.tags ?? [])],
          source: u.source,
          poster: u.poster,
          uploaded: true,
        }));
        if (!alive) return;
        setItems([...seeded, ...uploadItems]);
        setError(null);
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [tick]);

  return { items, loading, error, refresh: () => setTick((t) => t + 1) };
}

export const KIND_META: Record<string, { label: string; emoji: string; color: string }> = {
  book: { label: "Book", emoji: "📗", color: "bg-cyan-100 text-cyan-800" },
  doc: { label: "Tutorial / Doc", emoji: "📄", color: "bg-sky-100 text-sky-700" },
  comic: { label: "Comic", emoji: "💬", color: "bg-violet-100 text-violet-700" },
  video: { label: "Video", emoji: "🎬", color: "bg-rose-100 text-rose-700" },
  story: { label: "Story", emoji: "✨", color: "bg-amber-100 text-amber-700" },
  checklist: { label: "Checklist", emoji: "✅", color: "bg-emerald-100 text-emerald-700" },
};
