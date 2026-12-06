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
- 작업을 마칠 때마다 보관한다. 원고와 그림, 틀 파일을 모두 적는다.
  ```sh
  python3 <skills>/study-write/scripts/paper_sync.py save . <study> --files paper.tex figs/fig1.pdf
  ```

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

## AI 사용 고지

원고 끝(감사의 글 앞)에 AI 사용 고지 문단 초안을 넣는다. 무엇에 AI를 썼는지(문헌 검색, 초안 작성, 통계 코드 작성)와
저자가 모든 내용을 검토하고 책임진다는 문장을 담는다. 학술지 규정에 따라 사용자가 고치거나 뺀다.

## 완료 조건

`provenance_check.py`와 `cite_check.py`가 둘 다 0으로 끝나야 원고를 완료로 표시한다.
남은 `PROBLEM` 줄은 사용자에게 그대로 보여 준다. 완료되면 `paper_sync.py save`로 보관하고
`study_state.py advance <study> --done 7 --stage 7`로 기록한다.
