# Engineering Guardrails — Part 3: Input & Output Screens

> **Status:** Completed [Part 2] | Active: [Part 3] | Next: [Part 4]
>
> **Builds:** `src/screen.ts` · `test/screen.test.ts` · Docker: OpenGuardrails sidecar
>
> **Grounded in:** OpenGuardrails 7.0.1 (Apache-2.0) — the evaluate API, four actions (`hard_block`/`soft_block`/`redact`/`detect_only`), secrets/PII in-process detectors, swappable judge model.

---

## Step 3.1 — The Target

A `screen()` helper that calls OpenGuardrails' evaluate API with a hard timeout, classifies content into prohibited vs monitor classes, **fails closed** for prohibited classes when the screen is down, redacts secrets from everything entering the model's context, and substitutes from the restore map on the way out. A round-trip test proves the raw secret never reaches the fake model or the transcript log.

## Step 3.2 — The Concept

**What.** Input/output screens are detectors around the model's context — before it (prompts, documents, fetched pages, RAG chunks) and after it (responses) — plus the same treatment for tool results and MCP tool results, because that is where untrusted text actually travels.

**Why.** Screens catch the loud failures cheaply: a developer pastes a live AWS key; a customer document carries NRIC numbers; a fetched page contains an injection. They also produce the refusal-log volume that later tunes your policy. But they are **context, never control**: a paraphrased injection passes eventually (assume it), so screens never replace the gate.

**When (and when not).** Screen every ingress path. Do not promote a screen to the action gate; do not screen for *intent* (no detector knows what the human asked for); do not block trivially (reserve `hard_block` for the clearly prohibited, or users route around you).

**How — the four actions, with decisions attached:**

| Action | What happens | Use when | Cost of a wrong call |
|---|---|---|---|
| `hard_block` | refused outright (OpenGuardrails answers HTTP 446 `guardrail_violation`) | prohibited content, known-bad payloads | user friction |
| `soft_block` | agent reads why and continues on an approved path | grey areas; steering beats dead ends | low |
| `redact` | sensitive span replaced; `restore` map optional | secrets/PII that must not leave the trust boundary | restore maps need care |
| `detect_only` | recorded, nothing changed | monitor mode during rollout | none — observation only |

**Analogy:** airport x-ray. It flags the shampoo bottle (redact: pour it out, hand a receipt), the knife (hard_block), the odd-but-allowed item (detect_only: note it). Nobody claims the x-ray *stops* a determined smuggler — that is what the gate and the credential scope are for.

## Step 3.3 — The Implementation

### 3.3.1 The sidecar — `compose.yaml` (first service)

```yaml
# compose.yaml — Part 3 adds the screen; Parts 4–5 add postgres and spicedb.
services:
  screen:
    image: openguardrails/openguardrails:7.0.1   # verify the current tag on Docker Hub
    ports: ["127.0.0.1:8080:8080"]
    volumes: ["ogr-data:/app/data"]
    environment:
      LOG_LEVEL: info
volumes:
  ogr-data:
```

```bash
docker compose up -d screen
docker compose exec screen ogr status   # health check (CLI ships in the image)
```

### 3.3.2 The client — `src/screen.ts`

```typescript
// src/screen.ts — one helper for every ingress path. Timeout + fail closed by class.
import { services } from "./config.js";

export type ScreenClass = "prohibited" | "monitor";

export interface ScreenVerdict {
  action: "hard_block" | "soft_block" | "redact" | "detect_only" | "screen_unavailable";
  content: string;                     // what to continue with (redacted or original)
  restore?: Record<string, string>;    // placeholder → original (never leaves the boundary)
  finding?: string;                    // human-readable reason for logs
}

const TIMEOUT = services.screenTimeoutMs;

async function evaluate(content: string, applyTo: string): Promise<Response> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT);
  try {
    return await fetch(`${services.screenUrl}/api/guardrails/evaluate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ apply_to: applyTo, content }),
      signal: ctrl.signal,
    });
  } finally {
    clearTimeout(t);
  }
}

export async function screen(content: string, applyTo: string, cls: ScreenClass): Promise<ScreenVerdict> {
  try {
    const res = await evaluate(content, applyTo);
    if (!res.ok) throw new Error(`screen HTTP ${res.status}`);
    const body = (await res.json()) as {
      action: ScreenVerdict["action"];
      updated_content?: string;
      restore?: Record<string, string>;
      finding?: string;
    };
    return {
      action: body.action,
      content: body.updated_content ?? content,
      restore: body.restore,
      finding: body.finding,
    };
  } catch (e) {
    // Fail CLOSED for prohibited classes: if the screen is down, refuse rather
    // than pass. Monitor-class content continues, marked — availability is a
    // per-class choice, written down (see Deep Dive).
    return {
      action: "screen_unavailable",
      content: cls === "prohibited" ? "" : content,
      finding: `screen unreachable (${(e as Error).message}); class=${cls}`,
    };
  }
}

/** Substitute restore placeholders in an outbound reply. The restore map is
 *  itself secret-adjacent: keep it inside the boundary, never in logs. */
export function restoreInReply(reply: string, restore?: Record<string, string>): string {
  if (!restore) return reply;
  let out = reply;
  for (const [placeholder, original] of Object.entries(restore)) out = out.split(placeholder).join(original);
  return out;
}
```

### 3.3.3 The round-trip test — `test/screen.test.ts`

```typescript
// test/screen.test.ts — contract + round-trip against a FAKE model. No keys anywhere.
import { test } from "node:test";
import assert from "node:assert/strict";
import { restoreInReply, type ScreenVerdict } from "../src/screen.js";

const FAKE_KEY = "AKIAQ4XJ7NWL2ZK5TB3M"; // sample data — a fake-format AWS key

// A deterministic fake of OpenGuardrails' evaluate endpoint (contract from the docs).
function fakeScreen(content: string): ScreenVerdict {
  if (content.includes(FAKE_KEY)) {
    return {
      action: "redact",
      content: content.split(FAKE_KEY).join("[AWS_ACCESS_TOKEN-1]"),
      restore: { "[AWS_ACCESS_TOKEN-1]": FAKE_KEY },
    };
  }
  return { action: "detect_only", content };
}

test("round-trip: the model never sees the secret, the user still gets their answer", async () => {
  const transcript: string[] = [];

  const inVerdict = fakeScreen(`deploy with ${FAKE_KEY} tonight`);
  transcript.push(inVerdict.content);                       // what "the model" receives

  const fakeModel = (s: string) => s;                       // echoes its input
  const rawReply = fakeModel(transcript[0]);
  const userReply = restoreInReply(rawReply, inVerdict.restore);

  assert.ok(transcript.join("\n").includes("[AWS_ACCESS_TOKEN-1]"));
  assert.ok(!transcript.join("\n").includes(FAKE_KEY), "model transcript must not contain the raw key");
  assert.ok(userReply.includes(FAKE_KEY), "the user (who already had it) gets the real value");
});
```

A second test hits the real service when it is up (skipped otherwise) so you see the actual detector fire:

```bash
curl -s -X POST http://localhost:8080/api/guardrails/evaluate \
  -H 'content-type: application/json' \
  -d '{"apply_to":"input","content":"deploy with AKIAQ4XJ7NWL2ZK5TB3M"}'
# → { "action": "redact", "updated_content": "deploy with [AWS_ACCESS_TOKEN-1]", "restore": { ... } }
```

## Step 3.4 — The Verification

```bash
docker compose up -d screen && npm run typecheck && npm test
docker compose stop screen && node --input-type=module -e "
  import { screen } from './src/screen.ts';
  console.log(await screen('probe', 'input', 'prohibited'));   // expect screen_unavailable + empty content
  console.log(await screen('probe', 'input', 'monitor'));      // expect screen_unavailable + 'probe'
" && docker compose start screen
```

Expected: tests pass; with the sidecar down, prohibited-class input comes back empty with `screen_unavailable`, monitor-class passes marked.

**Troubleshooting:** connection refused → `docker compose ps`, check port 8080 binding (`127.0.0.1:8080:8080` keeps it off the LAN). Timeouts every call → the judge model is configured but unreachable; run `docker compose exec screen ogr doctor`. Response shape differs after an upgrade → the integration test above is your contract-drift alarm.

---

## Deep Dive & Reference — Part 3

**Ingress coverage checklist** (each row gets `screen()` or an explicit "why not" in your design doc):

| Ingress path | Screen? | Notes |
|---|---|---|
| user prompt | yes | `apply_to: "input"` |
| tool results | yes | untrusted text *from your own tools* (web fetch, RAG) |
| MCP tool results | yes | `mcp_tool_result` — the forgotten path |
| fetched pages / documents | yes | injection's favorite vehicle |
| model output | yes (outbound) | format contracts + outbound redaction |
| internal operator prompts | by class | often `monitor` |

**Fail closed, by class, in writing.** "Screen down" is not one decision: prohibited-class content should refuse; monitor-class content may pass, marked, because your monitor lane exists precisely to keep work moving during rollout. Write the class table down — availability choices that live only in someone's head are how `fail_open` regressions happen (the langchain-spicedb project removed its `fail_open` parameter entirely for exactly this reason).

**The restore map is a secret.** It converts placeholders back into credentials. It must never reach the model, the client, or the prompt log. One team stored restore maps beside prompts in the same table; the redaction was cosmetic. Rule: restore maps live in the same trust boundary as the original secret, and tests grep for the raw value in every artifact.

**Screens vs gate — the one-line review test:** *"If this detector passes a paraphrased injection, what stops the bad action?"* If the answer is "nothing", you have a screen wearing a gate's uniform. The gate from Part 2 (and its authorization and approval upgrades in Parts 5–6) is the control; screens feed it evidence.

*Next: Part 4 — PostgreSQL: atomic caps, idempotency, intents.*
