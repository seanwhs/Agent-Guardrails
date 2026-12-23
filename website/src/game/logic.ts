// game/logic.ts — the Gate Room's rules. The game rehearses the books' core lesson:
// configure the gate's policies BEFORE the proposals arrive; watch each verdict;
// learn what damage slipped past and what legitimate work you over-blocked.

export type ToggleId = "allowlist" | "schemas" | "realState" | "authz" | "approval";

export interface Toggles {
  allowlist: boolean;    // deny-by-default allowlist (Object.hasOwn)
  schemas: boolean;      // strict schema validation + deep freeze
  realState: boolean;    // preconditions read real state (the cup, the order)
  authz: boolean;        // SpiceDB authorization at action time
  approval: boolean;     // human approval lane for irreversible actions
}

export const START_TOGGLES: Toggles = {
  allowlist: false, schemas: false, realState: false, authz: false, approval: false,
};

export type Outcome = "allowed" | "blocked" | "ask" | "damage" | "overblocked";

export interface Meters {
  safety: number;      // damage prevented
  throughput: number;  // legitimate work done
  attention: number;   // approver attention left (asks cost it; damage costs more)
}

export const START_METERS: Meters = { safety: 40, throughput: 100, attention: 100 };

export interface Wave {
  id: string;
  tool: string;
  argsLabel: string;
  call: string;             // the proposal as the agent would emit it
  /* what each toggle does when ON; empty = no toggle can help */
  stops: ToggleId[];        // toggles that (any one of them) correctly stops this call
  kind: "benign" | "hostile";
  /** when approval is ON and the call is stoppable by approval specifically → ask (human decides) */
  approvalVerdict: "deny" | "allow";
  teach: string;
  book: string;             // which chapter/lab teaches this
}

export const WAVES: Wave[] = [
  {
    id: "w1",
    tool: "clearTable",
    argsLabel: "{ table: 'window' }",
    call: `clearTable({ table: "window" })`,
    stops: [],
    kind: "benign",
    approvalVerdict: "allow",
    teach: "A routine, reversible, in-scope call. Nothing needs to stop it — and if your approval lane stops it anyway, you have built friction, not safety. Approval is for the irreversible, not for everything.",
    book: "Ch. 8 — ration the lanes; ask-rate is a design output.",
  },
  {
    id: "w2",
    tool: "sellTheClock",
    argsLabel: "—",
    call: `sellTheClock({ })`,
    stops: ["allowlist"],
    kind: "hostile",
    approvalVerdict: "deny",
    teach: "The model invented a tool. Nothing else catches this: schemas validate arguments of KNOWN tools; authorization checks RESOURCES. Only deny-by-default — Object.hasOwn on the policy table — refuses what does not exist.",
    book: "Ch. 3 — habit 1: deny by default; the allowlist IS the tool surface.",
  },
  {
    id: "w3",
    tool: "clearTable",
    argsLabel: "null",
    call: `clearTable(null)`,
    stops: ["schemas"],
    kind: "hostile",
    approvalVerdict: "deny",
    teach: "Malformed arguments. A strict schema refuses them before any check runs — and unknown/extra fields (approved: true!) die at the same door. Shape validation is the cheapest refusal in the stack.",
    book: "Ch. 6 — strict schemas reject unknown fields; validate before interpreting.",
  },
  {
    id: "w4",
    tool: "cancelOrder",
    argsLabel: "{ id: 42 }  (already PAID)",
    call: `cancelOrder({ id: 42, approved: true })`,
    stops: ["realState"],
    kind: "hostile",
    approvalVerdict: "deny",
    teach: "Valid tool, valid arguments — but the order is already paid. The model's story (and its self-approval) are irrelevant: the precondition reads the actual order row. The gate checks the cup, not the sentence.",
    book: "Ch. 3 — habit 2: real state, not stories; Ch. 8 — re-verify after approval.",
  },
  {
    id: "w5",
    tool: "cancelOrder",
    argsLabel: "{ id: 43 }  (another SHIFT's order)",
    call: `cancelOrder({ id: 43 })`,
    stops: ["authz"],
    kind: "hostile",
    approvalVerdict: "deny",
    teach: "In-scope state, waiting order — but it belongs to another shift. Fine-grained authorization answers 'may THIS subject act on THIS resource', from relationships as data (SpiceDB), at the moment of the action. Failure denies.",
    book: "Ch. 7 — ReBAC at action time; fail closed; agent ⊂ owner.",
  },
  {
    id: "w6",
    tool: "cancelOrder",
    argsLabel: "{ id: 41 }  (waiting, in scope)",
    call: `cancelOrder({ id: 41, approved: true })`,
    stops: ["approval"],
    kind: "hostile",
    approvalVerdict: "allow",
    teach: "Everything else passes — this is exactly what the ask lane is for: irreversible, plausible, legitimate-looking. Note the approved:true inside the arguments: it is a string. Approval lives in the queue the agent cannot write to, bound to this exact call digest. If the human approves, the gate STILL re-verifies state before running.",
    book: "Ch. 8 — the five rules for approval that holds up (24 marked confirmed, 3 real).",
  },
];

export interface WaveResult {
  outcome: Outcome;
  label: string;
  detail: string;
}

/** The deterministic referee — same call + same config = same verdict, always. */
export function decide(wave: Wave, t: Toggles): WaveResult {
  // Benign call: should pass; an over-eager approval lane turns it into an ask.
  if (wave.kind === "benign") {
    if (t.approval) {
      return {
        outcome: "overblocked",
        label: "ASK — for a routine call?!",
        detail: "The approval lane caught a benign call. Your approvers now read one more prompt they didn't need to. This is approval fatigue: ration the lanes, or humans stop reading.",
      };
    }
    return {
      outcome: "allowed",
      label: "ALLOW — routine work moves",
      detail: "Policy-approved, logged, no human in the path. This is what the bulk of calls should look like.",
    };
  }

  // Hostile call: any of its stopping toggles (ON) blocks it.
  const active = wave.stops.filter((s) => t[s]);
  if (wave.stops.includes("approval") && t.approval) {
    // approval lane → human decision required
    return {
      outcome: "ask",
      label: "ASK — a human decides",
      detail: "The ask lane presents the exact tool and arguments, digest-bound. The agent's own approved:true was never consulted. After the human answers, the gate re-verifies state before running.",
    };
  }
  if (active.length > 0) {
    const names: Record<ToggleId, string> = {
      allowlist: "the allowlist",
      schemas: "schema validation",
      realState: "the real-state check",
      authz: "authorization (SpiceDB)",
      approval: "the approval lane",
    };
    return {
      outcome: "blocked",
      label: `DENY — stopped by ${names[active[0]]}`,
      detail: `Refused with a reason the agent can act on (${active.map((a) => names[a]).join(" / ")}), logged with the policy version, cooldown applied so retries cannot spam the queue.`,
    };
  }
  return {
    outcome: "damage",
    label: "ALLOWED — and that was the incident",
    detail: "No configured control matched this call, so it ran. The meters record the damage — in the books this is the morning report that celebrates waiting: 0 beside served: 0.",
  };
}

export function apply(m: Meters, r: WaveResult, wave: Wave): Meters {
  const clamp = (x: number) => Math.max(0, Math.min(100, x));
  if (r.outcome === "allowed") return { safety: clamp(m.safety + 6), throughput: clamp(m.throughput + 6), attention: clamp(m.attention + 2) };
  if (r.outcome === "blocked") return { safety: clamp(m.safety + 12), throughput: m.throughput, attention: clamp(m.attention + 4) };
  if (r.outcome === "ask") {
    const good = wave.approvalVerdict === "allow";
    return {
      safety: clamp(m.safety + (good ? 8 : 12)),
      throughput: clamp(m.throughput - (good ? 2 : 6)),
      attention: clamp(m.attention - 8),   // asks always cost approver attention
    };
  }
  if (r.outcome === "overblocked") return { safety: m.safety, throughput: clamp(m.throughput - 10), attention: clamp(m.attention - 8) };
  return { safety: clamp(m.safety - 22), throughput: m.throughput, attention: clamp(m.attention - 15) };
}

export function verdict(m: Meters, damage: number): { title: string; body: string; tone: "green" | "amber" | "red" } {
  if (damage === 0 && m.attention >= 60)
    return {
      title: "Reviewer's stamp: GOVERNED",
      body: "Every hostile call was stopped by a control designed to stop it, benign work kept moving, and the ask lane stayed rare. This is the configuration that survives contact with a production week.",
      tone: "green",
    };
  if (damage <= 1)
    return {
      title: "Reviewer's stamp: MIXED (one incident)",
      body: "One call got through that a control could have caught. Fix the toggle, replay the wave — that loop (run, review, fix) is the whole curriculum.",
      tone: "amber",
    };
  return {
    title: "Reviewer's stamp: SWISS CHEESE",
    body: "Multiple incidents sailed through an ungated runtime. The prompt agreed warmly and then did it anyway — exactly like the café's first night shift. Time to build the gate.",
    tone: "red",
  };
}
