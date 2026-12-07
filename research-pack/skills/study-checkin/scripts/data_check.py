#!/usr/bin/env python3
"""연구 데이터 점검. 개인정보 의심 열을 먼저 막고, 누락·형식·범위·중복을 본다. 원본은 고치지 않는다.

  data_check.py pii <csv>
  data_check.py check <csv> --rules <rules.json>

규칙 파일: {"id_column": "pid",
            "columns": {"<열>": {"type": "number"|"text"|"category", "required": true,
                                 "min": 0, "max": 100, "allowed": ["..."]}},
            "same_value": [["<열>", "<열>"]]}   # 한 행에서 두 열 값이 같아야 함(예: 사전·사후 측정기)
출력 줄: ENCODING, PII, MISSING_COLUMN, MISSING_VALUE, FORMAT, RANGE, CATEGORY, DUP_ID, DIFFERENT
NOTE 로 시작하는 줄은 참고용이며 통과/실패에 넣지 않는다(필수가 아닌 열의 빈 값).
값은 출력하지 않는다(행 id만 최대 20개).
종료 코드: 0 통과, 1 문제 있음, 2 입력 오류.
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import math
import re
import sys
from pathlib import Path

PII_HEADER_WORDS = ["이름", "성명", "성함", "name", "전화", "연락처", "휴대", "핸드폰", "폰", "phone", "mobile",
                    "tel", "주민", "rrn", "ssn", "이메일", "메일", "email", "e-mail", "주소", "우편", "address",
                    "생년월일", "생일", "birth", "dob"]
# '대상자명', '참여자명'처럼 '명'으로 끝나는 열은 사람 이름일 수 있어 막는다. 아래는 측정 항목 이름이라 허용한다.
NAME_SUFFIX_ALLOWED = {"병명", "약물명", "진단명", "질환명", "검사명", "기관명", "학교명", "종목명", "운동명",
                       "프로그램명", "변수명"}
PII_VALUE_PATTERNS = [
    ("휴대전화번호", re.compile(r"(?<!\d)01[016789][- ]?\d{3,4}[- ]?\d{4}(?!\d)")),
    ("국제전화번호", re.compile(r"\+82[- ]?0?1[016789][- ]?\d{3,4}[- ]?\d{4}(?!\d)")),
    ("유선전화번호", re.compile(r"(?<!\d)0\d{1,2}-\d{3,4}-\d{4}(?!\d)")),
    ("주민등록번호", re.compile(r"(?<!\d)\d{6}[- ]?[1-4]\d{6}(?!\d)")),
    ("이메일", re.compile(r"[^@\s]+@[^@\s]+\.[A-Za-z]{2,}")),
]
MISSING_MARKERS = {"", "na", "n/a", "#n/a", "nan", "null", "-", ".", "측정불가", "미측정", "결측", "없음"}
MAX_IDS = 20


def fail(code: int, message: str):
    print(message, file=sys.stderr)
    sys.exit(code)


def read_table(path: Path) -> tuple[list[str], list[dict], str]:
    try:
        raw = path.read_bytes()
    except OSError:
        fail(2, f"데이터 파일을 읽지 못했습니다: {path}")
    for encoding, label in (("utf-8-sig", "utf-8"), ("cp949", "cp949")):
        try:
            text = raw.decode(encoding)
            break
        except UnicodeDecodeError:
            continue
    else:
        fail(2, f"UTF-8, CP949 어느 쪽으로도 읽히지 않습니다: {path}")
    reader = csv.DictReader(io.StringIO(text))
    header = [h.strip() for h in (reader.fieldnames or [])]
    rows = [{(k or "").strip(): (v if isinstance(v, str) else "") for k, v in row.items()} for row in reader]
    return header, rows, label


def pii_findings(header: list[str], rows: list[dict]) -> list[str]:
    found = []
    for col in header:
        low = col.lower()
        word = next((w for w in PII_HEADER_WORDS if w in low), None)
        if not word and col.endswith("명") and col not in NAME_SUFFIX_ALLOWED:
            word = "명"
        if word:
            found.append(f"PII {col} 열 이름이 개인정보로 보입니다('{word}')")
            continue
        for label, pattern in PII_VALUE_PATTERNS:
            count = sum(1 for row in rows if pattern.search(row.get(col, "") or ""))
            if count:
                found.append(f"PII {col} {label}로 보이는 값 {count}건")
    return found


def ids_text(ids: list[str]) -> str:
    shown = ", ".join(ids[:MAX_IDS])
    return shown + (f" 외 {len(ids) - MAX_IDS}건" if len(ids) > MAX_IDS else "")


def is_number(value) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def validate_rules(rules) -> None:
    """규칙 파일 형식이 틀리면 종료 코드 2로 멈춘다(점검 결과로 오해하지 않게)."""
    if not isinstance(rules, dict):
        fail(2, "규칙 파일은 JSON 객체여야 합니다.")
    if "id_column" in rules and not isinstance(rules["id_column"], str):
        fail(2, "규칙 파일의 id_column은 문자열이어야 합니다.")
    columns = rules.get("columns", {})
    if not isinstance(columns, dict):
        fail(2, "규칙 파일의 columns는 객체여야 합니다.")
    for col, spec in columns.items():
        if not isinstance(spec, dict):
            fail(2, f"규칙 파일의 columns.{col} 은 객체여야 합니다.")
        if spec.get("type", "text") not in ("number", "text", "category"):
            fail(2, f"columns.{col}.type 은 number, text, category 중 하나여야 합니다.")
        for key in ("min", "max"):
            if key in spec and spec[key] is not None and not is_number(spec[key]):
                fail(2, f"columns.{col}.{key} 는 숫자여야 합니다.")
        if "allowed" in spec and not isinstance(spec["allowed"], list):
            fail(2, f"columns.{col}.allowed 는 목록이어야 합니다.")
        if "required" in spec and not isinstance(spec["required"], bool):
            fail(2, f"columns.{col}.required 는 true 또는 false여야 합니다.")
    same = rules.get("same_value", [])
    if not isinstance(same, list) or not all(
            isinstance(pair, list) and len(pair) == 2 and all(isinstance(c, str) for c in pair) for pair in same):
        fail(2, "규칙 파일의 same_value 는 [[\"열\", \"열\"], ...] 형식이어야 합니다.")


def rule_findings(header, rows, rules) -> list[str]:
    out = []
    id_col = rules.get("id_column")
    columns = rules.get("columns", {})
    same_pairs = rules.get("same_value", [])
    expected = ([id_col] if id_col else []) + list(columns) + [c for pair in same_pairs for c in pair]
    for col in dict.fromkeys(expected):
        if col not in header:
            out.append(f"MISSING_COLUMN {col}")

    def row_id(i, row):
        value = (row.get(id_col) or "").strip() if id_col else ""
        return value or f"{i + 2}행"

    if id_col in header:
        seen = {}
        for row in rows:
            key = (row.get(id_col) or "").strip()
            seen[key] = seen.get(key, 0) + 1
        for key, n in seen.items():
            if n > 1:
                out.append(f"DUP_ID {key} {n}회")

    for col, spec in columns.items():
        if col not in header:
            continue
        missing, bad_format, out_range, bad_cat = [], [], [], []
        for i, row in enumerate(rows):
            rid = row_id(i, row)
            value = (row.get(col) or "").strip()
            # '없음'처럼 허용값 목록에 있으면 결측이 아니라 실제 응답이다.
            if value.casefold() in MISSING_MARKERS and value not in (spec.get("allowed") or []):
                missing.append(rid)
                continue
            kind = spec.get("type", "text")
            if kind == "number":
                try:
                    number = float(value)
                    if not math.isfinite(number):
                        raise ValueError
                except ValueError:
                    bad_format.append(rid)
                    continue
                low, high = spec.get("min"), spec.get("max")
                if (low is not None and number < low) or (high is not None and number > high):
                    out_range.append(rid)
            elif kind == "category" and spec.get("allowed") and value not in spec["allowed"]:
                bad_cat.append(rid)
        if missing and spec.get("required"):
            out.append(f"MISSING_VALUE {col} {len(missing)}건 (행: {ids_text(missing)})")
        elif missing:
            out.append(f"NOTE MISSING_VALUE {col} {len(missing)}건 필수 아님 (행: {ids_text(missing)})")
        if bad_format:
            out.append(f"FORMAT {col} {len(bad_format)}건 숫자가 아님 (행: {ids_text(bad_format)})")
        if out_range:
            out.append(f"RANGE {col} {len(out_range)}건 허용 범위 밖 (행: {ids_text(out_range)})")
        if bad_cat:
            out.append(f"CATEGORY {col} {len(bad_cat)}건 허용되지 않은 값 (행: {ids_text(bad_cat)})")

    for a, b in same_pairs:
        if a not in header or b not in header:
            continue
        differ = []
        for i, row in enumerate(rows):
            va, vb = (row.get(a) or "").strip(), (row.get(b) or "").strip()
            # 한쪽이 비어 있으면(탈락 등) 비교하지 않는다. 빈 값은 위의 MISSING_VALUE 가 알린다.
            if va.casefold() in MISSING_MARKERS or vb.casefold() in MISSING_MARKERS:
                continue
            if va != vb:
                differ.append(row_id(i, row))
        if differ:
            out.append(f"DIFFERENT {a} {b} {len(differ)}건 값이 다름 (행: {ids_text(differ)})")
    return out


def finish(lines: list[str], ok_message: str):
    for line in lines:
        print(line)
    if any(not line.startswith("NOTE ") for line in lines):
        sys.exit(1)
    print(ok_message)


def cmd_pii(args):
    header, rows, encoding = read_table(Path(args.csv))
    print(f"ENCODING {encoding}")
    finish(pii_findings(header, rows), "OK 개인정보로 보이는 열 없음")


def cmd_check(args):
    try:
        rules = json.loads(Path(args.rules).read_text(encoding="utf-8-sig"))
    except (OSError, ValueError):
        fail(2, f"규칙 파일을 읽지 못했습니다: {args.rules}")
    validate_rules(rules)
    header, rows, encoding = read_table(Path(args.csv))
    print(f"ENCODING {encoding}")
    pii = pii_findings(header, rows)
    if pii:
        for line in pii:
            print(line)
        print("개인정보로 보이는 열이 있어 점검을 멈췄습니다. 익명 코드로 바꾼 파일을 다시 넣어 주세요.")
        sys.exit(1)
    finish(rule_findings(header, rows, rules), f"OK {len(rows)}행 점검 통과")


def main(argv=None):
    parser = argparse.ArgumentParser(description="연구 데이터 점검")
    sub = parser.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("pii")
    p.add_argument("csv")
    p.set_defaults(func=cmd_pii)
    p = sub.add_parser("check")
    p.add_argument("csv")
    p.add_argument("--rules", required=True)
    p.set_defaults(func=cmd_check)
    args = parser.parse_args(argv)
    args.func(args)


if __name__ == "__main__":
    main()
