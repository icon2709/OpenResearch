#!/usr/bin/env python3
"""연구 데이터 점검. 개인정보 의심 열을 먼저 막고, 누락·형식·범위·중복을 본다. 원본은 고치지 않는다.

  data_check.py pii <csv>
  data_check.py check <csv> --rules <rules.json>

규칙 파일: {"id_column": "pid",
            "columns": {"<열>": {"type": "number"|"text"|"category", "required": true,
                                 "min": 0, "max": 100, "allowed": ["..."]}}}
출력 줄: ENCODING, PII, MISSING_COLUMN, MISSING_VALUE, FORMAT, RANGE, CATEGORY, DUP_ID
값은 출력하지 않는다(행 id만 최대 20개).
종료 코드: 0 통과, 1 문제 있음, 2 입력 오류.
"""
import argparse
import csv
import io
import json
import math
import re
import sys
from pathlib import Path

PII_HEADER_WORDS = ["이름", "성명", "성함", "name", "전화", "연락처", "휴대", "phone", "mobile",
                    "주민", "rrn", "ssn", "이메일", "email", "e-mail", "주소", "address", "생년월일", "birth"]
PII_VALUE_PATTERNS = [
    ("휴대전화번호", re.compile(r"(?<!\d)01[016789][- ]?\d{3,4}[- ]?\d{4}(?!\d)")),
    ("주민등록번호", re.compile(r"(?<!\d)\d{6}[- ]?[1-4]\d{6}(?!\d)")),
    ("이메일", re.compile(r"[^@\s]+@[^@\s]+\.[A-Za-z]{2,}")),
]
MISSING_MARKERS = {"", "na", "n/a", "-", ".", "측정불가", "결측"}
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


def rule_findings(header, rows, rules) -> list[str]:
    out = []
    id_col = rules.get("id_column")
    columns = rules.get("columns", {})
    if not isinstance(columns, dict):
        fail(2, "규칙 파일의 columns는 객체여야 합니다.")
    for col in ([id_col] if id_col else []) + list(columns):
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
            if value.casefold() in MISSING_MARKERS:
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
        if bad_format:
            out.append(f"FORMAT {col} {len(bad_format)}건 숫자가 아님 (행: {ids_text(bad_format)})")
        if out_range:
            out.append(f"RANGE {col} {len(out_range)}건 허용 범위 밖 (행: {ids_text(out_range)})")
        if bad_cat:
            out.append(f"CATEGORY {col} {len(bad_cat)}건 허용되지 않은 값 (행: {ids_text(bad_cat)})")
    return out


def finish(lines: list[str], ok_message: str):
    for line in lines:
        print(line)
    if lines:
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
    if not isinstance(rules, dict):
        fail(2, "규칙 파일은 JSON 객체여야 합니다.")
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
