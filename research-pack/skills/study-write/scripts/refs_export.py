#!/usr/bin/env python3
"""20-refs.csv 를 원고용 참고문헌으로 내보낸다.

  refs_export.py <study> --format latex|csljson --out <파일> [--cited-in <원고>...]

latex   : natbib용 thebibliography 블록 (\\bibitem[저자(연도)]{ref_id}).
          --cited-in 이 꼭 필요하며, 원고에서 실제로 인용한 문헌만 싣는다.
csljson : pandoc --citeproc 가 읽는 CSL-JSON 배열
종료 코드: 0 성공, 2 입력 오류.
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import re
import sys
import urllib.parse
from pathlib import Path

# study-cite-check 의 cite_check.py 와 같은 규칙(스킬끼리 import 하지 않으려고 복사해 둔다).
LATEX_CITE = re.compile(r"\\[A-Za-z]*[Cc]ite[A-Za-z]*\*?(?:\[[^\]]*\])*\{([^}]*)\}")
MD_KEY = re.compile(r"(?<![\w.@\\])@(\w[\w:.#$%&+?<>~/-]*)")
MD_TRAILING = ":.#$%&+?<>~/-"


def cited_keys(text: str, markdown: bool = True) -> set[str]:
    keys = set()
    for group in LATEX_CITE.findall(text):
        keys.update(k.strip() for k in group.split(",") if k.strip())
    if markdown:
        keys.update(k.rstrip(MD_TRAILING) for k in MD_KEY.findall(text) if k.rstrip(MD_TRAILING))
    return keys


LATEX_ESCAPES = {
    "\\": r"\textbackslash{}", "&": r"\&", "%": r"\%", "$": r"\$", "#": r"\#",
    "_": r"\_", "{": r"\{", "}": r"\}", "~": r"\textasciitilde{}", "^": r"\textasciicircum{}",
}


def fail(code: int, message: str):
    print(message, file=sys.stderr)
    sys.exit(code)


def tex(s: str) -> str:
    return "".join(LATEX_ESCAPES.get(ch, ch) for ch in s)


def split_authors(authors: str) -> list[tuple[str, str]]:
    """[(성, 이름)] — 쉼표가 없는 이름(한글 이름 등)은 (전체, '')."""
    out = []
    for a in (authors or "").split(";"):
        a = a.strip()
        if not a:
            continue
        if "," in a:
            family, given = a.split(",", 1)
            out.append((family.strip(), given.strip()))
        else:
            out.append((a, ""))
    return out


def is_hangul(name: str) -> bool:
    return any("\uac00" <= ch <= "\ud7a3" for ch in name)


def label(authors, year) -> str:
    """natbib 라벨. 한글 이름: 김민수 / 김민수, 이영희 / 김민수 외. 그 밖: Kim / Kim and Lee / Kim et al."""
    names = [f for f, _ in authors] or ["Anonymous"]
    korean = is_hangul(names[0])
    if len(names) == 1:
        who = names[0]
    elif len(names) == 2:
        who = f"{names[0]}, {names[1]}" if korean else f"{names[0]} and {names[1]}"
    else:
        who = f"{names[0]} 외" if korean else f"{names[0]} et al."
    return f"{who}({year})"


def latex_entry(row) -> str:
    authors = split_authors(row.get("authors", ""))
    year = (row.get("year") or "").strip() or "n.d."
    names = ", ".join(f"{f}, {g}" if g else f for f, g in authors)
    parts = [f"{tex(names)} ({tex(year)}).", f"{tex(row.get('title', '').strip())}."]
    journal = (row.get("journal") or "").strip()
    if journal:
        where = rf"\textit{{{tex(journal)}}}"
        vol, issue, pages = (row.get(k, "").strip() for k in ("volume", "issue", "pages"))
        if vol:
            where += f", {tex(vol)}" + (f"({tex(issue)})" if issue else "")
        if pages:
            where += f", {tex(pages).replace('-', '--')}"
        parts.append(where + ".")
    doi = (row.get("doi") or "").strip()
    if doi:
        # 중괄호·백슬래시·#·%·빈칸이 있는 DOI도 \url 안에서 깨지지 않게 URL 인코딩한다.
        safe_doi = urllib.parse.quote(doi, safe="/:;()<>[]-._+=,@!$&'*")
        parts.append(rf"\url{{https://doi.org/{safe_doi}}}")
    key = row["ref_id"].strip()
    return rf"\bibitem[{tex(label(authors, year))}]{{{key}}} " + " ".join(parts)


def csl_item(row) -> dict:
    item = {"id": row["ref_id"].strip(), "type": "article-journal", "title": (row.get("title") or "").strip()}
    authors = []
    for family, given in split_authors(row.get("authors", "")):
        authors.append({"family": family, "given": given} if given else {"literal": family})
    if authors:
        item["author"] = authors
    # 학술지 양식(.csl)이 국문/외국 문헌을 가를 수 있게 외국 문헌에만 language 를 단다.
    first = (split_authors(row.get("authors", "")) or [("", "")])[0][0]
    if not is_hangul(item["title"]) and not is_hangul(first):
        item["language"] = "en"
    year = (row.get("year") or "").strip()
    if year.isdigit():
        item["issued"] = {"date-parts": [[int(year)]]}
    for src, dst in (("journal", "container-title"), ("volume", "volume"), ("issue", "issue"),
                     ("pages", "page"), ("doi", "DOI"), ("url", "URL")):
        value = (row.get(src) or "").strip()
        if value:
            item[dst] = value
    return item


def main(argv=None):
    parser = argparse.ArgumentParser(description="참고문헌 내보내기")
    parser.add_argument("study")
    parser.add_argument("--format", choices=("latex", "csljson"), required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--cited-in", nargs="+", default=[], help="원고 파일(latex 형식에서 필수)")
    args = parser.parse_args(argv)
    if args.format == "latex" and not args.cited_in:
        fail(2, "latex 형식은 --cited-in <원고> 가 필요합니다. 인용하지 않은 문헌이 목록에 실리면 안 됩니다.")
    cited = set()
    for name in args.cited_in:
        path = Path(name)
        if not path.is_file():
            fail(2, f"원고 파일이 없습니다: {path}")
        cited |= cited_keys(path.read_text(encoding="utf-8-sig", errors="replace"),
                            markdown=path.suffix.lower() != ".tex")
    refs = Path(args.study) / "20-refs.csv"
    if not refs.is_file():
        fail(2, f"{refs} 가 없습니다.")
    rows = [r for r in csv.DictReader(io.StringIO(refs.read_text(encoding="utf-8-sig")))
            if (r.get("ref_id") or "").strip()]
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    if args.cited_in:
        rows = [r for r in rows if r["ref_id"].strip() in cited]
    if args.format == "latex":
        body = "\n\n".join(latex_entry(r) for r in rows)
        out.write_text(f"\\begin{{thebibliography}}{{{max(len(rows), 1)}}}\n\n{body}\n\n\\end{{thebibliography}}\n",
                       encoding="utf-8")
    else:
        out.write_text(json.dumps([csl_item(r) for r in rows], ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"format": args.format, "count": len(rows), "out": str(out)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
