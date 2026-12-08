//! Research simulator: sample size and power for common pre-research designs,
//! computed in the app with no AI, Python or network. It mirrors the research
//! pack's `power_calc.py` (G*Power formulas) and adds a seeded Monte Carlo run
//! of the actual analysis. Results are simulations, never study results.

use anyhow::{bail, Result};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Design {
    /// Two groups, pre and post; post ~ pre + group (ANCOVA).
    Ancova2,
    /// Two independent groups compared on one measure (t test).
    Ttest2,
    /// One group measured before and after (paired t test).
    Paired,
}

impl Design {
    fn groups(self) -> u32 {
        match self {
            Design::Paired => 1,
            _ => 2,
        }
    }
}

fn default_alpha() -> f64 {
    0.05
}
fn default_power() -> f64 {
    0.80
}
fn default_reps() -> u32 {
    2000
}
fn default_n_max() -> u32 {
    500
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SimInput {
    pub design: Design,
    /// Difference in means between groups (or before and after), in the
    /// measure's own unit.
    pub mean_diff: f64,
    /// Standard deviation of the measure.
    pub sd: f64,
    /// Correlation between pre and post (ancova2, paired).
    #[serde(default)]
    pub corr: f64,
    #[serde(default = "default_alpha")]
    pub alpha: f64,
    #[serde(default = "default_power")]
    pub power: f64,
    #[serde(default)]
    pub dropout: f64,
    #[serde(default = "default_reps")]
    pub reps: u32,
    pub seed: u64,
    #[serde(default = "default_n_max")]
    pub n_max: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Plan {
    /// People per group (pairs for `paired`).
    pub n: u32,
    pub total: u32,
    pub power: f64,
    pub recruit_per_group: Option<u32>,
    pub recruit_total: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct CurvePoint {
    pub n: u32,
    pub power: f64,
    pub smoothed: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Sensitivity {
    pub scale: f64,
    pub mean_diff: f64,
    pub analytic_n: Option<u32>,
    pub simulated_n: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SimResult {
    pub design: Design,
    /// Cohen's d = mean_diff / sd.
    pub effect_d: f64,
    /// The effect size the G*Power calculation uses: d, dz or f.
    pub effect_test: f64,
    pub effect_test_name: &'static str,
    /// ANCOVA only: d after adjusting for the pre value, d / sqrt(1 - r^2).
    pub effect_adjusted: Option<f64>,
    pub analytic: Option<Plan>,
    pub simulated: Option<Plan>,
    pub curve: Vec<CurvePoint>,
    pub sensitivity: Vec<Sensitivity>,
}

/// Effect-size multipliers for the sensitivity table.
const SCALES: [f64; 3] = [0.75, 1.0, 1.25];

pub fn run(input: &SimInput) -> Result<SimResult> {
    validate(input)?;
    let design = input.design;
    let d = input.mean_diff / input.sd;
    let (effect_test, effect_test_name) = test_effect(input, input.mean_diff);
    let effect_adjusted =
        (design == Design::Ancova2).then(|| d / (1.0 - input.corr * input.corr).sqrt());
    let curve = curve_for(input, input.mean_diff, 1.0);
    let simulated = first_reaching(&curve, input.power).map(|(n, p)| plan(input, n, p));
    let analytic = analytic_n(input, input.mean_diff).map(|n| {
        let power = analytic_power(input, input.mean_diff, n);
        plan(input, n, power)
    });
    let sensitivity = SCALES
        .iter()
        .map(|&scale| {
            let mean_diff = input.mean_diff * scale;
            let simulated_n = if scale == 1.0 {
                simulated.as_ref().map(|p| p.n)
            } else {
                first_reaching(&curve_for(input, mean_diff, scale), input.power).map(|(n, _)| n)
            };
            Sensitivity {
                scale,
                mean_diff,
                analytic_n: analytic_n(input, mean_diff),
                simulated_n,
            }
        })
        .collect();
    Ok(SimResult {
        design,
        effect_d: d,
        effect_test,
        effect_test_name,
        effect_adjusted,
        analytic,
        simulated,
        curve,
        sensitivity,
    })
}

fn validate(i: &SimInput) -> Result<()> {
    let finite = [i.mean_diff, i.sd, i.corr, i.alpha, i.power, i.dropout]
        .iter()
        .all(|v| v.is_finite());
    if !finite {
        bail!("숫자가 아닌 값이 있습니다");
    }
    if i.sd <= 0.0 {
        bail!("표준편차는 0보다 커야 합니다");
    }
    if i.mean_diff == 0.0 {
        bail!("평균 차이가 0이면 표본 수를 구할 수 없습니다");
    }
    if i.design != Design::Ttest2 && !(i.corr > -1.0 && i.corr < 1.0) {
        bail!("사전-사후 상관은 -1보다 크고 1보다 작아야 합니다");
    }
    if !(i.alpha > 0.0 && i.alpha <= 0.5) {
        bail!("유의수준은 0보다 크고 0.5 이하여야 합니다");
    }
    if !(i.power > 0.0 && i.power < 1.0) {
        bail!("목표 검정력은 0과 1 사이여야 합니다");
    }
    if !(0.0..=0.9).contains(&i.dropout) {
        bail!("탈락률은 0 이상 0.9 이하여야 합니다");
    }
    if !(100..=20_000).contains(&i.reps) {
        bail!("반복 수는 100에서 20000 사이여야 합니다");
    }
    if !(4..=2000).contains(&i.n_max) {
        bail!("최대 인원은 4에서 2000 사이여야 합니다");
    }
    Ok(())
}

/// The effect size the G*Power calculation takes: d (two groups), dz
/// (paired) or f (ANCOVA, f = d / 2 as the research pack advises).
fn test_effect(i: &SimInput, mean_diff: f64) -> (f64, &'static str) {
    let d = mean_diff / i.sd;
    match i.design {
        Design::Ttest2 => (d, "d"),
        Design::Paired => (mean_diff / (i.sd * (2.0 * (1.0 - i.corr)).sqrt()), "dz"),
        Design::Ancova2 => (d / 2.0, "f"),
    }
}

fn plan(i: &SimInput, n: u32, power: f64) -> Plan {
    let groups = i.design.groups();
    let total = n * groups;
    let keep = 1.0 - i.dropout;
    // round() guards against 64 / 0.8 landing a hair above 80.
    let up = |x: u32| ((x as f64 / keep * 1e9).round() / 1e9).ceil() as u32;
    let (recruit_per_group, recruit_total) = if groups > 1 {
        let per = up(n);
        (Some(per), per * groups)
    } else {
        (None, up(total))
    };
    Plan {
        n,
        total,
        power: (power * 10_000.0).round() / 10_000.0,
        recruit_per_group,
        recruit_total,
    }
}

// ---------------------------------------------------------------- formulas

/// (noncentrality, df1, df2) at n per group, as in G*Power.
fn noncentral(i: &SimInput, mean_diff: f64, n: u32) -> (f64, f64, f64) {
    let (e, _) = test_effect(i, mean_diff);
    let n = n as f64;
    match i.design {
        Design::Ttest2 => (e * e * n / 2.0, 1.0, 2.0 * n - 2.0),
        Design::Paired => (e * e * n, 1.0, n - 1.0),
        // k = 2 groups, 1 covariate: lambda = f^2 N, df2 = N - k - 1.
        Design::Ancova2 => (e * e * 2.0 * n, 1.0, 2.0 * n - 3.0),
    }
}

fn analytic_power(i: &SimInput, mean_diff: f64, n: u32) -> f64 {
    let (lam, df1, df2) = noncentral(i, mean_diff, n);
    1.0 - ncf_cdf(f_crit(i.alpha, df1, df2), df1, df2, lam)
}

/// Smallest n per group whose G*Power power reaches the target.
fn analytic_n(i: &SimInput, mean_diff: f64) -> Option<u32> {
    let reaches = |n: u32| analytic_power(i, mean_diff, n) >= i.power;
    let mut lo = 3u32;
    let mut hi = 4u32;
    while !reaches(hi) {
        hi = hi.checked_mul(2)?;
        if hi > 10_000_000 {
            return None;
        }
    }
    while lo < hi {
        let mid = (lo + hi) / 2;
        if reaches(mid) {
            hi = mid;
        } else {
            lo = mid + 1;
        }
    }
    Some(lo)
}

fn ln_gamma(x: f64) -> f64 {
    // Lanczos approximation (g = 7, n = 9), accurate to ~1e-15 for x > 0.
    const C: [f64; 9] = [
        0.999_999_999_999_809_9,
        676.520_368_121_885_1,
        -1_259.139_216_722_402_8,
        771.323_428_777_653_1,
        -176.615_029_162_140_6,
        12.507_343_278_686_905,
        -0.138_571_095_265_720_12,
        9.984_369_578_019_572e-6,
        1.505_632_735_149_311_6e-7,
    ];
    if x < 0.5 {
        let pi = std::f64::consts::PI;
        return (pi / (pi * x).sin()).ln() - ln_gamma(1.0 - x);
    }
    let x = x - 1.0;
    let mut a = C[0];
    let t = x + 7.5;
    for (k, c) in C.iter().enumerate().skip(1) {
        a += c / (x + k as f64);
    }
    0.5 * (2.0 * std::f64::consts::PI).ln() + (x + 0.5) * t.ln() - t + a.ln()
}

fn betacf(a: f64, b: f64, x: f64) -> f64 {
    let tiny = 1e-300;
    let guard = |v: f64| if v.abs() > tiny { v } else { tiny };
    let (qab, qap, qam) = (a + b, a + 1.0, a - 1.0);
    let mut c = 1.0;
    let mut d = 1.0 / guard(1.0 - qab * x / qap);
    let mut h = d;
    for m in 1..1000 {
        let m = m as f64;
        let m2 = 2.0 * m;
        let aa = m * (b - m) * x / ((qam + m2) * (a + m2));
        d = 1.0 / guard(1.0 + aa * d);
        c = guard(1.0 + aa / c);
        h *= d * c;
        let aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2));
        d = 1.0 / guard(1.0 + aa * d);
        c = guard(1.0 + aa / c);
        let delta = d * c;
        h *= delta;
        if (delta - 1.0).abs() < 1e-15 {
            break;
        }
    }
    h
}

/// Regularized incomplete beta I_x(a, b).
fn betainc(a: f64, b: f64, x: f64) -> f64 {
    if x <= 0.0 {
        return 0.0;
    }
    if x >= 1.0 {
        return 1.0;
    }
    let lbt = ln_gamma(a + b) - ln_gamma(a) - ln_gamma(b) + a * x.ln() + b * (-x).ln_1p();
    if x < (a + 1.0) / (a + b + 2.0) {
        lbt.exp() * betacf(a, b, x) / a
    } else {
        1.0 - lbt.exp() * betacf(b, a, 1.0 - x) / b
    }
}

/// P(F' <= x) for the noncentral F, as a Poisson mixture.
fn ncf_cdf(x: f64, df1: f64, df2: f64, lam: f64) -> f64 {
    if x <= 0.0 {
        return 0.0;
    }
    let y = df1 * x / (df1 * x + df2);
    let half = lam / 2.0;
    if half == 0.0 {
        return betainc(df1 / 2.0, df2 / 2.0, y);
    }
    let top = (half + 12.0 * half.sqrt() + 40.0) as u32;
    let mut total = 0.0;
    for j in 0..=top {
        let j = j as f64;
        let w = (-half + j * half.ln() - ln_gamma(j + 1.0)).exp();
        total += w * betainc(df1 / 2.0 + j, df2 / 2.0, y);
    }
    total.min(1.0)
}

/// Upper-tail alpha point of the central F.
fn f_crit(alpha: f64, df1: f64, df2: f64) -> f64 {
    let upper = |x: f64| 1.0 - ncf_cdf(x, df1, df2, 0.0);
    let (mut lo, mut hi) = (0.0, 1.0);
    while upper(hi) > alpha {
        hi *= 2.0;
    }
    for _ in 0..200 {
        let mid = (lo + hi) / 2.0;
        if upper(mid) > alpha {
            lo = mid;
        } else {
            hi = mid;
        }
        if hi - lo < 1e-12 * hi.max(1.0) {
            break;
        }
    }
    (lo + hi) / 2.0
}

// ---------------------------------------------------------------- Monte Carlo

/// xoshiro256** seeded through splitmix64: the same seed gives the same draws.
struct Rng {
    s: [u64; 4],
    spare: Option<f64>,
}

fn splitmix(x: &mut u64) -> u64 {
    *x = x.wrapping_add(0x9e37_79b9_7f4a_7c15);
    let mut z = *x;
    z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
    z ^ (z >> 31)
}

impl Rng {
    fn new(seed: u64) -> Self {
        let mut x = seed;
        Rng {
            s: [
                splitmix(&mut x),
                splitmix(&mut x),
                splitmix(&mut x),
                splitmix(&mut x),
            ],
            spare: None,
        }
    }

    fn next_u64(&mut self) -> u64 {
        let s = &mut self.s;
        let out = s[1].wrapping_mul(5).rotate_left(7).wrapping_mul(9);
        let t = s[1] << 17;
        s[2] ^= s[0];
        s[3] ^= s[1];
        s[1] ^= s[2];
        s[0] ^= s[3];
        s[2] ^= t;
        s[3] = s[3].rotate_left(45);
        out
    }

    /// Uniform in (0, 1).
    fn uniform(&mut self) -> f64 {
        ((self.next_u64() >> 11) as f64 + 0.5) / (1u64 << 53) as f64
    }

    fn normal(&mut self) -> f64 {
        if let Some(z) = self.spare.take() {
            return z;
        }
        let r = (-2.0 * self.uniform().ln()).sqrt();
        let theta = 2.0 * std::f64::consts::PI * self.uniform();
        self.spare = Some(r * theta.sin());
        r * theta.cos()
    }
}

/// The people counts to simulate: every n while small, coarser as n grows.
fn grid(n_max: u32) -> Vec<u32> {
    let mut out = Vec::new();
    let mut n = 3;
    while n <= n_max {
        out.push(n);
        n += match n {
            0..=59 => 1,
            60..=119 => 2,
            120..=299 => 5,
            _ => 10,
        };
    }
    out
}

fn curve_for(i: &SimInput, mean_diff: f64, scale: f64) -> Vec<CurvePoint> {
    let stop_at = (i.power + 0.1).max(0.95);
    let mut points: Vec<(u32, f64)> = Vec::new();
    for n in grid(i.n_max) {
        let p = simulated_power(i, mean_diff, n, scale);
        points.push((n, p));
        if p >= stop_at {
            break;
        }
    }
    let smoothed = isotonic(&points.iter().map(|p| p.1).collect::<Vec<_>>());
    points
        .into_iter()
        .zip(smoothed)
        .map(|((n, power), smoothed)| CurvePoint {
            n,
            power: round4(power),
            smoothed: round4(smoothed),
        })
        .collect()
}

fn round4(x: f64) -> f64 {
    (x * 10_000.0).round() / 10_000.0
}

/// Pool-adjacent-violators: the closest never-decreasing sequence.
fn isotonic(values: &[f64]) -> Vec<f64> {
    let mut blocks: Vec<(f64, usize)> = Vec::new();
    for &v in values {
        blocks.push((v, 1));
        while blocks.len() > 1 {
            let (b, nb) = blocks[blocks.len() - 1];
            let (a, na) = blocks[blocks.len() - 2];
            if a <= b {
                break;
            }
            blocks.pop();
            let last = blocks.len() - 1;
            blocks[last] = ((a * na as f64 + b * nb as f64) / (na + nb) as f64, na + nb);
        }
    }
    blocks
        .into_iter()
        .flat_map(|(v, k)| std::iter::repeat_n(v, k))
        .collect()
}

fn first_reaching(curve: &[CurvePoint], target: f64) -> Option<(u32, f64)> {
    curve
        .iter()
        .find(|p| p.smoothed >= target)
        .map(|p| (p.n, p.power))
}

/// Share of simulated studies of n per group whose test is significant.
fn simulated_power(i: &SimInput, mean_diff: f64, n: u32, scale: f64) -> f64 {
    let df = match i.design {
        Design::Ttest2 => 2.0 * n as f64 - 2.0,
        Design::Paired => n as f64 - 1.0,
        Design::Ancova2 => 2.0 * n as f64 - 3.0,
    };
    let t_crit = f_crit(i.alpha, 1.0, df).sqrt();
    // Each n (and effect scale) gets its own stream, so a point does not
    // depend on which other points were simulated.
    let mut mix = i.seed ^ (n as u64).wrapping_mul(0x9e37_79b9) ^ scale.to_bits();
    let mut rng = Rng::new(splitmix(&mut mix));
    let (sd, r) = (i.sd, i.corr);
    let noise = sd * (1.0 - r * r).max(0.0).sqrt();
    let mut hits = 0u32;
    for _ in 0..i.reps {
        let t = match i.design {
            Design::Ttest2 => {
                let (mut s0, mut q0, mut s1, mut q1) = (0.0, 0.0, 0.0, 0.0);
                for _ in 0..n {
                    let a = sd * rng.normal();
                    let b = mean_diff + sd * rng.normal();
                    s0 += a;
                    q0 += a * a;
                    s1 += b;
                    q1 += b * b;
                }
                let nf = n as f64;
                let (m0, m1) = (s0 / nf, s1 / nf);
                let pooled = ((q0 - nf * m0 * m0) + (q1 - nf * m1 * m1)) / (2.0 * nf - 2.0);
                (m1 - m0) / (pooled * 2.0 / nf).sqrt()
            }
            Design::Paired => {
                let (mut s, mut q) = (0.0, 0.0);
                for _ in 0..n {
                    let pre = sd * rng.normal();
                    let post = r * pre + noise * rng.normal() + mean_diff;
                    let c = post - pre;
                    s += c;
                    q += c * c;
                }
                let nf = n as f64;
                let m = s / nf;
                let var = (q - nf * m * m) / (nf - 1.0);
                m / (var / nf).sqrt()
            }
            Design::Ancova2 => ancova_t(&mut rng, n, sd, r, noise, mean_diff),
        };
        if t.abs() > t_crit {
            hits += 1;
        }
    }
    hits as f64 / i.reps as f64
}

/// t for the group term of post ~ 1 + pre + group, by the normal equations.
fn ancova_t(rng: &mut Rng, n: u32, sd: f64, r: f64, noise: f64, mean_diff: f64) -> f64 {
    // Sums for X = [1, pre, g] and y = post.
    let (mut sx, mut sxx, mut sg, mut sxg) = (0.0, 0.0, 0.0, 0.0);
    let (mut sy, mut sxy, mut sgy, mut syy) = (0.0, 0.0, 0.0, 0.0);
    for g in [0.0, 1.0] {
        for _ in 0..n {
            let pre = sd * rng.normal();
            let post = r * pre + noise * rng.normal() + mean_diff * g;
            sx += pre;
            sxx += pre * pre;
            sg += g;
            sxg += pre * g;
            sy += post;
            sxy += pre * post;
            sgy += g * post;
            syy += post * post;
        }
    }
    let big_n = 2.0 * n as f64;
    let m = [[big_n, sx, sg], [sx, sxx, sxg], [sg, sxg, sg]];
    let Some(inv) = invert3(m) else {
        return 0.0;
    };
    let xty = [sy, sxy, sgy];
    let beta: Vec<f64> = (0..3)
        .map(|r| (0..3).map(|c| inv[r][c] * xty[c]).sum())
        .collect();
    let fitted: f64 = (0..3).map(|k| beta[k] * xty[k]).sum();
    let rss = (syy - fitted).max(0.0);
    let sigma2 = rss / (big_n - 3.0);
    let se = (sigma2 * inv[2][2]).sqrt();
    if se > 0.0 {
        beta[2] / se
    } else {
        0.0
    }
}

fn invert3(m: [[f64; 3]; 3]) -> Option<[[f64; 3]; 3]> {
    let c = |r: usize, k: usize| {
        let (r1, r2) = ((r + 1) % 3, (r + 2) % 3);
        let (k1, k2) = ((k + 1) % 3, (k + 2) % 3);
        m[r1][k1] * m[r2][k2] - m[r1][k2] * m[r2][k1]
    };
    let det = m[0][0] * c(0, 0) + m[0][1] * c(0, 1) + m[0][2] * c(0, 2);
    if det.abs() < 1e-12 {
        return None;
    }
    let mut out = [[0.0; 3]; 3];
    for (r, row) in out.iter_mut().enumerate() {
        for (k, cell) in row.iter_mut().enumerate() {
            *cell = c(k, r) / det;
        }
    }
    Some(out)
}

// ---------------------------------------------------------------- saving

/// Assumptions that may cite the study's literature list (`20-refs.csv`).
const CITABLE: [&str; 3] = ["mean_diff", "sd", "corr"];

pub fn design_label(design: Design) -> &'static str {
    match design {
        Design::Ancova2 => "두 집단 사전-사후 비교 (공분산분석: 사후 ~ 사전 + 집단)",
        Design::Ttest2 => "두 독립 집단 비교 (t 검정)",
        Design::Paired => "한 집단 사전-사후 비교 (대응 t 검정)",
    }
}

fn valid_node(node: &str) -> bool {
    let mut chars = node.chars();
    matches!(chars.next(), Some(c) if c.is_ascii_lowercase() || c.is_ascii_digit())
        && node.len() <= 64
        && chars.all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
}

fn valid_created(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 19
        && b.iter().enumerate().all(|(i, c)| match i {
            4 | 7 => *c == b'-',
            10 => *c == b'T',
            13 | 16 => *c == b':',
            _ => c.is_ascii_digit(),
        })
}

fn csv_field(s: &str) -> String {
    if s.contains([',', '"', '\n', '\r']) {
        format!("\"{}\"", s.replace('"', "\"\""))
    } else {
        s.to_string()
    }
}

fn number(x: f64) -> String {
    let s = format!("{x}");
    s.strip_suffix(".0").map(str::to_string).unwrap_or(s)
}

/// The run's record, in the shape `sim_record.py` writes and the research
/// pack reads: a summary with the key numbers and the assumptions behind them.
fn summary_json(input: &SimInput, result: &SimResult) -> serde_json::Value {
    serde_json::json!({
        "kind": "표본 수와 검정력 (시뮬레이션)",
        "tool": "PreLab 연구 시뮬레이터",
        "design": input.design,
        "design_label": design_label(input.design),
        "reps": input.reps,
        "target_power": input.power,
        "alpha": input.alpha,
        "dropout": input.dropout,
        "effect_d": round4(result.effect_d),
        "effect_test": { "name": result.effect_test_name, "value": round4(result.effect_test) },
        "effect_adjusted_d": result.effect_adjusted.map(round4),
        "n_per_group_needed": result.simulated.as_ref().map(|p| p.n),
        "recruit_per_group_with_dropout": result.simulated.as_ref().and_then(|p| p.recruit_per_group),
        "recruit_total": result.simulated.as_ref().map(|p| p.recruit_total),
        "simulated": result.simulated,
        "gpower_formula": result.analytic,
        "sensitivity": result.sensitivity,
    })
}

/// Write one run into `<sim_dir>/<node>/` and tag every file `simulated`.
/// The folder is built aside and moved into place, so a failed save leaves
/// nothing half written, and an existing run is never overwritten.
pub fn save(
    sim_dir: &Path,
    node: &str,
    input: &SimInput,
    result: &SimResult,
    refs: &BTreeMap<String, String>,
    created: &str,
) -> Result<PathBuf> {
    if !valid_node(node) {
        bail!("실험 이름은 영문 소문자·숫자·하이픈(-)만 씁니다 (예: baseline, lit-smd054)");
    }
    if !valid_created(created) {
        bail!("기록 시각 형식이 맞지 않습니다 (YYYY-MM-DDTHH:MM:SS)");
    }
    for (key, ref_id) in refs {
        if !CITABLE.contains(&key.as_str()) {
            bail!("문헌 근거는 평균 차이·표준편차·상관에만 붙입니다: {key}");
        }
        if ref_id.trim().is_empty() || ref_id.len() > 100 || ref_id.contains(['\n', '\r']) {
            bail!("문헌 ref_id가 비었거나 형식이 맞지 않습니다: {key}");
        }
    }
    let out = sim_dir.join(node);
    if out.exists() {
        bail!("이미 있는 실험 이름입니다: {node}. 다른 이름을 쓰세요");
    }
    std::fs::create_dir_all(sim_dir)?;
    let tmp = sim_dir.join(format!(".{node}.tmp"));
    let _ = std::fs::remove_dir_all(&tmp);
    std::fs::create_dir(&tmp)?;
    let written = write_run(&tmp, input, result, refs, created)
        .and_then(|_| std::fs::rename(&tmp, &out).map_err(Into::into));
    if let Err(e) = written {
        let _ = std::fs::remove_dir_all(&tmp);
        return Err(e);
    }
    Ok(out)
}

fn write_run(
    dir: &Path,
    input: &SimInput,
    result: &SimResult,
    refs: &BTreeMap<String, String>,
    created: &str,
) -> Result<()> {
    let mut rows = vec![
        ("mean_diff", input.mean_diff, "집단 간 평균 차이(측정 단위)"),
        ("sd", input.sd, "측정값의 표준편차(측정 단위)"),
    ];
    if input.design != Design::Ttest2 {
        rows.push(("corr", input.corr, "사전-사후 상관"));
    }
    rows.extend([
        ("alpha", input.alpha, "양측 유의수준"),
        ("target_power", input.power, "목표 검정력"),
        ("dropout", input.dropout, "탈락률"),
    ]);
    let mut csv = String::from("name,value,basis,ref_id,note\n");
    for (name, value, note) in rows {
        let ref_id = refs.get(name).map(|s| s.trim()).unwrap_or("");
        let basis = if ref_id.is_empty() {
            "추정"
        } else {
            "문헌"
        };
        csv += &format!(
            "{name},{},{basis},{},{}\n",
            number(value),
            csv_field(ref_id),
            csv_field(note)
        );
    }
    let mut power = String::from("n,power,power_smoothed\n");
    for p in &result.curve {
        power += &format!("{},{},{}\n", p.n, number(p.power), number(p.smoothed));
    }
    let summary = summary_json(input, result);
    let run = serde_json::json!({ "seed": input.seed, "created": created, "summary": summary });
    let pretty =
        |v: &serde_json::Value| -> Result<String> { Ok(serde_json::to_string_pretty(v)? + "\n") };
    let files = [
        ("assumptions.csv", csv),
        ("power.csv", power),
        ("summary.json", pretty(&summary)?),
        ("run.json", pretty(&run)?),
    ];
    let meta = pretty(&serde_json::json!({
        "origin": "simulated",
        "source": "prelab-simulator",
        "created": created,
    }))?;
    for (name, body) in files {
        std::fs::write(dir.join(name), body)?;
        std::fs::write(dir.join(format!("{name}.meta.json")), &meta)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn input(design: Design, mean_diff: f64, sd: f64, corr: f64) -> SimInput {
        SimInput {
            design,
            mean_diff,
            sd,
            corr,
            alpha: 0.05,
            power: 0.80,
            dropout: 0.15,
            reps: 400,
            seed: 7,
            n_max: 200,
        }
    }

    #[test]
    fn analytic_sizes_match_gpower() {
        // G*Power 3.1: two groups d = 0.5 -> 64 per group; paired dz = 0.5 -> 34;
        // ANCOVA f = 0.25, 2 groups, 1 covariate -> 128 in total.
        let t = run(&input(Design::Ttest2, 5.0, 10.0, 0.0)).unwrap();
        assert_eq!(t.analytic.as_ref().unwrap().n, 64);
        assert_eq!(t.analytic.as_ref().unwrap().recruit_per_group, Some(76));
        let corr = 1.0 - 1.0 / 2.0; // change SD = sd * sqrt(2(1-r)) = sd
        let p = run(&input(Design::Paired, 5.0, 10.0, corr)).unwrap();
        assert!((p.effect_test - 0.5).abs() < 1e-12);
        assert_eq!(p.analytic.as_ref().unwrap().n, 34);
        assert_eq!(p.analytic.as_ref().unwrap().recruit_per_group, None);
        assert_eq!(p.analytic.as_ref().unwrap().recruit_total, 40);
        let a = run(&input(Design::Ancova2, 5.0, 10.0, 0.6)).unwrap();
        assert!((a.effect_test - 0.25).abs() < 1e-12);
        assert_eq!(a.analytic.as_ref().unwrap().total, 128);
        assert!((a.effect_adjusted.unwrap() - 0.625).abs() < 1e-12);
    }

    #[test]
    fn simulated_power_agrees_with_the_formula_for_a_t_test() {
        let mut i = input(Design::Ttest2, 5.0, 10.0, 0.0);
        i.reps = 2000;
        let r = run(&i).unwrap();
        let at64 = r.curve.iter().find(|p| p.n == 64).unwrap();
        assert!((at64.power - 0.80).abs() < 0.04, "{}", at64.power);
        let n = r.simulated.as_ref().unwrap().n;
        assert!((58..=70).contains(&n), "{n}");
    }

    #[test]
    fn ancova_needs_fewer_people_when_pre_and_post_correlate() {
        // The research pack's EMS example: sd 25, r .85, difference 8 -> about 45 per group.
        let mut i = input(Design::Ancova2, 8.0, 25.0, 0.85);
        i.reps = 2000;
        let r = run(&i).unwrap();
        let sim = r.simulated.as_ref().unwrap();
        assert!((40..=50).contains(&sim.n), "{}", sim.n);
        assert!(sim.n < r.analytic.as_ref().unwrap().n);
    }

    #[test]
    fn same_seed_same_result_and_curve_never_drops() {
        let i = input(Design::Paired, 3.0, 10.0, 0.5);
        let a = run(&i).unwrap();
        let b = run(&i).unwrap();
        assert_eq!(a, b);
        assert!(a.curve.windows(2).all(|w| w[1].smoothed >= w[0].smoothed));
        let mut other = i.clone();
        other.seed = 8;
        assert_ne!(run(&other).unwrap().curve, a.curve);
    }

    #[test]
    fn sensitivity_needs_more_people_for_a_smaller_effect() {
        let r = run(&input(Design::Ttest2, 5.0, 10.0, 0.0)).unwrap();
        let scales: Vec<f64> = r.sensitivity.iter().map(|s| s.scale).collect();
        assert_eq!(scales, vec![0.75, 1.0, 1.25]);
        let n: Vec<u32> = r
            .sensitivity
            .iter()
            .map(|s| s.analytic_n.unwrap())
            .collect();
        assert!(n[0] > n[1] && n[1] > n[2]);
        assert_eq!(n[1], 64);
    }

    #[test]
    fn a_target_out_of_reach_reports_no_simulated_size() {
        let mut i = input(Design::Ttest2, 0.5, 10.0, 0.0);
        i.n_max = 40;
        let r = run(&i).unwrap();
        assert!(r.simulated.is_none());
        assert!(r.curve.last().unwrap().n <= 40);
    }

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("prelab-sim-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        dir.join("study").join("sim")
    }

    #[test]
    fn saving_writes_tagged_files_like_sim_record() {
        let sim = temp("save");
        let i = input(Design::Ancova2, 8.0, 25.0, 0.85);
        let r = run(&i).unwrap();
        let refs = BTreeMap::from([("sd".to_string(), "kim2019".to_string())]);
        let out = save(&sim, "lit-sd", &i, &r, &refs, "2026-12-08T10:00:00").unwrap();
        assert_eq!(out, sim.join("lit-sd"));
        let mut names: Vec<String> = std::fs::read_dir(&out)
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        names.sort();
        assert_eq!(
            names,
            [
                "assumptions.csv",
                "assumptions.csv.meta.json",
                "power.csv",
                "power.csv.meta.json",
                "run.json",
                "run.json.meta.json",
                "summary.json",
                "summary.json.meta.json"
            ]
        );
        let meta: serde_json::Value =
            serde_json::from_slice(&std::fs::read(out.join("power.csv.meta.json")).unwrap())
                .unwrap();
        assert_eq!(meta["origin"], "simulated");
        assert_eq!(meta["created"], "2026-12-08T10:00:00");
        let csv = std::fs::read_to_string(out.join("assumptions.csv")).unwrap();
        let mut lines = csv.lines();
        assert_eq!(lines.next(), Some("name,value,basis,ref_id,note"));
        assert!(csv.contains("\nsd,25,문헌,kim2019,"));
        assert!(csv.contains("\nmean_diff,8,추정,,"));
        assert!(csv.contains("\ncorr,0.85,추정,,"));
        let run_json: serde_json::Value =
            serde_json::from_slice(&std::fs::read(out.join("run.json")).unwrap()).unwrap();
        assert_eq!(run_json["seed"], 7);
        assert_eq!(
            run_json["summary"]["n_per_group_needed"],
            r.simulated.as_ref().unwrap().n
        );
        let power = std::fs::read_to_string(out.join("power.csv")).unwrap();
        assert_eq!(power.lines().count(), r.curve.len() + 1);
        assert!(!sim.join(".lit-sd.tmp").exists());
    }

    #[test]
    fn saving_never_overwrites_and_checks_names() {
        let sim = temp("names");
        let i = input(Design::Ttest2, 5.0, 10.0, 0.0);
        let r = run(&i).unwrap();
        let none = BTreeMap::new();
        save(&sim, "baseline", &i, &r, &none, "2026-12-08T10:00:00").unwrap();
        assert!(save(&sim, "baseline", &i, &r, &none, "2026-12-08T10:00:00").is_err());
        for bad in ["", "../x", "Has Space", "a/b", ".hidden"] {
            assert!(
                save(&sim, bad, &i, &r, &none, "2026-12-08T10:00:00").is_err(),
                "{bad}"
            );
        }
        let unknown = BTreeMap::from([("alpha".to_string(), "x".to_string())]);
        assert!(save(&sim, "other", &i, &r, &unknown, "2026-12-08T10:00:00").is_err());
        assert!(save(&sim, "other2", &i, &r, &none, "yesterday").is_err());
    }

    #[test]
    fn bad_inputs_are_refused() {
        let ok = input(Design::Ancova2, 5.0, 10.0, 0.5);
        for broken in [
            SimInput {
                sd: 0.0,
                ..ok.clone()
            },
            SimInput {
                mean_diff: 0.0,
                ..ok.clone()
            },
            SimInput {
                corr: 1.0,
                ..ok.clone()
            },
            SimInput {
                alpha: 0.0,
                ..ok.clone()
            },
            SimInput {
                power: 1.0,
                ..ok.clone()
            },
            SimInput {
                dropout: 0.95,
                ..ok.clone()
            },
            SimInput {
                reps: 10,
                ..ok.clone()
            },
            SimInput {
                n_max: 3,
                ..ok.clone()
            },
        ] {
            assert!(run(&broken).is_err(), "{broken:?}");
        }
    }
}
