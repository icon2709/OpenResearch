#!/usr/bin/env python3
"""연구 진행 상태(study/STATE.md)를 만들고 읽고 갱신한다.

  study_state.py init <study> --title <제목>
  study_state.py show <study>
  study_state.py advance <study> --done <n> --stage <m>
"""

from __future__ import annotations

import argparse
import datetime
import json
import re
import sys
from pathlib import Path

FOLDERS = ["sim", "data/raw", "results", "refs/raw", "pdfs", "paper", "review"]
HEADER_RE = re.compile(r"\A<!-- study-state\n(.*?)\n-->\n", re.S)
MAX_STAGE = 8


def fail(code: int, message: str):
    print(message, file=sys.stderr)
    sys.exit(code)


def today() -> str:
    return datetime.date.today().isoformat()


def render_header(fields: dict) -> str:
    done = ",".join(str(n) for n in fields["done"])
    return (
        "<!-- study-state\n"
        f"title: {fields['title']}\n"
        f"stage: {fields['stage']}\n"
        f"done: {done}\n"
        f"updated: {fields['updated']}\n"
        "-->\n"
    )


def read_state(study: Path) -> tuple[dict, str]:
    path = study / "STATE.md"
    if not path.is_file():
        fail(2, f"{path} 가 없습니다. 먼저 'study_state.py init {study} --title <제목>'으로 만드세요.")
    text = path.read_text(encoding="utf-8")
    m = HEADER_RE.match(text)
    if not m:
        fail(2, f"{path} 첫머리의 '<!-- study-state' 블록을 읽지 못했습니다.")
    raw = {}
    for line in m.group(1).splitlines():
        key, _, value = line.partition(":")
        raw[key.strip()] = value.strip()
    try:
        fields = {
            "title": raw.get("title", ""),
            "stage": int(raw.get("stage", "0")),
            "done": sorted({int(x) for x in raw.get("done", "").split(",") if x.strip()}),
            "updated": raw.get("updated", ""),
        }
    except ValueError:
        fail(2, f"{path} 의 stage 또는 done 값이 숫자가 아닙니다.")
    return fields, text[m.end():]


def check_stage(n: int, label: str):
    if not 0 <= n <= MAX_STAGE:
        fail(2, f"{label} 는 0~{MAX_STAGE} 사이여야 합니다: {n}")


def cmd_init(args):
    study = Path(args.study)
    path = study / "STATE.md"
    if path.exists():
        fail(2, f"{path} 가 이미 있습니다. 이어서 진행하려면 'show'를 쓰세요.")
    for folder in FOLDERS:
        (study / folder).mkdir(parents=True, exist_ok=True)
    fields = {"title": args.title.replace("\n", " "), "stage": 0, "done": [], "updated": today()}
    body = "# 연구 진행 상태\n\n## 다음 할 일\n\n## 열린 질문\n"
    path.write_text(render_header(fields) + body, encoding="utf-8")
    print(json.dumps(fields, ensure_ascii=False))


def cmd_show(args):
    fields, _ = read_state(Path(args.study))
    print(json.dumps(fields, ensure_ascii=False))


def cmd_advance(args):
    check_stage(args.done, "--done")
    check_stage(args.stage, "--stage")
    study = Path(args.study)
    fields, body = read_state(study)
    fields["done"] = sorted(set(fields["done"]) | {args.done})
    fields["stage"] = args.stage
    fields["updated"] = today()
    (study / "STATE.md").write_text(render_header(fields) + body, encoding="utf-8")
    print(json.dumps(fields, ensure_ascii=False))


def main(argv=None):
    parser = argparse.ArgumentParser(description="연구 진행 상태 기록")
    sub = parser.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("init")
    p.add_argument("study")
    p.add_argument("--title", required=True)
    p.set_defaults(func=cmd_init)
    p = sub.add_parser("show")
    p.add_argument("study")
    p.set_defaults(func=cmd_show)
    p = sub.add_parser("advance")
    p.add_argument("study")
    p.add_argument("--done", type=int, required=True)
    p.add_argument("--stage", type=int, required=True)
    p.set_defaults(func=cmd_advance)
    args = parser.parse_args(argv)
    args.func(args)


if __name__ == "__main__":
    main()
