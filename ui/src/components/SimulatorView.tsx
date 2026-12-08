import { useQuery } from "@tanstack/react-query";
import { ChevronRight, FlaskConical, Save, X } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { runSimulator, saveSimulatorRun } from "../api";
import { m } from "../paraglide/messages.js";
import { listProjectsQuery } from "../queries/projects";
import {
  curvePoints,
  DEFAULT_FORM,
  localStamp,
  parseForm,
  validNode,
  type SimDesign,
  type SimField,
  type SimForm,
  type SimInput,
  type SimPlan,
  type SimResult,
} from "../simulator";
import { Badge, Button, Input, Spinner } from "./ui";

const SELECT_CLASS =
  "h-9 w-full rounded-lg border border-transparent bg-neu px-2.5 text-sm text-text shadow-neu-raised-sm focus:border-primary";
const INPUT_CLASS = "h-9 rounded-lg border-transparent bg-neu px-2.5 text-sm tabular-nums shadow-neu-inset";

const FIELD_LABELS: Record<SimField, () => string> = {
  meanDiff: m.sim_mean_diff,
  sd: m.sim_sd,
  corr: m.sim_corr,
  alpha: m.sim_alpha,
  power: m.sim_power,
  dropout: m.sim_dropout,
  reps: m.sim_reps,
  seed: m.sim_seed,
  nMax: m.sim_n_max,
};

const DESIGNS: { value: SimDesign; label: () => string }[] = [
  { value: "ancova2", label: m.sim_design_ancova2 },
  { value: "ttest2", label: m.sim_design_ttest2 },
  { value: "paired", label: m.sim_design_paired },
];

const CITABLE = ["mean_diff", "sd", "corr"] as const;
const CITABLE_LABELS: Record<(typeof CITABLE)[number], () => string> = {
  mean_diff: m.sim_mean_diff,
  sd: m.sim_sd,
  corr: m.sim_corr,
};

export function SimulatorPopup({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div
      className="fixed inset-0 z-100 bg-modal-backdrop"
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={m.sim_title()}
        className="absolute inset-x-6 top-10 bottom-6 overflow-hidden rounded-3xl bg-neu shadow-modal"
      >
        <SimulatorView onClose={onClose} />
      </div>
    </div>
  );
}

export function SimulatorView({ onClose }: { onClose?: () => void }) {
  const [form, setForm] = useState<SimForm>(DEFAULT_FORM);
  const [badField, setBadField] = useState<SimField | null>(null);
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [ran, setRan] = useState<{ input: SimInput; result: SimResult } | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const set = (field: keyof SimForm) => (value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
    setBadField(null);
  };

  async function run() {
    const parsed = parseForm(form);
    if ("field" in parsed) {
      setBadField(parsed.field);
      if (["reps", "seed", "nMax"].includes(parsed.field)) setShowAdvanced(true);
      return;
    }
    setRunning(true);
    setRunError(null);
    try {
      const response = await runSimulator(parsed.input);
      setRan({ input: parsed.input, result: response.result });
    } catch (error) {
      setRunError(error instanceof Error ? error.message : String(error));
    } finally {
      setRunning(false);
    }
  }

  const field = (key: SimField, extra?: ReactNode) => (
    <label className="flex flex-col gap-1 text-sm">
      <span className="text-subtext">{FIELD_LABELS[key]()}</span>
      <Input
        inputMode="decimal"
        className={`${INPUT_CLASS} ${badField === key ? "border-accent-red" : ""}`}
        value={form[key]}
        aria-invalid={badField === key}
        onChange={(e) => set(key)(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") void run(); }}
      />
      {extra}
    </label>
  );

  return (
    <div className="simulator-view flex h-full min-h-0 flex-col bg-neu">
      <header className="flex shrink-0 items-start gap-4 px-6 pt-5 pb-4">
        <div className="min-w-0 flex-1">
          <h1 className="m-0 flex items-center gap-2 text-2xl">
            <FlaskConical size={20} className="text-primary" />
            {m.sim_title()}
          </h1>
          <p className="mt-0.5 mb-0 text-sm text-subtext">{m.sim_subtitle()}</p>
        </div>
        {onClose && (
          <Button variant="neu" className="size-10 rounded-full px-0" aria-label={m.sim_close()} title={m.sim_close()} onClick={onClose}>
            <X size={16} />
          </Button>
        )}
      </header>
      <div className="flex min-h-0 flex-1 gap-5 overflow-hidden px-6 pb-6">
        <form
          className="flex w-72 shrink-0 flex-col gap-3 overflow-y-auto rounded-2xl bg-neu p-4 shadow-neu-raised"
          onSubmit={(e) => { e.preventDefault(); void run(); }}
        >
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-subtext">{m.sim_design()}</span>
            <select className={SELECT_CLASS} value={form.design} onChange={(e) => set("design")(e.target.value)}>
              {DESIGNS.map((d) => <option key={d.value} value={d.value}>{d.label()}</option>)}
            </select>
          </label>
          {field("meanDiff", <span className="text-xs text-muted">{m.sim_mean_diff_hint()}</span>)}
          {field("sd")}
          {form.design !== "ttest2" && field("corr")}
          <div className="grid grid-cols-2 gap-3">
            {field("alpha")}
            {field("power")}
          </div>
          {field("dropout")}
          <button
            type="button"
            className="flex items-center gap-1 self-start text-sm text-subtext [&:hover]:text-text"
            aria-expanded={showAdvanced}
            onClick={() => setShowAdvanced(!showAdvanced)}
          >
            <ChevronRight size={14} className={`transition-transform duration-120 ${showAdvanced ? "rotate-90" : ""}`} />
            {m.sim_advanced()}
          </button>
          {showAdvanced && (
            <div className="grid grid-cols-2 gap-3">
              {field("reps")}
              {field("seed")}
              {field("nMax")}
            </div>
          )}
          {badField && <p className="m-0 text-xs text-accent-red">{m.sim_bad_field({ field: FIELD_LABELS[badField]() })}</p>}
          <Button type="submit" variant="neu-primary" className="mt-1 rounded-xl" disabled={running}>
            {running && <Spinner />}
            {m.sim_run()}
          </Button>
          {runError && <p className="m-0 text-xs text-accent-red">{m.sim_failed({ error: runError })}</p>}
        </form>
        <section className="min-w-0 flex-1 overflow-y-auto pe-1">
          {ran ? <Results input={ran.input} result={ran.result} /> : (
            <div className="flex h-full items-center justify-center p-8 text-center text-sm text-subtext">{m.sim_empty()}</div>
          )}
        </section>
      </div>
    </div>
  );
}

function fmt(value: number, digits = 2) {
  return Number(value.toFixed(digits)).toString();
}

function PlanCard({ title, plan, design, note }: { title: string; plan: SimPlan | null; design: SimDesign; note?: string }) {
  return (
    <div className="min-w-56 flex-1 rounded-2xl bg-neu px-5 py-4 shadow-neu-raised">
      <div className="text-sm text-subtext">{title}</div>
      {plan ? (
        <>
          <div className="mt-1 text-3xl font-semibold tabular-nums">
            {design === "paired" ? m.sim_people({ n: String(plan.n) }) : m.sim_per_group({ n: String(plan.n) })}
          </div>
          <div className="mt-1 text-sm tabular-nums text-text">
            {plan.recruit_per_group != null
              ? m.sim_recruit_groups({ n: String(plan.recruit_per_group), total: String(plan.recruit_total) })
              : m.sim_recruit({ total: String(plan.recruit_total) })}
          </div>
          <div className="mt-0.5 text-xs tabular-nums text-subtext">{m.sim_power_at({ power: fmt(plan.power, 3) })}</div>
        </>
      ) : (
        <div className="mt-2 text-sm text-accent-amber">{m.sim_not_reached()}</div>
      )}
      {note && <p className="mt-2 mb-0 text-xs leading-relaxed text-muted">{note}</p>}
    </div>
  );
}

function Results({ input, result }: { input: SimInput; result: SimResult }) {
  const target = input.power;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-subtext">
        <Badge size="small" variant="neu" className="text-accent-amber">{m.sim_badge()}</Badge>
        <span className="tabular-nums">{m.sim_effect_d({ d: fmt(result.effect_d) })}</span>
        <span className="tabular-nums">{`${result.effect_test_name} = ${fmt(result.effect_test, 3)}`}</span>
        {result.effect_adjusted != null && (
          <span className="tabular-nums">{m.sim_effect_adjusted({ d: fmt(result.effect_adjusted) })}</span>
        )}
      </div>
      <div className="flex flex-wrap gap-4">
        <PlanCard title={m.sim_simulated_title()} plan={result.simulated} design={result.design} note={m.sim_simulated_note({ reps: String(input.reps), seed: String(input.seed) })} />
        <PlanCard
          title={m.sim_formula_title()}
          plan={result.analytic}
          design={result.design}
          note={result.design === "ancova2" ? m.sim_formula_note_ancova() : m.sim_formula_note()}
        />
      </div>
      <PowerChart result={result} target={target} />
      <Sensitivity result={result} />
      <SaveRun input={input} />
    </div>
  );
}

function PowerChart({ result, target }: { result: SimResult; target: number }) {
  const box = { width: 560, height: 180 };
  const points = useMemo(() => curvePoints(result.curve, box), [result.curve]);
  if (!points.length) return null;
  const first = result.curve[0].n;
  const last = result.curve[result.curve.length - 1].n;
  const span = Math.max(1, last - first);
  const targetY = (1 - target) * box.height;
  const needed = result.simulated?.n;
  const neededX = needed != null ? ((needed - first) / span) * box.width : null;
  const rows = result.curve.filter((p, i) => p.n % 5 === 0 || i === 0 || p.n === needed);
  return (
    <div className="rounded-2xl bg-neu px-5 py-4 shadow-neu-raised">
      <div className="mb-2 text-sm font-medium">{m.sim_curve_title()}</div>
      <svg viewBox={`-30 -8 ${box.width + 40} ${box.height + 30}`} className="w-full text-subtext" role="img" aria-label={m.sim_curve_title()}>
        <line x1={0} y1={box.height} x2={box.width} y2={box.height} stroke="currentColor" strokeOpacity={0.3} />
        <line x1={0} y1={0} x2={0} y2={box.height} stroke="currentColor" strokeOpacity={0.3} />
        {[0, 0.5, 1].map((v) => (
          <text key={v} x={-6} y={(1 - v) * box.height + 4} textAnchor="end" fontSize={11} fill="currentColor">{v}</text>
        ))}
        <line x1={0} y1={targetY} x2={box.width} y2={targetY} stroke="currentColor" strokeDasharray="4 4" strokeOpacity={0.6} />
        <text x={box.width} y={targetY - 4} textAnchor="end" fontSize={11} fill="currentColor">{m.sim_curve_target({ power: fmt(target) })}</text>
        {neededX != null && (
          <line x1={neededX} y1={0} x2={neededX} y2={box.height} className="text-primary" stroke="currentColor" strokeOpacity={0.5} />
        )}
        <polyline
          points={points.map((p) => `${p.x},${p.y}`).join(" ")}
          fill="none"
          className="text-primary"
          stroke="currentColor"
          strokeWidth={2}
        />
        <text x={0} y={box.height + 16} fontSize={11} fill="currentColor">{first}</text>
        <text x={box.width} y={box.height + 16} textAnchor="end" fontSize={11} fill="currentColor">{last}</text>
        <text x={box.width / 2} y={box.height + 16} textAnchor="middle" fontSize={11} fill="currentColor">{m.sim_curve_axis()}</text>
      </svg>
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer text-subtext">{m.sim_curve_table()}</summary>
        <table className="mt-2 border-collapse text-sm tabular-nums">
          <thead>
            <tr className="border-b border-border text-xs text-subtext">
              <th className="py-1 pe-6 text-start font-medium">{m.sim_curve_axis()}</th>
              <th className="py-1 text-start font-medium">{m.sim_table_power()}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.n} className={`border-b border-border-muted last:border-b-0 ${p.n === needed ? "font-semibold text-primary" : ""}`}>
                <td className="py-0.5 pe-6">{p.n}</td>
                <td className="py-0.5">{fmt(p.smoothed, 3)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

function Sensitivity({ result }: { result: SimResult }) {
  return (
    <div className="rounded-2xl bg-neu px-5 py-4 shadow-neu-raised">
      <div className="mb-2 text-sm font-medium">{m.sim_sensitivity_title()}</div>
      <table className="w-full border-collapse text-sm tabular-nums">
        <thead>
          <tr className="border-b border-border text-xs text-subtext">
            <th className="py-1 pe-3 text-start font-medium">{m.sim_sensitivity_effect()}</th>
            <th className="py-1 pe-3 text-start font-medium">{m.sim_mean_diff()}</th>
            <th className="py-1 pe-3 text-start font-medium">{m.sim_simulated_title()}</th>
            <th className="py-1 text-start font-medium">{m.sim_formula_title()}</th>
          </tr>
        </thead>
        <tbody>
          {result.sensitivity.map((s) => (
            <tr key={s.scale} className={`border-b border-border-muted last:border-b-0 ${s.scale === 1 ? "font-semibold" : ""}`}>
              <td className="py-1 pe-3">{m.sim_sensitivity_scale({ scale: fmt(s.scale) })}</td>
              <td className="py-1 pe-3">{fmt(s.mean_diff, 3)}</td>
              <td className="py-1 pe-3">{s.simulated_n ?? "—"}</td>
              <td className="py-1">{s.analytic_n ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SaveRun({ input }: { input: SimInput }) {
  const projects = useQuery(listProjectsQuery());
  const list = projects.data ?? [];
  const [projectId, setProjectId] = useState("");
  const [node, setNode] = useState("baseline");
  const [refs, setRefs] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const chosen = projectId || list[0]?.id || "";
  const citable = CITABLE.filter((key) => key !== "corr" || input.design !== "ttest2");

  async function save() {
    if (!chosen || !validNode(node)) return;
    setSaving(true);
    setError(null);
    setSaved(null);
    try {
      const filled = Object.fromEntries(Object.entries(refs).filter(([key, v]) => v.trim() && citable.includes(key as never)));
      const response = await saveSimulatorRun(chosen, { node, input, refs: filled, created: localStamp(new Date()) });
      setSaved(response.relative);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-2xl bg-neu px-5 py-4 shadow-neu-raised">
      <div className="mb-1 text-sm font-medium">{m.sim_save_title()}</div>
      <p className="mt-0 mb-3 text-xs leading-relaxed text-subtext">{m.sim_save_hint()}</p>
      {list.length === 0 ? (
        <p className="m-0 text-sm text-subtext">{m.sim_no_projects()}</p>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-subtext">{m.sim_save_project()}</span>
              <select className={SELECT_CLASS} value={chosen} onChange={(e) => setProjectId(e.target.value)}>
                {list.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-subtext">{m.sim_save_node()}</span>
              <Input
                className={`${INPUT_CLASS} ${node && !validNode(node) ? "border-accent-red" : ""}`}
                value={node}
                onChange={(e) => { setNode(e.target.value); setSaved(null); }}
              />
              <span className="text-xs text-muted">{m.sim_save_node_hint()}</span>
            </label>
          </div>
          <div className="text-sm text-subtext">{m.sim_save_refs()}</div>
          <div className="grid grid-cols-3 gap-3">
            {citable.map((key) => (
              <label key={key} className="flex flex-col gap-1 text-xs">
                <span className="text-muted">{CITABLE_LABELS[key]()}</span>
                <Input
                  className={INPUT_CLASS}
                  value={refs[key] ?? ""}
                  placeholder="ref_id"
                  onChange={(e) => setRefs((current) => ({ ...current, [key]: e.target.value }))}
                />
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="neu-primary" className="rounded-xl" disabled={saving || !validNode(node)} onClick={() => void save()}>
              {saving ? <Spinner /> : <Save size={14} />}
              {m.sim_save()}
            </Button>
            {saved && <span className="text-sm text-accent-green">{m.sim_saved({ path: saved })}</span>}
            {error && <span className="text-sm text-accent-red">{m.sim_save_failed({ error })}</span>}
          </div>
        </div>
      )}
    </div>
  );
}
