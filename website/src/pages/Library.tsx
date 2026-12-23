import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Search } from "lucide-react";
import { useCatalog, KIND_META } from "../lib/catalog";
import { Badge, Card, Input } from "../components/ui";
import { cn } from "../lib/utils";

const FILTERS = ["all", "book", "doc", "comic", "video", "story", "checklist"] as const;

export default function Library() {
  const { items, loading, error } = useCatalog();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("all");

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return items.filter((i) => {
      if (filter !== "all" && i.kind !== filter) return false;
      if (!needle) return true;
      return (i.title + " " + i.description + " " + (i.tags ?? []).join(" ")).toLowerCase().includes(needle);
    });
  }, [items, q, filter]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Library</h1>
          <p className="text-sm text-slate-600">
            Everything in the suite: books, tutorials, comics, videos, stories and checklists — plus anything you upload.
          </p>
        </div>
        <Badge tone="indigo">{items.length} items</Badge>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search titles, tags, topics…" className="pl-9" aria-label="Search the library" />
        </div>
        <div className="flex flex-wrap gap-1" role="group" aria-label="Filter by type">
          {FILTERS.map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              aria-pressed={filter === f}
              className={cn(
                "rounded-full px-3 py-1.5 text-xs font-semibold transition",
                filter === f ? "bg-cyan-700 text-white" : "bg-slate-200/80 text-slate-600 hover:bg-slate-300/70",
              )}
            >
              {f === "all" ? "All" : KIND_META[f]?.label ?? f}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <Card className="text-sm text-rose-600">
          Could not load the seeded catalog ({error}). If you are serving the site from a sub-path, rebuild with
          <code className="mx-1 rounded bg-slate-100 px-1">VITE_BASE=/repo-name/</code>.
        </Card>
      )}

      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Card key={i} className="h-44 animate-pulse bg-slate-200/40" />
          ))}
        </div>
      ) : shown.length === 0 ? (
        <Card className="text-center text-sm text-slate-500">
          Nothing matches “{q}”. Try a different search — or <Link className="underline" to="/upload">upload your own content</Link>.
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((item) => {
            const meta = KIND_META[item.kind] ?? { label: item.kind, emoji: "📦", color: "bg-slate-100 text-slate-700" };
            return (
              <Card key={item.id} className="flex h-full flex-col justify-between gap-3">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold", meta.color)}>
                      {meta.emoji} {meta.label}
                    </span>
                    {item.uploaded && <Badge tone="amber">yours</Badge>}
                  </div>
                  <h3 className="mt-3 font-bold text-slate-900">{item.title}</h3>
                  <p className="mt-1 line-clamp-3 text-sm text-slate-600">{item.description}</p>
                  {item.tags && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {item.tags.slice(0, 3).map((t) => (
                        <span key={t} className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">#{t}</span>
                      ))}
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    to={`/read/${encodeURIComponent(item.id)}`}
                    className="rounded-xl bg-gradient-to-r from-cyan-600 to-teal-600 px-3.5 py-2 text-xs font-semibold text-white shadow transition hover:opacity-90"
                  >
                    Open
                  </Link>
                  {item.download && (
                    <a href={item.download} download className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100">
                      ⬇ PDF
                    </a>
                  )}
                  {item.minutes && <span className="text-xs text-slate-400">~{item.minutes} min</span>}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
