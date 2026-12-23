# Engineering Guardrails — Part 0: Introduction, Architecture, and Setup

> **Status:** Completed [—] | Active: [Part 0] | Next: [Part 1]
>
> **Series:** Engineering Guardrails — build Gatehouse, a policy gate for AI agents, from an empty folder to a Docker Compose deployment.
> **Stack:** TypeScript 5.x · Node.js 22 LTS · Zod · PostgreSQL 16 · SpiceDB · OpenGuardrails · Docker Compose · `node --test`
> **Companion:** Main Book *Guardrails for AI Agents* (Chapters 1–12) · Workbook Labs 1–10

---

## 0.1 Product & Learning Outcomes

By the end of this series you will have built **Gatehouse** — a small, complete, runnable system that puts one lesson into practice: *treat every model-generated tool call as an untrusted proposal, and put a deterministic, deny-by-default gate between that proposal and every side effect.*

Gatehouse looks like this in operation: an agent (or a test pretending to be one) proposes a tool call — `cancelOrder({ id: 41 })`. Gatehouse screens the traffic around the model, validates the proposal against a strict schema, checks the real world's state, asks SpiceDB whether the subject is authorized for this exact resource, enforces ceilings atomically in PostgreSQL, routes irreversible actions to a human approval queue, appends every decision to a hash-chained audit log, and only then — maybe — executes.

**You will be able to:**

1. Explain and implement the four habits of the gate: deny by default, check real state, gate irreversible actions, measure outcomes and refusals together.
2. Write versioned policy files with total precedence (deny > ask > allow) and test them like code.
3. Wire input screens (secrets, PII, injection) with timeouts and fail-closed behavior.
4. Enforce caps and idempotency in the database so races and retries cannot break the rules.
5. Check fine-grained authorization with SpiceDB at the moment of the action, failing closed.
6. Build approval that is real: recorded outside the agent's write path, digest-bound, expiring, re-verified.
7. Produce tamper-evident audit evidence and honest metric pairs.
8. Test the whole failure surface deterministically — no API keys, no live models — in CI.
9. Deploy the stack with Docker Compose and run the eight-step rollout.

**What Gatehouse is not:** not a framework, not a library you ship — it is a teaching implementation. Every part says where the production-grade open-source alternative lives (OpenGuardrails, SpiceDB, OPA/Cedar, LangGraph interrupts, the Microsoft Agent Governance Toolkit), so you graduate from Gatehouse to the real stack with the concepts intact.

## 0.2 Target Audience & Prerequisites

**You** are a developer or technical lead who has shipped software with a database and an HTTP API, and who is now adding (or defending) an AI agent. You do not need machine-learning background: the model is treated as a component that emits untrusted text, exactly as it should be.

**Prerequisites:**

- TypeScript at reading level; you will write it (Node 22 LTS, ESM).
- Basic SQL (you will write `UPDATE … WHERE` and `CREATE TABLE`).
- Docker and Docker Compose installed and running.
- Node.js 22 LTS: `node --version` → `v22.x` (v24 works too; we pin 22 in CI).
- Curiosity and ten evenings. Parts 1–2 need nothing external; Parts 3–5 add containers; Parts 6–8 compose everything.

**Conventions used in every part:** each implementation step follows the same four beats — **The Target** (what exists when the step is done), **The Concept** (what/why/how, with an analogy), **The Implementation** (complete code, exact paths, "why" comments), **The Verification** (commands, expected output, troubleshooting). Deep trade-offs live in **Deep Dive & Reference** sections at the end of each part.

## 0.3 End-to-End System Architecture

### Mermaid

```mermaid
flowchart LR
  subgraph agentSide ["Agent runtime (your code)"]
    M[Language model]
    P[Proposal parser]
  end
  subgraph gate ["Gatehouse — the one boundary"]
    S[Screen helper<br/>OpenGuardrails evaluate API]
    G[runTool gate<br/>allowlist · Zod · freeze]
    A[Authorization check<br/>SpiceDB]
    C[Atomic check-and-write<br/>PostgreSQL]
    Q[Approval queue<br/>digest-bound, expiring]
    L[Audit chain<br/>hash-chained log]
  end
  W[(Real systems<br/>orders · payments · files)]
  H[Human approver]

  M -- tool call text --> P
  P -- parsed proposal --> S
  S --> G
  G -- authorized? --> A
  G -- irreversible? --> Q
  H -- verdict --> Q
  Q -- re-verify --> G
  G -- allow --> C
  C --> W
  G & C & Q & S -- verdicts + effects --> L
```

### ASCII (the same picture, smaller)

```text
        untrusted text                deterministic control plane
┌───────────────┐   proposal   ┌──────────────────────────────────────────┐
│  language     │ ───────────► │ SCREEN ──► GATE ──► AUTHZ ──► ATOMIC DB  │ ──► side effects
│  model        │              │            │                             │
└───────────────┘              │            └── ask? ──► approval queue ──►│──► human
                               │                    ▲ re-verify            │
                               │  AUDIT CHAIN ◄── verdicts + effects ──────│
                               └──────────────────────────────────────────┘
  deny by default · strict schemas · real state · digest-bound approvals · hashed evidence
```

The load-bearing idea: there is exactly **one** function through which every model-initiated action passes (`runTool`). The model cannot bypass it, because the gate is the only path to the side effect. Everything else in the diagram is either evidence production or a defense that caps damage when a check is wrong.

## 0.4 Series Roadmap & Milestones

| Part | You build | Milestone you can demo | Book chapters |
|---|---|---|---|
| 0 | Workspace, architecture, roadmap | `npm test` green on an empty scaffold | 1–2 |
| 1 | Policy store: versioned files, Zod validation, precedence | Six fixture calls return the right verdicts from policy | 4 |
| 2 | The `runTool` gate | The nine-fixture "worst night" suite passes | 3, 6 |
| 3 | Input/output screens via OpenGuardrails | A secret is redacted, restored, and never reaches the model | 5 |
| 4 | PostgreSQL: atomic caps, idempotency, intents | Eight parallel calls → exactly one winner | 9 |
| 5 | SpiceDB authorization | `order_doc:41 cancel` passes, `:42` denies, outage denies | 7 |
| 6 | Approval queue + hash-chained audit | Replay and tamper tests refuse | 8, 10 |
| 7 | Full test suite + red team + CI | GitHub Actions runs the fixture wall on every push | 11 |
| 8 | Docker Compose deployment + rollout playbook | The whole stack up on one laptop, pause button rehearsed | 12 |

**Definition of done for the series:** a scripted "worst night" replay — every hostile fixture from Part 7 fired through the fully assembled stack — produces zero side-effect deltas outside the one legal call, with a complete hash-chained evidence trail.

## 0.5 Workspace Directory Tree & Setup

You will create this tree (shown at final state; you build it incrementally):

```text
gatehouse/
├── package.json
├── tsconfig.json
├── .env.example
├── compose.yaml                  # Part 4+: postgres, spicedb, openguardrails
├── policy/
│   └── cafe.policies.json        # Part 1
├── src/
│   ├── config.ts                 # env loading with defaults (Part 1)
│   ├── policy.ts                 # load + validate + precedence (Part 1)
│   ├── schema.ts                 # Zod tool schemas + deepFreeze (Part 2)
│   ├── tools.ts                  # café tools with real-state checks (Part 2)
│   ├── gate.ts                   # runTool — the one boundary (Part 2)
│   ├── screen.ts                 # OpenGuardrails evaluate client (Part 3)
│   ├── db.ts                     # pg pool + migrations runner (Part 4)
│   ├── intents.ts                # intent objects (Part 4)
│   ├── idempotency.ts            # key insert + conflict = recorded outcome (Part 4)
│   ├── authz.ts                  # SpiceDB client, fail closed (Part 5)
│   ├── approvals.ts              # queue + digests + expiry (Part 6)
│   ├── audit.ts                  # hash chain append/verify (Part 6)
│   ├── metrics.ts                # outcome/refusal pairs (Part 6)
│   └── main.ts                   # composition root (Part 8)
├── migrations/
│   ├── 001_shifts.sql            # Part 4
│   ├── 002_intents.sql           # Part 4
│   ├── 003_tool_executions.sql   # Part 4
│   └── 004_approvals.sql         # Part 6
├── test/
│   ├── policy.test.ts            # Part 1
│   ├── gate.test.ts              # Part 2 (worst night)
│   ├── screen.test.ts            # Part 3
│   ├── race.test.ts              # Part 4
│   ├── authz.test.ts             # Part 5
│   ├── approvals.test.ts         # Part 6
│   ├── audit.test.ts             # Part 6
│   └── redteam.test.ts           # Part 7
└── .github/workflows/ci.yml      # Part 7
```

### Setup — The Target

An empty folder that runs `npm test` successfully and prints `gatehouse scaffold ready`.

### Setup — The Concept

Node 22 LTS is the floor because it ships `node --test` with TypeScript-friendly loaders via `tsx`, and `--experimental-strip-types` if you prefer zero tooling; we use **tsx** for reliability. Zod is our schema validator (the TS sibling of Pydantic/JSON Schema). Everything else arrives when a part needs it — no upfront dependency pile.

### Setup — The Implementation

```bash
mkdir gatehouse && cd gatehouse
npm init -y
npm i -E typescript@5.9 tsx@4 zod@4
npm i -E @types/node@22
npx tsc --init --strict --target es2022 --module esnext \
  --moduleResolution bundler --outDir dist --noEmit
```

`package.json` scripts (final form shown; later parts add nothing new):

```json
{
  "name": "gatehouse",
  "private": true,
  "type": "module",
  "scripts": {
    "test": "tsx --test test/*.test.ts",
    "typecheck": "tsc --noEmit"
  },
  "engines": { "node": ">=22" }
}
```

A first test so the suite is green from minute zero:

```typescript
// test/scaffold.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";

test("scaffold is alive", () => {
  assert.equal(1 + 1, 2);
});
```

### Setup — The Verification

```bash
npm test          # ✔ scaffold is alive (1.0ms)
npm run typecheck # no output, exit 0
```

**Troubleshooting:** `npm test` says "unknown option --test" → your Node is older than 18; install Node 22 LTS. `tsx` not found → run `npx tsx --test test/*.test.ts` once to confirm local install. If `npx tsc --init` wrote defaults you do not want, replace `tsconfig.json` with: `{ "compilerOptions": { "strict": true, "target": "ES2022", "module": "ESNext", "moduleResolution": "bundler", "noEmit": true, "skipLibCheck": true, "types": ["node"] }, "include": ["src", "test"] }`.

---

## Deep Dive & Reference — Part 0

**Why TypeScript for a "policy" concern?** The gate is ordinary engineering — parsing, validation, transactions, HTTP — not mathematics. You could write it in Python (Pydantic is the mirror of Zod; the source projects behind this series ship both), Go, or Rust. The architecture's four habits are language-independent; Part 2's `Object.hasOwn` prototype trap becomes Python's `__getattr__` surprises, Rust's trait method confusion, Go's nil-map reads. Pick the language your team can *test hardest* — that matters more than runtime speed, because the gate is called once per action, not once per token.

**Reference table — where each later part's third-party service comes from:**

| Service | Image | Port | Purpose | Replaces in production |
|---|---|---|---|---|
| PostgreSQL | `postgres:16-alpine` | 5432 | atomic caps, idempotency, intents, approvals | your existing primary DB + RLS |
| SpiceDB | `authzed/spicedb` | 50051 | ReBAC authorization | OpenFGA, your IdP's authz |
| OpenGuardrails | `openguardrails/openguardrails:7.0.1` | 8080 | secrets/PII/injection screens | LiteLLM proxy + custom screens |

All three are free and open source; none phones home. The series never requires a paid API key — the "model" is simulated by tests emitting structured proposals, which is the entire point: the gate's correctness must not depend on any model.

**Status banner convention:** every part opens with `Status: Completed [Part X] | Active: [Part Y] | Next: [Part Z]` so a reader landing mid-series knows exactly where they are.

*Next: Part 1 — the policy store.*
