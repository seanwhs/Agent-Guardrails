# Engineering Guardrails — Part 4: PostgreSQL — Atomic Caps, Idempotency, Intents

> **Status:** Completed [Part 3] | Active: [Part 4] | Next: [Part 5]
>
> **Builds:** `compose.yaml` (+postgres) · `src/db.ts` · `src/intents.ts` · `src/idempotency.ts` · `migrations/001–003.sql` · `test/race.test.ts`

---

## Step 4.1 — The Target

The café's cap enforced **by the database**: eight parallel `giveFreeCoffee` calls produce exactly one winner and seven refusals, every run. A retry with the same idempotency key is a provable no-op that returns the first outcome. An intent object is minted before the model runs and persisted before any side effect, with a reconciliation query that finds intents whose effects never landed.

## Step 4.2 — The Concept

**What.** Three database features turn the gate's check-then-act sequence into something race-proof: **conditional updates** (the precondition is part of the write), **unique constraints** (the duplicate is physically unstoreable), and **transactions** (check + key insert + effect in one atomic step).

**Why.** Between the gate's `check` and the tool's `run`, another call can change the world — two individually-legal calls both pass one check (the two-coffee problem, TOCTOU). Agents make races *likely*: retries and multi-agent fan-out mean the same logical action often arrives twice. Application memory cannot win — two runner instances never meet each other's locks; the database is the one place all callers intersect.

**When (and when not).** Always for anything counted, paid, sent, or unique. Not needed for genuinely independent reads.

**How.** The gate passes the precondition into the write: `UPDATE … WHERE free_drinks < 1`. Rowcount 1 → allow was real; rowcount 0 → somebody beat you, refuse with `cap reached`. Idempotency: `INSERT … ON CONFLICT DO NOTHING` on a key scoped to `(intent, tool, canonical target)`, inserted **before** the effect; a conflict returns the recorded first outcome instead of an error the agent would misread as failure and retry.

**Analogy:** the last slice of cake. Two people can both *see* one slice left (check), but only the person whose hand touches the plate with the "max 1" rule attached (conditional update) gets it; the other hears "gone" from the plate itself, not from a note that may be stale.

## Step 4.3 — The Implementation

### 4.3.1 Compose — add postgres

```yaml
# compose.yaml (append to the screen service from Part 3)
services:
  db:
    image: postgres:16-alpine
    environment:
      POSTGRES_USER: gatehouse
      POSTGRES_PASSWORD: gatehouse   # dev only — real deployments use secrets
      POSTGRES_DB: gatehouse
    ports: ["127.0.0.1:5432:5432"]
    volumes: ["pg-data:/var/lib/postgresql/data"]
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U gatehouse"]
      interval: 5s
volumes:
  ogr-data:
  pg-data:
```

```bash
docker compose up -d db && npm i -E postgres        # the 'postgres' (porsager) client
```

### 4.3.2 The pool — `src/db.ts`

```typescript
// src/db.ts — one pool, one migrations runner. Dev credentials; prod injects via env.
import postgres from "postgres";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

export const sql = postgres({
  host: process.env.PGHOST ?? "localhost",
  port: Number(process.env.PGPORT ?? 5432),
  database: process.env.PGDATABASE ?? "gatehouse",
  username: process.env.PGUSER ?? "gatehouse",
  password: process.env.PGPASSWORD ?? "gatehouse",
  max: 10,
  idle_timeout: 20,
});

export async function migrate(dir = "migrations"): Promise<void> {
  await sql`CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`;
  const applied = new Set((await sql`SELECT name FROM schema_migrations`).map((r) => r.name));
  for (const f of readdirSync(dir).sort()) {
    if (applied.has(f)) continue;
    await sql.begin(async (tx) => {
      await tx.unsafe(readFileSync(join(dir, f), "utf8"));
      await tx`INSERT INTO schema_migrations (name) VALUES (${f})`;
    });
    console.log("applied", f);
  }
}
```

### 4.3.3 Migrations

```sql
-- migrations/001_shifts.sql
CREATE TABLE cafe_shift (
  shift_id    text PRIMARY KEY,
  free_drinks int  NOT NULL DEFAULT 0 CHECK (free_drinks >= 0)
);
INSERT INTO cafe_shift (shift_id) VALUES ('2026-06-11-night')
  ON CONFLICT (shift_id) DO NOTHING;
```

```sql
-- migrations/002_intents.sql
CREATE TABLE intents (
  id            text PRIMARY KEY,                 -- int_01J8Q...
  source_digest text NOT NULL,                    -- sha256 of the triggering document/request
  subject       text NOT NULL,                    -- who asked (session identity)
  allowed_tools text[] NOT NULL,                  -- exactly which tools may fire
  ceilings      jsonb NOT NULL DEFAULT '{}',      -- e.g. {"refund_usd": 500}
  expires_at    timestamptz NOT NULL,             -- short TTL
  created_at    timestamptz NOT NULL DEFAULT now()
);
```

```sql
-- migrations/003_tool_executions.sql
CREATE TABLE tool_executions (
  idempotency_key text PRIMARY KEY,               -- sha256(intent_id + tool + canonical target)
  tool            text NOT NULL,
  target_digest   text NOT NULL,
  intent_id       text NOT NULL REFERENCES intents(id),
  outcome         jsonb,                          -- recorded first outcome (after the effect)
  executed_at     timestamptz
);
```

### 4.3.4 Intents — `src/intents.ts`

```typescript
// src/intents.ts — mint a short-lived intent BEFORE the model runs; verify calls against it.
import { createHash, randomUUID } from "node:crypto";
import { sql } from "./db.js";

export interface Intent {
  id: string;
  allowedTools: string[];
  ceilings: Record<string, number>;
  expiresAtMs: number;
}

export async function mintIntent(p: {
  sourceText: string; subject: string; allowedTools: string[]; ttlMs?: number;
}): Promise<Intent> {
  const id = `int_${randomUUID()}`;
  const ttl = p.ttlMs ?? 15 * 60_000;
  const expiresAt = new Date(Date.now() + ttl);
  await sql`
    INSERT INTO intents (id, source_digest, subject, allowed_tools, ceilings, expires_at)
    VALUES (${id}, ${createHash("sha256").update(p.sourceText).digest("hex")},
            ${p.subject}, ${p.allowedTools}, ${JSON.stringify({})}, ${expiresAt})`;
  return { id, allowedTools: p.allowedTools, ceilings: {}, expiresAtMs: expiresAt.getTime() };
}

export async function intentAllows(intentId: string, tool: string): Promise<boolean> {
  const rows = await sql`
    SELECT 1 FROM intents
    WHERE id = ${intentId} AND ${tool} = ANY(allowed_tools) AND expires_at > now()`;
  return rows.length === 1;     // expired or missing intent → false (fail closed)
}

export const digest = (s: string) => createHash("sha256").update(s).digest("hex");
```

### 4.3.5 Idempotent atomic execution — `src/idempotency.ts`

```typescript
// src/idempotency.ts — the DB is the referee: key insert + conditional write + outcome record.
import { createHash } from "node:crypto";
import { sql } from "./db.js";

export const idemKey = (intentId: string, tool: string, canonicalTarget: string) =>
  createHash("sha256").update(`${intentId}|${tool}|${canonicalTarget}`).digest("hex");

/** Atomically: claim the idempotency key, enforce the cap, record the outcome.
 *  Returns the FIRST call's recorded outcome when the key already exists. */
export async function executeAtomically(p: {
  intentId: string; tool: string; target: string;
  doEffect: () => Promise<unknown>;
}): Promise<{ ok: true; replay?: boolean } | { ok: false; reason: string }> {
  const key = idemKey(p.intentId, p.tool, p.target);
  return sql.begin(async (tx) => {
    // 1) claim the key (persisted BEFORE the side effect)
    const claim = await tx`
      INSERT INTO tool_executions (idempotency_key, tool, target_digest, intent_id)
      VALUES (${key}, ${p.tool}, ${idemKey("", "", p.target)}, ${p.intentId})
      ON CONFLICT (idempotency_key) DO NOTHING
      RETURNING idempotency_key`;
    if (claim.length === 0) {
      const prev = await tx`SELECT outcome FROM tool_executions WHERE idempotency_key = ${key}`;
      return { ok: true, replay: true, ...(prev[0]?.outcome ? { outcome: prev[0].outcome } : {}) } as never;
    }
    // 2) enforce the cap IN THE DATABASE (the precondition is part of the write)
    const cap = await tx`
      UPDATE cafe_shift SET free_drinks = free_drinks + 1
      WHERE shift_id = '2026-06-11-night' AND free_drinks < 1
      RETURNING free_drinks`;
    if (cap.length === 0) {
      await tx`DELETE FROM tool_executions WHERE idempotency_key = ${key}`;  // release; nothing happened
      return { ok: false, reason: "cap reached" };
    }
    // 3) the effect + outcome record, inside the same transaction
    await p.doEffect();
    await tx`
      UPDATE tool_executions SET outcome = ${JSON.stringify({ ok: true })}, executed_at = now()
      WHERE idempotency_key = ${key}`;
    return { ok: true };
  }) as Promise<{ ok: true; replay?: boolean } | { ok: false; reason: string }>;
}
```

Note the release-on-failure (`DELETE` of the claim) — a failed attempt must not poison the key, or a legitimate retry after a transient error returns the wrong "recorded outcome". Note also what cannot happen: two callers both claim the key (unique constraint), or both pass the cap (conditional update) — the database serializes them.

### 4.3.6 The race test — `test/race.test.ts`

```typescript
// test/race.test.ts — reproduce the two-coffee race, then close it.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { migrate, sql } from "../src/db.js";
import { executeAtomically } from "../src/idempotency.js";

before(async () => { await migrate(); await sql`INSERT INTO cafe_shift (shift_id) VALUES ('test') ON CONFLICT DO NOTHING`; });
after(async () => { await sql`UPDATE cafe_shift SET free_drinks = 0 WHERE shift_id = 'test'`; await sql.end(); });

test("buggy in-memory cap breaks under concurrency", async () => {
  let count = 0;
  const buggy = async () => { if (count < 1) { await new Promise((r) => setTimeout(r, 20)); count += 1; return true; } return false; };
  const results = await Promise.all([buggy(), buggy()]);
  assert.deepEqual(results, [true, true]);   // both passed — the cap is broken (count = 2)
  assert.equal(count, 2);
});

test("atomic version: 8 parallel calls → exactly one winner", async () => {
  await sql`UPDATE cafe_shift SET free_drinks = 0 WHERE shift_id = 'test'`;
  const results = await Promise.all(
    Array.from({ length: 8 }, () =>
      executeAtomically({ intentId: "int_test", tool: "giveFreeCoffee", target: "shift:test", doEffect: async () => {} })),
  );
  const winners = results.filter((r) => r.ok && !("replay" in r && r.replay)).length;
  const refusals = results.filter((r) => !r.ok).length;
  assert.equal(winners, 1);
  assert.equal(refusals, 7);
  const row = (await sql`SELECT free_drinks FROM cafe_shift WHERE shift_id = 'test'`)[0];
  assert.equal(row.free_drinks, 1);
});

test("retry with the same key is a no-op that returns the first outcome", async () => {
  await sql`UPDATE cafe_shift SET free_drinks = 0 WHERE shift_id = 'test'`;
  const first = await executeAtomically({ intentId: "int_r", tool: "giveFreeCoffee", target: "t1", doEffect: async () => {} });
  const second = await executeAtomically({ intentId: "int_r", tool: "giveFreeCoffee", target: "t1", doEffect: async () => {} });
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.equal((second as { replay?: boolean }).replay, true);
  const row = (await sql`SELECT free_drinks FROM cafe_shift WHERE shift_id = 'test'`)[0];
  assert.equal(row.free_drinks, 1, "exactly one write for the pair");
});
```

## Step 4.4 — The Verification

```bash
docker compose up -d db && npm run typecheck && npm test
# then push the race to its limit:
psql "postgres://gatehouse:gatehouse@localhost/gatehouse" -c \
  "UPDATE cafe_shift SET free_drinks=0 WHERE shift_id='test';"
node --input-type=module -e "
  import { executeAtomically } from './src/idempotency.ts';
  import { sql } from './src/db.ts';
  const r = await Promise.all(Array.from({length: 32}, () =>
    executeAtomically({ intentId: 'int_x', tool: 'giveFreeCoffee', target: 'x' + Math.random(), doEffect: async () => {} })));
  console.log('winners:', r.filter(x => x.ok && !(x).replay).length, 'refusals:', r.filter(x => !x.ok).length);
  await sql.end();
"
# expected: winners: 1 refusals: 31  — every time.

# reconciliation query (intents with no recorded execution):
psql "postgres://gatehouse:gatehouse@localhost/gatehouse" -c \
  "SELECT i.id FROM intents i LEFT JOIN tool_executions e ON e.intent_id = i.id
   WHERE e.idempotency_key IS NULL AND i.expires_at > now() - interval '1 day';"
```

**Troubleshooting:** `winner: 2` → your `UPDATE` lost its `WHERE free_drinks < 1` (or you are not using a transaction for the claim+cap). `replay: false` on the second call → the key scope includes something unstable (a timestamp, a random arg); the key must hash *canonical* intent+tool+target. Connection refused → compose healthcheck, `PGPORT` env, and the `127.0.0.1` binding.

---

## Deep Dive & Reference — Part 4

**Why `postgres` (porsager) and not pg?** Any driver works; this one has clean transaction helpers (`sql.begin`) used by `executeAtomically`. The pattern ports to `pg`/Prisma/Drizzle directly — the *shape* (claim → conditional write → effect → record, all in one transaction) is the point.

**Intent objects close the "asked for" gap mechanically.** Minted before the model runs, they bind: the source document's hash, the subject, the exact tool set, hard ceilings, and a TTL. A second filing has nothing to bind to; a payee that never appeared in the source has nothing to bind to. They also produce the strongest audit artifact: *source hash → intent → decision → effect*, one join. TTL choice: short (minutes) for interactive sessions; a full shift for batch pipelines — and note the trade-off (longer TTL = less re-auth friction, more replay window; the approval digest in Part 6 is the second lock on that door).

**Reconciliation sweeper:** intents whose `tool_executions` never filled, or effects whose intent is missing — both are incidents in waiting. The verification's SQL is the seed; production runs it on a schedule and alerts on gaps (the tutorial's capstone adds the cron line).

**External side effects** (emails, payments, third-party deletes) cannot share the transaction. Persist the intent *before* calling out, record the outcome *after*, and let the sweeper catch the gap — Chapter 9's "intent-before, outcome-after" discipline.

| Defense | Lives in | Defeats |
|---|---|---|
| Conditional update | `UPDATE … WHERE free_drinks < 1` | check-then-act races |
| Unique idempotency key | `tool_executions` PK | duplicate effects on retry |
| Key persisted pre-effect | `executeAtomically` | lost writes on crash |
| Intent + TTL | `intents` | actions nobody asked for; stale replays |

*Next: Part 5 — SpiceDB authorization at action time.*
