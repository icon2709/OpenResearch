/** Research simulator: form handling and chart math. The numbers themselves
 * come from the app (`src/local/simulator.rs`). */

export type SimDesign = "ancova2" | "ttest2" | "paired";

export interface SimInput {
  design: SimDesign;
  mean_diff: number;
  sd: number;
  corr: number;
  alpha: number;
  power: number;
  dropout: number;
  reps: number;
  seed: number;
  n_max: number;
}

export interface SimPlan {
  n: number;
  total: number;
  power: number;
  recruit_per_group: number | null;
  recruit_total: number;
}

export interface SimCurvePoint {
  n: number;
  power: number;
  smoothed: number;
}

export interface SimSensitivity {
  scale: number;
  mean_diff: number;
  analytic_n: number | null;
  simulated_n: number | null;
}

export interface SimResult {
  design: SimDesign;
  effect_d: number;
  effect_test: number;
  effect_test_name: "d" | "dz" | "f";
  effect_adjusted: number | null;
  analytic: SimPlan | null;
  simulated: SimPlan | null;
  curve: SimCurvePoint[];
  sensitivity: SimSensitivity[];
}

/** What the person types; numbers stay text until they press run. Dropout is a percentage. */
export interface SimForm {
  design: SimDesign;
  meanDiff: string;
  sd: string;
  corr: string;
  alpha: string;
  power: string;
  dropout: string;
  reps: string;
  seed: string;
  nMax: string;
}

export type SimField = Exclude<keyof SimForm, "design">;

export const DEFAULT_FORM: SimForm = {
  design: "ancova2",
  meanDiff: "",
  sd: "",
  corr: "0.7",
  alpha: "0.05",
  power: "0.8",
  dropout: "15",
  reps: "2000",
  seed: "20261208",
  nMax: "500",
};

/** The simulator's input, or the first field that cannot be used. The app
 * checks the same ranges again. */
export function parseForm(form: SimForm): { input: SimInput } | { field: SimField } {
  const num = (text: string) => (text.trim() === "" ? NaN : Number(text));
  const usesCorr = form.design !== "ttest2";
  const values = {
    meanDiff: num(form.meanDiff),
    sd: num(form.sd),
    corr: usesCorr ? num(form.corr) : 0,
    alpha: num(form.alpha),
    power: num(form.power),
    dropout: num(form.dropout),
    reps: num(form.reps),
    seed: num(form.seed),
    nMax: num(form.nMax),
  };
  const checks: [SimField, boolean][] = [
    ["meanDiff", Number.isFinite(values.meanDiff) && values.meanDiff !== 0],
    ["sd", values.sd > 0],
    ["corr", values.corr > -1 && values.corr < 1],
    ["alpha", values.alpha > 0 && values.alpha <= 0.5],
    ["power", values.power > 0 && values.power < 1],
    ["dropout", values.dropout >= 0 && values.dropout <= 90],
    ["reps", Number.isInteger(values.reps) && values.reps >= 100 && values.reps <= 20000],
    ["seed", Number.isSafeInteger(values.seed) && values.seed >= 0],
    ["nMax", Number.isInteger(values.nMax) && values.nMax >= 4 && values.nMax <= 2000],
  ];
  const bad = checks.find(([, ok]) => !ok);
  if (bad) return { field: bad[0] };
  return {
    input: {
      design: form.design,
      mean_diff: values.meanDiff,
      sd: values.sd,
      corr: values.corr,
      alpha: values.alpha,
      power: values.power,
      dropout: values.dropout / 100,
      reps: values.reps,
      seed: values.seed,
      n_max: values.nMax,
    },
  };
}

/** Run names as the research pack writes experiment nodes: `baseline`, `lit-smd054`. */
export function validNode(name: string): boolean {
  return /^[a-z0-9][a-z0-9-]{0,63}$/.test(name);
}

/** `YYYY-MM-DDTHH:MM:SS` on the person's own clock, as `sim_record.py` writes it. */
export function localStamp(now: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}T${two(now.getHours())}:${two(now.getMinutes())}:${two(now.getSeconds())}`;
}

/** Chart coordinates: people across, power (0 to 1) up. */
export function curvePoints(curve: SimCurvePoint[], box: { width: number; height: number }) {
  if (!curve.length) return [];
  const first = curve[0].n;
  const span = Math.max(1, curve[curve.length - 1].n - first);
  const round = (v: number) => Math.round(v * 100) / 100;
  return curve.map((p) => ({
    x: round(((p.n - first) / span) * box.width),
    y: round((1 - p.smoothed) * box.height),
  }));
}
