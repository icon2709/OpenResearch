#!/usr/bin/env python3
"""논문 서재 논문의 '연구 정보'(대상, EMS 조건, 기간, 결과 수치)를 정리해 저장한다.

  library_details.py show <논문 id> [--pages 1-3,7]       본문을 쪽 번호와 함께 보여 준다
  library_details.py brief <논문 id>                      초록과 연구방법·결과의 핵심 문장만 쪽 번호와 함께 보여 준다
  library_details.py check <정리.json> --id <논문 id>    근거 문장이 본문에 있는지 검사만 한다
  library_details.py save <정리.json> --id <논문 id>     검사를 통과하면 서재에 저장한다
  (공통) [--library <서재 폴더>]

정리 파일의 모든 값에는 그 값이 나온 쪽(page)과 본문 문장 그대로(quote)를 붙인다. 값에 든 숫자는
그 문장 안에도 있어야 한다. 논문에 없는 값은 적지 않는다(빈칸이 지어낸 값보다 낫다).

문제마다 한 줄: <코드> <항목> <설명>
코드: UNKNOWN_FIELD, NO_QUOTE, SHORT_QUOTE, BAD_PAGE, WRONG_PAGE, QUOTE_NOT_FOUND, VALUE_NOT_IN_QUOTE, BAD_CATEGORY,
BAD_CAUTION

손으로 정한 분류는 "categories": {"ems_tech": ["local_ems"]} 처럼 적는다. 축은 subject·ems_tech·exercise_mode·outcome,
키는 앱(ui/src/library.ts 의 TAXONOMY)에 있는 것만 화면에 보인다. 분류는 판단이라 근거 문장을 붙이지 않는다.

근거가 약한 점(초록과 본문이 다름, 무작위 배정 아님 등)은 "cautions": [{"note": "...", "evidence":
[{"page": 3, "quote": "..."}]}] 로 적는다. 근거 문장이 하나 이상 있어야 하고, 메모에 든 숫자는 근거 문장 중
하나에 있어야 한다.
종료 코드: 0 통과, 1 문제 있음, 2 입력 오류, 3 서재 없음.
"""

from __future__ import annotations

import argparse
import datetime
import importlib.util
import json
import os
import re
import sys
import unicodedata
from pathlib import Path

HERE = Path(__file__).resolve().parent
_spec = importlib.util.spec_from_file_location("research_pack_library_search", HERE / "library_search.py")
library_search = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(library_search)

# 항목과 화면에 보일 이름. 앱(ui/src/library.ts 의 DETAIL_FIELDS)과 같은 순서·이름을 쓴다.
FIELDS = {
    "purpose": "연구 목적",
    "design": "연구 설계",
    "subjects": "연구 대상",
    "sample_size": "대상자 수",
    "age": "나이",
    "gender": "성별",
    "groups": "집단 구성",
    "ems_type": "EMS 방식",
    "device": "장비",
    "frequency_hz": "주파수(Hz)",
    "pulse_width_us": "펄스 폭(µs)",
    "on_off": "자극·휴식 시간",
    "intensity": "강도",
    "session_min": "1회 시간(분)",
    "sessions_per_week": "주당 횟수",
    "weeks": "기간(주)",
    "exercise": "함께 한 운동",
    "measures": "측정 항목",
    "conclusion": "결론",
}
RESULT_VALUES = ("before", "after", "change", "p")
MIN_QUOTE = 6
NUMBER = re.compile(r"\d+(?:\.\d+)?")


# 손으로 정하는 분류의 축. 앱(ui/src/library.ts 의 AXES)과 같다.
AXES = ("subject", "ems_tech", "exercise_mode", "outcome")


def fail(code: int, message: str):
    print(message, file=sys.stderr)
    sys.exit(code)


def norm(text: str) -> str:
    text = unicodedata.normalize("NFKC", str(text)).lower()
    text = text.replace("–", "-").replace("—", "-").replace("∼", "~")
    # PDF text sometimes carries control characters where a minus sign was.
    return "".join(ch for ch in text if not ch.isspace() and unicodedata.category(ch) != "Cc")


def numbers(value) -> list[str]:
    if isinstance(value, bool):
        return []
    if isinstance(value, (int, float)):
        value = f"{value:g}"
    return NUMBER.findall(unicodedata.normalize("NFKC", str(value)))


def check_quote(label: str, item: dict, pages: list[str], values) -> list[str]:
    quote = item.get("quote")
    if not isinstance(quote, str) or not quote.strip():
        return [f"NO_QUOTE {label} 근거 문장(quote)이 없습니다"]
    q = norm(quote)
    if len(q) < MIN_QUOTE:
        return [f"SHORT_QUOTE {label} 근거 문장이 너무 짧습니다({MIN_QUOTE}자 이상)"]
    page = item.get("page")
    if not isinstance(page, int) or not 1 <= page <= len(pages):
        return [f"BAD_PAGE {label} 쪽 번호가 없거나 범위({len(pages)}쪽) 밖입니다"]
    problems = []
    if q not in norm(pages[page - 1]):
        found = [i + 1 for i, text in enumerate(pages) if q in norm(text)]
        if found:
            problems.append(f"WRONG_PAGE {label} 근거 문장은 {found[0]}쪽에 있습니다({page}쪽 아님)")
        else:
            return [f"QUOTE_NOT_FOUND {label} 근거 문장이 본문에 없습니다: {quote[:60]}"]
    for name, value in values:
        for n in numbers(value):
            if n not in q:
                problems.append(f"VALUE_NOT_IN_QUOTE {name} 값의 숫자 {n} 이(가) 근거 문장에 없습니다")
                break
    return problems


def check(details: dict, pages: list[str]) -> list[str]:
    problems = []
    fields = details.get("fields") or {}
    if not isinstance(fields, dict):
        return ["UNKNOWN_FIELD fields 형식이 맞지 않습니다(객체여야 함)"]
    for key, item in fields.items():
        if key not in FIELDS:
            problems.append(f"UNKNOWN_FIELD {key} 정해진 항목이 아닙니다: {', '.join(FIELDS)}")
            continue
        if not isinstance(item, dict) or "value" not in item:
            problems.append(f"NO_QUOTE {key} value·page·quote 를 갖춘 객체여야 합니다")
            continue
        problems += check_quote(key, item, pages, [(key, item["value"])])
    categories = details.get("categories") or {}
    if not isinstance(categories, dict):
        problems.append("BAD_CATEGORY categories 형식이 맞지 않습니다(객체여야 함)")
        categories = {}
    for axis, keys in categories.items():
        if axis not in AXES:
            problems.append(f"BAD_CATEGORY categories.{axis} 정해진 축이 아닙니다: {', '.join(AXES)}")
        elif not isinstance(keys, list) or not all(isinstance(k, str) and k for k in keys):
            problems.append(f"BAD_CATEGORY categories.{axis} 분류 키 목록이어야 합니다")
    problems += check_cautions(details.get("cautions"), pages)
    for i, row in enumerate(details.get("results") or []):
        label = f"results[{i}]"
        if not isinstance(row, dict) or not row.get("measure"):
            problems.append(f"NO_QUOTE {label} 측정 항목(measure)이 없습니다")
            continue
        values = [(f"{label}.{k}", row[k]) for k in RESULT_VALUES if row.get(k) not in (None, "")]
        problems += check_quote(label, row, pages, values)
    return problems


def check_cautions(cautions, pages: list[str]) -> list[str]:
    """Notes on weak evidence. Each needs at least one quote from the paper, and
    every number in the note must appear in one of its quotes."""
    if cautions in (None, []):
        return []
    if not isinstance(cautions, list):
        return ["BAD_CAUTION cautions 형식이 맞지 않습니다(목록이어야 함)"]
    problems = []
    for i, item in enumerate(cautions):
        label = f"cautions[{i}]"
        note = item.get("note") if isinstance(item, dict) else None
        evidence = item.get("evidence") if isinstance(item, dict) else None
        if not isinstance(note, str) or not note.strip() or not isinstance(evidence, list) or not evidence:
            problems.append(f"BAD_CAUTION {label} note(메모)와 evidence(근거 문장 목록)가 있어야 합니다")
            continue
        for j, quote in enumerate(evidence):
            if not isinstance(quote, dict):
                problems.append(f"BAD_CAUTION {label}.evidence[{j}] page·quote 를 갖춘 객체여야 합니다")
                continue
            problems += check_quote(f"{label}.evidence[{j}]", quote, pages, [])
        quoted = " ".join(norm(q.get("quote", "")) for q in evidence if isinstance(q, dict))
        for n in numbers(note):
            if n not in quoted:
                problems.append(f"VALUE_NOT_IN_QUOTE {label} 메모의 숫자 {n} 이(가) 근거 문장에 없습니다")
                break
    return problems


def paper_pages(library: Path, paper_id: str) -> list[str]:
    if not (library / "library.json").is_file():
        fail(3, f"논문 서재가 없습니다: {library}")
    paper = next((p for p in library_search.load(library) if p.get("id") == paper_id), None)
    if paper is None:
        fail(2, f"서재에 없는 논문 id 입니다: {paper_id}")
    if not any(t.strip() for t in paper["pages"]):
        fail(2, "이 논문은 본문 글자를 읽지 못했습니다(스캔본일 수 있음). 사람이 PDF를 보고 정리해야 합니다.")
    return paper["pages"]


KEY = re.compile(
    r"(\d\s?hz|µs|μs|㎲|pulse|impulse|frequen|주파수|펄스|weeks?\b|주간|주\s?\d\s?회|sessions?|per week|/week|"
    r"participants|subjects|volunteers|randomi[sz]|무선|대상자|n\s?=\s?\d|aged|years? old|\d+\s?±\s?\d+\s?(?:years|yrs|yr)|"
    r"intensity|강도|rpe|borg|\bmin\b|minutes|분간|miha|bodytec|device|장비|electrode|stimulation phase|rest|휴식|"
    r"drop.?out|탈락|groups?\b|집단|군\b)",
    re.I,
)
SENTENCE = re.compile(r"(?<=[.!?다])\s+")
MAX_KEY = 45
MAX_TABLE = 30


def brief(pages: list[str]) -> str:
    """Abstract plus method and result sentences, each prefixed with its page."""
    out = []
    lowered = [t.lower() for t in pages]
    start = next((i for i, t in enumerate(lowered[:12]) if re.search(r"abstract|초록|요약|summary", t)), 0)
    at = re.search(r"abstract|초록|요약|summary", lowered[start])
    out.append(f"== 초록 ==\n[{start + 1}쪽] {pages[start][at.start() if at else 0:][:2600]}")
    method = next((i for i, t in enumerate(lowered) if re.search(r"\bmethods?\b|material and|연구\s?방법|연구방법", t)), 0)
    end = next((i for i, t in enumerate(lowered) if i > method and re.search(r"\bdiscussion\b|논의|고찰", t)), len(pages) - 1)
    keys, tables = [], []
    for i in range(method, end + 1):
        for sentence in SENTENCE.split(pages[i]):
            sentence = sentence.strip()
            if not sentence:
                continue
            if "±" in sentence and len(tables) < MAX_TABLE:
                tables.append(f"[{i + 1}쪽] {sentence[:420]}")
            elif KEY.search(sentence) and len(keys) < MAX_KEY:
                keys.append(f"[{i + 1}쪽] {sentence[:320]}")
    out.append("== 연구방법 핵심 문장 ==\n" + "\n".join(keys))
    out.append("== 표·수치 ==\n" + "\n".join(tables))
    return "\n\n".join(out)


def page_list(spec: str | None, count: int) -> list[int]:
    if not spec:
        return list(range(1, count + 1))
    out = []
    for part in spec.split(","):
        a, _, b = part.strip().partition("-")
        try:
            lo, hi = int(a), int(b or a)
        except ValueError:
            fail(2, f"--pages 형식이 맞지 않습니다: {spec} (예: 1-3,7)")
        out += [n for n in range(lo, hi + 1) if 1 <= n <= count]
    return out


def read_details(path: str) -> dict:
    try:
        data = json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        fail(2, f"정리 파일을 읽지 못했습니다: {e}")
    if not isinstance(data, dict):
        fail(2, "정리 파일은 JSON 객체여야 합니다.")
    return data


def main(argv=None):
    parser = argparse.ArgumentParser(description="논문 서재 연구 정보 정리")
    sub = parser.add_subparsers(dest="cmd", required=True)
    show = sub.add_parser("show")
    show.add_argument("id")
    show.add_argument("--pages")
    short = sub.add_parser("brief")
    short.add_argument("id")
    for name in ("check", "save"):
        p = sub.add_parser(name)
        p.add_argument("file")
        p.add_argument("--id", required=True)
    for p in sub.choices.values():
        p.add_argument("--library")
    args = parser.parse_args(argv)
    library = Path(args.library) if args.library else library_search.default_library(os.environ, Path.home())

    if args.cmd == "show":
        pages = paper_pages(library, args.id)
        for n in page_list(args.pages, len(pages)):
            print(f"[{n}쪽]\n{pages[n - 1]}\n")
        return

    if args.cmd == "brief":
        print(brief(paper_pages(library, args.id)))
        return

    details = read_details(args.file)
    pages = paper_pages(library, args.id)
    problems = check(details, pages)
    for problem in problems:
        print(problem)
    if problems:
        sys.exit(1)
    if args.cmd == "save":
        details.setdefault("version", 1)
        details.setdefault("made_at", datetime.date.today().isoformat())
        details["checked_by_person"] = bool(details.get("checked_by_person", False))
        out = library / "details" / f"{args.id}.json"
        out.parent.mkdir(parents=True, exist_ok=True)
        tmp = out.with_suffix(".tmp")
        tmp.write_text(json.dumps(details, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        os.replace(tmp, out)
        print(out)
    else:
        print("통과")


if __name__ == "__main__":
    main()
