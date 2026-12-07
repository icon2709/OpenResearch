#!/usr/bin/env python3
"""G*Power 3.1 과 같은 계산식으로 최소 표본 수를 구한다 (사전 검정력 분석, A priori).

  power_calc.py ttest          --d <효과 크기>                     두 독립 집단 평균 비교
  power_calc.py paired         --dz <효과 크기>                    대응 표본(사전-사후) 비교
  power_calc.py anova          --f <효과 크기> --groups <k>         일원분산분석
  power_calc.py ancova         --f <효과 크기> --groups <k> --covariates <c>
  power_calc.py rm-interaction --f <효과 크기> --groups <k> --measures <m> --corr <r>
                                                                   반복측정 분산분석(집단×시점 상호작용)
공통 선택: --alpha 0.05 --power 0.80 --dropout 0.15 --json <파일>
f 대신 --eta2 <부분 에타제곱> 을 줄 수 있다.

계산식은 G*Power 설명서와 Faul et al.(2007, 2009)에 공개된 비중심 F 분포 식이다. t 검정은 양측만 다룬다
(양측 t 검정의 검정력 = 비중심 F(1, df) 검정력). 결과를 논문에 "G*Power 로 산출"이라고 쓰려면
G*Power 프로그램에 같은 값을 넣어 숫자가 같은지 한 번 확인한다. JSON 의 settings 가 그 입력값이다.

종료 코드: 0 성공, 2 입력 오류.
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path

# ---------------------------------------------------------------- 분포 계산


def _betacf(a: float, b: float, x: float) -> float:
    """정칙 불완전 베타 함수의 연분수 부분 (Lentz 방법)."""
    tiny = 1e-300
    qab, qap, qam = a + b, a + 1.0, a - 1.0
    c, d = 1.0, 1.0 - qab * x / qap
    d = 1.0 / (d if abs(d) > tiny else tiny)
    h = d
    for m in range(1, 1000):
        m2 = 2 * m
        aa = m * (b - m) * x / ((qam + m2) * (a + m2))
        d = 1.0 + aa * d
        d = 1.0 / (d if abs(d) > tiny else tiny)
        c = 1.0 + aa / c
        c = c if abs(c) > tiny else tiny
        h *= d * c
        aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2))
        d = 1.0 + aa * d
        d = 1.0 / (d if abs(d) > tiny else tiny)
        c = 1.0 + aa / c
        c = c if abs(c) > tiny else tiny
        delta = d * c
        h *= delta
        if abs(delta - 1.0) < 1e-15:
            break
    return h


def betainc(a: float, b: float, x: float) -> float:
    """정칙 불완전 베타 함수 I_x(a, b)."""
    if x <= 0.0:
        return 0.0
    if x >= 1.0:
        return 1.0
    lbt = math.lgamma(a + b) - math.lgamma(a) - math.lgamma(b) + a * math.log(x) + b * math.log1p(-x)
    if x < (a + 1.0) / (a + b + 2.0):
        return math.exp(lbt) * _betacf(a, b, x) / a
    return 1.0 - math.exp(lbt) * _betacf(b, a, 1.0 - x) / b


def ncf_cdf(x: float, df1: float, df2: float, lam: float) -> float:
    """비중심 F 분포의 누적확률 P(F' <= x). 비중심 카이제곱의 포아송 혼합으로 더한다."""
    if x <= 0:
        return 0.0
    y = df1 * x / (df1 * x + df2)
    half = lam / 2.0
    if half == 0:
        return betainc(df1 / 2.0, df2 / 2.0, y)
    top = int(half + 12 * math.sqrt(half) + 40)
    total = 0.0
    for j in range(top + 1):
        w = math.exp(-half + j * math.log(half) - math.lgamma(j + 1))
        total += w * betainc(df1 / 2.0 + j, df2 / 2.0, y)
    return min(1.0, total)


def f_crit(alpha: float, df1: float, df2: float) -> float:
    """중심 F 분포에서 위쪽 꼬리 확률이 alpha 인 값."""
    lo, hi = 0.0, 1.0
    while 1.0 - ncf_cdf(hi, df1, df2, 0.0) > alpha:
        hi *= 2.0
    for _ in range(200):
        mid = (lo + hi) / 2.0
        if 1.0 - ncf_cdf(mid, df1, df2, 0.0) > alpha:
            lo = mid
        else:
            hi = mid
        if hi - lo < 1e-12 * max(1.0, hi):
            break
    return (lo + hi) / 2.0


def power_f(lam: float, df1: float, df2: float, alpha: float) -> float:
    """비중심 모수 lam 일 때 F 검정의 검정력."""
    return 1.0 - ncf_cdf(f_crit(alpha, df1, df2), df1, df2, lam)


def f_from_eta2(eta2: float) -> float:
    """부분 에타제곱을 Cohen 의 f 로 바꾼다."""
    return math.sqrt(eta2 / (1.0 - eta2))


# ---------------------------------------------------------------- 설계별 식

TESTS = {
    "ttest": ("t tests", "Means: Difference between two independent means (two groups)", "두 독립 집단 평균 비교(t 검정)"),
    "paired": ("t tests", "Means: Difference between two dependent means (matched pairs)", "대응 표본 평균 비교(t 검정)"),
    "anova": ("F tests", "ANOVA: Fixed effects, omnibus, one-way", "일원분산분석"),
    "ancova": ("F tests", "ANCOVA: Fixed effects, main effects and interactions", "공분산분석"),
    "rm-interaction": ("F tests", "ANOVA: Repeated measures, within-between interaction", "반복측정 분산분석(집단×시점 상호작용)"),
}


def _design(kind: str, p: dict):
    """(집단 수, 집단당 인원 n -> (lam, df1, df2), 집단당 최소 인원).

    G*Power 처럼 집단별 인원을 같게 두므로 집단 간 설계의 총인원은 집단 수의 배수다.
    대응 표본은 집단이 하나다(n = 짝의 수)."""
    if kind == "ttest":
        d = p["d"]
        return 2, lambda n: (d * d * n / 2.0, 1.0, 2.0 * n - 2.0), 2
    if kind == "paired":
        dz = p["dz"]
        return 1, lambda n: (dz * dz * n, 1.0, n - 1.0), 2
    f2 = p["f"] ** 2
    k = p["groups"]
    if kind == "anova":
        return k, lambda n: (f2 * n * k, k - 1.0, float(n * k - k)), 2
    if kind == "ancova":
        c = p.get("covariates", 1)
        df1 = p.get("df1") or k - 1
        return k, lambda n: (f2 * n * k, float(df1), float(n * k - k - c)), max(2, (k + c) // k + 1)
    if kind == "rm-interaction":
        m, r, eps = p["measures"], p["corr"], p.get("eps", 1.0)
        u = m / (1.0 - r)
        return (k,
                lambda n: (f2 * u * n * k * eps, (k - 1.0) * (m - 1.0) * eps, (n * k - k) * (m - 1.0) * eps),
                2)
    raise ValueError(kind)


def solve(kind: str, alpha: float = 0.05, power: float = 0.80, dropout: float = 0.0, **p) -> dict:
    """목표 검정력을 넘는 가장 작은 표본 수. 검정력은 표본 수가 늘면 커지므로 이분 탐색한다."""
    k, at, lo = _design(kind, p)

    def pw(n: int) -> float:
        lam, df1, df2 = at(n)
        return power_f(lam, df1, df2, alpha)

    hi = max(lo, 4)
    while pw(hi) < power:
        hi *= 2
        if hi > 10_000_000:
            raise ValueError("효과 크기가 너무 작아 표본 수를 구할 수 없습니다")
    while lo < hi:
        mid = (lo + hi) // 2
        if pw(mid) >= power:
            hi = mid
        else:
            lo = mid + 1
    n = lo
    per_group, total = n, n * k
    keep = 1.0 - dropout
    if k > 1:
        recruit_per_group = math.ceil(round(per_group / keep, 9))
        recruit_total = recruit_per_group * k
    else:
        recruit_per_group = None
        recruit_total = math.ceil(round(total / keep, 9))
    family, test, korean = TESTS[kind]
    settings = {"test_family": family, "test": test, "type": "A priori",
                "tails": "Two" if kind in ("ttest", "paired") else None,
                "alpha": alpha, "power": power, **p}
    if kind == "ancova":
        # G*Power 의 ANCOVA 화면은 분자 자유도(Numerator df)를 따로 묻는다
        settings["df1"] = p.get("df1") or p["groups"] - 1
        settings.setdefault("covariates", 1)
    settings = {key: v for key, v in settings.items() if v is not None}
    result = {
        "design": korean,
        "settings": settings,
        "n_per_group": per_group if k > 1 else None,
        "total": total,
        "actual_power": round(pw(n), 4),
        "dropout": dropout,
        "recruit_per_group": recruit_per_group,
        "recruit_total": recruit_total,
    }
    result["sentence"] = sentence(kind, result)
    # 마크다운에서 G*Power 의 * 두 개가 한 문단에 있으면 기울임꼴이 되므로 이스케이프한 문장도 남긴다
    result["sentence_md"] = result["sentence"].replace("G*Power", "G\\*Power")
    return result


def _effect_text(kind: str, s: dict) -> str:
    if kind == "ttest":
        return f"효과 크기 d = {s['d']:g}"
    if kind == "paired":
        return f"효과 크기 dz = {s['dz']:g}"
    text = f"효과 크기 f = {s['f']:g}, 집단 {s['groups']}개"
    if kind == "ancova":
        text += f", 공변량 {s.get('covariates', 1)}개"
    if kind == "rm-interaction":
        text += f", 측정 {s['measures']}회, 반복 측정 간 상관 {s['corr']:g}"
    return text


def _dot(x: float) -> str:
    """논문 표기: 0.05 -> .05, 0.80 -> .80"""
    return f"{x:.2f}".lstrip("0") if x < 1 else f"{x:g}"


def sentence(kind: str, r: dict) -> str:
    """연구계획서 '표본 수와 근거'에 넣을 문장."""
    s = r["settings"]
    tail = "(양측)" if s.get("tails") == "Two" else ""
    need = (f"집단당 {r['n_per_group']}명(총 {r['total']}명)" if r["n_per_group"] is not None
            else f"총 {r['total']}명")
    text = (f"표본 수는 G*Power 3.1의 계산식으로 산출하였다. {r['design']}에서 "
            f"{_effect_text(kind, s)}, 유의수준 α = {_dot(s['alpha'])}{tail}, 검정력 {_dot(s['power'])}으로 계산한 결과 "
            f"{need}이 필요하였다.")
    if r["dropout"]:
        recruit = (f"집단당 {r['recruit_per_group']}명(총 {r['recruit_total']}명)" if r["recruit_per_group"]
                   else f"총 {r['recruit_total']}명")
        text += f" 탈락률 {r['dropout'] * 100:g}%를 고려하여 {recruit}을 모집한다."
    return text


# ---------------------------------------------------------------- 명령


def _positive(label):
    def parse(v):
        x = float(v)
        if not x > 0:
            raise argparse.ArgumentTypeError(f"{label}는 0보다 커야 합니다")
        return x
    return parse


def _prob(label, lo_open=True):
    def parse(v):
        x = float(v)
        if not (0 < x < 1) and not (not lo_open and x == 0):
            raise argparse.ArgumentTypeError(f"{label}는 0과 1 사이여야 합니다")
        return x
    return parse


def main(argv=None):
    parser = argparse.ArgumentParser(description="G*Power 와 같은 식으로 최소 표본 수 구하기")
    sub = parser.add_subparsers(dest="kind", required=True)

    def common(sp):
        sp.add_argument("--alpha", type=_prob("유의수준"), default=0.05)
        sp.add_argument("--power", type=_prob("검정력"), default=0.80)
        sp.add_argument("--dropout", type=_prob("탈락률", lo_open=False), default=0.0)
        sp.add_argument("--json", help="결과를 쓸 JSON 파일")

    def effect_f(sp):
        g = sp.add_mutually_exclusive_group(required=True)
        g.add_argument("--f", type=_positive("효과 크기 f"))
        g.add_argument("--eta2", type=_prob("부분 에타제곱"))
        sp.add_argument("--groups", type=int, required=True)

    sp = sub.add_parser("ttest")
    sp.add_argument("--d", type=_positive("효과 크기 d"), required=True)
    common(sp)
    sp = sub.add_parser("paired")
    sp.add_argument("--dz", type=_positive("효과 크기 dz"), required=True)
    common(sp)
    sp = sub.add_parser("anova")
    effect_f(sp)
    common(sp)
    sp = sub.add_parser("ancova")
    effect_f(sp)
    sp.add_argument("--covariates", type=int, default=1)
    sp.add_argument("--df1", type=int, help="분자 자유도 (기본: 집단 수 - 1)")
    common(sp)
    sp = sub.add_parser("rm-interaction")
    effect_f(sp)
    sp.add_argument("--measures", type=int, required=True)
    sp.add_argument("--corr", type=_prob("반복 측정 간 상관"), default=0.5)
    sp.add_argument("--eps", type=_positive("비구형성 보정 ε"), default=1.0)
    common(sp)

    args = parser.parse_args(argv)
    p = {k: v for k, v in vars(args).items()
         if k not in ("kind", "alpha", "power", "dropout", "json", "eta2") and v is not None}
    if getattr(args, "eta2", None) is not None:
        p["f"] = round(f_from_eta2(args.eta2), 4)
    if "groups" in p and p["groups"] < 2:
        parser.error("집단 수는 2 이상이어야 합니다")
    if "measures" in p and p["measures"] < 2:
        parser.error("측정 횟수는 2 이상이어야 합니다")
    try:
        r = solve(args.kind, alpha=args.alpha, power=args.power, dropout=args.dropout, **p)
    except ValueError as e:
        print(str(e), file=sys.stderr)
        sys.exit(2)
    if args.json:
        out = Path(args.json)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(r, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(r["sentence"])
    print(f"실제 검정력: {r['actual_power']}")


if __name__ == "__main__":
    main()
