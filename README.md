# Guardrails for AI Agents — Enforcing Policy Where the Action Happens

**A complete educational ecosystem for one architectural sentence:** *treat every model-generated tool call as an untrusted proposal, and put a deterministic, deny-by-default gate between that proposal and every side effect.*

> **Draft Edition** — all prose, code, data and visuals are complete and publication-grade; the draft label marks this as a review copy.

---

## What is inside

```text
agent-guardrails-academy/
├── README.md                            # you are here
├── books/
│   ├── main-book.docx                   # Book 1 — 12 chapters, 4 appendices, figures, code, key-concept boxes
│   ├── main-book.pdf                    # Book 1 — direct download (also on the website)
│   ├── companion-workbook.docx          # Book 2 — 10 labs, 3 debugging incidents, rubric, complete answer keys
│   └── companion-workbook.pdf           # Book 2 — direct download
├── tutorials/                           # 9-part engineering series (one standalone .md per part)
│   ├── part-00-introduction.md          # product & outcomes · audience · architecture (Mermaid+ASCII) · roadmap · workspace
│   ├── part-01-policy-store.md
│   ├── part-02-the-gate.md
│   ├── part-03-input-output-screens.md
│   ├── part-04-atomic-postgres.md
│   ├── part-05-spicedb-authorization.md
│   ├── part-06-approvals-and-audit.md
│   ├── part-07-tests-and-ci.md
│   └── part-08-deploy-and-capstone.md
├── website/                             # React 19 + Vite + TS + Tailwind 4 + shadcn-style + React Three Fiber
│   ├── public/content/                  # seeded: both books (JSON+PDF), tutorials, comics, video, stories, manifest
│   └── src/                             # library, reader, 3D Gate Room, checklists, uploader
└── .github/workflows/deploy-pages.yml   # GitHub Pages deployment (monorepo AND standalone-website friendly)
```

## The suite at a glance

| Deliverable | What it gives a learner |
|---|---|
| **Main Book** (docx + pdf, readable online) | Twelve chapters from first principles to production: excessive agency, the intent gap, the `runTool` gate and its four habits, policy as code, input/output screens, SpiceDB authorization, approval that holds up, concurrency and idempotency, audit evidence, testing the gate, and the rollout. Every concept through the Four-Question Framework (What / Why / When / How), with diagrams, cartoons and full code. |
| **Companion Workbook** (docx + pdf, readable online) | Ten hands-on labs, three debugging incidents with worked root causes, the self-assessment rubric, the go-live audit — **every lab with a complete worked answer key**. |
| **Tutorial series** (9 parts) | Build Gatehouse from an empty folder: policy store, the gate, screens via OpenGuardrails, atomic PostgreSQL, SpiceDB, approvals + hash-chained audit, red-team CI, Docker Compose. Every step in four beats: The Target, The Concept, The Implementation (complete code, exact paths, why-comments), The Verification (commands + expected output + troubleshooting). Deep Dive & Reference sections carry the trade-off tables. |
| **Website** | The whole curriculum readable online with chapter navigation, search and filters; **PDF downloads** for both books; interactive checklists with saved progress; the **3D Gate Room** where tool-call parcels roll at a gate you configure — five policies, six waves, honest meters (Safety / Throughput / Approver attention) and a reviewer's stamp; and a content uploader (IndexedDB + manifest export/import). |

## Grounded in open-source tooling

Everything traces back to projects you can actually run, with version numbers, ports and API shapes taken from their own documentation: **OpenGuardrails** 7.0.1 (the evaluate API, four screen actions — `hard_block` / `soft_block` / `redact` / `detect_only`, HTTP 446 hard blocks), **SpiceDB** (ReBAC, gRPC :50051, fail closed — the ecosystem removed `fail_open` because it silently granted access on outages), the **Microsoft Agent Governance Toolkit** 5.0.0 (allow/deny/transform verdicts, hash-chained audit trail, `agent_os.lite.govern`), plus **OPA/Rego**, **Cedar**, **LiteLLM**, **LangGraph** interrupts, and **PostgreSQL** row-level security. The series' Gatehouse project is a teaching implementation of the same pattern in TypeScript 5.x on Node.js 22 LTS.

Honest limits, stated where users can read them: the café, its agent, the incidents and every number in the café story are **sample data** built for teaching; Gatehouse is a teaching implementation, not a supported library; benchmark figures quoted from the projects are their claims about their own workloads. **A pass in evaluation is evidence, not a safety certificate.**

## Quick start

```bash
# the website
cd website
npm ci
npm run dev
```

Deployment: push the repo (or copy `website/` into its own repo) and enable GitHub Pages via **GitHub Actions** — the workflow detects either layout, injects `VITE_BASE=/<repo-name>/`, runs `npm ci`, builds, adds the SPA fallback (`404.html`) and publishes. Details and local verification commands: [`website/README.md`](./website/README.md).

## About the author

**Sean Wong** — Enterprise Architect, AI-Native Full-Stack Developer, and ACTA-certified Technical Trainer based in Singapore. He works at the intersection of agentic AI engineering and cybersecurity operations, designing secure, AI-augmented systems for high-stakes environments. Through training in Singapore and regulated industries, he helps engineers and technical leaders move from experimental AI pilots to resilient production systems. The engineer wrote the gate chapters; the trainer wrote the labs and the Gate Room.

## The pattern, in three sentences

1. **Propose.** The model emits a tool call as text; your runtime — not the model — decides what happens next.
2. **Gate.** One deterministic boundary validates the shape, checks real state and authorization, enforces caps atomically, and routes irreversible actions to a human whose answer is recorded outside the agent's reach — allow, ask, or deny, every time, with the policy version stamped on the decision.
3. **Prove.** Outcomes and refusals are logged together in a tamper-evident chain, so a safely constrained agent and a broken one never look identical on a dashboard.

Build the gate once, and every agent behind it inherits the guardrail. Build it never, and every prompt is a plea.
