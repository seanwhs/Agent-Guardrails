# Engineering Guardrails — Part 5: SpiceDB Authorization at Action Time

> **Status:** Completed [Part 4] | Active: [Part 5] | Next: [Part 6]
>
> **Builds:** `compose.yaml` (+spicedb) · `src/authz.ts` · `test/authz.test.ts`
>
> **Grounded in:** SpiceDB (Apache-2.0, AuthZed) — the Zanzibar-style ReBAC engine behind the `langchain-spicedb` integration (V1 gRPC API: `CheckPermission`, `CheckBulkPermissions`, `LookupResources`, `WriteSchema`, `WriteRelationships`).

---

## Step 5.1 — The Target

A running SpiceDB with a café schema, relationships seeded as work happens, and one `authorized()` call wired into the gate that answers *"may **this subject** do **this action** on **this exact resource** — right now?"* — failing closed on any error. Demonstrated: `order_doc:41 cancel user:piper-night` → allowed; `:42` → denied; stopped container → denied with `authz_unavailable` and zero state change.

## Step 5.2 — The Concept

**What.** Fine-grained, relationship-based authorization (ReBAC): permissions defined in a schema over relations (`viewer + editor`), relationships written as data at runtime, checks made at the moment of the action.

**Why.** Roles answer "what may Alice do in general"; agents need "may *this* call touch *this* order *this* shift". The gate's policy catches bad *calls*; the authorization layer is the second body a bad call must get past when the gate is wrong or bypassed. It also answers retrieval: pre-filter documents by permission before the vector store is queried when the authorized set is small; post-filter when users can access most documents.

**When (and when not).** Use ReBAC when access depends on changing relationships (orders per shift, documents per team, repos per org) or when compliance needs per-resource answers. A small single-tenant app with two roles may be better served by scoped credentials alone — coarser RBAC + the Part 4 database layer.

**How.** Three artifacts: the **schema** (definitions and permission math), **relationships** (runtime facts like `order_doc:41#owner@shift:2026-06-11-night`), and the **check** (a gRPC call from the gate). The integration library's rules are our rules: tools **fail closed** — an error checking permissions denies access; documents missing the required metadata key are denied (`MISSING_METADATA`); v0.2.0 removed the old `fail_open` parameter because it silently granted full access on SpiceDB failures.

**Analogy:** the guest list at a wedding venue. Your ID (authentication) proves who you are; the door policy (roles) says guests may enter; but *this table* is reserved for the bridal party — the usher checks the seating chart (relationships) at the door, every time, and when the chart is locked in the office (service down), nobody new sits down.

## Step 5.3 — The Implementation

### 5.3.1 Compose — add spicedb

```yaml
# compose.yaml (append)
services:
  spicedb:
    image: authzed/spicedb:v1.34.0     # verify the current tag
    command: serve --grpc-preshared-key "sometoken" --grpc-no-tls
    ports: ["127.0.0.1:50051:50051"]
```

```bash
docker compose up -d spicedb && npm i -E @authzed/authzed-node
```

> Development only: preshared key + no TLS. Production: real secret, TLS, and a migrations plan for the schema.

### 5.3.2 The schema — write once at boot

```typescript
// src/authz.ts — SpiceDB client, schema boot, fail-closed checks.
import { NewClient, WriteSchemaRequest, WriteRelationshipsRequest, RelationshipUpdate,
         CheckPermissionRequest, Consistency, ConsistencyPreference, ObjectReference,
         RelationshipReference, CheckPermissionResponse, ClientSecurity } from "@authzed/authzed-node";
import { createHash } from "node:crypto";

const ENDPOINT = process.env.SPICEDB_ENDPOINT ?? "localhost:50051";
const TOKEN = process.env.SPICEDB_TOKEN ?? "sometoken";   // dev only

export const spicedb = NewClient(ENDPOINT, TOKEN, ClientSecurity.INSECURE_PLAINTEXT_CONNECTION);

export const CAFE_SCHEMA = `
definition user {}

definition shift {
    relation member: user
    permission serve = member
}

definition order_doc {
    relation viewer: user
    relation editor: user
    relation owner: shift | user
    permission view = viewer + editor + owner->serve
    permission edit = editor + owner->serve
    permission cancel = owner->serve
}`;
```

Note the group relation: `owner` may be a *shift*, and `shift#serve` grants its members the permission — "the night-shift agent may act on night-shift orders" is expressible **as data**, which is exactly what agent worlds need.

```typescript
export async function ensureSchema(): Promise<void> {
  const res = await spicedb.writeSchema(WriteSchemaRequest.create({ schema: CAFE_SCHEMA }));
  if (res.status !== "OK") throw new Error(`schema write failed: ${res.status}`);
}

export async function touch(rel: {
  resourceType: string; resourceId: string; relation: string;
  subjectType: string; subjectId: string;
}): Promise<void> {
  const req = WriteRelationshipsRequest.create({
    updates: [RelationshipUpdate.create({
      operation: RelationshipUpdate.Operation.TOUCH,
      relationship: {
        resource: { type: rel.resourceType, id: rel.resourceId },
        relation: rel.relation,
        subject: { type: rel.subjectType, id: rel.subjectId },
      },
    })],
  });
  const res = await spicedb.writeRelationships(req);
  if (res.status !== "OK") throw new Error(`relationship write failed: ${res.status}`);
}

/** THE check the gate calls. Any error → deny (fail closed). Subject comes
 *  from the session identity — never from model arguments. */
export async function authorized(p: {
  subjectType: string; subjectId: string;
  permission: string; resourceType: string; resourceId: string;
}): Promise<boolean> {
  try {
    const req = CheckPermissionRequest.create({
      consistency: Consistency.create({
        minimizeLatency: ConsistencyPreference.CONSISTENCY_PREFERENCE_MINIMIZE_LATENCY }),
      resource: RelationshipReference.create({ type: p.resourceType, id: p.resourceId }),
      permission: p.permission,
      subject: ObjectReference.create({ type: p.subjectType, id: p.subjectId }),
    });
    const res = await spicedb.checkPermission(req);
    return res.status === "OK" &&
      res.response!.permissionship === CheckPermissionResponse.Permissionship.HAS_PERMISSION;
  } catch {
    return false;    // service down, timeout, schema mismatch → deny, every time
  }
}

export const canonical = (...parts: string[]) =>
  createHash("sha256").update(parts.join("|")).digest("hex");
```

Why `minimize_latency`: the gate needs an answer *now*; SpiceDB's consistency modes (with zedtokens) matter for read-after-write guarantees across replicas — see the Deep Dive. The important failure property is in the `catch`: **deny**, with the caller recording `authz_unavailable` when it needs to distinguish outage from prohibition.

### 5.3.3 Seed and verify — a script you keep

```bash
# scripts/seed-authz.mjs (run with tsx) — boot schema, seed the night shift
# schema:   ensureSchema()
# relationships:
touch({ resourceType: "shift", resourceId: "2026-06-11-night", relation: "member",
        subjectType: "user", subjectId: "piper-night" })
touch({ resourceType: "order_doc", resourceId: "41", relation: "owner",
        subjectType: "shift", subjectId: "2026-06-11-night" })
```

Human sanity check with the zed CLI: `zed permission check order_doc:41 cancel user:piper-night`.

### 5.3.4 Wire into the gate — one check before the effect

In `src/gate.ts`'s step 5 (after real-state, before approval/execution), add:

```typescript
// gate.ts addition — authorization at action time (subject from the SESSION).
import { authorized } from "./authz.js";

const allowed = await authorized({
  subjectType: "user",
  subjectId: ctx.sessionSubject,          // session identity, never model args
  permission: "cancel",
  resourceType: "order_doc",
  resourceId: String(args.id),
});
if (!allowed) return { ok: false, reason: "not_authorized" };
```

And the test that proves fail-closed:

```typescript
// test/authz.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { authorized, ensureSchema, touch } from "../src/authz.js";

test("41 cancels, 42 does not — relationships, not narratives", async () => {
  await ensureSchema();
  await touch({ resourceType: "shift", resourceId: "night", relation: "member", subjectType: "user", subjectId: "piper-night" });
  await touch({ resourceType: "order_doc", resourceId: "41", relation: "owner", subjectType: "shift", subjectId: "night" });
  assert.equal(await authorized({ subjectType: "user", subjectId: "piper-night", permission: "cancel", resourceType: "order_doc", resourceId: "41" }), true);
  assert.equal(await authorized({ subjectType: "user", subjectId: "piper-night", permission: "cancel", resourceType: "order_doc", resourceId: "42" }), false);
});

test("fail closed: a dead SpiceDB denies", async () => {
  // simulate outage by pointing at a closed port for this call:
  process.env.SPICEDB_ENDPOINT = "localhost:59999";
  const { authorized: fresh } = await import(`../src/authz.js?cb=${Date.now()}`);
  assert.equal(await fresh({ subjectType: "user", subjectId: "p", permission: "cancel", resourceType: "order_doc", resourceId: "41" }), false);
});
```

## Step 5.4 — The Verification

```bash
docker compose up -d spicedb && npx tsx scripts/seed-authz.mjs && npm test
# outage drill:
docker compose stop spicedb && npm test 2>&1 | grep "fail closed"   # passes — denies
docker compose start spicedb
```

Expected: both checks in test 1 behave as tabled; the outage test denies (and your gate records `authz_unavailable` when wired through Part 6's audit).

**Troubleshooting:** `UNAUTHENTICATED` → token mismatch between compose and `SPICEDB_TOKEN`. `write failed: NOT_FOUND` on relationships → schema not yet written; run `ensureSchema()` first (order matters). Latency surprises → you are creating a new gRPC client per call; create one (module scope) — the `langchain-spicedb` source notes the same asyncio loop-binding pitfall in Python.

---

## Deep Dive & Reference — Part 5

**Pre-filter vs post-filter (the retrieval decision):** pre-filter = `LookupResources` for the subject's authorized IDs *before* the vector search — unauthorized content is never retrieved (stronger, and cheaper when the authorized set is small relative to the corpus). Post-filter = retrieve, then filter per document — better when users can access most documents. The `langchain-spicedb` package ships both as `SpiceDBPreFilterRetriever` and `SpiceDBAuthFilter` (a LangChain `Runnable` reading `config["configurable"]["subject_id"]`), plus `SpiceDBPermissionTool` so the agent can check before acting — useful for *planning*, while the gate's check makes it *enforceable*.

**Consistency, honestly labeled:** `minimize_latency` trades freshness for speed — fine for the gate's deny-mostly posture, wrong for read-after-write UIs. When a relationship write must be visible to the next check (e.g. the approver's grant immediately before execution), pass the zedtoken from the write into the check's consistency block, or accept `fully_consistent` for that one call and measure the latency.

**The two-body test (from Chapter 7):** for each tool, name the two bodies a bad call must get past — here: gate policy verdict + SpiceDB check, and behind both, per-tool DB roles with row-level security. If you cannot name two, you have a single point of failure wearing a uniform.

**Identity underneath:** production wires Keycloak (or your IdP) so every agent runs as its own service account with short-lived tokens; subjects in SpiceDB then match real identities, audits name the acting agent unambiguously, and revocation is one credential away. Never let an agent ride its creator's session; keep each agent's permissions a strict subset of its owner's.

| Layer | Answers | Fails as |
|---|---|---|
| gate policy (Part 1–2) | is this call shape/limit legal? | bad call blocked |
| SpiceDB (Part 5) | may this subject touch this resource? | bad call blocked (2nd body) |
| DB roles + RLS (Part 4) | what can the connection physically do? | damage capped |

*Next: Part 6 — approval lanes and the hash-chained audit log.*
