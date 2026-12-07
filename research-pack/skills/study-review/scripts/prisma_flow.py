#!/usr/bin/env python3
"""체계적 문헌고찰의 선별 흐름도(PRISMA 방식)를 건수 기록에서 SVG로 만든다.

  prisma_flow.py <counts.json> --out <flow.svg> [--lang ko|en]

counts.json: identified(DB별 건수), duplicates_removed, screened, excluded_title_abstract,
  fulltext_sought, fulltext_not_retrieved, fulltext_assessed, fulltext_excluded(사유별 건수), included
건수가 서로 맞지 않으면 그림을 만들지 않고 어긋난 단계를 알린다.
종료 코드: 0 성공, 1 건수 불일치, 2 입력 오류.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from xml.sax.saxutils import escape

SCALARS = ["duplicates_removed", "screened", "excluded_title_abstract", "fulltext_sought",
           "fulltext_not_retrieved", "fulltext_assessed", "included"]
MAPS = ["identified", "fulltext_excluded"]
LABELS = {
    "ko": {"identified": "DB 검색으로 찾은 문헌", "duplicates_removed": "중복 제거",
           "screened": "제목·초록 선별", "excluded_title_abstract": "제외(제목·초록)",
           "fulltext_sought": "전문 확보 시도", "fulltext_not_retrieved": "전문 확보 못 함",
           "fulltext_assessed": "전문 검토", "fulltext_excluded": "전문 검토 후 제외",
           "included": "최종 포함", "unit": "건"},
    "en": {"identified": "Records identified", "duplicates_removed": "Duplicates removed",
           "screened": "Records screened", "excluded_title_abstract": "Records excluded",
           "fulltext_sought": "Reports sought for retrieval", "fulltext_not_retrieved": "Reports not retrieved",
           "fulltext_assessed": "Reports assessed for eligibility", "fulltext_excluded": "Reports excluded",
           "included": "Studies included in review", "unit": ""},
}


def fail(code: int, message: str):
    print(message, file=sys.stderr)
    sys.exit(code)


def load_counts(path: Path) -> dict:
    try:
        data = json.loads(path.read_text(encoding="utf-8-sig"))
    except (OSError, ValueError):
        fail(2, f"건수 파일을 읽지 못했습니다: {path}")
    if not isinstance(data, dict):
        fail(2, "건수 파일은 JSON 객체여야 합니다.")
    missing = [k for k in SCALARS + MAPS if k not in data]
    if missing:
        fail(2, f"건수 파일에 항목이 없습니다: {', '.join(missing)}")

    def count(v, name):
        if not isinstance(v, int) or isinstance(v, bool) or v < 0:
            fail(2, f"{name} 은(는) 0 이상의 정수여야 합니다: {v!r}")
        return v

    for k in SCALARS:
        count(data[k], k)
    for k in MAPS:
        if not isinstance(data[k], dict):
            fail(2, f"{k} 은(는) {{이름: 건수}} 객체여야 합니다.")
        for name, v in data[k].items():
            count(v, f"{k}.{name}")
    return data


def mismatches(c: dict) -> list[str]:
    identified = sum(c["identified"].values())
    excluded = sum(c["fulltext_excluded"].values())
    checks = [
        ("screened", identified - c["duplicates_removed"], c["screened"],
         f"identified 합({identified}) − duplicates_removed({c['duplicates_removed']})"),
        ("fulltext_sought", c["screened"] - c["excluded_title_abstract"], c["fulltext_sought"],
         f"screened({c['screened']}) − excluded_title_abstract({c['excluded_title_abstract']})"),
        ("fulltext_assessed", c["fulltext_sought"] - c["fulltext_not_retrieved"], c["fulltext_assessed"],
         f"fulltext_sought({c['fulltext_sought']}) − fulltext_not_retrieved({c['fulltext_not_retrieved']})"),
        ("included", c["fulltext_assessed"] - excluded, c["included"],
         f"fulltext_assessed({c['fulltext_assessed']}) − fulltext_excluded 합({excluded})"),
    ]
    return [f"MISMATCH {name}: {formula} = {expected} 인데 {name} = {actual}"
            for name, expected, actual, formula in checks if expected != actual]


def box(x, y, w, lines) -> tuple[str, int]:
    h = 16 + 20 * len(lines)
    out = [f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="#ffffff" stroke="#333333"/>']
    for i, line in enumerate(lines):
        out.append(f'<text x="{x + 10}" y="{y + 26 + 20 * i}">{escape(line)}</text>')
    return "\n".join(out), h


def render(c: dict, lang: str) -> str:
    L = LABELS[lang]
    unit = L["unit"]

    def n(v):
        return f"(n = {v}{unit})" if unit else f"(n = {v})"

    left = [
        [L["identified"], n(sum(c["identified"].values()))] + [f"  {k}: {v}" for k, v in c["identified"].items()],
        [L["screened"], n(c["screened"])],
        [L["fulltext_sought"], n(c["fulltext_sought"])],
        [L["fulltext_assessed"], n(c["fulltext_assessed"])],
        [L["included"], n(c["included"])],
    ]
    right = [
        [L["duplicates_removed"], n(c["duplicates_removed"])],
        [L["excluded_title_abstract"], n(c["excluded_title_abstract"])],
        [L["fulltext_not_retrieved"], n(c["fulltext_not_retrieved"])],
        [L["fulltext_excluded"], n(sum(c["fulltext_excluded"].values()))]
        + [f"  {k}: {v}" for k, v in c["fulltext_excluded"].items()],
    ]
    parts, y = [], 20
    lx, rx, w = 20, 380, 320
    for i, lines in enumerate(left):
        svg, lh = box(lx, y, w, lines)
        parts.append(svg)
        row_h = lh
        if i < len(right):
            rsvg, rh = box(rx, y, w, right[i])
            parts.append(rsvg)
            parts.append(f'<line x1="{lx + w}" y1="{y + lh // 2}" x2="{rx}" y2="{y + lh // 2}" stroke="#333333"/>')
            row_h = max(lh, rh)
        if i < len(left) - 1:
            # From the bottom of this left box to the top of the next one, even
            # when the box beside it is taller.
            parts.append(f'<line x1="{lx + w // 2}" y1="{y + lh}" x2="{lx + w // 2}" y2="{y + row_h + 30}" stroke="#333333"/>')
        y += row_h + 30
    height = y
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="720" height="{height}" '
            f'font-family="sans-serif" font-size="14">\n'
            f'<rect width="100%" height="100%" fill="#ffffff"/>\n' + "\n".join(parts) + "\n</svg>\n")


def main(argv=None):
    parser = argparse.ArgumentParser(description="선별 흐름도")
    parser.add_argument("counts")
    parser.add_argument("--out", required=True)
    parser.add_argument("--lang", choices=("ko", "en"), default="ko")
    args = parser.parse_args(argv)
    counts = load_counts(Path(args.counts))
    problems = mismatches(counts)
    if problems:
        for line in problems:
            print(line)
        print("건수가 맞지 않아 흐름도를 만들지 않았습니다. search-log.csv와 screening.csv를 다시 세어 고치세요.")
        sys.exit(1)
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(render(counts, args.lang), encoding="utf-8")
    print(str(out))


if __name__ == "__main__":
    main()
