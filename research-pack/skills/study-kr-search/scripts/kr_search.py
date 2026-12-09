#!/usr/bin/env python3
"""국내 학술지 논문 검색 (KCI Open API, apiCode=articleSearch).

  kr_search.py kci "<검색어>" [--field title|keyword|abstract|author] [--limit N] [--page N]
                   [--from YYYYMM] [--to YYYYMM] [--raw-out <파일>]

인증키: 환경 변수 KCI_API_KEY, 없으면 ~/.config/research-pack/keys.json 의 "kci".
요청 주소: 환경 변수 KCI_API_BASE (기본값은 DEFAULT_BASE).
종료 코드: 0 성공, 2 입력 오류, 3 인증키 없음, 4 KCI 서버·응답 오류.
"""

from __future__ import annotations

import argparse
import http.client
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import xml.etree.ElementTree as ET
from pathlib import Path
from urllib.request import urlopen

DEFAULT_BASE = "https://open.kci.go.kr/po/openapi/openApiSearch.kci"
FIELDS = ("title", "keyword", "abstract", "author")
MAX_LIMIT = 100
# KCI는 displayCount가 10보다 작으면 10건을 준다(2026-12-07 실제 응답으로 확인).
MIN_DISPLAY = 10
TIMEOUT = 30
# KCI 문서의 오류 메시지 표에 나오는 문구
ERROR_PHRASES = (
    "필수 요청 파라미터가 없음",
    "등록되지 않은 key",
    "사용기간이 종료",
    "파라미터 범위 오류",
    "등록되지 않은 서비스",
    "검색 조건이 없습니다",
    "범위가 맞지 않습니다",
    "자리 숫자만 가능합니다",
)
KEY_HINT = (
    "KCI 인증키가 없습니다. KCI 누리집(www.kci.go.kr)의 'OPEN API 키신청'에서 발급받은 뒤\n"
    "PreLab 설정 > 환경 화면의 KCI_API_KEY 칸에 넣으세요. 키는 컴퓨터마다 따로 넣어야 합니다.\n"
    "(PreLab 밖에서는 환경 변수 KCI_API_KEY 나 ~/.config/research-pack/keys.json 의 {\"kci\": \"<키>\"} 도 됩니다.)"
)


class ApiError(Exception):
    pass


def fail(code: int, message: str):
    print(message, file=sys.stderr)
    sys.exit(code)


def config_path() -> Path:
    return Path.home() / ".config" / "research-pack" / "keys.json"


def load_key(environ, config: Path) -> str | None:
    key = (environ.get("KCI_API_KEY") or "").strip()
    if key:
        return key
    try:
        data = json.loads(config.read_text(encoding="utf-8-sig"))
    except (OSError, ValueError):
        return None
    key = str(data.get("kci") or "").strip() if isinstance(data, dict) else ""
    return key or None


def build_url(base, key, query, field, limit, page, date_from, date_to) -> str:
    params = {"key": key, "apiCode": "articleSearch", field: query,
              "displayCount": str(max(limit, MIN_DISPLAY)), "page": str(page)}
    if date_from:
        params["dateFrom"] = date_from
    if date_to:
        params["dateTo"] = date_to
    return base + "?" + urllib.parse.urlencode(params, quote_via=urllib.parse.quote)


def _text(node) -> str:
    return "".join(node.itertext()).strip() if node is not None else ""


def _child(parent, tag):
    return parent.find(tag) if parent is not None else None


def _by_lang(nodes, preferred=("original", "english", "foreign")) -> str:
    nodes = list(nodes)
    for lang in preferred:
        for n in nodes:
            if n.get("lang") == lang and _text(n):
                return _text(n)
    return next((_text(n) for n in nodes if _text(n)), "")


def _doi(text: str) -> str:
    # 실제 응답은 "http://dx.doi.org/10.…" 처럼 주소 형태로 준다
    return re.sub(r"(?i)^https?://(dx\.)?doi\.org/", "", text.strip())


def redact_key(raw: bytes, key: str) -> bytes:
    """응답이 되돌려 주는 인증키(<inputData><key>)를 지운다. 원문 파일에 키가 남지 않게 한다."""
    raw = re.sub(rb"<key>[^<]*</key>", b"<key>REDACTED</key>", raw)
    if len(key) < 6:
        # 짧은 문자열을 통째로 바꾸면 논문 본문까지 망가진다. 실제 키는 이보다 길다.
        return raw
    word = re.escape(key.encode("utf-8"))
    return re.sub(rb"(?<![0-9A-Za-z])" + word + rb"(?![0-9A-Za-z])", b"REDACTED", raw)


def _author_name(node) -> str:
    name = node.find("name")
    if name is not None and _text(name):
        return _text(name)
    text = (node.text or "").strip() or _text(node)
    return re.sub(r"\s*\(.*\)\s*$", "", text).strip()


def _record(rec) -> dict:
    journal = rec.find("journalInfo")
    article = rec.find("articleInfo")
    url = _text(_child(article, "url"))
    art_id = article.get("article-id", "") if article is not None else ""
    if not art_id and url:
        art_id = (urllib.parse.parse_qs(urllib.parse.urlparse(url).query)
                  .get("sereArticleSearchBean.artiId", [""])[0])
    titles = article.findall("title-group/article-title") if article is not None else []
    abstracts = article.findall("abstract-group/abstract") if article is not None else []
    authors = article.findall("author-group/author") if article is not None else []
    return {
        "id": art_id,
        "title": _by_lang(titles),
        "authors": [a for a in (_author_name(n) for n in authors) if a],
        "year": _text(_child(journal, "pub-year")),
        "journal": _text(_child(journal, "journal-name")),
        "volume": _text(_child(journal, "volume")),
        "issue": _text(_child(journal, "issue")),
        "abstract": _by_lang(abstracts),
        "pages": "-".join(x for x in (_text(_child(article, "fpage")), _text(_child(article, "lpage"))) if x),
        "doi": _doi(_text(_child(article, "doi"))),
        "url": url,
    }


def parse_kci(xml_text: str) -> dict:
    try:
        root = ET.fromstring(xml_text)
    except ET.ParseError:
        raise ApiError("KCI 응답을 XML로 읽지 못했습니다.")
    records = root.findall(".//record")
    total_node = root.find(".//total")
    if not records and total_node is None:
        whole = _text(root)
        for phrase in ERROR_PHRASES:
            if phrase in whole:
                line = next((l.strip() for l in whole.splitlines() if phrase in l), phrase)
                raise ApiError(f"KCI 오류: {line}")
        raise ApiError("KCI 응답 형식을 알아보지 못했습니다 (record, total 요소 없음).")
    try:
        total = int(_text(total_node)) if total_node is not None else len(records)
    except ValueError:
        total = len(records)
    return {"total": total, "results": [_record(r) for r in records]}


def fetch(url: str) -> bytes:
    with urlopen(url, timeout=TIMEOUT) as response:
        return response.read()


def yyyymm(value: str) -> str:
    if not re.fullmatch(r"\d{4}(0[1-9]|1[0-2])", value):
        raise argparse.ArgumentTypeError("YYYYMM 형식이어야 합니다 (예: 202001)")
    return value


def main(argv=None, environ=None):
    environ = os.environ if environ is None else environ
    parser = argparse.ArgumentParser(description="국내 학술지 논문 검색")
    sub = parser.add_subparsers(dest="source", required=True)
    p = sub.add_parser("kci")
    p.add_argument("query")
    p.add_argument("--field", choices=FIELDS, default="title")
    p.add_argument("--limit", type=int, default=10)
    p.add_argument("--page", type=int, default=1)
    p.add_argument("--from", dest="date_from", type=yyyymm)
    p.add_argument("--to", dest="date_to", type=yyyymm)
    p.add_argument("--raw-out")
    args = parser.parse_args(argv)
    if not 1 <= args.limit <= MAX_LIMIT:
        fail(2, f"--limit 은 1~{MAX_LIMIT} 사이여야 합니다.")
    if args.page < 1:
        fail(2, "--page 는 1 이상이어야 합니다.")
    if not args.query.strip():
        fail(2, "검색어가 비어 있습니다.")

    key = load_key(environ, config_path())
    if not key:
        fail(3, KEY_HINT)
    base = (environ.get("KCI_API_BASE") or "").strip() or DEFAULT_BASE
    if not re.match(r"https?://\S+$", base):
        fail(2, "KCI_API_BASE 는 http:// 또는 https:// 로 시작하고 빈칸이 없는 주소여야 합니다.")
    url = build_url(base, key, args.query, args.field, args.limit, args.page, args.date_from, args.date_to)
    try:
        raw = fetch(url)
    except urllib.error.HTTPError as e:
        fail(4, f"KCI 서버가 오류를 돌려주었습니다 (HTTP {e.code}). 요청 주소(KCI_API_BASE)를 확인하세요.")
    except (urllib.error.URLError, OSError) as e:
        reason = getattr(e, "reason", e)
        fail(4, f"KCI 서버에 연결하지 못했습니다 ({reason.__class__.__name__}). 네트워크와 요청 주소를 확인하세요.")
    except (ValueError, http.client.HTTPException) as e:
        # 메시지에 요청 주소(=인증키)가 들어갈 수 있어 종류만 알린다.
        fail(4, f"KCI 요청을 보내지 못했습니다 ({e.__class__.__name__}). 요청 주소(KCI_API_BASE)를 확인하세요.")
    text = raw.decode("utf-8", errors="replace")
    try:
        parsed = parse_kci(text)
    except ApiError as e:
        fail(4, str(e))
    if args.raw_out:
        # 정상 응답만 원문으로 남긴다. 오류 응답이 근거 원문으로 쓰이면 안 된다.
        out = Path(args.raw_out)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_bytes(redact_key(raw, key))
    parsed["results"] = parsed["results"][: args.limit]
    result = {"source": "kci", "query": args.query, "field": args.field, **parsed}
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
