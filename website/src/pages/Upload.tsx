import { useRef, useState } from "react";
import { FileUp, Download, Trash2, UploadCloud } from "lucide-react";
import { Badge, Button, Card, Input, SelectLike } from "../components/ui";
import { idb, uid, exportManifest, importManifest, type UploadKind } from "../lib/idb";
import { useCatalog } from "../lib/catalog";

const KINDS: { value: UploadKind; label: string; accept: string }[] = [
  { value: "book", label: "Book (docx / pdf)", accept: ".docx,.pdf" },
  { value: "doc", label: "Doc (md / txt)", accept: ".md,.markdown,.txt" },
  { value: "comic", label: "Comic (image)", accept: "image/*" },
  { value: "video", label: "Video (mp4)", accept: "video/mp4,video/*" },
  { value: "story", label: "Story (md / txt)", accept: ".md,.markdown,.txt" },
];

export default function Upload() {
  const { refresh } = useCatalog();
  const [kind, setKind] = useState<UploadKind>("doc");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [tags, setTags] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [poster, setPoster] = useState<File | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const posterRef = useRef<HTMLInputElement>(null);

  const meta = KINDS.find((k) => k.value === kind)!;

  async function save() {
    setMsg(null);
    if (!file) return setMsg({ ok: false, text: "Choose a file first." });
    if (!title.trim()) return setMsg({ ok: false, text: "Give the item a title." });
    setBusy(true);
    try {
      const posterUrl = poster ? URL.createObjectURL(poster) : undefined;
      await idb.put({
        id: uid(),
        kind,
        title: title.trim(),
        description: description.trim() || file.name,
        tags: tags.split(",").map((t) => t.trim()).filter(Boolean),
        createdAt: Date.now(),
        blob: file,
        mime: file.type || "application/octet-stream",
        fileName: file.name,
        poster: posterUrl,
        uploaded: true,
      });
      setMsg({ ok: true, text: `Saved “${title.trim()}” to this browser. Find it in the Library (tagged “yours”).` });
      setTitle(""); setDescription(""); setTags(""); setFile(null); setPoster(null);
      if (fileRef.current) fileRef.current.value = "";
      if (posterRef.current) posterRef.current.value = "";
      refresh();
    } catch (e) {
      setMsg({ ok: false, text: "Could not save: " + (e instanceof Error ? e.message : String(e)) });
    } finally {
      setBusy(false);
    }
  }

  async function doExport() {
    try {
      const json = await exportManifest();
      const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = "gatehouse-uploads-manifest.json";
      a.click();
      URL.revokeObjectURL(url);
      setMsg({ ok: true, text: "Manifest exported. Commit it under content/ to seed the item for everyone." });
    } catch (e) {
      setMsg({ ok: false, text: "Export failed: " + (e instanceof Error ? e.message : String(e)) });
    }
  }

  async function doImport(fileIn: File) {
    try {
      const n = await importManifest(await fileIn.text());
      setMsg({ ok: true, text: `Imported ${n} item${n === 1 ? "" : "s"} into this browser.` });
      refresh();
    } catch (e) {
      setMsg({ ok: false, text: "Import failed: " + (e instanceof Error ? e.message : String(e)) });
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Content uploader</h1>
        <p className="max-w-2xl text-sm text-slate-600">
          Add your own books, docs, comics, videos and stories. Uploads live in this browser's IndexedDB, appear in the
          Library, and can be exported as a JSON manifest you can commit back to the repository.
        </p>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.3fr_1fr]">
        <Card className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-bold text-slate-500" htmlFor="kind">Category</label>
            <SelectLike
              id="kind"
              value={kind}
              onChange={(v) => setKind(v as UploadKind)}
              options={KINDS.map((k) => ({ value: k.value, label: k.label }))}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-500" htmlFor="t">Title</label>
              <Input id="t" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Team runbook v2" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-500" htmlFor="tg">Tags (comma-separated)</label>
              <Input id="tg" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="safety, training" />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold text-slate-500" htmlFor="d">Description</label>
            <Input id="d" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="One line the Library card will show" />
          </div>

          <div className="rounded-2xl border-2 border-dashed border-cyan-200 bg-cyan-50/40 p-6 text-center">
            <UploadCloud className="mx-auto text-cyan-500" size={28} />
            <p className="mt-2 text-sm text-slate-600">
              Drop or choose a file ({meta.accept.replace("image/*", "png / jpg / webp").replace("video/*", "mp4")})
            </p>
            <input
              ref={fileRef}
              type="file"
              accept={meta.accept}
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="mx-auto mt-3 block text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-cyan-700 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-white"
            />
            {file && <p className="mt-2 text-xs font-semibold text-slate-700">Selected: {file.name} ({Math.round(file.size / 1024)} KB)</p>}
            {kind === "video" && (
              <div className="mt-3">
                <input
                  ref={posterRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => setPoster(e.target.files?.[0] ?? null)}
                  className="mx-auto block text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-700 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white"
                />
                <p className="mt-1 text-[11px] text-slate-500">optional poster image</p>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={save} disabled={busy}><FileUp size={16} /> Save to library</Button>
            <span className="text-xs text-slate-400">Nothing is sent anywhere — files stay in this browser.</span>
          </div>
          {msg && (
            <p role="status" className={"text-sm " + (msg.ok ? "text-emerald-600" : "text-rose-600")}>{msg.text}</p>
          )}
        </Card>

        <Card className="space-y-4">
          <h2 className="font-bold text-slate-900">Manifest round-trip</h2>
          <p className="text-sm text-slate-600">
            Uploads are private to this browser until you export them. Export produces a JSON manifest containing your
            items (files base64-encoded); import restores one on any device.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={doExport}><Download size={16} /> Export manifest</Button>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100">
              <UploadCloud size={16} /> Import manifest
              <input type="file" accept="application/json,.json" className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) doImport(f); e.currentTarget.value = ""; }} />
            </label>
          </div>
          <div className="rounded-xl bg-slate-50 p-3 text-xs leading-5 text-slate-500">
            <b className="text-slate-700">Seeding convention.</b> Keep committed content minimal: JSON manifests and small
            assets go under <code>website/public/content/</code>; large binaries stay out of git. The seeded manifest
            ships with the full suite — your exported manifest merges with it at read time.
          </div>
          <ManageUploaded />
        </Card>
      </div>
    </div>
  );
}

function ManageUploaded() {
  const [items, setItems] = useState<{ id: string; title: string; kind: string }[]>([]);
  const [loaded, setLoaded] = useState(false);

  async function load() {
    const all = await idb.all();
    setItems(all.map((i) => ({ id: i.id, title: i.title, kind: i.kind })));
    setLoaded(true);
  }
  async function remove(id: string) {
    await idb.remove(id);
    await load();
  }

  return (
    <div className="rounded-xl border border-slate-200 p-3">
      <div className="flex items-center justify-between">
        <p className="text-sm font-bold text-slate-700">Stored in this browser</p>
        <Button size="sm" variant="ghost" onClick={load}>{loaded ? "Refresh" : "List"}</Button>
      </div>
      {loaded && items.length === 0 && <p className="mt-2 text-xs text-slate-400">No uploads stored yet.</p>}
      {loaded && items.length > 0 && (
        <ul className="mt-2 space-y-1">
          {items.map((i) => (
            <li key={i.id} className="flex items-center justify-between rounded-lg bg-white px-2 py-1.5 text-xs">
              <span className="truncate"><Badge tone="indigo">{i.kind}</Badge> <span className="ml-1">{i.title}</span></span>
              <button onClick={() => remove(i.id)} className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600" aria-label={`Delete ${i.title}`}>
                <Trash2 size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
