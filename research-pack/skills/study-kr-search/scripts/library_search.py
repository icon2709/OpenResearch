#!/usr/bin/env python3
"""우리 논문 서재(PreLab 앱의 '논문 서재') 검색. 연구실이 가진 논문 PDF의 본문에서 찾는다.

  library_search.py "<말|동의어|...>" ["<말|...>" ...] [--library <폴더>] [--collection <모음>]
                    [--limit N] [--include-materials]
  library_search.py --export-text <논문 id> --out <study>/pdfs/<ref_id>.txt

인자 하나가 한 묶음이다. 묶음 안의 말은 하나만 나와도 되고(또는), 모든 묶음이 나와야 한다(그리고).
예: "근력|muscle strength|strength" "노인|elderly|older adults"

서재 폴더: --library, 없으면 PRELAB_LIBRARY, ORX_DATA_DIR/library, 앱 설정(~/.config/prelab/settings.json
의 dataDir)/library, XDG_DATA_HOME/prelab/library, ~/.local/share/prelab/library 순서로 찾는다.
네트워크를 쓰지 않는다. 종료 코드: 0 성공, 2 입력 오류, 3 서재 없음.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import unicodedata
from pathlib import Path

SNIPPETS = 3
SHORT_LATIN = re.compile(r"^[A-Za-z0-9-]{1,4}$")


def fail(code: int, message: str):
    print(message, file=sys.stderr)
    sys.exit(code)


def default_library(environ, home: Path) -> Path:
    if environ.get("PRELAB_LIBRARY"):
        return Path(environ["PRELAB_LIBRARY"])
    if environ.get("ORX_DATA_DIR"):
        return Path(environ["ORX_DATA_DIR"]) / "library"
    try:
        settings = json.loads((home / ".config" / "prelab" / "settings.json").read_text(encoding="utf-8"))
        if isinstance(settings.get("dataDir"), str) and settings["dataDir"].strip():
            return Path(settings["dataDir"]) / "library"
    except (OSError, ValueError):
        pass
    if environ.get("XDG_DATA_HOME"):
        return Path(environ["XDG_DATA_HOME"]) / "prelab" / "library"
    return home / ".local" / "share" / "prelab" / "library"


def parse_groups(args) -> list[list[str]]:
    groups = []
    for arg in args:
        words = [" ".join(w.split()) for w in unicodedata.normalize("NFC", arg).split("|")]
        words = [w for w in words if w]
        if words:
            groups.append(words)
    return groups


def find_all(text: str, word: str) -> list[int]:
    """Positions of `word` in lowercased `text`; short Latin words only as whole words."""
    needle = word.lower()
    if SHORT_LATIN.match(word):
        pattern = r"(?<![A-Za-z0-9])" + re.escape(needle) + r"(?![A-Za-z0-9])"
        return [m.start() for m in re.finditer(pattern, text)]
    out, at = [], text.find(needle)
    while at != -1:
        out.append(at)
        at = text.find(needle, at + len(needle))
    return out


def snippet(text: str, at: int) -> str:
    start, end = max(0, at - 80), min(len(text), at + 180)
    body = " ".join(text[start:end].split())
    return ("…" if start else "") + body + ("…" if end < len(text) else "")


def nfc(text: str) -> str:
    """macOS may hand out Korean names decomposed (NFD); compare and print them composed."""
    return unicodedata.normalize("NFC", text)


def load(library: Path) -> list[dict]:
    catalog = json.loads((library / "library.json").read_text(encoding="utf-8"))
    papers = []
    for p in catalog.get("papers", []):
        pages = []
        text_file = library / "text" / f"{p.get('id', '')}.json"
        if p.get("indexed") and text_file.is_file():
            try:
                pages = json.loads(text_file.read_text(encoding="utf-8")).get("pages", [])
            except ValueError:
                pages = []
        papers.append({**p, "collections": [nfc(c) for c in p.get("collections", [])],
                       "fileName": nfc(p.get("fileName", "")), "pages": [nfc(t) for t in pages]})
    return papers


def cautions(library: Path, paper_id: str) -> list[dict]:
    """Notes on weak evidence saved with the paper's study details, with their pages."""
    try:
        details = json.loads((library / "details" / f"{paper_id}.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []
    out = []
    for item in details.get("cautions") or [] if isinstance(details, dict) else []:
        if isinstance(item, dict) and isinstance(item.get("note"), str) and item["note"].strip():
            pages = [q.get("page") for q in item.get("evidence") or [] if isinstance(q, dict)]
            out.append({"note": item["note"], "pages": [n for n in pages if isinstance(n, int)]})
    return out


def search(library: Path, groups, collection=None, include_materials=False, limit=20) -> list[dict]:
    hits = []
    for p in load(library):
        meta = p.get("meta") or {}
        if meta.get("material") and not include_materials:
            continue
        if collection and nfc(collection) not in p["collections"]:
            continue
        title = f"{meta.get('title') or ''} {p.get('fileName', '')}".lower()
        lowered = [t.lower() for t in p["pages"]]
        score, in_title, pages = 0, False, {}
        for group in groups:
            title_hit = any(find_all(title, w) for w in group)
            count = 0
            for i, text in enumerate(lowered):
                for w in group:
                    found = find_all(text, w)
                    if found:
                        count += len(found)
                        entry = pages.setdefault(i, [0, 0, found[0]])
                        entry[1] += len(found)
                        entry[2] = min(entry[2], found[0])
                if any(find_all(text, w) for w in group):
                    pages[i][0] += 1
            if not title_hit and count == 0:
                break
            in_title |= title_hit
            score += (30 if title_hit else 0) + min(count, 40)
        else:
            ranked = sorted(pages.items(), key=lambda kv: (-kv[1][0], -kv[1][1], kv[0]))[:SNIPPETS]
            hits.append({
                "id": p["id"],
                "title": meta.get("title") or p.get("fileName"),
                "year": meta.get("year"),
                "doi": meta.get("doi"),
                "collections": p.get("collections", []),
                "file_name": p.get("fileName"),
                "pdf": str(library / "papers" / f"{p['id']}.pdf"),
                "score": score,
                "in_title": in_title,
                "snippets": [{"page": i + 1, "text": snippet(p["pages"][i], v[2])} for i, v in ranked],
                "cautions": cautions(library, p["id"]),
            })
    hits.sort(key=lambda h: (-h["score"], h["id"]))
    return hits[:limit]


def export_text(library: Path, paper_id: str, out):
    if not out:
        fail(2, "--out 파일을 적어 주세요.")
    if not (library / "library.json").is_file():
        fail(3, f"논문 서재가 없습니다: {library}")
    paper = next((p for p in load(library) if p.get("id") == paper_id), None)
    if paper is None:
        fail(2, f"서재에 없는 논문 id 입니다: {paper_id}")
    if not any(t.strip() for t in paper["pages"]):
        fail(2, "이 논문은 본문 글자를 읽지 못했습니다(스캔본일 수 있음). 사용자에게 원문 확인을 부탁하세요.")
    out = Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    body = "\n\n".join(f"[{i}쪽]\n{t}" for i, t in enumerate(paper["pages"], 1))
    out.write_text(body + "\n", encoding="utf-8")
    print(out)


def main(argv=None):
    parser = argparse.ArgumentParser(description="우리 논문 서재 검색")
    parser.add_argument("groups", nargs="*", help='묶음마다 "말|동의어|..."')
    parser.add_argument("--library", help="서재 폴더(기본: PreLab 데이터 폴더의 library)")
    parser.add_argument("--collection", help='이 모음만(예: "학위 논문")')
    parser.add_argument("--limit", type=int, default=20)
    parser.add_argument("--include-materials", action="store_true", help="설명서·브로셔도 포함")
    parser.add_argument("--export-text", metavar="ID", help="이 논문의 본문을 --out 파일로 저장(인용 검증용)")
    parser.add_argument("--out")
    args = parser.parse_args(argv)
    library = Path(args.library) if args.library else default_library(os.environ, Path.home())
    if args.export_text:
        export_text(library, args.export_text, args.out)
        return
    groups = parse_groups(args.groups)
    if not groups:
        fail(2, "찾을 말이 없습니다.")
    if not 1 <= args.limit <= 200:
        fail(2, "--limit 은 1~200 사이여야 합니다.")
    if not (library / "library.json").is_file():
        fail(3, f"논문 서재가 없습니다: {library}\nPreLab 앱의 '논문 서재'에서 논문 폴더를 먼저 가져오도록 사용자에게 안내하세요.")
    try:
        hits = search(library, groups, args.collection, args.include_materials, args.limit)
    except ValueError as e:
        fail(3, f"서재 목록(library.json)을 읽지 못했습니다: {e}")
    print(json.dumps({"source": "library", "library": str(library), "groups": groups,
                      "total": len(hits), "results": hits}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
