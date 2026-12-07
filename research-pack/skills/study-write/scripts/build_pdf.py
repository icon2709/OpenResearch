#!/usr/bin/env python3
"""마크다운 문서를 보기 좋은 PDF(A4)로 만든다. pandoc 으로 HTML 을 만들고 크롬으로 인쇄한다.

  build_pdf.py <문서.md> --out <파일.pdf> [--bibliography <refs.json>] [--csl <파일.csl>]
               [--journal kjpe] [--banner <문구>]

`study/sim/` 아래 문서는 모든 쪽 아래에 "시뮬레이션 자료" 표시가 붙는다(--banner 로 바꿀 수 있다).
크롬은 RESEARCH_PACK_CHROME, 아니면 알려진 설치 위치(크롬, 엣지, 크로미움, 브레이브)에서 찾는다.

종료 코드: 0 성공, 2 입력 오류, 3 pandoc 또는 크롬 없음, 4 변환 실패.
"""

from __future__ import annotations

import argparse
import html
import importlib.util
import os
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
_spec = importlib.util.spec_from_file_location("research_pack_build_docx", HERE / "build_docx.py")
build_docx = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(build_docx)

SIM_BANNER = "시뮬레이션(가상 데이터)으로 만든 문서입니다. 실제 연구 결과가 아닙니다."
SIM_FOOTER = "시뮬레이션 자료(실제 결과 아님)"

BROWSERS = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    str(Path.home() / "Applications/Google Chrome.app/Contents/MacOS/Google Chrome"),
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
]


def is_simulated(md: Path) -> bool:
    parts = md.resolve().parts
    return any(a == "study" and b == "sim" for a, b in zip(parts, parts[1:]))


def find_browser(environ, candidates) -> str | None:
    wanted = environ.get("RESEARCH_PACK_CHROME")
    if wanted:
        return wanted if os.path.isfile(wanted) and os.access(wanted, os.X_OK) else None
    if "RESEARCH_PACK_BROWSERS" in environ:
        candidates = [c for c in environ["RESEARCH_PACK_BROWSERS"].split(os.pathsep) if c]
    for c in candidates:
        if os.path.isfile(c) and os.access(c, os.X_OK):
            return c
    return None


SANS = '"Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", "맑은 고딕", sans-serif'


def style(banner: str | None, footer: str | None = None) -> str:
    """인쇄용 서식: A4, 쪽 번호, 학술 문서식 표(가로줄만), 한국어 줄바꿈은 어절 단위."""
    note = footer or banner
    foot = f'"{note}"' if note else '""'
    css = f"""
@page {{
  size: A4;
  margin: 22mm 20mm 20mm 20mm;
  @bottom-right {{ content: counter(page) " / " counter(pages); font: 8.5pt {SANS}; color: #6b6b6b; }}
  @bottom-left {{ content: {foot}; font: 8pt {SANS}; color: #9a5b00; }}
}}
html {{ -webkit-print-color-adjust: exact; print-color-adjust: exact; }}
body {{
  font-family: {SANS}; font-size: 10.5pt; line-height: 1.72; color: #1d1d1f;
  word-break: keep-all; overflow-wrap: anywhere; margin: 0; padding: 0; max-width: none; hyphens: manual;
}}
h1, h2, h3, h4 {{ line-height: 1.35; break-after: avoid; color: #111; }}
h1 {{ font-size: 18pt; font-weight: 700; margin: 0 0 6mm; padding-bottom: 3mm; border-bottom: 1.2pt solid #0f6b62; }}
header#title-block-header {{ margin-bottom: 6mm; }}
header#title-block-header h1.title {{ margin-bottom: 2mm; }}
header#title-block-header p {{ margin: 0; color: #555; }}
h2 {{ font-size: 13pt; font-weight: 700; margin: 8mm 0 2.5mm; }}
h3 {{ font-size: 11pt; font-weight: 700; margin: 5mm 0 2mm; }}
h4 {{ font-size: 10.5pt; font-weight: 600; margin: 4mm 0 1.5mm; }}
p {{ margin: 0 0 2.6mm; }}
ul, ol {{ margin: 0 0 2.6mm; padding-left: 6mm; }}
li {{ margin: 0.6mm 0; }}
li > p {{ margin: 0; }}
strong {{ font-weight: 700; }}
a {{ color: inherit; text-decoration: none; }}
code {{ font-family: "SF Mono", Menlo, Consolas, monospace; font-size: 8.8pt; background: #f2f2f0; padding: 0 1mm; border-radius: 1mm; }}
pre {{ background: #f6f6f4; padding: 3mm; border-radius: 1.5mm; font-size: 8.5pt; white-space: pre-wrap; break-inside: avoid; }}
pre code {{ background: none; padding: 0; }}
blockquote {{ margin: 0 0 3mm; padding: 1.5mm 4mm; border-left: 1mm solid #d5d5d0; color: #444; background: #fafaf8; }}
blockquote p:last-child {{ margin-bottom: 0; }}
table {{ display: table; overflow: visible; border-collapse: collapse; width: 100%; margin: 3mm 0 5mm; font-size: 9pt; line-height: 1.45;
  border-top: 1.2pt solid #111; border-bottom: 1.2pt solid #111; break-inside: auto; }}
thead th {{ border-bottom: 0.6pt solid #111; font-weight: 700; text-align: left; }}
th, td {{ padding: 1.6mm 2.2mm; vertical-align: top; }}
tbody tr + tr td {{ border-top: 0.3pt solid #d9d9d4; }}
tr {{ break-inside: avoid; }}
caption {{ caption-side: top; text-align: left; font-weight: 700; font-size: 9.5pt; padding-bottom: 1.5mm; }}
img {{ max-width: 100%; }}
figure {{ margin: 4mm 0; text-align: center; break-inside: avoid; }}
figcaption {{ font-size: 9pt; color: #444; margin-top: 1.5mm; }}
hr {{ border: none; border-top: 0.6pt solid #ccc; margin: 5mm 0; }}
input[type=checkbox] {{ margin-right: 1.5mm; }}
#refs, .references {{ font-size: 9.5pt; }}
.csl-entry {{ margin-bottom: 1.6mm; padding-left: 6mm; text-indent: -6mm; }}
.sim-banner {{ margin: 0 0 6mm; padding: 2.5mm 4mm; border: 0.8pt solid #e0a43a; background: #fff6e5;
  color: #7a4a00; font-size: 9.5pt; font-weight: 600; border-radius: 1.5mm; }}
"""
    return "<style>" + css + "</style>\n"


def pandoc_command(md: Path, out_html: Path, head: Path, before: Path | None, bibliography, csl,
                   pandoc: str = "pandoc") -> list[str]:
    cmd = [pandoc, str(md), "-f", "markdown", "-t", "html5", "--standalone", "--embed-resources",
           f"--resource-path={md.parent}", f"--include-in-header={head}",
           "--metadata", f"pagetitle={md.stem}", "-o", str(out_html)]
    if before:
        cmd.append(f"--include-before-body={before}")
    if bibliography:
        cmd += ["--citeproc", f"--bibliography={bibliography}"]
        if csl:
            cmd.append(f"--csl={csl}")
    return cmd


def browser_command(browser: str, html_file: Path, out: Path, profile: Path) -> list[str]:
    return [browser, "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
            "--disable-extensions", f"--user-data-dir={profile}", "--no-pdf-header-footer",
            f"--print-to-pdf={out}", html_file.resolve().as_uri() if html_file.exists() else f"file://{html_file}"]


def main(argv=None):
    parser = argparse.ArgumentParser(description="PDF 파일 만들기")
    parser.add_argument("md")
    parser.add_argument("--out", required=True)
    parser.add_argument("--journal", choices=build_docx.journal_names())
    parser.add_argument("--bibliography")
    parser.add_argument("--csl")
    parser.add_argument("--banner", help="모든 쪽 아래와 첫 쪽 위에 넣을 문구")
    args = parser.parse_args(argv)
    md = Path(args.md)
    if args.journal and not args.csl:
        args.csl = str(build_docx.JOURNALS / args.journal / f"{args.journal}.csl")
    for label, value in (("문서", args.md), ("--bibliography", args.bibliography), ("--csl", args.csl)):
        if value and not Path(value).is_file():
            build_docx.fail(2, f"{label} 파일이 없습니다: {value}")
    pandoc = build_docx.find_tool("pandoc", extra_dirs=build_docx.tool_dirs(os.environ))
    if not pandoc:
        build_docx.fail(3, "pandoc 이 설치되어 있지 않습니다. 사용자 승인을 받아 'brew install pandoc'으로 설치한 뒤 다시 실행하세요.")
    browser = find_browser(os.environ, BROWSERS)
    if not browser:
        build_docx.fail(3, "PDF를 만들 크롬(또는 엣지·크로미움)을 찾지 못했습니다. 워드 파일만 만들거나, "
                           "RESEARCH_PACK_CHROME 에 브라우저 실행 파일 경로를 적어 주세요.")
    banner = args.banner if args.banner is not None else (SIM_BANNER if is_simulated(md) else None)
    csl = args.csl or (str(build_docx.DEFAULT_CSL) if args.bibliography and build_docx.DEFAULT_CSL.is_file() else None)
    out = Path(args.out).resolve()
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="research-pack-pdf-") as tmp:
        t = Path(tmp)
        head, html_file = t / "head.html", t / "doc.html"
        footer = SIM_FOOTER if banner == SIM_BANNER else None
        head.write_text(style(banner, footer), encoding="utf-8")
        before = None
        if banner:
            before = t / "before.html"
            before.write_text(f'<div class="sim-banner">{html.escape(banner)}</div>\n', encoding="utf-8")
        r = subprocess.run(pandoc_command(md.resolve(), html_file, head, before, args.bibliography, csl, pandoc),
                           capture_output=True, text=True)
        if r.returncode != 0:
            build_docx.fail(4, "pandoc 실행에 실패했습니다:\n" + r.stderr.strip()[-2000:])
        tmp_pdf = t / "out.pdf"
        try:
            r = subprocess.run(browser_command(browser, html_file, tmp_pdf, t / "profile"),
                               capture_output=True, text=True, timeout=180)
        except subprocess.TimeoutExpired:
            build_docx.fail(4, "크롬이 PDF를 3분 안에 만들지 못했습니다.")
        if r.returncode != 0 or not tmp_pdf.is_file() or tmp_pdf.stat().st_size == 0:
            build_docx.fail(4, "크롬으로 PDF를 만들지 못했습니다:\n" + (r.stderr or "").strip()[-2000:])
        out.write_bytes(tmp_pdf.read_bytes())
    print(out)


if __name__ == "__main__":
    main()
