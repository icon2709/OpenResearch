#!/usr/bin/env python3
"""마크다운 원고를 워드(.docx)로 만든다 (pandoc 필요).

  build_docx.py <원고.md> --out <파일.docx> [--reference-doc <양식.docx>]
                [--bibliography <refs.json>] [--csl <파일.csl>]

종료 코드: 0 성공, 2 입력 오류, 3 pandoc 없음, 4 pandoc 실행 실패.
"""
import argparse
import shutil
import subprocess
import sys
from pathlib import Path

# --csl 을 주지 않으면 쓰는 기본 인용 양식: (김민수, 이영희, 2021), (김민수 외, 2021)
DEFAULT_CSL = Path(__file__).resolve().parent.parent / "assets" / "kr-author-date.csl"


def fail(code: int, message: str):
    print(message, file=sys.stderr)
    sys.exit(code)


def command(md, out, reference_doc, bibliography, csl) -> list[str]:
    cmd = ["pandoc", str(md), "-o", str(out)]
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
    parser.add_argument("--reference-doc")
    parser.add_argument("--bibliography")
    parser.add_argument("--csl")
    args = parser.parse_args(argv)
    for label, value in (("원고", args.md), ("--reference-doc", args.reference_doc),
                         ("--bibliography", args.bibliography), ("--csl", args.csl)):
        if value and not Path(value).is_file():
            fail(2, f"{label} 파일이 없습니다: {value}")
    if not shutil.which("pandoc"):
        fail(3, "pandoc 이 설치되어 있지 않습니다. 사용자 승인을 받아 'brew install pandoc'으로 설치한 뒤 다시 실행하세요.")
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    csl = args.csl or (DEFAULT_CSL if args.bibliography and DEFAULT_CSL.is_file() else None)
    cmd = command(args.md, args.out, args.reference_doc, args.bibliography, csl)
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        fail(4, "pandoc 실행에 실패했습니다:\n" + r.stderr.strip()[-2000:])
    print(args.out)


if __name__ == "__main__":
    main()
