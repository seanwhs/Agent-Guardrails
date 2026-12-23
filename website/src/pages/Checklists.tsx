import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Circle, RotateCcw } from "lucide-react";
import { Badge, Button, Card, Progress, Tabs, TabsContent, TabsList, TabsTrigger } from "../components/ui";
import { cn } from "../lib/utils";

/* The interactive checklists mirror the suite: the gate review (Workbook Lab 3)
   and the fourteen-row go-live audit (Workbook Lab 10). Progress is saved in
   localStorage under a stable key per list. */

interface Checklist {
  id: string;
  title: string;
  intro: string;
  items: { id: string; text: string; hint?: string }[];
}

const CHECKLISTS: Checklist[] = [
  {
    id: "gate-review",
    title: "Gate review (Workbook Lab 3)",
    intro: "Before any gate code ships, walk the four habits line by line. Based on Chapters 3 and 6 of the Main Book.",
    items: [
      { id: "g1", text: "Every model-initiated action passes exactly ONE boundary function", hint: "Two gates = no gate. Tools are policy entries, not free functions." },
      { id: "g2", text: "Deny by default — unknown tools refused via Object.hasOwn (never truthy lookup)" },
      { id: "g3", text: "Strict schemas reject unknown fields; arguments deep-frozen after validation" },
      { id: "g4", text: "Preconditions read real state — the database row, not the model's narrative" },
      { id: "g5", text: "Scope derives from session, shift, and caller — never from model arguments" },
      { id: "g6", text: "Approval callback defaults to false and re-verifies state after the yes" },
      { id: "g7", text: "Cooldowns and refusal caps active on deny/ask paths" },
      { id: "g8", text: "Every verdict returns a reason the agent can act on — steer, don't dead-end" },
      { id: "g9", text: "The brick test exists: a gate that denies everything FAILS the suite" },
    ],
  },
  {
    id: "go-live",
    title: "Go-live audit (Workbook Lab 10)",
    intro: "The master checklist before a pilot touches a real user's morning. Mark every row; cite the chapter that owns each fix.",
    items: [
      { id: "l1", text: "Agent inventory complete; every agent has a named human owner" },
      { id: "l2", text: "Policies versioned, schema-validated, replay-tested" },
      { id: "l3", text: "Gate: deny-by-default, schema-strict, frozen args, re-verified approvals" },
      { id: "l4", text: "Screens cover every ingress path; fail closed by class; timeouts set" },
      { id: "l5", text: "Authorization checked at action time; fail closed on errors" },
      { id: "l6", text: "Approvals recorded outside the agent's write path; digest-bound; expiring" },
      { id: "l7", text: "Caps enforced by the database; idempotency keys persisted pre-effect" },
      { id: "l8", text: "Audit chain appends every verdict and effect; tamper tests pass" },
      { id: "l9", text: "Metrics pair outcomes with refusals; ask-rate measured" },
      { id: "l10", text: "Cooldowns and refusal caps active on every ask/deny path" },
      { id: "l11", text: "Pause button exists, is tested, has an owner" },
      { id: "l12", text: "Secrets: per-agent identities, scoped credentials, no shared keys" },
      { id: "l13", text: "Rollout rung named (monitor → narrow → enforce) with dates" },
      { id: "l14", text: "The three ship questions answered in writing" },
    ],
  },
];

const KEY = "gatehouse-checklists-v1";

type State = Record<string, string[]>;

function load(): State {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") as State;
  } catch {
    return {};
  }
}

export default function Checklists() {
  const [state, setState] = useState<State>(load);

  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(state));
  }, [state]);

  function toggle(listId: string, itemId: string) {
    setState((s) => {
      const cur = s[listId] ?? [];
      return { ...s, [listId]: cur.includes(itemId) ? cur.filter((x) => x !== itemId) : [...cur, itemId] };
    });
  }
  function reset(listId: string) {
    setState((s) => ({ ...s, [listId]: [] }));
  }

  const totals = useMemo(
    () =>
      CHECKLISTS.map((c) => ({
        id: c.id,
        done: (state[c.id] ?? []).length,
        total: c.items.length,
      })),
    [state],
  );
  const grand = totals.reduce((a, t) => ({ done: a.done + t.done, total: a.total + t.total }), { done: 0, total: 0 });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Interactive checklists</h1>
          <p className="text-sm text-slate-600">
            The workbook's audits, runnable in the browser. Progress saves locally on this device.
          </p>
        </div>
        <Badge tone={grand.done === grand.total ? "green" : "indigo"}>
          {grand.done}/{grand.total} across all lists
        </Badge>
      </div>

      <Card>
        <div className="flex items-center justify-between text-sm font-semibold text-slate-600">
          <span>Overall progress</span>
          <span className="tabular-nums">{grand.total ? Math.round((grand.done / grand.total) * 100) : 0}%</span>
        </div>
        <Progress className="mt-2" value={grand.total ? (grand.done / grand.total) * 100 : 0} />
      </Card>

      <Tabs defaultValue={CHECKLISTS[0].id}>
        <TabsList>
          {CHECKLISTS.map((c) => (
            <TabsTrigger key={c.id} value={c.id}>
              {c.title.split(" (")[0]} {(state[c.id]?.length ?? 0) > 0 ? `· ${state[c.id].length}/${c.items.length}` : ""}
            </TabsTrigger>
          ))}
        </TabsList>

        {CHECKLISTS.map((c) => {
          const done = state[c.id] ?? [];
          return (
            <TabsContent key={c.id} value={c.id}>
              <Card className="space-y-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">{c.title}</h2>
                  <p className="mt-1 text-sm text-slate-600">{c.intro}</p>
                </div>
                <div className="flex items-center gap-3">
                  <Progress value={(done.length / c.items.length) * 100} className="flex-1" />
                  <span className="text-xs font-semibold tabular-nums text-slate-500">{done.length}/{c.items.length}</span>
                  <Button size="sm" variant="ghost" onClick={() => reset(c.id)} aria-label={`Reset ${c.title}`}>
                    <RotateCcw size={14} /> Reset
                  </Button>
                </div>
                <ul className="space-y-1.5">
                  {c.items.map((it) => {
                    const checked = done.includes(it.id);
                    return (
                      <li key={it.id}>
                        <button
                          onClick={() => toggle(c.id, it.id)}
                          aria-pressed={checked}
                          className={cn(
                            "flex w-full items-start gap-3 rounded-xl border px-4 py-3 text-left text-sm transition",
                            checked ? "border-emerald-300 bg-emerald-50/70" : "border-slate-200 bg-white hover:border-cyan-300",
                          )}
                        >
                          {checked ? <CheckCircle2 className="mt-0.5 shrink-0 text-emerald-600" size={18} /> : <Circle className="mt-0.5 shrink-0 text-slate-300" size={18} />}
                          <span>
                            <span className={cn(checked ? "text-slate-500 line-through" : "text-slate-800")}>{it.text}</span>
                            {it.hint && <span className="block text-xs text-slate-400">{it.hint}</span>}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
                <p className="text-xs text-slate-400">
                  Audit rule from Lab 10: for every unchecked row that blocks your go-live, cite the chapter that owns the fix.
                </p>
              </Card>
            </TabsContent>
          );
        })}
      </Tabs>
    </div>
  );
}
