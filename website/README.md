# The Website — Guardrails Academy

The whole curriculum, readable online: both books (chapter navigation + PDF downloads), the nine-part tutorial series with syntax-highlighted code, the **3D Gate Room** (React Three Fiber), interactive checklists with saved progress, and a client-side content library with an uploader (IndexedDB + JSON manifest export/import).

## Stack

React 19 · Vite · TypeScript (strict) · Tailwind CSS 4 · shadcn-style components (Radix primitives + cva) · React Router DOM v7 · React Three Fiber + drei.

## Local development

```bash
cd website
npm ci            # deterministic install from package-lock.json
npm run dev       # http://localhost:5173
```

## Production build (must pass before pushing)

```bash
npm run build                      # tsc -b && vite build
VITE_BASE=/RepoName/ npm run build # as GitHub Pages will build it
npx serve dist -s
# open http://localhost:3000/RepoName/
```

`VITE_BASE` (default `/`) is injected into Vite (`vite.config.ts` → `const base = process.env.VITE_BASE ?? "/"`) and the router (`src/main.tsx` → `<BrowserRouter basename={import.meta.env.BASE_URL}>`). All asset and content URLs resolve through `withBase()` (`src/lib/utils.ts`), so the site works at the repository root **and** under `https://<user>.github.io/<repo-name>/` with no path fixes.

## Deployment

`.github/workflows/deploy-pages.yml` handles **both layouts** without edits:

1. this monorepo (the app lives in `website/`), or
2. a standalone repo created by copying the `website/` folder to a repo root (the workflow detects `package.json` at the root and uses `./` instead).

It runs `npm ci` (npm cache enabled), builds with `VITE_BASE=/${{ github.event.repository.name }}/`, copies `dist/index.html` → `dist/404.html` (SPA fallback for deep links), touches `.nojekyll`, and publishes via `actions/deploy-pages`.

Enable it once: repository **Settings → Pages → Build and deployment → Source: GitHub Actions**.

## Seeded content

`public/content/` ships the full suite so a visitor can start learning immediately:

| Path | Contents |
|---|---|
| `content/books/*.json` | both books, full text in the chapter/blocks format the reader renders |
| `content/books/*.pdf` | the polished PDF downloads |
| `content/docs/part-*.md` | the nine tutorial parts (rendered with syntax highlighting) |
| `content/comics/*.png`, `content/assets/*.png` | comics, diagrams and cartoons |
| `content/videos/*.mp4` | the explainer video (+ poster) |
| `content/stories/*.md` | the two stories |
| `content/manifest.json` | the catalog the Library merges with your uploads |

## Uploader & manifest round-trip

Uploads (`.docx`/`.pdf` books, `.md`/`.txt` docs, images as comics, `.mp4` videos, stories) persist in the browser's IndexedDB, appear in the Library, and can be **exported as a JSON manifest** (files base64-encoded) that you can commit under `content/` to seed the item for everyone — or re-imported on any device.
