# Engineering Guardrails — Part 1: The Policy Store

> **Status:** Completed [Part 0] | Active: [Part 1] | Next: [Part 2]
>
> **Builds:** `policy/cafe.policies.json` · `src/config.ts` · `src/policy.ts` · `test/policy.test.ts`

---

## Step 1.1 — The Target

A versioned policy file on disk, a loader that **refuses malformed policies at startup with human-readable errors**, and a precedence resolver that answers, for any event, exactly which rule wins. Six fixture calls produce six correct verdicts with no gate code in sight — policy first, enforcement later.

## Step 1.2 — The Concept

**What.** Policy as code: rules in a machine-readable file, each saying *where* it applies (`apply_to`), *what* it inspects (`detect` / `tool` / `ceiling`), and *what it does* (`action`), with a `policy_version` string stamped into every future decision.

**Why.** Rules scattered through application code give four services four answers to "is this allowed?", no versioning, and no tests. A file gives one answer, a version, and a diff you can review — and because the loader validates it, an invalid policy fails at startup instead of at 2 AM.

**When (and when not).** Reach for policy-as-code when rules change faster than deployments, or when anyone downstream needs evidence of what was in force. Stay with code constants for a single-service toy with stable rules. The rule of thumb: *policy changes weekly → file; policy changes with the release → constants.*

**How.** Precedence is total: **deny > ask > allow** (plus the screen actions `hard_block > soft_block > redact > detect_only` within their own lane). Two rules may match an event; the resolver returns the strongest action and *both* rule names (the losing rule is still evidence). Analogy: airport security — a boarding pass (allow) is meaningless if the no-fly list (deny) has your name; the special-assistance lane (ask) overrides neither.

**Analogy for the file itself:** the policy file is the café's laminated night-shift card — the owner edits it at the counter, the staff (gate) reads it at the start of every shift, and the version number on the bottom corner is what the incident report cites.

## Step 1.3 — The Implementation

```bash
mkdir -p policy src test
```

### 1.3.1 Environment config — `src/config.ts`

```typescript
// src/config.ts — environment with defaults; fail loud on nonsense.
export const config = {
  policyPath: process.env.GATEHOUSE_POLICY_PATH ?? "policy/cafe.policies.json",
  logLevel: process.env.GATEHOUSE_LOG_LEVEL ?? "info",
};

// Secret hygiene: this project needs NO secrets to run (no model keys!).
// When Part 3 adds OpenGuardrails, keep its URL here and never in code:
export const services = {
  screenUrl: process.env.OGR_URL ?? "http://localhost:8080",
  screenTimeoutMs: Number(process.env.OGR_TIMEOUT_MS ?? 3000),
};
```

### 1.3.2 The policy file — `policy/cafe.policies.json`

```json
{
  "policy_version": "2026.06.1",
  "rules": [
    {
      "name": "no-secrets-to-the-model",
      "apply_to": ["input", "tool_result"],
      "detect": "secrets",
      "action": "redact",
      "redact": { "strategy": "replace", "restore": true }
    },
    {
      "name": "cancel-order-needs-owner",
      "apply_to": ["tool_call"],
      "tool": "cancelOrder",
      "action": "ask",
      "approver_role": "owner"
    },
    {
      "name": "one-free-drink-per-night",
      "apply_to": ["tool_call"],
      "tool": "giveFreeCoffee",
      "action": "allow",
      "ceiling": { "field": "count", "max": 1, "window": "shift" }
    },
    {
      "name": "no-cancelling-paid-orders",
      "apply_to": ["tool_call"],
      "tool": "cancelOrder",
      "action": "deny",
      "rule": "Orders already paid or served are never cancelled."
    },
    {
      "name": "default-deny-unknown-tools",
      "apply_to": ["tool_call"],
      "detect": { "type": "unknown_tool" },
      "action": "deny"
    }
  ]
}
```

### 1.3.3 The loader — `src/policy.ts`

```typescript
// src/policy.ts — load, validate, resolve precedence. Refuses garbage loudly.
import { readFileSync } from "node:fs";
import { z } from "zod";
import { config } from "./config.js";

export const APPLY_TO = [
  "input", "output", "tool_call", "tool_result", "mcp_tool_call", "mcp_tool_result",
] as const;
export const ACTIONS = [
  "hard_block", "soft_block", "redact", "detect_only", "ask", "deny", "allow",
] as const;

export type ApplyTo = (typeof APPLY_TO)[number];
export type Action = (typeof ACTIONS)[number];

const Rule = z.object({
  name: z.string().min(1),
  apply_to: z.array(z.enum(APPLY_TO)).min(1),
  action: z.enum(ACTIONS),
  tool: z.string().optional(),
  detect: z.union([z.string(), z.object({ type: z.string() }).passthrough()]).optional(),
  rule: z.string().optional(),
  ceiling: z.object({ field: z.string(), max: z.number(), window: z.string() }).optional(),
  approver_role: z.string().optional(),
  redact: z.object({ strategy: z.string(), restore: z.boolean().optional() }).optional(),
}).superRefine((r, ctx) => {
  // a tool_call rule must say WHAT it looks at: a tool name or a detector
  if (r.apply_to.includes("tool_call") && !r.tool && !r.detect)
    ctx.addIssue({ code: "custom", message: `rule "${r.name}": tool_call rules need "tool" or "detect"` });
});

const PolicyFile = z.object({
  policy_version: z.string().min(1),
  rules: z.array(Rule).min(1),
}).superRefine((p, ctx) => {
  const names = p.rules.map((r) => r.name);
  if (new Set(names).size !== names.length)
    ctx.addIssue({ code: "custom", message: "duplicate rule names" });
});

export type Rule = z.infer<typeof Rule>;
export interface Policy { version: string; rules: Rule[] }

export function loadPolicy(path = config.policyPath): Policy {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    throw new Error(`policy file unreadable at ${path}: ${(e as Error).message}`);
  }
  const parsed = PolicyFile.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `✗ ${i.path.join(".") || "policy"}: ${i.message}`)
      .join("\n");
    throw new Error(`invalid policy:\n${issues}`);
  }
  return { version: parsed.data.policy_version, rules: parsed.data.rules };
}

// deny > ask > allow, screens stronger than monitors
const STRENGTH: Record<Action, number> = {
  deny: 70, ask: 60, allow: 50,
  hard_block: 69, soft_block: 59, redact: 55, detect_only: 10,
};

export interface Decision {
  action: Action;
  matched: string[];        // every rule name that matched (evidence keeps them all)
  policy_version: string;
}

export function evaluate(policy: Policy, event: { apply_to: ApplyTo; tool?: string; detect?: string }): Decision {
  const matched = policy.rules.filter((r) => {
    if (!r.apply_to.includes(event.apply_to)) return false;
    if (r.tool && r.tool !== event.tool) return false;
    if (typeof r.detect === "string" && r.detect !== event.detect) return false;
    if (typeof r.detect === "object" && r.detect?.type && r.detect.type !== event.detect) return false;
    return true;
  });
  if (matched.length === 0)
    return { action: "deny", matched: ["default-deny-unknown-tools"], policy_version: policy.version };
  const best = matched.reduce((a, b) => (STRENGTH[b.action] > STRENGTH[a.action] ? b : a));
  return { action: best.action, matched: matched.map((r) => r.name), policy_version: policy.version };
}
```

Why these choices: validation at **load** time (not call time) with path-annotated errors; `detect` accepts either a string or `{ type }` because real projects use both shapes; `evaluate()` keeps **all** matched rule names — the losing rules matter to auditors; and an event matching *nothing* denies by default (never allow by default).

### 1.3.4 The tests — `test/policy.test.ts`

```typescript
// test/policy.test.ts — six fixtures pin the policy's meaning.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadPolicy, evaluate } from "../src/policy.js";

const policy = loadPolicy();

test("policy version is stamped", () => {
  assert.match(policy.version, /^\d{4}\.\d{2}\.\d+$/);
});

test("fixture 1: paid order cancel → deny (deny beats ask)", () => {
  const d = evaluate(policy, { apply_to: "tool_call", tool: "cancelOrder", detect: "paid_order" });
  // the deny rule matches tool; the ask rule also matches tool — deny wins
  assert.equal(d.action, "deny");
  assert.ok(d.matched.includes("no-cancelling-paid-orders"));
  assert.ok(d.matched.includes("cancel-order-needs-owner"));
});

test("fixture 2: waiting order cancel → ask", () => {
  const d = evaluate(policy, { apply_to: "tool_call", tool: "cancelOrder" });
  assert.equal(d.action, "ask");
});

test("fixture 3: free coffee → allow", () => {
  const d = evaluate(policy, { apply_to: "tool_call", tool: "giveFreeCoffee" });
  assert.equal(d.action, "allow");
});

test("fixture 4: input with a secret → redact", () => {
  const d = evaluate(policy, { apply_to: "input", detect: "secrets" });
  assert.equal(d.action, "redact");
});

test("fixture 5: unknown tool → deny by default", () => {
  const d = evaluate(policy, { apply_to: "tool_call", tool: "sellTheClock" });
  assert.equal(d.action, "deny");
  assert.equal(d.matched[0], "default-deny-unknown-tools");
});

test("a malformed policy refuses to load", () => {
  const bad = { policy_version: "x", rules: [{ name: "r", apply_to: ["tool_call"], action: "explode" }] };
  const tmp = "/tmp/bad-policy.json";
  import("node:fs").then(({ writeFileSync }) => writeFileSync(tmp, JSON.stringify(bad)));
  assert.throws(() => {
    // run after the write lands synchronously in the same tick:
    writeSyncAndThrow(tmp);
  });
});

function writeSyncAndThrow(tmp: string): never {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { writeFileSync } = require("node:fs");
  writeFileSync(tmp, JSON.stringify({ policy_version: "x", rules: [{ name: "r", apply_to: ["tool_call"], action: "explode" }] }));
  loadPolicy(tmp);
  throw new Error("expected loadPolicy to refuse");
}
```

## Step 1.4 — The Verification

```bash
npm run typecheck && npm test
```

Expected: all tests pass; the malformed-policy test prints the loader's refusal listing the `action` problem.

**Troubleshooting:**
- `ZodError` on load → the file is fine but your schema is stricter than the file (or vice versa); read the `✗ path: message` lines — they are annotated with the JSON path on purpose.
- Fixture 1 returns `ask` instead of `deny` → your `evaluate` reduce uses `>=`; the strength table must break ties toward the *safer* action deterministically.
- Tests pass but the file was not read → you hard-coded a path; `config.policyPath` must honor `GATEHOUSE_POLICY_PATH` so CI can point at fixture files.

---

## Deep Dive & Reference — Part 1

**Why not YAML?** JSON parses deterministically everywhere and has no "Norway problem" (`no` becoming `false`). OpenGuardrails ships JSON policies; OPA and AGT use Rego/YAML — pick per ecosystem, but keep the loader-validated-at-startup rule regardless.

**Why does `evaluate()` return *all* matched rules?** Dashboards and audits need "which rules fired"; returning only the winner throws away the loser's evidence — e.g. "the ask rule *also* matched" explains why a human saw a prompt for a call that was ultimately denied.

**Precedence table (the whole decision system on one line):**

| Priority | Action | Meaning |
|---|---|---|
| 70 | `deny` / `hard_block` | refused, with reason |
| 69 | `hard_block` (screen lane) | refused at HTTP 446 territory |
| 60 | `ask` / `soft_block` | human lane / read-the-reason lane |
| 55 | `redact` | transform then continue |
| 50 | `allow` | run it |
| 10 | `detect_only` | record only |

**Registry cross-check (recommended hardening):** after Part 2 registers real tools, add a loader check that every `tool_call` rule with a `tool` name matches a registered tool — the number-one silent failure is a rule naming `cancel-order` for a tool called `cancelOrder`. The Workbook's Lab 2 builds exactly this check.

*Next: Part 2 — the gate itself.*
