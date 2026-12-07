---
name: study-review
description: "리뷰 논문 작성. 선행 논문을 조사해 서술적 리뷰나 체계적 문헌고찰을 쓸 때 쓴다. 검색 기록, 중복 제거, 선별표, 추출표, 흐름도를 남긴다."
---

# 리뷰 논문

먼저 `study-flow`를 읽어 `<study>`와 `<skills>` 경로를 정한다. 8단계에서 쓴다. 리뷰 논문만 쓰는 프로젝트는
0단계(주제 접수) 다음 바로 이 단계로 온다. 모든 기록은 `<study>/review/`에 둔다.

먼저 사용자와 방식을 정한다.

| 방식 | 언제 | 남는 기록 |
|---|---|---|
| 서술적 리뷰 | 주제의 흐름을 정리하고 해석할 때 | `protocol.md`(범위), `search-log.csv` |
| 체계적 문헌고찰 | 정해진 질문에 대해 문헌 전체를 빠짐없이 모아 종합할 때 | 아래 8단계의 모든 파일 |

두 방식 모두 인용은 `study-cite-check`를 통과해야 하고, 원고는 `study-write`의 규칙(대상 하나, 원고 보관, 출력)을 따른다.

## 서술적 리뷰

1. `protocol.md`에 주제 범위, 다룰 하위 주제, 검색할 DB를 적고 사용자 확인을 받는다.
2. 해외는 `orx-lit-review`, 국내는 `study-kr-search`로 찾는다. 검색할 때마다 `search-log.csv`에 적는다.
3. 하위 주제별로 묶어 쓴다. 인용한 문헌마다 `20-refs.csv`, `20-evidence.csv`, `refs/raw/`를 채운다.

## 체계적 문헌고찰

각 단계의 결과가 파일로 남아야 다음 단계로 간다.

1. **계획** — `protocol.md`: 연구 질문(PICO 등), 선정·제외 기준, 검색할 DB, 검색식 초안, 종합 방법.
   사용자가 승인해야 검색을 시작한다.
2. **검색** — DB마다 검색식을 실행하고 `search-log.csv`(`db,query,date,count,file`)에 적는다.
   결과 JSON은 `review/search/<db>-<날짜>.json`으로 저장한다.
3. **중복 제거**
   ```sh
   python3 <skills>/study-review/scripts/dedupe.py <study>/review/records.json <study>/review/search/*.json
   ```
   DOI가 같거나 제목·연도가 같으면 한 건으로 합친다. 다만 둘 다 DOI가 있고 서로 다르면(사설, 학회 초록 등) 따로 둔다.
4. **제목·초록 선별** — `screening.csv`(`record_id,title,decision,reason`)에 문헌마다 포함 여부와 사유를 적는다.
   사용자에게 일부(예: 10%)를 무작위로 뽑아 보여 주고 판단이 맞는지 확인받는다.
5. **전문 검토** — 유료 논문은 사용자에게 PDF를 받아 `<study>/pdfs/<ref_id>.txt`로 본문을 뽑는다.
   구하지 못한 문헌은 사유와 함께 `screening.csv`에 `not_retrieved`로 적는다. 전문 검토 후 제외는 사유별로 적는다.
6. **자료 추출** — `extraction.csv`에 문헌별 대상, 설계, 표본 수, 중재, 결과 지표, 효과 크기를 원문에서 옮긴다.
   원문에 없는 값은 비워 두고 지어내지 않는다.
7. **종합** — 기본은 서술적 종합이다. 같은 지표의 효과 크기가 충분히 모이면 사용자와 상의해 메타분석을 한다.
8. **원고** — 건수를 `counts.json`에 적고 흐름도를 만든다.
   ```sh
   python3 <skills>/study-review/scripts/prisma_flow.py <study>/review/counts.json --out <study>/review/flow.svg
   ```
   `counts.json`의 항목: `identified`(DB별 건수), `duplicates_removed`, `screened`, `excluded_title_abstract`,
   `fulltext_sought`, `fulltext_not_retrieved`, `fulltext_assessed`, `fulltext_excluded`(사유별 건수), `included`.
   건수가 서로 맞지 않으면 `MISMATCH`로 어긋난 단계를 알려 준다. 기록을 다시 세어 고친다. 숫자를 맞추려고 바꾸지 않는다.
   영문 원고는 `--lang en`.

## 사람의 선별 확인

AI가 혼자 선별했다면 방법 절에 그 사실을 그대로 적는다. 많은 학술지가 사람 두 명의 독립 선별을 요구하므로,
투고할 학술지의 기준을 사용자에게 확인을 청하고, 필요하면 사용자(또는 공동 연구자)가 `screening.csv`를
독립 선별해 불일치를 정리하도록 안내한다.

## 완료 조건

리뷰 논문에는 자체 결과 데이터가 없으므로 `provenance_check.py`는 쓰지 않는다.
체계적 문헌고찰은 `prisma_flow.py`가 0으로 끝나야 하고, 두 방식 모두 `cite_check.py`가 0으로 끝나야 완료다.
