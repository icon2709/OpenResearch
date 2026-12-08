---
name: study-flow
description: "연구 프로젝트의 길잡이. 연구 주제를 전달받거나, 연구 진행 상황을 묻거나, 시뮬레이션·문헌 조사·연구계획·진행 점검·논문·리뷰 논문 작업을 시작하기 전에 항상 먼저 읽는다. study/STATE.md로 현재 단계를 판별하고 다음 단계의 study-* 스킬로 안내한다."
---

# 연구 길잡이

연구 하나는 프로젝트 하나다. 몇 주 뒤에 돌아와도 이어서 진행할 수 있도록 모든 단계의
기록을 프로젝트 산출물 폴더 아래 `study/`에 모은다. 사용자와의 대화와 기록 문서는 한국어로 쓴다.

## 경로

- `<study>` = 세션 안내문의 **Artifacts directory** 아래 `study/`. 절대 경로로 쓴다.
- `<skills>` = 이 `SKILL.md`가 들어 있는 폴더의 부모 폴더. 세션 작업 폴더 안의
  `.claude/skills/`, `.agents/skills/`, `.opencode/skills/`, `.cursor/skills/` 중 하나다.
  study 스킬의 스크립트는 모두 `<skills>/<스킬명>/scripts/`에 있다.
- 명령은 세션 작업 폴더에서 실행되므로 스크립트는 항상 `python3 <skills>/…` 경로로 부른다.
- **윈도우:** PreLab 윈도우 설치본에는 Python과 Git이 함께 들어 있어 `python3`가 그대로 된다.
  그래도 `python3`가 없다고 나오거나 Microsoft Store 창이 뜨면 모든 study 스킬의 `python3`를
  `python`으로 바꿔 부른다(`python`도 없으면 `py -3`). 셋 다 없으면 설치를 시도하지 말고, 사용자에게
  PreLab 설치 파일을 다시 실행해 달라고 말한다.
  설치 안내에 `brew`가 나오면 윈도우에서는 `winget install`로 바꿔 안내한다(예: `winget install --id JohnMacFarlane.Pandoc -e`).

## 시작할 때마다

```sh
python3 <skills>/study-flow/scripts/study_state.py show <study>
```

- 종료 코드 2이고 `STATE.md`가 없다고 나오면 새 연구다. 사용자에게 연구 제목을 확인하고
  `python3 <skills>/study-flow/scripts/study_state.py init <study> --title "<제목>"`으로 만든다.
- 출력의 `stage`가 지금 단계, `done`이 끝난 단계다. `STATE.md`의 `## 다음 할 일`,
  `## 열린 질문`도 읽고 이어 간다. 이 두 절은 사람이 읽는 영역이다. 직접 고쳐서 갱신한다.

## 단계

| 단계 | 하는 일 | 스킬 | 남는 기록 |
|---|---|---|---|
| 0. 접수 | 연구 질문, 가설, 대상, 변수, 제약을 정리한다 | 이 스킬 | `study/00-brief.md` |
| 1. 사전 시뮬레이션 | 가정을 세우고 G*Power 방식 계산과 시뮬레이션을 돌린다 | `study-simulate` | 실험 노드(기준), `study/sim/` |
| 2. 문헌 조사 | 먼저 우리 논문 서재(`library_search.py`), 그다음 해외는 `orx-lit-review`, 국내는 `study-kr-search` | 두 스킬 + `study-cite-check` | `study/20-refs.csv`, `study/20-evidence.csv`, `study/refs/raw/` |
| 3. 재시뮬레이션 | 문헌 값으로 가정을 바꿔 G*Power 방식 계산과 시뮬레이션을 다시 돌린다 | `study-simulate` | 실험 노드(자식), `study/sim/` |
| 4. 연구계획 | 설계와 계획을 문서로 만든다 | `study-plan` | `study/40-plan.md`, 워드·PDF 파일 |
| 5. 진행 점검 | 중간 데이터와 메모를 계획과 대조한다 | `study-checkin` | `study/50-log.md`, `study/data/` |
| 6. 최종 분석 | 실제 데이터로 분석한다 | 이 스킬 | 실험 노드, `study/results/` |
| 7. 논문 작성 | 템플릿에 맞춰 원고를 쓴다 | `study-write` | `study/paper/` |
| 8. 리뷰 논문 | 별도 진입점 | `study-review` | `study/review/` |

단계가 끝나면 기록하고 다음 단계로 넘긴다.

```sh
python3 <skills>/study-flow/scripts/study_state.py advance <study> --done <끝난 단계> --stage <다음 단계>
```

단계는 건너뛸 수 있다. 예를 들어 질적 연구는 시뮬레이션을 건너뛴다. 건너뛸 때는 건너뛴 사유를
`STATE.md`의 `## 열린 질문`에 적는다. 리뷰 논문만 쓰는 프로젝트는 0단계 다음 바로 8단계로 간다.

## 표본 수 계산 (1·3단계)

표본 수는 두 가지로 구한다. 먼저 심사에서 요구하는 G*Power 방식 계산
(`python3 <skills>/study-simulate/scripts/power_calc.py`), 그다음 이 설계의 조건을 그대로 넣은 시뮬레이션이다.
자세한 방법은 `study-simulate`에 있다. 두 수치와 차이의 이유를 사용자에게 함께 보고한다.

## 문서 파일 (모든 단계)

사용자가 읽을 문서(`40-plan.md`, 동의서, 결과 보고, 원고, 리뷰 논문)를 만들거나 고치면 같은 폴더에
같은 이름의 워드 파일과 PDF를 다시 만든다. 앱은 PDF를 보여 주고 내려받게 하며, 편집은 워드 파일로 한다
(워드와 한글 모두 연다).

```sh
python3 <skills>/study-write/scripts/build_docx.py <문서.md> --out <문서.docx> [--bibliography <refs.json>]
python3 <skills>/study-write/scripts/build_pdf.py <문서.md> --out <문서.pdf> [--bibliography <refs.json>]
```

`study/sim/` 아래 문서의 PDF에는 "시뮬레이션 자료" 표시가 자동으로 붙는다. 마크다운이 원본이다.
워드에서 고친 내용은 마크다운에 옮긴 뒤 두 파일을 다시 만든다.

## 0단계: 접수

사용자가 준 연구 내용을 `00-brief.md`에 정리한다: 연구 질문, 가설, 대상, 독립·종속 변수,
측정 방법, 기간과 예산 같은 제약, 이미 가진 데이터. 비어 있는 항목은 추측으로 채우지 말고
`## 열린 질문`에 적어 사용자에게 묻는다.

## 6단계: 최종 분석

1단계에서 만든 분석 예행연습 코드를 그대로 쓰고 데이터 경로만 바꾼다. 실험 노드로 이 컴퓨터에서 돌린다.

```sh
orx exp run <expId> --backend local
```

실행 명령에는 `--data <study>/data/…`와 `--out <study>/results/<이름>/`을 절대 경로로 넣는다.
결과 파일마다 출처 꼬리표를 단다.

```sh
python3 <skills>/study-flow/scripts/origin_tag.py tag <파일> --origin real --source <실험 id>
```

## 반드시 지키는 규칙

- 시뮬레이션 산출물은 `study/sim/`에만, 실제 데이터와 그 결과는 `study/data/`, `study/results/`에만 둔다.
  `origin_tag.py`는 폴더와 맞지 않는 꼬리표를 거부한다.
- 하지 않은 연구, 없는 데이터, 확인하지 않은 인용을 지어내지 않는다.
- 참가자 개인정보가 든 파일은 `study-checkin`의 검사를 통과하기 전에 열지 않는다.
- 논문은 `study-write`의 출처 점검과 `study-cite-check`를 통과해야 완료로 표시한다.
