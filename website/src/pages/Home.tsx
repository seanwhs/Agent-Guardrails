import { Link } from "react-router-dom";
import { BookOpen, Gamepad2, Library as LibIcon, Upload, ShieldCheck, ListChecks } from "lucide-react";
import { Badge, Button, Card } from "../components/ui";
import { BaseImg } from "../components/MarkdownView";
import { withBase } from "../lib/utils";

export default function Home() {
  return (
    <div className="space-y-10">
      {/* Hero */}
      <section className="grid items-center gap-6 pt-4 lg:grid-cols-[1.15fr_1fr]">
        <div className="space-y-5">
          <Badge tone="indigo">Draft Edition · complete two-book suite + 9-part tutorial series</Badge>
          <h1 className="text-4xl font-black leading-tight tracking-tight text-slate-900 sm:text-5xl">
            Every tool call is a{" "}
            <span className="bg-gradient-to-r from-cyan-600 to-teal-600 bg-clip-text text-transparent">
              proposal from a stranger
            </span>
          </h1>
          <p className="max-w-xl text-lg text-slate-600">
            Agents act: they cancel orders, spend money, touch files — while nobody watches. This suite teaches the one
            pattern that holds: a deterministic, deny-by-default gate between every model proposal and every side
            effect. Both books, the engineering tutorials, comics, stories — and a 3D Gate Room to rehearse it.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link to="/library"><Button size="lg"><BookOpen size={18} /> Start reading</Button></Link>
            <Link to="/arena"><Button size="lg" variant="outline"><Gamepad2 size={18} /> Play the 3D Gate Room</Button></Link>
          </div>
          <p className="text-sm text-slate-500">
            Grounded in open-source tooling — <b>OpenGuardrails</b> · <b>SpiceDB</b> · <b>Agent Governance Toolkit</b> ·
            OPA/Cedar · LiteLLM · LangGraph · PostgreSQL.
          </p>
        </div>
        <Card className="p-3">
          <BaseImg src="content/assets/cartoon-gatekeeper.png" alt="The gatekeeper cartoon" className="rounded-xl" />
          <p className="mt-2 text-center text-xs text-slate-500">
            The gate is a turnstile, not a wall: allow, ask, deny — with the reason logged.
          </p>
        </Card>
      </section>

      {/* The gate */}
      <section className="rounded-3xl bg-gradient-to-br from-cyan-700 to-teal-700 p-6 text-white sm:p-10">
        <h2 className="text-2xl font-extrabold">The pattern you will learn — one boundary, four habits</h2>
        <div className="mt-6 grid gap-4 md:grid-cols-4">
          {[
            ["1 · Deny by default", "Allowlist + Object.hasOwn + strict schemas. Unknown tools do not exist; model claims are strings."],
            ["2 · Real state, not stories", "Preconditions read the cup, not the sentence. Scope comes from the session, never from model arguments."],
            ["3 · Real approval, re-verified", "Irreversible actions pause for a human — recorded outside the agent's write path — then the check runs again."],
            ["4 · Evidence, always", "Outcomes beside refusals, intent beside effect, policy version on every decision — in a hash-chained log."],
          ].map(([t, d]) => (
            <div key={t} className="rounded-2xl bg-white/10 p-5 backdrop-blur">
              <p className="text-lg font-bold">{t}</p>
              <p className="mt-2 text-sm text-cyan-50">{d}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Suite cards */}
      <section className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {[
          { to: "/read/main-book", icon: <BookOpen className="text-cyan-700" size={22} />, title: "Main Book — 12 chapters",
            body: "First principles to production: excessive agency, the intent gap, the runTool gate, policy as code, screens, SpiceDB, approvals, races, evidence, tests, rollout. Full code, diagrams and cartoons." },
          { to: "/read/companion-workbook", icon: <ListChecks className="text-emerald-600" size={22} />, title: "Companion Workbook — 10 labs",
            body: "Map the blast radius, write the policy file, build the gate, run the screens, wire SpiceDB, design approval lanes, break the concurrency, chain the audit — every lab with a complete answer key." },
          { to: "/library", icon: <LibIcon className="text-sky-600" size={22} />, title: "Tutorial series — 9 parts",
            body: "Build Gatehouse from an empty folder: policy store, gate, screens, atomic Postgres, SpiceDB, approvals + audit chain, red-team CI, Docker Compose. Target → Concept → Implementation → Verification." },
          { to: "/arena", icon: <Gamepad2 className="text-violet-600" size={22} />, title: "3D Gate Room",
            body: "A React Three Fiber simulation: tool-call parcels roll toward the vault; you configure the gate's policies and watch each verdict — allow, ask, deny — plus the damage you failed to stop." },
          { to: "/checklists", icon: <ShieldCheck className="text-rose-600" size={22} />, title: "Interactive checklists",
            body: "The go-live audit and the gate review, with progress tracking saved in your browser." },
          { to: "/upload", icon: <Upload className="text-amber-600" size={22} />, title: "Content uploader",
            body: "Add your own books, docs, comics, videos and stories. Stored in IndexedDB; export a JSON manifest to commit back to the repo." },
        ].map((c) => (
          <Link key={c.title} to={c.to} className="group">
            <Card className="h-full transition group-hover:-translate-y-0.5 group-hover:border-cyan-300 group-hover:shadow-md">
              <div className="mb-3">{c.icon}</div>
              <h3 className="font-bold text-slate-900">{c.title}</h3>
              <p className="mt-1 text-sm text-slate-600">{c.body}</p>
            </Card>
          </Link>
        ))}
      </section>

      {/* Four questions */}
      <section>
        <h2 className="text-xl font-extrabold text-slate-900">Every concept answers four questions</h2>
        <p className="mt-1 text-sm text-slate-600">The framework used across the whole suite — shown here on its own.</p>
        <div className="mt-4">
          <BaseImg src="content/assets/fig-four-questions.png" alt="The four-question framework" className="mx-auto max-w-3xl rounded-2xl border border-slate-200" />
        </div>
      </section>

      {/* PDF downloads */}
      <section className="rounded-3xl border border-slate-200 bg-white p-6 sm:p-8">
        <h2 className="text-xl font-extrabold text-slate-900">Download the books</h2>
        <p className="mt-1 text-sm text-slate-600">Polished PDFs of both books — the same content you can read online here.</p>
        <div className="mt-4 flex flex-wrap gap-3">
          <a href={withBase("content/books/main-book.pdf")} download title="Main Book PDF">
            <Button variant="outline">⬇ Main Book (.pdf)</Button>
          </a>
          <a href={withBase("content/books/companion-workbook.pdf")} download title="Companion Workbook PDF">
            <Button variant="outline">⬇ Companion Workbook (.pdf)</Button>
          </a>
        </div>
        <p className="mt-3 text-xs text-slate-400">
          The links resolve through the deployment base path, so downloads work at the repository root and on
          <code className="mx-1 rounded bg-slate-100 px-1">https://&lt;user&gt;.github.io/&lt;repo&gt;/</code> alike.
        </p>
      </section>
    </div>
  );
}
