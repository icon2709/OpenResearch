---
name: study-checkin
description: "연구 진행 중 점검. 사용자가 중간 데이터나 진행 메모를 가져왔을 때, 데이터 파일을 열기 전에 먼저 읽는다. 개인정보 열을 먼저 검사하고 누락·범위·계획 이탈을 확인한다."
---

# 연구 진행 점검

먼저 `study-flow`를 읽어 `<study>`와 `<skills>` 경로를 정한다. 5단계에서 쓴다.

## 데이터 파일을 받으면: 읽기 전에 개인정보 검사

데이터 파일의 내용을 읽기 전에 먼저 이 검사를 돌린다. 이 명령은 열 이름과 건수만 출력하고 값은 보여 주지 않는다.

```sh
python3 <skills>/study-checkin/scripts/data_check.py pii <파일.csv>
```

- 종료 코드 1이면 파일을 열지 않는다. 출력된 열(이름, 연락처, 주민번호, 이메일, 주소, 생년월일 등)을
  사용자에게 알리고, 익명 코드(예: P01)로 바꾼 파일을 다시 달라고 한다. 대응표는 사용자만 보관한다.
- 엑셀 파일은 사용자에게 CSV로 저장해 달라고 한다. UTF-8과 CP949(엑셀 기본) 모두 읽는다.
- 통과한 파일만 `<study>/data/raw/`에 둔다. 원본은 고치지 않는다. 정리가 필요하면 새 파일을 `<study>/data/`에 만든다.
- 넣은 데이터에는 출처 꼬리표를 단다.
  ```sh
  python3 <skills>/study-flow/scripts/origin_tag.py tag <study>/data/raw/<파일> --origin real --source "<사용자 제공, 날짜>"
  ```

## 계획과 대조

1. `<study>/40-plan.md`의 측정 변수와 도구 절로 규칙 파일 `<study>/data/rules.json`을 만든다.
   ```json
   {"id_column": "pid",
    "columns": {"악력_사전": {"type": "number", "required": true, "min": 0, "max": 80},
                "군": {"type": "category", "required": true, "allowed": ["실험", "대조"]}}}
   ```
2. 점검한다. 개인정보 검사를 다시 먼저 하며, 걸리면 다른 점검을 하지 않는다.
   ```sh
   python3 <skills>/study-checkin/scripts/data_check.py check <파일.csv> --rules <study>/data/rules.json
   ```
3. 결과를 사용자에게 줄 단위로 보고한다.
   | 줄 | 뜻 |
   |---|---|
   | `MISSING_COLUMN` | 계획에 있는 열이 없다 |
   | `MISSING_VALUE` | 필수 열의 빈칸·NA·#N/A·NaN·측정불가·미측정·없음 등 누락 건수(허용값에 있는 '없음'은 응답으로 본다) |
   | `NOTE MISSING_VALUE` | 필수가 아닌 열의 누락 건수. 참고용이라 통과/실패에 넣지 않는다 |
   | `FORMAT` | 숫자 열에 숫자가 아닌 값 |
   | `RANGE` | 허용 범위 밖 값 |
   | `CATEGORY` | 허용되지 않은 범주 |
   | `DUP_ID` | 같은 참가자 id가 여러 번 |
   값을 고치는 판단(오타 수정, 제외)은 사용자가 한다. AI가 임의로 값을 바꾸거나 지우지 않는다.

## 진행 기록

계획과 달라진 점(모집 지연, 측정 도구 변경, 탈락, 일정 변경)과 사용자의 결정을 `<study>/50-log.md`에 날짜와 함께 적는다.

```
## 2027-02-14
- 실험군 2명 탈락(개인 사정). 사용자 결정: 분석에서 제외하고 탈락률로 보고.
```

## 중간 분석

중간 분석은 `40-plan.md`의 분석 계획에 미리 정해 둔 경우에만 한다. 정해 두지 않았다면 사용자가 요청해도
결과를 들여다보는 분석은 하지 않고, 계획서에 없는 분석이라 최종 결과의 신뢰도를 떨어뜨린다고 설명한다.
