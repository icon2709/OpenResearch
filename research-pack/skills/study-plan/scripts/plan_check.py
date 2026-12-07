#!/usr/bin/env python3
"""연구계획서(40-plan.md)가 필수 절을 모두 채웠는지 검사한다.

  plan_check.py <plan.md>

문제마다 한 줄: MISSING <제목> / UNFILLED <제목> / NO_BASIS <제목> / NO_GPOWER <제목>

시뮬레이션으로 표본 수를 정했으면(`실험:`) 심사에서 흔히 요구하는 G*Power 방식 계산도 함께 적는다:
`G*Power 방식: <gpower.json 위치>` 또는 맞는 식이 없을 때 `G*Power 해당 없음: <사유>`.
종료 코드: 0 통과, 1 문제 있음, 2 입력 오류.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

REQUIRED = [
    "## 연구 질문과 가설",
    "## 연구 설계",
    "## 대상과 선정·제외 기준",
    "## 표본 수와 근거",
    "## 측정 변수와 도구",
    "## 분석 계획",
    "## 일정",
    "## 윤리 점검표",
    "## 위험 요소",
]
PLACEHOLDER = "(작성 필요)"
SAMPLE = "## 표본 수와 근거"
SAMPLE_BASIS = re.compile(r"(실험:\s*\S+|시뮬레이션 없음:\s*\S+)")
SIMULATED = re.compile(r"실험:\s*\S+")
GPOWER = re.compile(r"G\\?\*Power (방식|해당 없음):\s*\S+")  # 마크다운에서는 G\*Power 로 쓴다


def sections(text: str) -> dict[str, str]:
    found, current, body = {}, None, []
    for line in text.splitlines():
        if line.startswith("## "):
            if current is not None:
                found[current] = "\n".join(body).strip()
            current, body = line.rstrip(), []
        elif current is not None:
            body.append(line)
    if current is not None:
        found[current] = "\n".join(body).strip()
    return found


def main(argv=None):
    argv = sys.argv[1:] if argv is None else argv
    if len(argv) != 1:
        print("사용법: plan_check.py <plan.md>", file=sys.stderr)
        sys.exit(2)
    path = Path(argv[0])
    if not path.is_file():
        print(f"계획서 파일이 없습니다: {path}", file=sys.stderr)
        sys.exit(2)
    found = sections(path.read_text(encoding="utf-8-sig"))
    problems = []
    for heading in REQUIRED:
        if heading not in found:
            problems.append(f"MISSING {heading}")
        elif not found[heading] or PLACEHOLDER in found[heading]:
            problems.append(f"UNFILLED {heading}")
        elif heading == SAMPLE and not SAMPLE_BASIS.search(found[heading]):
            problems.append(f"NO_BASIS {heading} — '실험: <expId>' 또는 '시뮬레이션 없음: <사유>'가 필요합니다")
        elif heading == SAMPLE and SIMULATED.search(found[heading]) and not GPOWER.search(found[heading]):
            problems.append(f"NO_GPOWER {heading} — 'G*Power 방식: <gpower.json 위치>' 또는 "
                            "'G*Power 해당 없음: <사유>'가 필요합니다")
    for line in problems:
        print(line)
    if problems:
        sys.exit(1)
    print("OK 연구계획서 필수 절 모두 작성됨")


if __name__ == "__main__":
    main()
