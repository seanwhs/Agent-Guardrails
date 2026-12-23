import { Link } from "react-router-dom";
import { Badge, Card } from "../components/ui";
import { BaseImg } from "../components/MarkdownView";

export default function About() {
  return (
    <div className="mx-auto max-w-3xl space-y-8 py-2">
      <div>
        <Badge tone="indigo">About this suite</Badge>
        <h1 className="mt-3 text-3xl font-black tracking-tight text-slate-900">
          Guardrails for AI Agents — Enforcing Policy Where the Action Happens
        </h1>
        <p className="mt-3 text-slate-600">
          A complete educational ecosystem built around one architectural sentence: <b>treat every model-generated tool
          call as an untrusted proposal, and put a deterministic, deny-by-default gate between that proposal and every
          side effect.</b> The suite contains two books, a nine-part engineering tutorial series that builds the
          Gatehouse reference implementation, an interactive website with a 3D Gate Room — and, underneath everything,
          the open-source stack the whole pattern runs on: OpenGuardrails, SpiceDB, the Agent Governance Toolkit, OPA/
          Cedar, LiteLLM, LangGraph, and PostgreSQL.
        </p>
      </div>

      <Card>
        <h2 className="text-xl font-bold text-slate-900">About the author</h2>
        <div className="mt-3 grid gap-4 sm:grid-cols-[1fr_2fr]">
          <div className="rounded-2xl bg-gradient-to-br from-cyan-700 to-teal-700 p-6 text-white">
            <p className="text-3xl font-black">SW</p>
            <p className="mt-1 text-sm font-semibold">Sean Wong</p>
            <p className="text-xs text-cyan-100">Singapore</p>
          </div>
          <div className="text-sm leading-7 text-slate-700">
            <p>
              <b>Sean Wong</b> is an Enterprise Architect, AI-Native Full-Stack Developer, and ACTA-certified Technical
              Trainer based in Singapore. He works at the intersection of agentic AI engineering and cybersecurity
              operations, designing secure, AI-augmented systems for high-stakes environments.
            </p>
            <p className="mt-2">
              Through training in Singapore and regulated industries, he helps engineers and technical leaders move from
              experimental AI pilots to resilient production systems. That dual background — building the systems and
              then defending them — is the voice of this suite: the engineer wrote the gate chapters, the trainer wrote
              the labs and the Gate Room.
            </p>
          </div>
        </div>
      </Card>

      <Card>
        <h2 className="text-xl font-bold text-slate-900">The Four-Question Framework</h2>
        <p className="mt-2 text-sm leading-7 text-slate-700">
          Every major concept in the books and tutorials is examined through four questions, in order: <b>What</b> is
          it (a testable definition), <b>Why</b> it matters (the stake, grounded in a concrete failure), <b>When</b> to
          use it — and when not (exit conditions), and <b>How</b> it works (a reproducible step-by-step). It doubles as
          a documentation review checklist: any section that cannot answer WHEN or HOW is not finished.
        </p>
        <div className="mt-4">
          <BaseImg src="content/assets/fig-four-questions.png" alt="The four-question framework" className="mx-auto max-w-xl rounded-xl border border-slate-200" />
        </div>
      </Card>

      <Card>
        <h2 className="text-xl font-bold text-slate-900">Grounding and honesty</h2>
        <ul className="mt-2 list-disc space-y-1.5 pl-6 text-sm leading-7 text-slate-700">
          <li>All architecture, APIs and code are grounded in open-source projects and their documentation: <b>OpenGuardrails</b> 7.0.1 (evaluate API, four screen actions, HTTP 446), <b>SpiceDB</b> (ReBAC, gRPC :50051, fail closed — the ecosystem removed <code>fail_open</code> for good reason), the <b>Microsoft Agent Governance Toolkit</b> 5.0.0 (allow/deny/transform verdicts, hash-chained audit trail), plus OPA/Cedar, LiteLLM, LangGraph and PostgreSQL.</li>
          <li>The café, its agent Piper, the incidents, and every transcript, record and number are <b>sample data</b> built for teaching. Nothing describes real people or a real company.</li>
          <li>Version numbers, ports and benchmark figures cited from the projects are their own claims and will move — verify against each project's docs when you build.</li>
          <li>The Gatehouse project in the tutorials is a <b>teaching implementation</b>: complete and runnable, and a stepping stone to the production-grade projects above.</li>
          <li>A pass in evaluation is <b>evidence, not a safety certificate</b> — the books say it first, and so does this site.</li>
        </ul>
      </Card>

      <Card className="text-center">
        <h2 className="text-lg font-bold text-slate-900">Start anywhere — the loop is the same</h2>
        <div className="mt-3 flex flex-wrap justify-center gap-3">
          <Link to="/read/main-book" className="rounded-xl bg-gradient-to-r from-cyan-600 to-teal-600 px-4 py-2 text-sm font-semibold text-white">Read the Main Book</Link>
          <Link to="/read/companion-workbook" className="rounded-xl bg-gradient-to-r from-cyan-600 to-teal-600 px-4 py-2 text-sm font-semibold text-white">Do the Workbook</Link>
          <Link to="/library" className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700">Browse the Library</Link>
        </div>
      </Card>
    </div>
  );
}
