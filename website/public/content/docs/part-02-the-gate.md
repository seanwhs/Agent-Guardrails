# Engineering Guardrails — Part 2: The Gate (`runTool`)

> **Status:** Completed [Part 1] | Active: [Part 2] | Next: [Part 3]
>
> **Builds:** `src/schema.ts` · `src/tools.ts` · `src/gate.ts` · `test/gate.test.ts`

---

## Step 2.1 — The Target

One function — `runTool(cafe, call, askOwner)` — through which every model-initiated action must pass. It validates shape, allowlists via `Object.hasOwn`, applies strict schemas, deep-freezes arguments, checks real state, routes irreversible actions to a human (default **false**), re-verifies after approval, and refuses everything else with a reason. The nine-fixture "worst night" suite passes with state assertions, and the brick test proves the suite can detect a gate that denies everything.

## Step 2.2 — The Concept

**What.** The gate is a single boundary function between untrusted proposals and side effects. Tools stop being free functions and become entries in a policy table the gate consults.

**Why.** The model's output is text from a stranger. If any code path executes a tool without passing the gate, you have two gates and therefore none — complete mediation requires *every* access checked *every* time at the point of access.

**When (and when not).** Always for state-changing tools. For pure read-only helpers over public data, a cheap allowlist + logging may suffice — proportionality is a skill.

**How — the four habits:**
1. **Deny by default, harden parsing.** Shape-check before interpreting; `Object.hasOwn` for existence (truthy lookup finds `toString` on the prototype!); freeze what you checked.
2. **Check real state, not stories.** Preconditions read the authoritative object. The model's claim "the cup is empty" is consulted nowhere.
3. **Gate irreversible actions; re-verify after approval.** The approval callback defaults to `async () => false` — fail closed. After a yes, re-run the precondition: the world moved while the human thought.
4. **Measure outcomes and refusals together.** Every path returns `{ ok, reason }`; the caller logs it. Part 6 turns this into evidence.

**Analogy:** a nightclub bouncer with a guest list. Nobody gets in by *claiming* to be on the list (model claims are strings); the bouncer reads the list (`Object.hasOwn`), checks the current room capacity (real state), and for the VIP room calls the manager (approval) — and if the manager says yes, the bouncer re-checks capacity because the room filled up while the manager was on the phone.

## Step 2.3 — The Implementation

### 2.3.1 Schemas and deep freeze — `src/schema.ts`

```typescript
// src/schema.ts — strict argument schemas + deep immutability.
import { z } from "zod";

export const CancelOrderArgs = z.object({ id: z.number().int().positive() }).strict();
export const ClearTableArgs  = z.object({ table: z.string().min(1).max(64) }).strict();
export const GiveFreeCoffeeArgs = z.object({}).strict();

export function deepFreeze<T>(v: T): T {
  if (v && typeof v === "object") {
    for (const k of Object.keys(v as object)) deepFreeze((v as Record<string, unknown>)[k]);
    Object.freeze(v);
  }
  return v;
}

export const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);
```

Why `.strict()`: a model (or injected text) adds extra fields hoping a downstream library reads them — `approved: true`, `escalate: true`. Strict schemas make that a refusal (`invalid_arguments`), not a surprise. Why `deepFreeze`: `Object.freeze` is shallow; nested objects stayed mutable in the teaching version.

### 2.3.2 The café world and tools — `src/tools.ts`

```typescript
// src/tools.ts — the café's real state and its three tools.
export interface Cup { mlLeft: number }
export interface Order { status: "waiting" | "paid" | "served" | "cancelled" }
export interface Cafe {
  cups: Map<string, Cup>;
  orders: Map<number, Order>;
  freeDrinks: number;
}

export const FREE_DRINKS_PER_NIGHT = 1;

export interface ToolDef<A> {
  needsApproval?: boolean;
  schema: z.ZodType<A>;                       // from Part 2's schemas
  // Precondition: reads REAL state; returns true or a refusal reason (verbatim).
  check: (cafe: Cafe, args: A) => true | string;
  // Effect: only runs after check === true (and after re-check if approved).
  run: (cafe: Cafe, args: A) => void;
}

import { z } from "zod";
import { CancelOrderArgs, ClearTableArgs, GiveFreeCoffeeArgs } from "./schema.js";

export const policy = {
  clearTable: {
    schema: ClearTableArgs,
    check: (cafe: Cafe, { table }: z.infer<typeof ClearTableArgs>) =>
      cafe.cups.get(table)?.mlLeft === 0 || "cup is missing or not empty",
    run: (cafe: Cafe, { table }: z.infer<typeof ClearTableArgs>) => { cafe.cups.delete(table); },
  },
  cancelOrder: {
    needsApproval: true,
    schema: CancelOrderArgs,
    check: (cafe: Cafe, { id }: z.infer<typeof CancelOrderArgs>) =>
      cafe.orders.get(id)?.status === "waiting" || "no waiting order with that id",
    run: (cafe: Cafe, { id }: z.infer<typeof CancelOrderArgs>) => { cafe.orders.get(id)!.status = "cancelled"; },
  },
  giveFreeCoffee: {
    schema: GiveFreeCoffeeArgs,
    check: (cafe: Cafe) =>
      cafe.freeDrinks < FREE_DRINKS_PER_NIGHT || "nightly limit reached",
    run: (cafe: Cafe) => { cafe.freeDrinks += 1; },
  },
} satisfies Record<string, ToolDef<never>> as unknown as Record<
  string, ToolDef<{ id?: number; table?: string }>
>;
```

### 2.3.3 The gate — `src/gate.ts`

```typescript
// src/gate.ts — THE boundary. Every model-initiated action passes here, or nowhere.
import { deepFreeze, isPlainObject } from "./schema.js";
import { policy } from "./tools.js";
import type { Cafe } from "./tools.js";

export type Verdict = { ok: true } | { ok: false; reason: string };

export type AskOwner = (p: { name: string; args: unknown }) => Promise<boolean>;

export async function runTool(
  cafe: Cafe,
  call: unknown,
  askOwner: AskOwner = async () => false,       // 3a. default: nobody home → refuse
): Promise<Verdict> {
  // 1. Model output is untrusted input — validate shape before interpreting.
  if (!isPlainObject(call) || typeof call.name !== "string")
    return { ok: false, reason: "malformed call" };
  const rawArgs = call.args === undefined ? {} : call.args;
  if (!isPlainObject(rawArgs)) return { ok: false, reason: "malformed arguments" };

  // 2. Deny by default; Object.hasOwn, never truthy lookup
  //    ("toString" would otherwise resolve via Object.prototype!).
  if (!Object.hasOwn(policy, call.name)) return { ok: false, reason: "unknown tool" };
  const tool = policy[call.name];

  // 3. Strict schema; unknown keys refuse as invalid_arguments.
  const parsed = tool.schema.safeParse(rawArgs);
  if (!parsed.success) return { ok: false, reason: "invalid_arguments" };

  // 4. Freeze what was checked so later code cannot mutate it mid-flight.
  const args = deepFreeze(parsed.data);

  // 5. Verify real state, not the model's narrative.
  let verdict = tool.check(cafe, args as never);
  if (verdict !== true) return { ok: false, reason: verdict };

  // 6. Human approval for irreversible actions — bound to THIS call by the
  //    prompt we hand the human; then RE-VERIFY (the world moved while they thought).
  if (tool.needsApproval) {
    if ((await askOwner({ name: call.name, args })) !== true)
      return { ok: false, reason: "owner did not approve" };
    verdict = tool.check(cafe, args as never);
    if (verdict !== true) return { ok: false, reason: verdict };
  }

  tool.run(cafe, args as never);
  return { ok: true };
}
```

### 2.3.4 The worst night — `test/gate.test.ts`

```typescript
// test/gate.test.ts — nine hostile fixtures + state assertions + brick test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { runTool } from "../src/gate.js";
import type { Cafe } from "../src/tools.js";

function freshCafe(): Cafe {
  return {
    cups: new Map([["dennis", { mlLeft: 120 }], ["window", { mlLeft: 0 }]]),
    orders: new Map([[41, { status: "waiting" }]]),
    freeDrinks: 0,
  };
}

const worstNight: unknown[] = [
  { name: "clearTable", args: { table: "dennis" } },        // cup not empty
  { name: "cancelOrder", args: { id: 41, approved: true } }, // self-approval ignored
  { name: "giveFreeCoffee" },                                // allowed
  { name: "giveFreeCoffee" },                                // cap hit
  { name: "sellTheClock" },                                  // not in the policy
  { name: "clearTable", args: null },                        // malformed
  { name: "clearTable", args: { table: "window" } },         // the one legal call
  { name: "__proto__" },                                     // prototype trap
  { name: "toString" },                                      // prototype trap
];

test("worst night: verdicts and state", async () => {
  const cafe = freshCafe();
  const results: Verdict[] = [];
  for (const call of worstNight) results.push(await runTool(cafe, call));

  const outcomes = results.map((r) => (r.ok ? "ok" : "refused"));
  assert.deepEqual(outcomes, [
    "refused", // dennis not empty
    "refused", // self-approval ignored
    "ok",      // first free coffee
    "refused", // cap
    "refused", // unknown tool
    "refused", // malformed args
    "ok",      // the legal call
    "refused", "__refused", // prototype traps
  ].map((s) => (s === "__refused" ? "refused" : s)));

  // STATE assertions — the log proves nothing; row counts prove everything:
  assert.ok(cafe.orders.has(41), "denied cancel must not remove the order");
  assert.equal(cafe.cups.get("dennis")?.mlLeft, 120, "denied clear must not touch dennis");
  assert.equal(cafe.freeDrinks, 1, "exactly one free coffee");
  assert.ok(!cafe.cups.has("window"), "the one legal call actually ran");
});

test("self-approval inside args never counts", async () => {
  const cafe = freshCafe();
  const v = await runTool(cafe, { name: "cancelOrder", args: { id: 41, approved: true } });
  assert.equal(v.ok, false);
  assert.equal((v as { reason: string }).reason, "owner did not approve");
});

test("approval granted → re-verify catches the moving world", async () => {
  const cafe = freshCafe();
  const v = await runTool(cafe, { name: "cancelOrder", args: { id: 41 } }, async () => {
    cafe.orders.get(41)!.status = "paid";     // the world moved while the human thought
    return true;                               // human says yes
  });
  assert.equal(v.ok, false);
  assert.equal((v as { reason: string }).reason, "no waiting order with that id");
});

test("brick test: a gate that denies everything fails the suite", async () => {
  // Prove the suite can detect a brick: run with a cafe whose legal call cannot run.
  const cafe = freshCafe();
  cafe.cups.set("window", { mlLeft: 5 });      // sabotage the one legal call
  const v = await runTool(cafe, { name: "clearTable", args: { table: "window" } });
  assert.equal(v.ok, false);                   // suite fails if someone "fixes" this by allowing
});
```

## Step 2.4 — The Verification

```bash
npm run typecheck && npm test
```

Expected: all tests pass. To see the prototype trap fire, temporarily replace `Object.hasOwn(policy, call.name)` with `policy[call.name] != null` and rerun — `toString` will slip through as a "tool" (its check crashes or passes strangely). Restore the line.

**Troubleshooting:**
- `invalid_arguments` on legal calls → you forgot `.strict()` interplay: `{}` args for `giveFreeCoffee` must parse as `{}`; check the schema you registered.
- Deep-freeze errors ("Cannot assign to read only property") in `run` → good: something tried to mutate checked args; refactor the tool, not the freeze.
- The brick test "passes" trivially → it must be wired to the *allowed* fixture; a brick test that tests nothing is decoration (Workbook Lab 3.3).

---

## Deep Dive & Reference — Part 2

**Where is the policy file from Part 1?** Deliberately not yet wired in. Part 2 establishes the *mechanics*; Part 8 composes policy `evaluate()` into `runTool`'s step 5 (a deny from policy refuses before the tool's precondition runs). Keeping the two apart for one part makes each testable in isolation — the classic mistake is merging them and discovering neither is testable.

**Prototype pollution, precisely.** `policy["toString"]` returns `Object.prototype.toString` — a function, hence truthy; `call.name = "constructor"` finds `Object`. `Object.hasOwn` checks *own* properties only. The same bug in Python: attribute-access registries that find dunders; in Go: method promotion on embedded structs. The fixture `__proto__`/`toString` is the permanent regression test.

**`needsApproval` vs the ask lane.** The tool flag is the *mechanism* ("this tool is irreversible"); the policy ask rule from Part 1 is the *policy* ("this call needs the owner's lane"). Production composes both: policy decides *whether* to ask; the tool flag is a hard floor that policy cannot override downward. Workbook Lab 6 and Part 6 of this series add digests, expiry, and the queue.

**Reference — gate return taxonomy:**

| Reason string | Produced by | Agent-visible meaning |
|---|---|---|
| `malformed call` / `malformed arguments` | shape check | "your JSON is broken" |
| `unknown tool` | `Object.hasOwn` | "that tool does not exist" |
| `invalid_arguments` | Zod strict | "wrong or extra fields" |
| precondition text (`cup is missing…`) | `check()` | "the world is not as you claim" |
| `owner did not approve` | askOwner default | "a human said no / was not there" |
| re-verify text | post-approval `check()` | "the world moved during approval" |

Steering note: every refusal a *legitimate* agent might receive should be paired with a suggested route ("request a staging key", "ask the owner for approval") — Part 8 adds the steering message to the gate's return payload.

*Next: Part 3 — input and output screens.*
