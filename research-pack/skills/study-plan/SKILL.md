---
name: study-plan
description: "연구계획서 작성. 시뮬레이션과 문헌 조사 결과로 연구 설계, 표본 수와 근거, 측정, 분석 계획, 일정, 윤리 점검표를 문서로 만들 때 쓴다."
---

# 연구계획서

먼저 `study-flow`를 읽어 `<study>`와 `<skills>` 경로를 정한다. 4단계에서 쓴다.
재료는 `00-brief.md`, 시뮬레이션 기록(`study/sim/`), 문헌(`20-refs.csv`, `20-evidence.csv`)이다.

## 만들기

1. 틀을 복사한다. 이미 있으면 덮어쓰지 않고 이어서 고친다.
   ```sh
   cp <skills>/study-plan/assets/plan-template.md <study>/40-plan.md
   ```
2. 각 절의 `(작성 필요)`를 실제 내용으로 바꾼다. 모르는 내용은 지어내지 말고 사용자에게 묻는다.
   - **표본 수와 근거**: 근거가 된 시뮬레이션의 실험 id와 가정표 위치를 `실험: <expId> (study/sim/<노드>/assumptions.csv)`로 적는다.
     시뮬레이션을 하지 않았으면 `시뮬레이션 없음: <사유>`로 적는다. 가정의 근거 문헌은 `ref_id`로 적는다.
     시뮬레이션으로 정했으면 G*Power 방식 계산(`study-simulate`의 `power_calc.py`)의 문장과 G*Power 입력값 표를 함께 넣고
     `G*Power 방식: study/sim/<노드>/gpower.json`으로 위치를 적는다. 맞는 식이 없으면 `G*Power 해당 없음: <사유>`.
   - **분석 계획**: 데이터를 보기 전에 정한다. 주 분석, 부 분석, 유의수준, 결측 처리, 분석 예행연습 코드의 위치를 적는다.
     중간 분석을 할지, 한다면 언제 무엇을 볼지를 여기서 정한다. 정하지 않은 중간 분석은 5단계에서 하지 않는다.
   - **측정 변수와 도구**: 변수 이름, 단위, 허용 범위를 적는다. 5단계 `study-checkin`의 규칙 파일이 이 절에서 만들어진다.
   - **윤리 점검표**: 이 표는 확인할 항목이며 심의 통과를 뜻하지 않는다. 심의가 필요한지와 결과는 사용자가 확인한다.
3. 검사한다.
   ```sh
   python3 <skills>/study-plan/scripts/plan_check.py <study>/40-plan.md
   ```
   `MISSING`, `UNFILLED`, `NO_BASIS`, `NO_GPOWER`가 없어질 때까지 고친다. 제목 글자를 바꾸지 않는다.
4. 문헌 근거는 `[@ref_id]`로 단다. 인용이 있으면 계획서도 인용 검증을 통과해야 한다.
   ```sh
   python3 <skills>/study-cite-check/scripts/cite_check.py <study> <study>/40-plan.md
   ```
   계획서 끝에 `## 참고문헌` 절을 두고(내용은 비워 둔다. 워드 변환 때 채워진다), KCI에서 찾은 문헌을 인용했으면
   KCI OpenAPI 이용 조건에 따라 그 앞에 "국내 문헌 검색에 KCI(한국학술지인용색인) 데이터를 활용하였다."를 적는다.

## 워드·PDF 파일

검사를 통과하면 제출·공유용 워드 파일과 PDF를 만든다(`study-write`의 스크립트, pandoc 필요).
사용자는 앱에서 PDF로 보고 내려받으며, 고칠 때는 워드 파일을 워드나 한글에서 연다.
인용이 있으면 참고문헌을 함께 넣는다. `--bibliography`가 없으면 인용이 `[@ref_id]` 글자 그대로 남는다.

```sh
python3 <skills>/study-write/scripts/refs_export.py <study> --format csljson --out <study>/40-refs.json
python3 <skills>/study-write/scripts/build_docx.py <study>/40-plan.md --out <study>/40-plan.docx \
  --bibliography <study>/40-refs.json
python3 <skills>/study-write/scripts/build_pdf.py <study>/40-plan.md --out <study>/40-plan.pdf \
  --bibliography <study>/40-refs.json
```

PDF를 만들 크롬(또는 엣지·크로미움)이 없다고 나오면(종료 코드 3) 워드 파일만 넘기고 그 사실을 알린다.

pandoc이 없다고 나오면(종료 코드 3) 마크다운 계획서만 넘기고 그 사실을 사용자에게 알린다.

## 끝내기

사용자가 계획을 승인하면 `study_state.py advance <study> --done 4 --stage 5`로 넘긴다. 승인 전에 바뀐 점은
`STATE.md`의 `## 열린 질문`에 남긴다.
