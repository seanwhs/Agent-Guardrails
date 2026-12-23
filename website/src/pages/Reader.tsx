import React, { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ChevronLeft, ChevronRight, Download } from "lucide-react";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { oneLight } from "react-syntax-highlighter/dist/esm/styles/prism";
import { Badge, Button, Card } from "../components/ui";
import MarkdownView from "../components/MarkdownView";
import { useCatalog, type CatalogItem } from "../lib/catalog";
import { idb } from "../lib/idb";
import { withBase, cn } from "../lib/utils";

/* ------------------------------ book rendering ----------------------------- */

type Block =
  | { h1: string }
  | { h2: string }
  | { h3: string }
  | { p: string }
  | { lead: string }
  | { bullets: string[] }
  | { numlist: { ref: string; items: string[] } }
  | { code: { lang: string; title?: string; text: string } }
  | { callout: { kind: string; title: string; text: string | string[] } }
  | { table: { caption: string; head: string[]; rows: string[][]; widths?: number[] } }
  | { figure: { file: string; w?: number } }
  | { spacer?: number };

interface BookChapter { id: string; title: string; blocks: Block[] }
interface BookJson { id: string; title: string; subtitle?: string; chapters: BookChapter[] }

const CALLOUT_STYLE: Record<string, { wrap: string; label: string }> = {
  tip: { wrap: "border-sky-400 bg-sky-50", label: "text-sky-700" },
  warn: { wrap: "border-amber-400 bg-amber-50", label: "text-amber-700" },
  note: { wrap: "border-slate-400 bg-slate-50", label: "text-slate-600" },
  key: { wrap: "border-emerald-400 bg-emerald-50", label: "text-emerald-700" },
  field: { wrap: "border-violet-400 bg-violet-50", label: "text-violet-700" },
};

function Inline({ text }: { text: string }) {
  // Supports **bold** and `code` segments coming from the book content model.
  const parts = String(text).split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return (
    <>
      {parts.map((seg, i) => {
        if (seg.startsWith("**") && seg.endsWith("**")) return <b key={i}>{seg.slice(2, -2)}</b>;
        if (seg.startsWith("`") && seg.endsWith("`") && seg.length > 2)
          return <code key={i} className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[13px] text-slate-800">{seg.slice(1, -1)}</code>;
        return <React.Fragment key={i}>{seg}</React.Fragment>;
      })}
    </>
  );
}

function BookBlocks({ blocks }: { blocks: Block[] }) {
  return (
    <div className="prose-gate max-w-none">
      {blocks.map((b, i) => {
        if ("h1" in b)
          return (
            <h2 key={i} className="mt-10 border-b-2 border-cyan-600 pb-2 text-2xl font-extrabold text-slate-900">
              {b.h1}
            </h2>
          );
        if ("h2" in b) return <h3 key={i} className="mt-8 text-xl font-bold text-cyan-800">{b.h2}</h3>;
        if ("h3" in b) return <h4 key={i} className="mt-6 text-lg font-bold text-slate-800">{b.h3}</h4>;
        if ("lead" in b) return <p key={i} className="mt-3 text-[17px] italic text-slate-500">{b.lead}</p>;
        if ("p" in b)
          return (
            <p key={i} className="mt-3 text-[15px] leading-7 text-slate-800">
              <Inline text={b.p} />
            </p>
          );
        if ("bullets" in b)
          return (
            <ul key={i} className="mt-3 list-disc space-y-1.5 pl-6 text-[15px] leading-7 text-slate-800">
              {b.bullets.map((t, j) => <li key={j}><Inline text={t} /></li>)}
            </ul>
          );
        if ("numlist" in b)
          return (
            <ol key={i} className="mt-3 list-decimal space-y-1.5 pl-6 text-[15px] leading-7 text-slate-800">
              {b.numlist.items.map((t, j) => <li key={j}><Inline text={t} /></li>)}
            </ol>
          );
        if ("code" in b)
          return (
            <div key={i} className="my-4 overflow-hidden rounded-xl border border-slate-300">
              <div className="bg-slate-100 px-3 py-1.5 text-[11px] font-bold tracking-wide text-slate-500">
                {b.code.lang.toUpperCase()}{b.code.title ? `  ·  ${b.code.title}` : ""}
              </div>
              <SyntaxHighlighter
                language={b.code.lang === "text" ? "markdown" : b.code.lang}
                style={oneLight}
                wrapLongLines
                customStyle={{ margin: 0, fontSize: "12.5px", background: "#F1F5F9" }}
                codeTagProps={{ style: { fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace" } }}
              >
                {b.code.text}
              </SyntaxHighlighter>
            </div>
          );
        if ("callout" in b) {
          const s = CALLOUT_STYLE[b.callout.kind] ?? CALLOUT_STYLE.note;
          const texts = Array.isArray(b.callout.text) ? b.callout.text : [b.callout.text];
          return (
            <div key={i} className={cn("my-4 rounded-r-xl border-l-4 px-4 py-3", s.wrap)}>
              <p className={cn("text-xs font-bold tracking-wide", s.label)}>
                {(b.callout.title ? `${b.callout.kind.toUpperCase()} — ${b.callout.title}` : b.callout.kind.toUpperCase()).replace("FIELD —", "FROM THE FIELD —")}
              </p>
              {texts.map((t, j) => (
                <p key={j} className="mt-1.5 text-sm leading-6 text-slate-700"><Inline text={t} /></p>
              ))}
            </div>
          );
        }
        if ("table" in b)
          return (
            <figure key={i} className="my-5">
              <figcaption className="mb-2 text-sm font-bold text-slate-600">{b.table.caption}</figcaption>
              <div className="md-table-wrap">
                <table>
                  <thead>
                    <tr>
                      {b.table.head.map((h, j) => (
                        <th key={j} style={b.table.widths ? { width: `${b.table.widths[j]}%` } : undefined}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {b.table.rows.map((r, j) => (
                      <tr key={j} className={j % 2 === 0 ? "bg-slate-50" : ""}>
                        {r.map((c, k) => <td key={k}><Inline text={c} /></td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </figure>
          );
        if ("figure" in b)
          return (
            <figure key={i} className="my-6 text-center">
              <img src={withBase(`content/assets/${b.figure.file}`)} alt={b.figure.file} className="mx-auto max-w-full rounded-xl border border-slate-200" loading="lazy" />
            </figure>
          );
        if ("spacer" in b) return <div key={i} className="h-2" />;
        return null;
      })}
    </div>
  );
}

/* --------------------------------- Reader ---------------------------------- */

export default function Reader() {
  const { id } = useParams();
  const { items } = useCatalog();
  const item: CatalogItem | undefined = useMemo(
    () => items.find((i) => i.id === decodeURIComponent(id ?? "")),
    [items, id],
  );

  const [book, setBook] = useState<BookJson | null>(null);
  const [doc, setDoc] = useState<string | null>(null);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [uploadMeta, setUploadMeta] = useState<{ mime?: string; fileName?: string } | null>(null);
  const [chapter, setChapter] = useState(0);
  const [err, setErr] = useState<string | null>(null);

  // Load content per item kind.
  useEffect(() => {
    setBook(null); setDoc(null); setBlobUrl(null); setChapter(0); setErr(null);
    if (!item) return;
    let alive = true;
    (async () => {
      try {
        if (item.kind === "book" && item.source?.endsWith(".json")) {
          const res = await fetch(withBase(item.source));
          if (!res.ok) throw new Error(`content ${res.status}`);
          const j = (await res.json()) as BookJson;
          if (alive) setBook(j);
        } else if ((item.kind === "doc" || item.kind === "story" || item.kind === "checklist") && item.source && !item.uploaded) {
          const res = await fetch(withBase(item.source));
          if (!res.ok) throw new Error(`content ${res.status}`);
          const md = await res.text();
          if (alive) setDoc(md);
        } else if (item.uploaded) {
          const rec = await idb.get(item.id);
          if (rec?.blob) {
            const url = URL.createObjectURL(rec.blob);
            if (alive) {
              setBlobUrl(url);
              setUploadMeta({ mime: rec.mime, fileName: rec.fileName });
            }
          }
        }
      } catch (e) {
        if (alive) setErr(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => { alive = false; };
  }, [item]);

  if (!item)
    return (
      <Card className="mx-auto mt-10 max-w-lg text-center">
        <p className="font-semibold">Content not found.</p>
        <p className="mt-1 text-sm text-slate-500">It may have been removed, or the link is stale.</p>
        <Link to="/library" className="mt-3 inline-block"><Button variant="outline">Back to the library</Button></Link>
      </Card>
    );

  const meta = { book: { emoji: "📗", label: "Book" }, doc: { emoji: "📄", label: "Tutorial / Doc" }, comic: { emoji: "💬", label: "Comic" }, video: { emoji: "🎬", label: "Video" }, story: { emoji: "✨", label: "Story" }, checklist: { emoji: "✅", label: "Checklist" } }[item.kind] ?? { emoji: "📦", label: item.kind };
  const current = book?.chapters[chapter];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Badge tone="indigo">{meta.emoji} {meta.label}</Badge>
            {item.uploaded && <Badge tone="amber">your upload</Badge>}
          </div>
          <h1 className="mt-2 max-w-3xl text-2xl font-extrabold tracking-tight text-slate-900">{item.title}</h1>
          <p className="max-w-3xl text-sm text-slate-600">{item.description}</p>
        </div>
        {item.download && (
          <a href={withBase(item.download)} download>
            <Button variant="outline"><Download size={16} /> Download PDF</Button>
          </a>
        )}
      </div>

      {err && <Card className="text-sm text-rose-600">Could not load content ({err}).</Card>}

      {/* Book reader: sidebar + paginated chapters */}
      {book && current && (
        <div className="grid gap-5 lg:grid-cols-[260px_1fr]">
          <nav aria-label="Chapters" className="lg:sticky lg:top-20 lg:self-start">
            <Card className="max-h-[70vh] overflow-y-auto p-3">
              <p className="px-1 pb-2 text-xs font-bold uppercase tracking-wide text-slate-400">Chapters</p>
              <ol className="space-y-0.5">
                {book.chapters.map((c, i) => (
                  <li key={c.id}>
                    <button
                      onClick={() => { setChapter(i); window.scrollTo({ top: 0, behavior: "smooth" }); }}
                      aria-current={i === chapter}
                      className={cn(
                        "w-full rounded-lg px-2.5 py-1.5 text-left text-[13px] leading-snug transition",
                        i === chapter ? "bg-cyan-50 font-semibold text-cyan-800" : "text-slate-600 hover:bg-slate-100",
                      )}
                    >
                      {c.title}
                    </button>
                  </li>
                ))}
              </ol>
            </Card>
          </nav>

          <div>
            <Card className="p-6 sm:p-8">
              <p className="text-xs font-bold uppercase tracking-wide text-cyan-600">
                {book.title} · Chapter {chapter + 1} of {book.chapters.length}
              </p>
              <h2 className="mt-1 text-2xl font-extrabold text-slate-900">{current.title}</h2>
              <BookBlocks blocks={current.blocks} />
            </Card>
            <div className="mt-4 flex items-center justify-between">
              <Button variant="outline" disabled={chapter === 0} onClick={() => { setChapter((c) => c - 1); window.scrollTo({ top: 0 }); }}>
                <ChevronLeft size={16} /> Previous
              </Button>
              <span className="text-xs text-slate-400">{chapter + 1} / {book.chapters.length}</span>
              <Button
                disabled={chapter === book.chapters.length - 1}
                onClick={() => { setChapter((c) => c + 1); window.scrollTo({ top: 0 }); }}
              >
                Next <ChevronRight size={16} />
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Markdown docs / stories / checklists */}
      {doc !== null && (
        <Card className="p-6 sm:p-8">
          <MarkdownView text={doc} />
        </Card>
      )}

      {/* Comics */}
      {item.kind === "comic" && (
        <Card className="p-4">
          {item.uploaded && blobUrl ? (
            <img src={blobUrl} alt={item.title} className="mx-auto max-w-full rounded-xl" />
          ) : item.source ? (
            <img src={withBase(item.source)} alt={item.title} className="mx-auto max-w-full rounded-xl" loading="lazy" />
          ) : null}
          <p className="mt-3 text-center text-sm text-slate-500">{item.description}</p>
        </Card>
      )}

      {/* Videos */}
      {item.kind === "video" && (
        <Card className="p-4">
          {item.uploaded && blobUrl ? (
            <video controls className="mx-auto w-full max-w-3xl rounded-xl bg-black" src={blobUrl} />
          ) : item.source ? (
            <video controls className="mx-auto w-full max-w-3xl rounded-xl bg-black" poster={item.poster ? withBase(item.poster) : undefined} src={withBase(item.source)} />
          ) : null}
          <p className="mt-3 text-center text-sm text-slate-500">{item.description}</p>
        </Card>
      )}

      {/* Checklist pointer */}
      {item.kind === "checklist" && (
        <Card className="text-center">
          <p className="text-sm text-slate-600">This item runs as an interactive checklist with saved progress.</p>
          <Link to="/checklists" className="mt-3 inline-block"><Button>Open interactive checklists</Button></Link>
        </Card>
      )}

      {/* Uploaded generic files (pdf/docx/md/txt) */}
      {item.uploaded && blobUrl && ["book", "doc", "story"].includes(item.kind) && !doc && !book && (
        <Card className="text-center">
          {uploadMeta?.mime === "application/pdf" || uploadMeta?.fileName?.endsWith(".pdf") ? (
            <iframe title={item.title} src={blobUrl} className="h-[70vh] w-full rounded-xl" />
          ) : uploadMeta?.mime?.startsWith("text/") || uploadMeta?.fileName?.endsWith(".md") || uploadMeta?.fileName?.endsWith(".txt") ? (
            <UploadedText url={blobUrl} />
          ) : (
            <p className="text-sm text-slate-600">
              {uploadMeta?.fileName} — <a className="text-cyan-700 underline" href={blobUrl} download>download to view</a>
            </p>
          )}
        </Card>
      )}
    </div>
  );
}

function UploadedText({ url }: { url: string }) {
  const [text, setText] = useState<string>("loading…");
  useEffect(() => {
    fetch(url).then((r) => r.text()).then(setText).catch(() => setText("(could not display this file)"));
  }, [url]);
  return <MarkdownView text={text} />;
}
