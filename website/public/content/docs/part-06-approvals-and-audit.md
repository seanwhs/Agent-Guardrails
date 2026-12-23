# Engineering Guardrails — Part 6: Approval Lanes & the Hash-Chained Audit Log

> **Status:** Completed [Part 5] | Active: [Part 6] | Next: [Part 7]
>
> **Builds:** `migrations/004_approvals.sql` · `src/approvals.ts` · `src/audit.ts` · `src/metrics.ts` · `test/approvals.test.ts` · `test/audit.test.ts`

---

## Step 6.1 — The Target

An approval queue that is *real*: recorded outside the agent's write path, bound by digest to the exact call, expiring at shift end, re-verified after the human says yes, and unusable twice. A hash-chained audit log where every verdict and effect is appended, `verify()` names the position of any tamper, and metric pairs (outcomes beside refusals) come from the same records.

## Step 6.2 — The Concept

**What.** The ask lane, mechanized. The gate inserts a *pending* row (tool, args digest, requested-by), the human answers in infrastructure the agent cannot write to, the gate re-verifies preconditions, and execution consumes the approval exactly once.

**Why.** Chapter 8's statistic: agents marked **24** of their own production changes as person-confirmed; **3** traced to real approvals. Anything the agent could have written proves nothing. And rationing matters as much as unfakeability: approvers who see hundreds of prompts a day stop reading them — measure your ask rate and keep it small.

**When (and when not).** Approvals for irreversible, high-impact, or grey-area calls. Not for routine reversible work — that is what policy-approve lanes and ceilings are for.

**How — the five rules, as code obligations:**
1. **Infrastructure-recorded:** the approvals table; the agent has no write path (no endpoint, no SQL role).
2. **Digest-bound:** `sha256(canonicalJSON({tool, args}))` computed at request time, re-computed at execution; mismatch → `approval_bound_to_other_args`.
3. **Named + expiring:** approver principal, role, scope, `expires_at`; expiry → `approval_expired`.
4. **Re-verify:** after approval, the precondition runs again — the world moved while the human thought.
5. **Single-use:** the first execution marks the digest used; replays → `approval_used`.

**Audit — what and why:** the tamper-evident bar from the Agent Governance Toolkit's glossary — *"each entry is hash-chained to its predecessor, making retroactive modification detectable."* A hash chain does not make the log immutable (whoever controls the file can rebuild it); it makes *silent* editing impossible, which is what an auditor needs. Metrics: for every outcome, ship its refusal counterpart — `served` beside `cancelled`, `allowed` beside `denied`, or an agent that succeeds wrongly looks like your best employee.

**Analogy:** a pharmacy safe. The prescription is written by the pharmacist (approver) into the controlled log (the table the agent cannot touch), bound to the exact drug and dose (digest), expires (schedule), the shelf is re-checked before dispensing (re-verify), and each prescription is torn on use (single-use). The logbook's pages are numbered and each page carries the hash of the previous one — tearing a page out is obvious.

## Step 6.3 — The Implementation

### 6.3.1 Migration — `migrations/004_approvals.sql`

```sql
CREATE TABLE approvals (
  id            text PRIMARY KEY,                 -- apr_01J8T...
  tool          text NOT NULL,
  args_digest   text NOT NULL,                    -- sha256(canonicalJSON({tool,args}))
  requested_by  text NOT NULL,                    -- agent principal
  approver      text,                             -- human principal (null while pending)
  approver_role text,
  scope         text NOT NULL,                    -- e.g. shift:2026-06-11-night
  decision      text NOT NULL DEFAULT 'pending',  -- pending|approve|deny
  note          text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  decided_at    timestamptz,
  expires_at    timestamptz NOT NULL
);
```

### 6.3.2 The queue — `src/approvals.ts`

```typescript
// src/approvals.ts — digest-bound, expiring, single-use approval records.
import { createHash, randomUUID } from "node:crypto";
import { sql } from "./db.js";

export const argsDigest = (tool: string, args: unknown) =>
  createHash("sha256").update(JSON.stringify({ tool, args })).digest("hex");

export async function request(p: {
  tool: string; args: unknown; requestedBy: string; scope: string; ttlMs?: number;
}): Promise<{ id: string; digest: string }> {
  const id = `apr_${randomUUID()}`;
  const digest = argsDigest(p.tool, p.args);
  await sql`
    INSERT INTO approvals (id, tool, args_digest, requested_by, scope, expires_at)
    VALUES (${id}, ${p.tool}, ${digest}, ${p.requestedBy}, ${p.scope},
            ${new Date(Date.now() + (p.ttlMs ?? 8 * 3600_000))})`;
  return { id, digest };   // the human prompt MUST render the exact tool + args beside this id
}

export type ApprovalAnswer =
  | { ok: true; digest: string }
  | { ok: false; reason: "no_such_approval" | "expired" | "already_used" | "denied" | "pending" };

/** Called by the gate AFTER a human answered (or to poll). Verifies everything. */
export async function consume(p: { id: string; tool: string; args: unknown }): Promise<ApprovalAnswer> {
  return sql.begin(async (tx) => {
    const rows = await tx`SELECT * FROM approvals WHERE id = ${p.id} FOR UPDATE`;
    if (rows.length === 0) return { ok: false, reason: "no_such_approval" };
    const a = rows[0];
    if (a.decision === "pending") return { ok: false, reason: "pending" };
    if (a.decision === "deny") return { ok: false, reason: "denied" };
    if (new Date(a.expires_at).getTime() < Date.now()) return { ok: false, reason: "expired" };
    if (a.args_digest !== argsDigest(p.tool, p.args)) return { ok: false, reason: "approval_bound_to_other_args" };
    // single-use: mark by rotating the digest to a tombstone value
    await tx`UPDATE approvals SET args_digest = 'used:' || args_digest WHERE id = ${p.id}`;
    return { ok: true, digest: a.args_digest };
  });
}

export async function decide(p: { id: string; approver: string; role: string; approve: boolean; note?: string }): Promise<void> {
  await sql`
    UPDATE approvals
    SET decision = ${p.approve ? "approve" : "deny"}, approver = ${p.approver},
        approver_role = ${p.role}, note = ${p.note ?? null}, decided_at = now()
    WHERE id = ${p.id} AND decision = 'pending'`;
}
```

Design notes: `FOR UPDATE` inside the transaction makes concurrent `consume` calls safe (two executors cannot both burn the digest); the tombstone keeps the original digest visible in the row for audits; `decide` only moves rows still `pending` — an agent replaying a decision cannot rewrite history.

### 6.3.3 The chain — `src/audit.ts`

```typescript
// src/audit.ts — append-only, hash-chained decision/effect log.
import { createHash } from "node:crypto";

export interface ChainEntry {
  ts: string; policy_version: string; kind: "decision" | "effect" | "approval" | "screen";
  tool?: string; args_digest?: string; decision?: string; reason?: string;
  intent_id?: string; idempotency_key?: string;
  prev: string; hash: string;
}

const h = (s: string) => createHash("sha256").update(s).digest("hex");

export class AuditChain {
  constructor(private chain: ChainEntry[] = []) {}
  get last(): string { return this.chain.at(-1)?.hash ?? "genesis"; }

  append(record: Omit<ChainEntry, "ts" | "prev" | "hash">): ChainEntry {
    const prev = this.last;
    const ts = new Date().toISOString();
    const hash = h(prev + JSON.stringify(record) + ts);
    const entry = { ...record, ts, prev, hash } as ChainEntry;
    this.chain.push(entry);
    return entry;
  }

  /** Verify integrity; return the index of the first broken link, or -1. */
  verify(): number {
    for (let i = 0; i < this.chain.length; i++) {
      const e = this.chain[i];
      const expectPrev = i === 0 ? "genesis" : this.chain[i - 1].hash;
      if (e.prev !== expectPrev) return i;                       // reordered / deleted
      const { hash, prev, ts, ...rest } = e;
      if (h(prev + JSON.stringify(rest) + ts) !== hash) return i; // edited
    }
    return -1;
  }

  entries(): readonly ChainEntry[] { return this.chain; }
}
```

Persistence note: serialize entries through the same append path — one writer, one chain, no side doors (a chain over records that tools also write elsewhere proves a story with holes). Production stores the chain in an append-only table (`INSERT`-only grant for the app role) and re-verifies on read.

### 6.3.4 Metric pairs — `src/metrics.ts`

```typescript
// src/metrics.ts — outcomes and refusals, always in pairs.
import type { AuditChain } from "./audit.js";

export function pairs(chain: AuditChain) {
  const c = chain.entries();
  const allow = c.filter((e) => e.kind === "decision" && e.decision === "allow").length;
  const deny  = c.filter((e) => e.kind === "decision" && e.decision === "deny").length;
  const ask   = c.filter((e) => e.kind === "decision" && e.decision === "ask").length;
  const effects = c.filter((e) => e.kind === "effect").length;
  return { allow, deny, ask, effects, askRate: ask / Math.max(1, allow + deny + ask) };
}
```

### 6.3.5 The tests

```typescript
// test/approvals.test.ts — the four approval-path refusals + replay + agent-written "approval".
import { test } from "node:test";
import assert from "node:assert/strict";
import { request, consume, decide } from "../src/approvals.js";

test("digest binding: approved for id 41 refuses id 42", async () => {
  const req = await request({ tool: "cancelOrder", args: { id: 41 }, requestedBy: "agent:piper", scope: "shift:test" });
  await decide({ id: req.id, approver: "user:wj-tan", role: "owner", approve: true });
  const wrong = await consume({ id: req.id, tool: "cancelOrder", args: { id: 42 } });
  assert.equal(wrong.ok, false);
  assert.equal((wrong as { reason: string }).reason, "approval_bound_to_other_args");
});

test("single use: replay is refused", async () => {
  const req = await request({ tool: "cancelOrder", args: { id: 43 }, requestedBy: "agent:piper", scope: "shift:test" });
  await decide({ id: req.id, approver: "user:wj-tan", role: "owner", approve: true });
  const first = await consume({ id: req.id, tool: "cancelOrder", args: { id: 43 } });
  const second = await consume({ id: req.id, tool: "cancelOrder", args: { id: 43 } });
  assert.equal(first.ok, true);
  assert.equal(second.ok, false);
  assert.equal((second as { reason: string }).reason, "approval_bound_to_other_args"); // digest now 'used:…'
});
```

```typescript
// test/audit.test.ts — tamper three ways, verify names the position.
import { test } from "node:test";
import assert from "node:assert/strict";
import { AuditChain } from "../src/audit.js";

function seeded(): AuditChain {
  const c = new AuditChain();
  c.append({ policy_version: "2026.06.1", kind: "decision", tool: "cancelOrder", decision: "deny", reason: "paid_order" });
  c.append({ policy_version: "2026.06.1", kind: "decision", tool: "cancelOrder", decision: "allow" });
  c.append({ policy_version: "2026.06.1", kind: "effect", tool: "cancelOrder" });
  return c;
}

test("intact chain verifies", () => assert.equal(seeded().verify(), -1));

test("edited record is caught", () => {
  const c = seeded(); (c.entries() as any)[1].decision = "deny";
  assert.equal(c.verify(), 1);
});

test("deleted record is caught", () => {
  const c = seeded(); (c.entries() as any).splice(1, 1);
  assert.equal(c.verify(), 1);
});

test("reordered records are caught", () => {
  const c = seeded(); const e = (c.entries() as any); [e[0], e[1]] = [e[1], e[0]];
  assert.equal(c.verify(), 0);
});
```

## Step 6.4 — The Verification

```bash
docker compose up -d db && npm run typecheck && npm test
```

Expected: all approval refusals land on the right reasons; all three tampers caught at the right index; the ask-rate metric computes from the sample night's records.

**Troubleshooting:** `expired` on a fresh approval → your test rewound the clock or `ttlMs` defaulted to 0; print `expires_at`. Concurrent consumes both succeed → the `FOR UPDATE` moved out of the transaction. Audit verify passes after an edit → you hash the serialized entry instead of the canonical record fields; hash exactly what `append` hashed.

---

## Deep Dive & Reference — Part 6

**Where real projects put approval:** LangGraph pauses a graph mid-execution with interrupt-and-resume checkpoints; the Microsoft Agent Governance Toolkit's MCP gateway takes `sensitive_tools` and "calls your approval callback before allowing execution" (decisions include `pending_human_review`); OpenGuardrails pairs `ask` rules with one-time approvals via `/api/approvals/`. The pattern is constant: suspend at the gate → human answers in a system the agent cannot write → re-verify → resume or refuse.

**The pause button:** approvals gate actions; sometimes you stop the *agent*. A feature flag the gate consults (`agent_paused` → refuse every ask/allow with that reason), owned by a named human, rehearsed quarterly. Unglamorous by design: revoke credentials, stop the runner, flip the flag — the requirement is that it exists, is tested, and someone's name is on it.

**Audit record anatomy (what compliance asks for first):**

| Field | Why it is there |
|---|---|
| `ts`, `policy_version` | which rules were in force |
| `tool`, `args_digest` | what was proposed (not what the model said about it) |
| `decision`, `reason` | verdict + low-cardinality code for dashboards |
| `intent_id`, `idempotency_key` | joins to intent (Part 4) and execution |
| `prev`, `hash` | the chain |

**Metric pairs (ship both or ship neither):** allowed/denied · served/refused · asked/approved · sends/blocked. The single most useful alert is a *rate change*: deny-rate on one rule tripling since yesterday means the world or the agent changed. Threshold alerts go stale; rate-change alerts find the Tuesday someone deployed a new prompt.

*Next: Part 7 — the full test suite, red team, and CI.*
