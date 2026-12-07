#!/usr/bin/env python3
"""인용 검증: 원고에 인용한 문헌이 실재하는지, 근거 구절이 원문에 있는지 확인한다.

  cite_check.py <study> <원고> [<원고>...]

문제마다 한 줄: PROBLEM <코드> <ref_id> <설명>
코드: NO_CITATIONS, UNKNOWN_REF, DUP_REF, NO_RAW, MISMATCH, NO_EVIDENCE, QUOTE_NOT_FOUND
종료 코드: 0 통과, 1 문제 있음, 2 입력 오류.
"""

from __future__ import annotations

import csv
import html
import io
import json
import re
import sys
import unicodedata
from pathlib import Path

LATEX_CITE = re.compile(r"\\[A-Za-z]*[Cc]ite[A-Za-z]*\*?(?:\[[^\]]*\])*\{([^}]*)\}")
# Pandoc 인용: [@key], @key 본문 인용. 이메일(a@b.com)과 \@ 매크로는 앞 글자로 걸러낸다.
MD_KEY = re.compile(r"(?<![\w.@\\])@(\w[\w:.#$%&+?<>~/-]*)")
MD_TRAILING = ":.#$%&+?<>~/-"
# XML CDATA 끝("]]>")은 DOI가 아니다. KCI는 DOI를 <![CDATA[...]]> 로 준다.
DOI_IN_TEXT = re.compile(r"10\.\d+/(?:(?!\]\]>)[^\s\"<>])+")
DOI_PREFIX = re.compile(r"^(https?://(dx\.)?doi\.org/|doi:)", re.I)
XML_RECORD = re.compile(r"<record\b[^>]*>.*?</record>", re.S)
MIN_QUOTE_WORDS = 3
MIN_QUOTE_CHARS = 10


def fail(code: int, message: str):
    print(message, file=sys.stderr)
    sys.exit(code)


def cited_keys(text: str, markdown: bool = True) -> set[str]:
    keys = set()
    for group in LATEX_CITE.findall(text):
        keys.update(k.strip() for k in group.split(",") if k.strip())
    if markdown:
        for key in MD_KEY.findall(text):
            key = key.rstrip(MD_TRAILING)
            if key:
                keys.add(key)
    return keys


def normalize(s: str) -> str:
    s = unicodedata.normalize("NFKC", s).lower()
    return "".join(ch for ch in s if ch.isalnum())


def _strings(value):
    if isinstance(value, dict):
        for v in value.values():
            yield from _strings(v)
    elif isinstance(value, list):
        for v in value:
            yield from _strings(v)
    elif value is not None:
        yield str(value)


def record_text(path: Path) -> str:
    return "\n".join(record_texts(path))


def record_texts(path: Path) -> list[str]:
    """조회 원문 파일을 레코드 단위로 나눈다. 검색 결과에 다른 논문이 섞여 있어도
    그 논문의 서지·구절이 이 문헌의 근거로 쓰이지 않게 하려는 것이다."""
    text = path.read_text(encoding="utf-8-sig", errors="replace")
    try:
        data = json.loads(text)
    except ValueError:
        parts = XML_RECORD.findall(text) or [text]
        return [html.unescape(p) for p in parts]
    items = data.get("results") if isinstance(data, dict) else data
    if not isinstance(items, list) or not items:
        items = [data]
    return ["\n".join(_strings(item)) for item in items]


def norm_doi(doi: str) -> str:
    return DOI_PREFIX.sub("", (doi or "").strip()).rstrip(".,;").lower()


def read_csv(path: Path) -> list[dict]:
    text = path.read_text(encoding="utf-8-sig")
    return list(csv.DictReader(io.StringIO(text)))


def first_author_key(authors: str) -> str:
    first = (authors or "").split(";")[0].strip()
    return first.split(",")[0].strip() if "," in first else first


def main(argv=None):
    argv = sys.argv[1:] if argv is None else argv
    if len(argv) < 2:
        fail(2, "사용법: cite_check.py <study> <원고> [<원고>...]")
    study = Path(argv[0])
    manuscripts = [Path(p) for p in argv[1:]]
    refs_path = study / "20-refs.csv"
    if not refs_path.is_file():
        fail(2, f"{refs_path} 가 없습니다.")
    for p in manuscripts:
        if not p.is_file():
            fail(2, f"원고 파일이 없습니다: {p}")

    problems = []

    def problem(code, ref_id, message):
        problems.append(f"PROBLEM {code} {ref_id} {message}")

    keys = set()
    for p in manuscripts:
        keys |= cited_keys(p.read_text(encoding="utf-8-sig", errors="replace"),
                           markdown=p.suffix.lower() != ".tex")
    if not keys:
        problem("NO_CITATIONS", "-", "원고에서 인용을 하나도 찾지 못했습니다")

    refs = {}
    for row in read_csv(refs_path):
        ref_id = (row.get("ref_id") or "").strip()
        if not ref_id:
            continue
        if ref_id in refs:
            problem("DUP_REF", ref_id, "20-refs.csv에 같은 ref_id가 두 번 이상 있습니다")
        refs[ref_id] = row

    ev_path = study / "20-evidence.csv"
    evidence = {}
    if ev_path.is_file():
        for row in read_csv(ev_path):
            evidence.setdefault((row.get("ref_id") or "").strip(), []).append(row)

    for key in sorted(keys):
        row = refs.get(key)
        if row is None:
            problem("UNKNOWN_REF", key, "20-refs.csv에 없는 문헌입니다")
            continue
        raws = sorted((study / "refs" / "raw").glob(f"{key}.*"))
        pdf = study / "pdfs" / f"{key}.txt"
        sources = raws + ([pdf] if pdf.is_file() else [])
        if not sources:
            problem("NO_RAW", key, "refs/raw/ 조회 원문과 pdfs/ 본문이 모두 없습니다")
            continue
        title = normalize(row.get("title", ""))
        raw_records = [r for p in raws for r in record_texts(p)]
        matched_raw = [r for r in raw_records if title and title in normalize(r)]
        matched = [normalize(r) for r in matched_raw]
        pdf_text = [normalize(record_text(pdf))] if pdf.is_file() else []
        haystack = "\n".join(matched + pdf_text)
        if not title or not any(title in r for r in matched + pdf_text):
            problem("MISMATCH", key, f"title '{row.get('title', '')}' 이(가) 원문 레코드와 맞지 않습니다")
        else:
            for field, value in (("year", row.get("year", "")),
                                 ("first_author", first_author_key(row.get("authors", "")))):
                if not normalize(value) or normalize(value) not in haystack:
                    problem("MISMATCH", key, f"{field} '{value}' 이(가) 원문과 맞지 않습니다")
            # 원문 레코드에 DOI가 적혀 있으면 20-refs.csv 의 DOI가 그중 하나와 같아야 한다.
            row_doi = norm_doi(row.get("doi", ""))
            raw_dois = {norm_doi(d) for r in matched_raw for d in DOI_IN_TEXT.findall(r)}
            if row_doi and raw_dois and row_doi not in raw_dois:
                problem("MISMATCH", key, f"doi '{row.get('doi', '')}' 이(가) 원문 레코드의 DOI와 다릅니다")
        rows = evidence.get(key, [])
        if not rows:
            problem("NO_EVIDENCE", key, "20-evidence.csv에 근거 구절이 없습니다")
        for ev in rows:
            quote = ev.get("quote", "")
            too_short = len(quote.split()) < MIN_QUOTE_WORDS or len(normalize(quote)) < MIN_QUOTE_CHARS
            if too_short or normalize(quote) not in haystack:
                short = quote if len(quote) <= 40 else quote[:40] + "…"
                problem("QUOTE_NOT_FOUND", key, f"근거 구절이 원문에 없습니다: '{short}'")

    for line in problems:
        print(line)
    if problems:
        sys.exit(1)
    print(f"OK 인용 {len(keys)}건 검증 통과")


if __name__ == "__main__":
    main()
