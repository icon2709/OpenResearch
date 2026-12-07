#!/usr/bin/env python3
"""시뮬레이션 실행 하나를 기록하고 모든 산출물에 simulated 꼬리표를 단다.

  sim_record.py write --out <study>/sim/<이름> --assumptions <csv> --seed <정수>
                      --summary <json 파일> [--source <실험 id>]

가정표 열: name,value,basis,ref_id,note
  basis 는 '추정' 또는 '문헌'. '문헌'이면 ref_id(20-refs.csv의 ref_id)가 필요하다.
"""

from __future__ import annotations

import argparse
import csv
import datetime
import io
import json
import sys
from pathlib import Path

COLUMNS = ["name", "value", "basis", "ref_id", "note"]
BASES = ("추정", "문헌")


def fail(code: int, message: str):
    print(message, file=sys.stderr)
    sys.exit(code)


def study_area(path: Path) -> str | None:
    # macOS 기본 파일시스템은 대소문자를 가리지 않으므로 Sim/, SIM/ 도 sim/ 으로 본다.
    parts = [part.casefold() for part in path.resolve().parts]
    idx = [i for i, part in enumerate(parts) if part == "study"]
    if not idx or idx[-1] + 1 >= len(parts):
        return None
    return parts[idx[-1] + 1]


def read_assumptions(path: Path) -> list[dict]:
    try:
        text = path.read_text(encoding="utf-8-sig")
    except (OSError, UnicodeDecodeError) as e:
        fail(2, f"가정표를 읽지 못했습니다: {path} ({e.__class__.__name__})")
    rows = list(csv.DictReader(io.StringIO(text)))
    header = list(rows[0].keys()) if rows else next(csv.reader(io.StringIO(text)), [])
    missing = [c for c in COLUMNS if c not in header]
    if missing:
        fail(1, f"가정표에 열이 없습니다: {', '.join(missing)} (필요한 열: {','.join(COLUMNS)})")
    if not rows:
        fail(1, "가정표에 가정이 하나도 없습니다.")
    problems = []
    for row in rows:
        name = (row.get("name") or "").strip()
        basis = (row.get("basis") or "").strip()
        if basis not in BASES:
            problems.append(f"{name}: basis는 '추정' 또는 '문헌'이어야 합니다 (받은 값: '{basis}')")
        elif basis == "문헌" and not (row.get("ref_id") or "").strip():
            problems.append(f"{name}: 근거가 문헌이면 ref_id가 필요합니다")
    if problems:
        fail(1, "가정표 문제:\n" + "\n".join(problems))
    return rows


def tag(path: Path, source: str, created: str):
    meta = {"origin": "simulated", "source": source, "created": created}
    path.with_name(path.name + ".meta.json").write_text(
        json.dumps(meta, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def cmd_write(args):
    out = Path(args.out)
    if study_area(out) != "sim":
        fail(2, f"--out 은 <study>/sim/ 아래여야 합니다: {out}")
    try:
        summary = json.loads(Path(args.summary).read_text(encoding="utf-8-sig"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as e:
        fail(2, f"--summary JSON을 읽지 못했습니다: {args.summary} ({e.__class__.__name__})")
    rows = read_assumptions(Path(args.assumptions))

    out.mkdir(parents=True, exist_ok=True)
    created = datetime.datetime.now().replace(microsecond=0).isoformat()
    with (out / "assumptions.csv").open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=COLUMNS, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(rows)
    run = {"seed": args.seed, "created": created, "summary": summary}
    (out / "run.json").write_text(json.dumps(run, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    source = args.source or out.name
    tagged = 0
    for path in sorted(out.rglob("*")):
        if path.is_file() and not path.name.endswith(".meta.json") and "__pycache__" not in path.parts:
            tag(path, source, created)
            tagged += 1
    print(json.dumps({"out": str(out), "seed": args.seed, "tagged": tagged}, ensure_ascii=False))


def main(argv=None):
    parser = argparse.ArgumentParser(description="시뮬레이션 기록")
    sub = parser.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("write")
    p.add_argument("--out", required=True)
    p.add_argument("--assumptions", required=True)
    p.add_argument("--seed", type=int, required=True)
    p.add_argument("--summary", required=True)
    p.add_argument("--source")
    p.set_defaults(func=cmd_write)
    args = parser.parse_args(argv)
    args.func(args)


if __name__ == "__main__":
    main()
