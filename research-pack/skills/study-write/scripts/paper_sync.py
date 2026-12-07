#!/usr/bin/env python3
"""원고를 세션 작업 폴더와 산출물 폴더(<study>/paper/src/) 사이에서 보관하고 꺼낸다.

  paper_sync.py save <작업 폴더> <study> --files <경로>...
  paper_sync.py restore <작업 폴더> <study> [--force]

save: 이전 보관본은 <study>/paper/history/<YYYYMMDD-HHMMSS>/ 로 옮긴다.
      이전 보관본에 있던 파일을 이번에 빠뜨리면 not_saved 로 알린다(history 에만 남는다).
restore: 작업 폴더에 내용이 다른 같은 이름의 파일이 있으면 아무것도 바꾸지 않고 1로 끝낸다.
         작업 폴더에 보관본에 없는 다른 원고(.tex/.md/.bib)가 있으면 other_manuscripts 로 알린다.
종료 코드: 0 성공, 1 덮어쓰기 거부, 2 입력 오류.
"""

from __future__ import annotations

import argparse
import datetime
import hashlib
import json
import shutil
import sys
from pathlib import Path, PurePosixPath

SYNC = ".sync.json"
MANUSCRIPT_SUFFIXES = {".tex", ".md", ".bib"}


def saved_paths(src: Path) -> list[str]:
    try:
        return [f["path"] for f in json.loads((src / SYNC).read_text(encoding="utf-8"))["files"]]
    except (OSError, ValueError, KeyError, TypeError):
        return []


def fail(code: int, message: str):
    print(message, file=sys.stderr)
    sys.exit(code)


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def safe_rel(text: str) -> PurePosixPath:
    rel = PurePosixPath(text)
    if not text or rel.is_absolute() or ".." in rel.parts:
        fail(2, f"작업 폴더 기준 상대 경로여야 합니다: {text}")
    return rel


def cmd_save(args):
    work, study = Path(args.work), Path(args.study)
    rels = [safe_rel(f) for f in args.files]
    for rel in rels:
        if not (work / rel).is_file():
            fail(2, f"파일이 없습니다: {work / rel}")
    paper = study / "paper"
    src = paper / "src"
    previous = saved_paths(src)
    if src.is_dir() and any(src.iterdir()):
        stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
        dest = paper / "history" / stamp
        n = 1
        while dest.exists():
            dest = paper / "history" / f"{stamp}-{n}"
            n += 1
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(str(src), str(dest))
    else:
        dest = None
    src.mkdir(parents=True, exist_ok=True)
    files = []
    for rel in rels:
        target = src / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(work / rel, target)
        files.append({"path": rel.as_posix(), "sha256": sha256(target)})
    meta = {"saved_at": datetime.datetime.now().replace(microsecond=0).isoformat(), "files": files}
    (src / SYNC).write_text(json.dumps(meta, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    now = {f["path"] for f in files}
    not_saved = sorted(p for p in previous if p not in now)
    for p in not_saved:
        print(f"NOT_SAVED {p} — 이전 보관본에만 있던 파일이라 {dest} 에만 남았습니다", file=sys.stderr)
    print(json.dumps({"saved": len(files), "to": str(src), "not_saved": not_saved}, ensure_ascii=False))


def cmd_restore(args):
    work, study = Path(args.work), Path(args.study)
    src = study / "paper" / "src"
    try:
        meta = json.loads((src / SYNC).read_text(encoding="utf-8"))
        files = [f["path"] for f in meta["files"]]
    except (OSError, ValueError, KeyError, TypeError):
        fail(2, f"보관된 원고가 없습니다: {src / SYNC}")
    rels = [safe_rel(p) for p in files]
    conflicts = []
    for rel in rels:
        dest, saved = work / rel, src / rel
        if not saved.is_file():
            fail(2, f"보관본에서 파일이 빠져 있습니다: {saved}")
        if dest.exists() and sha256(dest) != sha256(saved) and not args.force:
            conflicts.append(rel.as_posix())
    if conflicts:
        print("작업 폴더에 보관본과 내용이 다른 파일이 있어 꺼내지 않았습니다:")
        for c in conflicts:
            print(f"CONFLICT {c}")
        print("어느 쪽을 쓸지 사용자에게 확인한 뒤, 보관본을 쓰려면 --force 를 붙입니다.")
        sys.exit(1)
    saved = {rel.as_posix() for rel in rels}
    folders = {rel.parent for rel in rels}
    others = sorted(
        (folder / p.name).as_posix()
        for folder in folders if (work / folder).is_dir()
        for p in (work / folder).iterdir()
        if p.is_file() and p.suffix.lower() in MANUSCRIPT_SUFFIXES and (folder / p.name).as_posix() not in saved
    )
    for rel in rels:
        dest = work / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src / rel, dest)
    for p in others:
        print(f"OTHER_MANUSCRIPT {p} — 보관본에 없는 원고가 작업 폴더에 함께 있습니다. 어느 원고를 쓸지 확인하세요",
              file=sys.stderr)
    print(json.dumps({"restored": len(rels), "to": str(work), "other_manuscripts": others}, ensure_ascii=False))


def main(argv=None):
    parser = argparse.ArgumentParser(description="원고 보관")
    sub = parser.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("save")
    p.add_argument("work")
    p.add_argument("study")
    p.add_argument("--files", nargs="+", required=True)
    p.set_defaults(func=cmd_save)
    p = sub.add_parser("restore")
    p.add_argument("work")
    p.add_argument("study")
    p.add_argument("--force", action="store_true")
    p.set_defaults(func=cmd_restore)
    args = parser.parse_args(argv)
    args.func(args)


if __name__ == "__main__":
    main()
