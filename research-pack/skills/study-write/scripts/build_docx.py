#!/usr/bin/env python3
"""마크다운 원고를 워드(.docx)로 만든다 (pandoc 필요).

  build_docx.py <원고.md> --out <파일.docx> [--journal kjpe] [--reference-doc <양식.docx>]
                [--bibliography <refs.json>] [--csl <파일.csl>]

--journal: assets/journals/<이름>/ 의 인용 양식(<이름>.csl)과 워드 서식(reference.docx)을 쓴다.
           --csl, --reference-doc 을 함께 주면 그쪽이 우선한다.

종료 코드: 0 성공, 2 입력 오류, 3 pandoc 없음, 4 pandoc 실행 실패.
"""

from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
from pathlib import Path

# --csl 을 주지 않으면 쓰는 기본 인용 양식: (김민수, 이영희, 2021), (김민수 외, 2021)
ASSETS = Path(__file__).resolve().parent.parent / "assets"
DEFAULT_CSL = ASSETS / "kr-author-date.csl"
JOURNALS = ASSETS / "journals"


def journal_names() -> list[str]:
    return sorted(p.name for p in JOURNALS.iterdir() if p.is_dir()) if JOURNALS.is_dir() else []


# 앱(OpenResearch.command)은 PATH=/usr/bin:/bin 으로 실행되어 brew 로 설치한 도구가 PATH 에 없다.
# 그래서 PATH 다음에 이 폴더들도 찾아본다. 다른 곳에 설치했으면 RESEARCH_PACK_TOOL_DIRS(콜론 구분)로 바꾼다.
DEFAULT_TOOL_DIRS = ("/opt/homebrew/bin", "/usr/local/bin")


def tool_dirs(environ) -> list[str]:
    if "RESEARCH_PACK_TOOL_DIRS" in environ:
        return [d for d in environ["RESEARCH_PACK_TOOL_DIRS"].split(":") if d]
    return list(DEFAULT_TOOL_DIRS)


def find_tool(name: str, path: str | None = None, extra_dirs=DEFAULT_TOOL_DIRS) -> str | None:
    found = shutil.which(name, path=path)
    if found:
        return found
    for d in extra_dirs:
        candidate = os.path.join(d, name)
        if os.path.isfile(candidate) and os.access(candidate, os.X_OK):
            return candidate
    return None


def fail(code: int, message: str):
    print(message, file=sys.stderr)
    sys.exit(code)


def command(md, out, reference_doc, bibliography, csl, pandoc: str = "pandoc") -> list[str]:
    cmd = [pandoc, str(md), "-o", str(out)]
    if reference_doc:
        cmd.append(f"--reference-doc={reference_doc}")
    if bibliography:
        cmd += ["--citeproc", f"--bibliography={bibliography}"]
        if csl:
            cmd.append(f"--csl={csl}")
    return cmd


def main(argv=None):
    parser = argparse.ArgumentParser(description="워드 파일 만들기")
    parser.add_argument("md")
    parser.add_argument("--out", required=True)
    parser.add_argument("--journal", choices=journal_names())
    parser.add_argument("--reference-doc")
    parser.add_argument("--bibliography")
    parser.add_argument("--csl")
    args = parser.parse_args(argv)
    if args.journal:
        folder = JOURNALS / args.journal
        args.csl = args.csl or str(folder / f"{args.journal}.csl")
        if (folder / "reference.docx").is_file():
            args.reference_doc = args.reference_doc or str(folder / "reference.docx")
    for label, value in (("원고", args.md), ("--reference-doc", args.reference_doc),
                         ("--bibliography", args.bibliography), ("--csl", args.csl)):
        if value and not Path(value).is_file():
            fail(2, f"{label} 파일이 없습니다: {value}")
    pandoc = find_tool("pandoc", extra_dirs=tool_dirs(os.environ))
    if not pandoc:
        fail(3, "pandoc 이 설치되어 있지 않습니다. 사용자 승인을 받아 'brew install pandoc'으로 설치한 뒤 다시 실행하세요.")
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    csl = args.csl or (DEFAULT_CSL if args.bibliography and DEFAULT_CSL.is_file() else None)
    cmd = command(args.md, args.out, args.reference_doc, args.bibliography, csl, pandoc)
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        fail(4, "pandoc 실행에 실패했습니다:\n" + r.stderr.strip()[-2000:])
    print(args.out)


if __name__ == "__main__":
    main()
