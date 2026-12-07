#!/usr/bin/env python3
"""여러 DB의 검색 결과를 합치고 중복을 없앤다.

  dedupe.py <out.json> <in.json>...

입력: {"source": "...", "results": [...]} 또는 항목 목록. 각 항목은 source, id, title, year, doi.
같은 문헌: DOI가 같거나(대소문자·https://doi.org/ 무시), 제목(문자·숫자만)과 연도가 같다.
단, 두 항목 모두 DOI가 있는데 서로 다르면 제목·연도가 같아도 다른 문헌으로 둔다(사설, 학회 초록 등).
출력: {"records": [...], "removed": N, "by_source": {DB: 입력 건수}}. 합쳐진 항목은 sources 목록을 가진다.
종료 코드: 0 성공, 2 입력 오류.
"""

from __future__ import annotations

import json
import re
import sys
import unicodedata
from pathlib import Path

DOI_PREFIX = re.compile(r"^(https?://(dx\.)?doi\.org/|doi:)", re.I)


def fail(code: int, message: str):
    print(message, file=sys.stderr)
    sys.exit(code)


def norm_doi(doi) -> str:
    return DOI_PREFIX.sub("", str(doi or "").strip()).lower()


def norm_title(title) -> str:
    s = unicodedata.normalize("NFKC", str(title or "")).lower()
    return "".join(ch for ch in s if ch.isalnum())


def load_items(path: Path) -> list[dict]:
    try:
        data = json.loads(path.read_text(encoding="utf-8-sig"))
    except (OSError, ValueError):
        fail(2, f"검색 결과 JSON을 읽지 못했습니다: {path}")
    default_source = ""
    if isinstance(data, dict):
        default_source = str(data.get("source") or "")
        data = data.get("results")
    if not isinstance(data, list):
        fail(2, f"{path}: 항목 목록이나 {{\"results\": [...]}} 형식이어야 합니다")
    items = []
    for raw in data:
        if isinstance(raw, dict):
            item = dict(raw)
            item["source"] = str(item.get("source") or default_source or path.stem)
            items.append(item)
    return items


def main(argv=None):
    argv = sys.argv[1:] if argv is None else argv
    if len(argv) < 2:
        fail(2, "사용법: dedupe.py <out.json> <in.json>...")
    out = Path(argv[0])
    records, by_doi, by_title, by_source = [], {}, {}, {}
    removed = 0
    for path in map(Path, argv[1:]):
        for item in load_items(path):
            source = item["source"]
            by_source[source] = by_source.get(source, 0) + 1
            doi = norm_doi(item.get("doi"))
            title_key = (norm_title(item.get("title")), str(item.get("year") or "").strip())
            match = by_doi.get(doi) if doi else None
            if match is None and title_key[0]:
                match = by_title.get(title_key)
                if match is not None and doi and norm_doi(match.get("doi")) and norm_doi(match.get("doi")) != doi:
                    match = None
            if match is not None:
                removed += 1
                if source not in match["sources"]:
                    match["sources"].append(source)
                if doi and not norm_doi(match.get("doi")):
                    match["doi"] = item.get("doi")
                    by_doi[doi] = match
                continue
            record = dict(item, sources=[source])
            records.append(record)
            if doi:
                by_doi[doi] = record
            if title_key[0]:
                by_title.setdefault(title_key, record)
    out.parent.mkdir(parents=True, exist_ok=True)
    result = {"records": records, "removed": removed, "by_source": by_source}
    out.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"records": len(records), "removed": removed, "by_source": by_source}, ensure_ascii=False))


if __name__ == "__main__":
    main()
