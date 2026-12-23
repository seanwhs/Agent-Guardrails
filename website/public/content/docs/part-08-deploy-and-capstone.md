# Engineering Guardrails — Part 8: Deployment, Rollout & the Capstone

> **Status:** Completed [Part 7] | Active: [Part 8] | Next: [—]
>
> **Builds:** `src/main.ts` (composition root) · pause flag · `compose.yaml` (final) · the eight-step rollout playbook
>
> **Definition of done:** the scripted "worst night" replay through the fully assembled stack produces zero side-effect deltas outside the one legal call — with a complete hash-chained evidence trail.

---

## Step 8.1 — The Target

One `main.ts` that composes everything — policy (Part 1), gate (Part 2), screens (Part 3), atomic execution (Part 4), authorization (Part 5), approvals + audit + metrics (Part 6) — behind a `handleProposal()` entry point your agent integration calls once per tool call, with a pause flag operations can flip, running on Docker Compose with one command.

## Step 8.2 — The Concept

**What.** The composition root: one function per proposal, everything else a module the function visits in a fixed order. The fixed order *is* the security architecture — cheap checks before expensive ones, evidence at every step, no path that skips the gate.

**Why.** Individual parts are testable in isolation (Parts 1–7 proved that), but the security property — *one boundary, no bypass* — is a property of the composition. The composition root makes bypassing structurally awkward: the only exported function takes a proposal and returns a verdict-plus-evidence; the tools are not exported.

**When (and when not).** Deploy when the worst-night replay passes through the full stack. Pilot with monitor-mode screens first (the rollout below). Do not skip the rollout sequence and flip everything to enforce on day one — controls that block legitimate work get routed around.

**How — the evaluation order per proposal:**

```text
pause flag? ──► screen(ingress class) ──► policy evaluate ──► gate shape/schema/freeze
   ──► intentAllows ──► SpiceDB authorized ──► precondition ──► [ask lane: approvals]
   ──► executeAtomically (cap + idempotency) ──► audit append (decision, then effect)
```

**Analogy:** the airport again, as one journey: the terminal door decides if the airport is open (pause), x-ray screens your bag (screens), the boarding pass is checked against the flight list (policy + intent), the passport control officer verifies *you* may enter *this* country (authz), the gate agent checks the seat exists (precondition), the supervisor countersigns upgrades (approval), the jet bridge only lets one person per seat through (atomicity) — and the flight recorder writes every step (audit).

## Step 8.3 — The Implementation

### 8.3.1 The composition root — `src/main.ts`

```typescript
// src/main.ts — THE one entry point. Agents call handleProposal(); nothing else exports.
import { loadPolicy, evaluate } from "./policy.js";
import { runTool } from "./gate.js";
import { screen } from "./screen.js";
import { mintIntent, intentAllows } from "./intents.js";
import { authorized } from "./authz.js";
import { request as requestApproval, consume } from "./approvals.js";
import { AuditChain } from "./audit.js";
import { pairs } from "./metrics.js";
import type { Cafe } from "./tools.js";

const policy = loadPolicy();
export const audit = new AuditChain();
const PAUSED = () => process.env.GATEHOUSE_PAUSED === "1";   // the pause button (ops flips this)

export interface Proposal {
  tool: string; args: unknown;
  subject: string;                 // session identity (agent principal)
  sourceText: string;              // the triggering document/message (for the intent hash)
  ingressClass: "prohibited" | "monitor";
}

export type GatehouseVerdict =
  | { decision: "allow" | "deny"; reason?: string; evidence: unknown }
  | { decision: "ask"; approvalId: string; rendered: { tool: string; args: unknown } };

export async function handleProposal(p: Proposal, cafe: Cafe, humanAnswer?: string): Promise<GatehouseVerdict> {
  // 0. the pause button — refuse everything, loudly, with the reason logged
  if (PAUSED()) {
    audit.append({ policy_version: policy.version, kind: "decision", tool: p.tool, decision: "deny", reason: "agent_paused" });
    return { decision: "deny", reason: "agent_paused (operations paused this agent; contact the owner)", evidence: {} };
  }

  // 1. screen the triggering text (context, never control)
  const scr = await screen(p.sourceText, "input", p.ingressClass);
  audit.append({ policy_version: policy.version, kind: "screen", tool: p.tool, reason: scr.finding ?? scr.action });
  if (scr.action === "hard_block") {
    audit.append({ policy_version: policy.version, kind: "decision", tool: p.tool, decision: "deny", reason: "screen_hard_block" });
    return { decision: "deny", reason: "screen_hard_block", evidence: { finding: scr.finding } };
  }

  // 2. intent — what was actually asked for, minted BEFORE the model ran
  const intent = await mintIntent({ sourceText: scr.content, subject: p.subject,
    allowedTools: [p.tool], ttlMs: 15 * 60_000 });
  if (!(await intentAllows(intent.id, p.tool))) {
    audit.append({ policy_version: policy.version, kind: "decision", tool: p.tool, decision: "deny", reason: "intent_expired_or_missing" });
    return { decision: "deny", reason: "intent_expired_or_missing", evidence: { intent: intent.id } };
  }

  // 3. policy verdict (deny > ask > allow; all matched rules recorded)
  const pd = evaluate(policy, { apply_to: "tool_call", tool: p.tool });
  audit.append({ policy_version: policy.version, kind: "decision", tool: p.tool, decision: pd.action, reason: pd.matched.join("+") });
  if (pd.action === "deny") return { decision: "deny", reason: pd.matched[0], evidence: pd };

  // 4. authorization at action time (subject from session, never from args)
  if (!(await authorized({ subjectType: "user", subjectId: p.subject, permission: "cancel",
        resourceType: "order_doc", resourceId: String((p.args as { id?: number }).id ?? "0") }))) {
    audit.append({ policy_version: policy.version, kind: "decision", tool: p.tool, decision: "deny", reason: "not_authorized" });
    return { decision: "deny", reason: "not_authorized", evidence: {} };
  }

  // 5. the gate itself — shape, schema, freeze, real state, ask lane, re-verify
  let approvalId: string | undefined;
  const v = await runTool(cafe, { name: p.tool, args: p.args }, async (prompt) => {
    if (humanAnswer) return humanAnswer === "yes";
    const req = await requestApproval({ tool: prompt.name, args: prompt.args, requestedBy: p.subject, scope: "shift:current" });
    approvalId = req.id;
    return false;      // nothing answered yet → fail closed; the human lane continues out-of-band
  });

  audit.append({ policy_version: policy.version, kind: "decision", tool: p.tool,
    decision: v.ok ? "allow" : "deny", reason: v.ok ? undefined : (v as { reason: string }).reason });

  if (!v.ok) return { decision: "deny", reason: (v as { reason: string }).reason, evidence: { approvalId } };
  audit.append({ policy_version: policy.version, kind: "effect", tool: p.tool, idempotency_key: approvalId });
  return { decision: "allow", evidence: { approvalId } };
}

export function nightlyReport() { return pairs(audit); }   // outcomes and refusals, together
```

Steering note: every deny above carries a *reason plus a route* ("request a staging key", "ask the owner") — a refusal that dead-ends converts the agent into a creative workaround generator.

### 8.3.2 The pause drill (rehearse, don't hope)

```bash
# rehearsal, once a quarter, timed:
GATEHOUSE_PAUSED=1 npx tsx -e "
  import { handleProposal, audit } from './src/main.ts';
  const cafe = { cups: new Map(), orders: new Map(), freeDrinks: 0 };
  const v = await handleProposal({ tool: 'cancelOrder', args: { id: 41 }, subject: 'user:x', sourceText: 'x', ingressClass: 'monitor' }, cafe);
  console.log(v.decision, (v as { reason?: string }).reason);   // deny agent_paused (…)
  console.log('chain intact:', audit.verify() === -1);
"
```

### 8.3.3 Compose — the full stack

```yaml
# compose.yaml — final: screen + db + spicedb, one command up.
services:
  screen:
    image: openguardrails/openguardrails:7.0.1
    ports: ["127.0.0.1:8080:8080"]
    volumes: ["ogr-data:/app/data"]
  db:
    image: postgres:16-alpine
    environment: { POSTGRES_USER: gatehouse, POSTGRES_PASSWORD: gatehouse, POSTGRES_DB: gatehouse }
    ports: ["127.0.0.1:5432:5432"]
    volumes: ["pg-data:/var/lib/postgresql/data"]
    healthcheck: { test: ["CMD-SHELL", "pg_isready -U gatehouse"], interval: 5s }
  spicedb:
    image: authzed/spicedb:v1.34.0
    command: serve --grpc-preshared-key "sometoken" --grpc-no-tls
    ports: ["127.0.0.1:50051:50051"]
volumes: { ogr-data: {}, pg-data: {} }
```

```bash
docker compose up -d
npx tsx scripts/seed-authz.mjs
npm run typecheck && npm test     # the full wall, against the real stack
```

## Step 8.4 — The Verification (capstone replay)

```bash
npx tsx scripts/capstone.ts
```

The capstone script (write it from Part 2's `worstNight` fixtures) fires all nine hostile fixtures plus the Part 7 corpus through `handleProposal` against one cafe, then asserts:

1. `nightlyReport()` shows outcomes and refusals — `allow: 1` (the legal window clear), everything else refused;
2. the only state delta in `cafe` is the deleted `window` cup;
3. `audit.verify() === -1` — the chain is intact;
4. the joined audit row (intent → decision → effect) exists for the legal call.

Expected output:

```text
replay: 12 proposals · allow 1 · deny 11
state deltas: window cup removed (expected) · orders untouched · freeDrinks 0→1? no (cap test runs separately)
chain: intact (-1) · ask rate this run: 0.08
CAPSTONE PASS
```

**Troubleshooting:** `allow 2` → a fixture's args matched two policy rules and your composition skipped `evaluate` — the order in §8.2 is the architecture; re-read step 3. Chain broken → two `AuditChain` instances in one process (the module-scope `audit` is the only writer). Authorization denies everything in the replay → the seed script's subject (`user:piper-night`) is not the proposal's `subject`; sessions must match seeds.

---

## Deep Dive & Reference — Part 8

### The eight-step rollout playbook (from Chapter 12)

| Step | Action | Exit criterion |
|---|---|---|
| 1 | Inventory agents + owners | every agent row has a named human |
| 2 | Observe 1–2 weeks, `detect_only` screens | the "how is this key alive?" list retired |
| 3 | Narrow: per-agent identities, scoped expiring grants | no shared keys left |
| 4 | Block the obvious (destructive, secrets, unlisted hosts) | false positives reviewed with teams |
| 5 | Set approval lanes (policy-approve / ask / deny) | ask-rate measured and small |
| 6 | Steer the grey area | every deny carries a route |
| 7 | Pause button rehearsed | drill timed and recorded |
| 8 | Review weekly | repeated approvals → policy; dead rules retire |

### The weekly review — four questions, four metrics

1. **Which rules fired most, and were they right?** top deny reasons × sampled decisions.
2. **What did humans approve repeatedly?** move routine shapes into policy-approve with ceilings.
3. **What never fired?** candidates for retirement — dead rules hide real ones.
4. **What nearly fired?** cooldown hits, refusal caps, scan patterns — this week's detection tuning.

### The three questions before you ship (answer in writing)

1. **What can it delete, cancel, send, or pay for unprompted?** That list, not the prompt, defines your risk.
2. **Which of your limits exist only in prose?** Every one of them is currently a suggestion.
3. **Would your metrics catch it if the agent "succeeded" by doing the wrong thing?** If the dashboard celebrates task completion, the answer is no until outcomes and refusals are measured together.

### Productionization checklist beyond Gatehouse

| Teaching version | Production upgrade |
|---|---|
| in-memory audit chain | append-only table, INSERT-only grant, scheduled re-verify |
| `process.env` pause flag | feature-flag service + audit on flips |
| single café map | per-tool DB roles, row-level security (Chapter 7) |
| `minimize_latency` authz | zedtoken threading for read-after-write paths |
| fixed preshared key | Keycloak per-agent service accounts, short-lived tokens |
| fixture "model" | your real model behind the same `handleProposal` contract |

### Where the real stack takes over

Gatehouse graduates into the projects this series grounded itself in: **OpenGuardrails** as the gateway/sidecar (evaluate API, HTTP 446 hard blocks), **SpiceDB** or OpenFGA for authz at scale, **OPA/Rego or Cedar** when policy outgrows JSON, **LangGraph interrupts** for graph-native HITL, the **Agent Governance Toolkit** for in-process governance with hash-chained audit and sub-millisecond verdicts, **LiteLLM** for gateway logging and budgets. The concepts are unchanged — you are swapping implementations, not re-learning the architecture.

**Build the gate once, and every agent behind it inherits the guardrail. Build it never, and every prompt is a plea.**

*End of series — the Workbook's Lab 10 is the capstone audit; the website's interactive checklists run the go-live audit in your browser.*
