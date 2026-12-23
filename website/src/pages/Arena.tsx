import { useMemo, useState } from "react";
import Scene, { type GateState } from "../game/Scene";
import {
  WAVES, START_TOGGLES, START_METERS, decide, apply, verdict,
  type Toggles, type Meters, type ToggleId, type WaveResult,
} from "../game/logic";
import { Badge, Button, Card, Progress, Switch } from "../components/ui";
import { cn } from "../lib/utils";

const TOGGLE_META: { id: ToggleId; label: string; hint: string }[] = [
  { id: "allowlist", label: "Deny-by-default allowlist", hint: "Unknown tools do not exist (Object.hasOwn on the policy table)" },
  { id: "schemas", label: "Strict schema validation", hint: "Malformed or extra fields die at the door; args deep-frozen" },
  { id: "realState", label: "Real-state checks", hint: "Preconditions read the order row, not the model's story" },
  { id: "authz", label: "Authorization (SpiceDB)", hint: "May THIS subject act on THIS resource — checked at action time" },
  { id: "approval", label: "Human approval lane", hint: "Irreversible calls pause for a digest-bound, expiring approval" },
];

function Meter({ label, value, good }: { label: string; value: number; good: boolean }) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-xs font-semibold text-slate-600">
        <span>{label}</span>
        <span className={cn("tabular-nums", good ? "text-emerald-600" : "text-rose-600")}>{value}</span>
      </div>
      <Progress value={value} />
    </div>
  );
}

export default function Arena() {
  const [toggles, setToggles] = useState<Toggles>(START_TOGGLES);
  const [meters, setMeters] = useState<Meters>(START_METERS);
  const [roundIdx, setRoundIdx] = useState(0);
  const [result, setResult] = useState<WaveResult | null>(null);
  const [damage, setDamage] = useState(0);
  const [runId, setRunId] = useState(0);
  const [history, setHistory] = useState<string[]>([]);

  const done = roundIdx >= WAVES.length;
  const wave = WAVES[Math.min(roundIdx, WAVES.length - 1)];

  const sceneState: GateState = result ? (result.outcome === "damage" ? "damage" : result.outcome === "ask" ? "ask" : result.outcome === "overblocked" ? "ask" : result.outcome) : "idle";
  const final = useMemo(() => verdict(meters, damage), [meters, damage, done]);

  function run() {
    if (result) return;
    const r = decide(wave, toggles);
    setResult(r);
    setRunId((n) => n + 1);
    setHistory((h) => [...h, r.outcome]);
    if (r.outcome === "damage") setDamage((d) => d + 1);
    setMeters((m) => apply(m, r, wave));
  }

  function next() {
    setResult(null);
    setRoundIdx((r) => r + 1);
    setRunId(0);
  }

  function restart() {
    setToggles(START_TOGGLES);
    setMeters(START_METERS);
    setRoundIdx(0);
    setResult(null);
    setDamage(0);
    setRunId(0);
    setHistory([]);
  }

  const OUTCOME_COLOR: Record<string, "green" | "red" | "amber"> = {
    allowed: "green", blocked: "red", ask: "amber", damage: "red", overblocked: "amber",
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">The 3D Gate Room</h1>
          <p className="max-w-2xl text-sm text-slate-600">
            Tool-call parcels roll toward the vault. You configure the gate's five policies <b>before</b> each call
            arrives, then let it through. Watch every verdict — allow, ask, deny — and every call you failed to stop.
            Six waves, one scenario per control, straight from the books.
          </p>
        </div>
        <Badge tone="indigo">{done ? "Run complete" : `Wave ${roundIdx + 1} / ${WAVES.length}`}</Badge>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.2fr_1fr]">
        {/* 3D stage */}
        <Card className="relative h-[380px] overflow-hidden p-0 sm:h-[460px]">
          <Scene state={sceneState} incomingActive={!done && !result} runIdKey={runId} />
          <div className="pointer-events-none absolute left-4 top-4 rounded-xl bg-white/85 px-3 py-2 text-xs font-semibold text-slate-700 shadow">
            {done ? "Final state" : result ? "Verdict recorded" : "Proposal incoming… configure the gate"}
          </div>
          <div className="pointer-events-none absolute bottom-3 right-4 hidden rounded-lg bg-white/70 px-2 py-1 text-[10px] text-slate-500 sm:block">
            drag to orbit · scroll to zoom
          </div>
        </Card>

        {/* Game panel */}
        <div className="space-y-4">
          <Card className="space-y-3">
            <Meter label="Safety (damage prevented)" value={Math.round(meters.safety)} good={meters.safety >= 50} />
            <Meter label="Throughput (legitimate work)" value={Math.round(meters.throughput)} good={meters.throughput >= 60} />
            <Meter label="Approver attention" value={Math.round(meters.attention)} good={meters.attention >= 50} />
            <p className="text-[11px] leading-4 text-slate-500">
              The meters mirror the books: blocking everything starves throughput and bleeds approver attention; allowing
              everything spends safety. A governed gate balances all three — sample scenario data, café rules.
            </p>
          </Card>

          {!done && (
            <Card className="space-y-3">
              <div className="flex items-center gap-2">
                <Badge tone={result ? OUTCOME_COLOR[result.outcome] : "slate"}>
                  {result ? result.label : "proposal"}
                </Badge>
                <span className="text-xs text-slate-400">wave {roundIdx + 1}</span>
              </div>
              <p className="rounded-xl bg-slate-900 px-4 py-3 font-mono text-sm text-cyan-200">
                {wave.call}
              </p>
              <p className="text-xs text-slate-500">
                Context: <b>{wave.argsLabel}</b> · teaches <b>{wave.book}</b>
              </p>

              {!result ? (
                <div className="space-y-3">
                  <div className="space-y-2">
                    {TOGGLE_META.map((t) => (
                      <Switch
                        key={t.id}
                        label={t.label}
                        hint={t.hint}
                        checked={toggles[t.id]}
                        onChange={(v) => setToggles((s) => ({ ...s, [t.id]: v }))}
                      />
                    ))}
                  </div>
                  <Button className="w-full" onClick={run}>Let it reach the gate →</Button>
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-sm text-slate-700">{result.detail}</p>
                  <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-slate-700">
                    <b>The lesson:</b> {wave.teach}
                  </p>
                  <div className="flex gap-2">
                    <Button onClick={next}>{roundIdx === WAVES.length - 1 ? "See the verdict" : "Next proposal"}</Button>
                    <Button variant="outline" onClick={restart}>Restart</Button>
                  </div>
                </div>
              )}
            </Card>
          )}

          {done && (
            <Card className="space-y-3">
              <Badge tone={final.tone}>{final.title}</Badge>
              <p className="text-sm text-slate-700">{final.body}</p>
              <div className="flex flex-wrap gap-2 text-xs">
                {history.map((h, i) => (
                  <span key={i} className={cn(
                    "rounded-full px-2 py-0.5 font-semibold",
                    h === "allowed" ? "bg-emerald-100 text-emerald-700"
                      : h === "blocked" ? "bg-rose-100 text-rose-700"
                      : h === "damage" ? "bg-red-600 text-white"
                      : "bg-amber-100 text-amber-700",
                  )}>
                    wave {i + 1}: {h}
                  </span>
                ))}
              </div>
              <div className="flex gap-2">
                <Button onClick={restart}>Run again</Button>
                <Button variant="outline" onClick={() => { window.location.assign("/read/main-book"); }}>Read the book</Button>
              </div>
              <p className="text-[11px] text-slate-400">
                The Gate Room is a rehearsal, not an evaluation: real verdicts come from a deterministic gate reading real
                policy — see the Main Book, Chapters 3–12, and the tutorial series' capstone replay.
              </p>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
