#!/usr/bin/env python3
"""결과 파일에 출처 꼬리표(<파일>.meta.json)를 단다.

  origin_tag.py tag <파일> --origin simulated|real --source <글>
  origin_tag.py read <파일>

폴더 규칙: 경로에서 마지막 'study' 조각 바로 다음 조각이
  sim            → simulated 만 허용
  data, results  → real 만 허용
"""

from __future__ import annotations

import argparse
import datetime
import json
import sys
from pathlib import Path

ORIGINS = ("simulated", "real")
FOLDER_RULE = {"sim": "simulated", "data": "real", "results": "real"}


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


def meta_path(path: Path) -> Path:
    return path.with_name(path.name + ".meta.json")


def cmd_tag(args):
    path = Path(args.file)
    if not path.is_file():
        fail(2, f"파일이 없습니다: {path}")
    area = study_area(path)
    required = FOLDER_RULE.get(area)
    if required and required != args.origin:
        fail(1, f"'{area}/' 폴더에는 {required} 출처만 둘 수 있습니다: {path}")
    old = meta_path(path)
    if args.origin == "real" and old.is_file():
        try:
            previous = json.loads(old.read_text(encoding="utf-8")).get("origin")
        except (ValueError, AttributeError):
            previous = None
        if previous == "simulated":
            fail(1, f"시뮬레이션 꼬리표를 real 로 바꿀 수 없습니다. 실제 데이터는 data/ 또는 results/ 에 새 파일로 두세요: {path}")
    meta = {
        "origin": args.origin,
        "source": args.source,
        "created": datetime.datetime.now().replace(microsecond=0).isoformat(),
    }
    meta_path(path).write_text(json.dumps(meta, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(meta, ensure_ascii=False))


def cmd_read(args):
    path = meta_path(Path(args.file))
    if not path.is_file():
        fail(1, f"출처 꼬리표가 없습니다: {path}")
    try:
        meta = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        fail(1, f"출처 꼬리표를 읽지 못했습니다: {path}")
    print(json.dumps(meta, ensure_ascii=False))


def main(argv=None):
    parser = argparse.ArgumentParser(description="출처 꼬리표")
    sub = parser.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("tag")
    p.add_argument("file")
    p.add_argument("--origin", choices=ORIGINS, required=True)
    p.add_argument("--source", required=True)
    p.set_defaults(func=cmd_tag)
    p = sub.add_parser("read")
    p.add_argument("file")
    p.set_defaults(func=cmd_read)
    args = parser.parse_args(argv)
    args.func(args)


if __name__ == "__main__":
    main()
