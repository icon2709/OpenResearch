---
name: study-write
description: "원저 논문 원고 작성. 실제 연구 결과로 학술지 양식에 맞춘 논문을 쓸 때 쓴다. 해외 학술지는 LaTeX→PDF, 국내 학술지는 워드 파일로 만든다. 출처 점검과 인용 검증을 통과해야 완료다."
---

# 원저 논문 작성

먼저 `study-flow`를 읽어 `<study>`와 `<skills>` 경로를 정한다. 7단계에서 쓴다.
리뷰 논문은 `study-review`가 이 스킬의 규칙과 스크립트를 함께 쓴다.

## 시작: 대상 하나 고르기

논문 하나는 대상 하나다. 같은 원고를 두 형식으로 동시에 만들지 않는다.

| 대상 | 원고 원본 | 결과물 |
|---|---|---|
| 해외 학술지 | `paper.tex` (`orx-paper` 규칙 그대로) | PDF |
| 국내 학술지 | `paper.md` | 워드(.docx) |
| 국내 학술지 교정용 | `paper.tex` (국문 LaTeX 틀) | PDF |

투고할 학술지를 사용자에게 확인하고, 학술지의 공식 양식(LaTeX 틀 또는 워드 양식)이 있으면 받는다.

## 세션 사이 원고 보관

세션마다 작업 폴더가 다르므로 원고는 산출물 폴더에 보관한다.

- 시작할 때 꺼낸다.
  ```sh
  python3 <skills>/study-write/scripts/paper_sync.py restore . <study>
  ```
  종료 코드 2(보관본 없음)이면 새로 시작한다. 종료 코드 1이면 작업 폴더에 내용이 다른 원고가 있다는 뜻이다.
  덮어쓰지 말고 어느 쪽을 쓸지 사용자에게 묻는다. 보관본을 쓰기로 하면 `--force`를 붙인다.
  `OTHER_MANUSCRIPT` 줄이 나오면 작업 폴더에 보관본에 없는 다른 원고가 함께 있다는 뜻이다. 어느 원고를 쓸지 사용자에게 확인한다.
- 작업을 마칠 때마다 보관한다. 원고와 그림, 틀 파일을 모두 적는다.
  ```sh
  python3 <skills>/study-write/scripts/paper_sync.py save . <study> --files paper.tex figs/fig1.pdf
  ```
  `NOT_SAVED` 줄이 나오면 지난번에 보관한 파일을 이번에 빠뜨린 것이다. 일부러 뺀 게 아니면 그 파일까지 넣어 다시 보관한다.

## 결과는 실제 데이터에서만

- 결과 절의 모든 숫자는 `<study>/results/`의 파일에서 읽는다. 측정하지 않은 값을 채우지 않는다.
  아직 없는 값은 "측정 전"이라고 원고에 그대로 둔다.
- 표·그림마다 원본 파일을 `<study>/paper/results-manifest.json`에 적는다.
  ```json
  {"items": [{"id": "table1", "section": "results", "source": "results/main/table1.csv"},
             {"id": "fig_power", "section": "methods", "source": "sim/baseline/power.csv"}]}
  ```
- 시뮬레이션은 방법 절의 표본 수 근거로만 쓰고, 시뮬레이션이라고 밝혀 적는다.
- 점검한다.
  ```sh
  python3 <skills>/study-write/scripts/provenance_check.py <study>
  ```

## 인용

인용은 `20-refs.csv`의 `ref_id`로만 단다. 새 문헌은 `study-cite-check`의 절차로 먼저 기록한다.

```sh
python3 <skills>/study-cite-check/scripts/cite_check.py <study> paper.tex
```

## 출력

### 해외 학술지 (LaTeX → PDF)

1. `ls .orx/latex-templates/`로 틀을 고른다. 학술지 공식 틀이 있으면 그것을, 없으면 `study-en-article`을 쓴다.
   국내 학술지 교정용 PDF는 `study-kr-article`(첫 줄 `% !TeX program = xelatex`, kotex)을 쓴다.
2. 머리말·컴파일·그림 규칙은 `orx-paper`를 그대로 따른다.
3. 참고문헌은 `20-refs.csv`에서 만들어 틀의 `thebibliography` 블록과 바꾼다.
   ```sh
   python3 <skills>/study-write/scripts/refs_export.py <study> --format latex --out refs.tex --cited-in paper.tex
   ```

### 국내 학술지 (마크다운 → 워드)

1. 원고는 `paper.md`로 쓰고 인용은 `[@ref_id]`로 단다.
   **한국체육학회지**에 낼 원고는 `<skills>/study-write/assets/journals/kjpe/manuscript.md`를 복사해 시작하고
   워드 변환에 `--journal kjpe`를 붙인다. 학회 편집양식(190×260mm, 여백 20mm, 휴먼명조 10pt·장평 90·자간 -10·행간 150%,
   제목·초록 1단 + 본문 2단)과 인용 양식이 함께 적용된다.
   이 학회지는 원고에 저자 정보를 넣지 않는다. 장 제목(서론, 연구방법, 연구결과, 논의, 결론 및 제언)에는 번호를 붙이지 않고,
   그 아래는 `## 1. 제목`, `### 1) 제목`으로 쓴다. 표 제목은 `: 표 1. 제목`, 그림은 `![그림 1. 제목](경로)`,
   본문에서는 `<표 1>`, `<그림 1>`로 가리킨다. 문장 속 인용은 `홍길동, 김길수[-@ref_id]의 연구`처럼 쓴다.
   투고 전 체크: 한글(HWP)로 저장, KCI 문헌 유사도 검사 결과, 저작권이전동의서·연구윤리확약서(투고 시스템).
2. 참고문헌을 CSL-JSON으로 내보내고 워드 파일을 만든다.
   ```sh
   python3 <skills>/study-write/scripts/refs_export.py <study> --format csljson --out refs.json
   python3 <skills>/study-write/scripts/build_docx.py paper.md --out <study>/paper/paper.docx \
     --bibliography refs.json --reference-doc <학술지 워드 양식.docx> --csl <인용 양식.csl>
   ```
   학술지의 워드 양식을 `--reference-doc`으로 주면 글꼴·여백·제목 모양을 물려받는다.
   인용 양식(.csl)은 학술지가 정한 것(예: APA)을 사용자에게 받는다. 없으면 `--csl`을 생략한다.
   생략하면 기본 국문 양식(`assets/kr-author-date.csl`)을 쓴다: 본문 (김민수, 이영희, 2021), 3인 이상 (김민수 외, 2021).
   같은 설정으로 PDF도 만든다. 앱은 이 PDF를 보여 주고 내려받게 한다.
   ```sh
   python3 <skills>/study-write/scripts/build_pdf.py paper.md --out <study>/paper/paper.pdf \
     --bibliography refs.json --csl <인용 양식.csl>
   ```
3. pandoc이 없다고 나오면(종료 코드 3) 설치 승인을 사용자에게 받는다. 직접 설치하지 않는다.
   `build_pdf.py`가 크롬을 찾지 못하면(종료 코드 3) 워드 파일만 넘기고 알린다.
4. 한글(.hwp/.hwpx) 파일이 필요하면 워드 파일을 한글 프로그램에서 열어 저장하라고 안내한다.

## AI 사용 고지

원고 끝(감사의 글 앞)에 AI 사용 고지 문단 초안을 넣는다. 무엇에 AI를 썼는지(문헌 검색, 초안 작성, 통계 코드 작성)와
저자가 모든 내용을 검토하고 책임진다는 문장을 담는다. 학술지 규정에 따라 사용자가 고치거나 뺀다.

KCI에서 찾은 문헌(`20-refs.csv`의 `source`가 `kci`인 줄)을 인용했으면 KCI OpenAPI 이용 조건에 따라
'KCI(한국학술지인용색인) 데이터 활용' 사실을 반드시 밝힌다: "국내 문헌 검색에 KCI(한국학술지인용색인) 데이터를 활용하였다."
학술지 규정 때문에 AI 사용 고지를 빼더라도 이 문장은 감사의 글이나 연구방법 절로 옮겨 남긴다.

## 완료 조건

`provenance_check.py`와 `cite_check.py`가 둘 다 0으로 끝나야 원고를 완료로 표시한다.
남은 `PROBLEM` 줄은 사용자에게 그대로 보여 준다. 완료되면 `paper_sync.py save`로 보관하고
`study_state.py advance <study> --done 7 --stage 7`로 기록한다.
