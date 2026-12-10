---
name: study-kr-search
description: "우리 논문 서재와 국내 학술지(KCI) 검색. 선행연구를 찾을 때 연구실이 가진 논문 PDF(논문 서재)를 먼저 찾고, 그다음 한국어 문헌·KCI 등재지 논문을 찾는다. 해외 문헌은 orx-lit-review를 쓴다."
---

# 국내 문헌 검색 (KCI)

먼저 `study-flow`를 읽어 `<study>`와 `<skills>` 경로를 정한다. 해외 문헌은 `orx-lit-review`의
`orx discover`를 쓰고, 국내 학술지 논문은 이 스킬을 쓴다. 웹 화면을 긁어 오지 않는다.

## 먼저: 우리 논문 서재

연구실이 이미 가진 논문 PDF는 PreLab 앱의 "논문 서재"에 모여 있고, 하위 폴더별 모음으로 나뉜다.
KCI나 해외 검색보다 먼저 여기서 찾는다. 이 컴퓨터 안에서만 찾고 네트워크를 쓰지 않는다.

```sh
python3 <skills>/study-kr-search/scripts/library_search.py "근력|muscle strength|strength" "중년|middle-aged"
python3 <skills>/study-kr-search/scripts/library_search.py "WB-EMS|whole-body electromyostimulation" --collection "학위 논문"
```

- 인자 하나가 한 묶음이다. 묶음 안은 `|`로 나눈 말 중 하나만 나와도 되고, 모든 묶음이 나와야 한다.
  한국어와 영어 표현을 함께 넣는다(국문·영문 논문이 섞여 있다).
- 출력은 JSON이다: `results`(각 항목: `id`, `title`, `year`, `doi`, `collections`, `pdf`, `snippets`(쪽 번호와 본문 구절),
  `cautions`(근거 주의 메모와 쪽 번호)).
- `cautions`가 있는 논문을 인용할 때는 그 메모를 사용자에게 함께 알리고, 그 논문만으로 주장을 세우지 않는다.
  설명서·브로셔는 빠진다(`--include-materials`로 포함).
- 종료 코드 3은 서재가 아직 없다는 뜻이다. 앱의 "논문 서재"에서 논문 폴더를 가져오도록 사용자에게 안내한다.
- 서재 논문을 인용하려면 본문을 연구 폴더로 옮겨 인용 검증에 쓴다:
  `library_search.py --export-text <id> --out <study>/pdfs/<ref_id>.txt`.
  서지 정보(저자·학술지·권호·쪽)는 PDF 첫 쪽에서 그대로 옮겨 `20-refs.csv`에 적고 `source`는 `library`,
  `source_id`는 결과의 `id`로 둔다. PDF에서 확인되지 않는 서지 정보는 지어내지 않고 사용자에게 묻는다.
- 본문 글자를 읽지 못한 논문(스캔본)은 구절 검색이 안 된다. 제목으로만 나오며, 인용하려면 사용자에게 확인을 받는다.

## 서재 논문의 연구 정보 정리 (사용자가 요청할 때만)

대상자 수, EMS 조건(주파수·펄스 폭·자극/휴식·강도), 기간, 결과 수치를 논문마다 정리해 앱의 "연구 정보"에
보이게 한다. AI가 논문을 읽으므로 사용량이 든다. 사용자가 정리할 논문을 정해 요청했을 때만 한다.

1. 먼저 `library_details.py brief <id>`로 초록과 연구방법·수치 문장만 읽는다(사용량이 적다).
   모자라면 결과 표가 있는 쪽만 골라 본문을 읽는다: `library_details.py show <id> --pages 1-3,20`
2. 정리 파일(JSON)을 만든다. 항목은 정해진 것만 쓴다:
   `purpose, design, subjects, sample_size, age, gender, groups, ems_type, device, frequency_hz,
   pulse_width_us, on_off, intensity, session_min, sessions_per_week, weeks, exercise, measures, conclusion`.
   ```json
   {"version": 1, "made_by": "<모델 이름>",
    "fields": {"frequency_hz": {"value": 85, "page": 31, "quote": "<본문 문장 그대로>"}},
    "results": [{"measure": "골밀도", "group": "주 1회군", "before": "1.0983 ± .06", "after": "1.1100 ± .07",
                 "p": "***", "page": 45, "quote": "<표의 그 줄 그대로>"}]}
   ```
   - 논문이 사후값 대신 변화량만 싣는다면 `after` 대신 `change`에 적는다(사후값을 계산해 만들지 않는다).
   - `quote`는 `show`가 보여 준 본문에서 그대로 옮긴다. 값에 든 숫자는 모두 그 문장 안에 있어야 한다.
     더하거나 나눠 새로 만든 숫자(예: 탈락자 합계)는 적지 않는다.
   - 논문에 없는 항목은 빼 둔다. EMS 연구가 아니면 EMS 항목을 비운다.
   - 설명 값은 한국어로 짧게 쓰되 근거 문장의 뜻을 넘지 않는다.
   - 근거가 약한 점(초록과 본문이 다름, 표의 p값이 유의하지 않음, 무작위 배정 아님, 대조군 없음, 저자가 장비 회사
     사람 등)은 값 칸에 섞지 않고 `cautions`에 적는다. 메모마다 근거 문장을 하나 이상 붙인다:
     `"cautions": [{"note": "초록은 감소, 본문은 증가로 적음", "evidence": [{"page": 1, "quote": "..."}, {"page": 6, "quote": "..."}]}]`
     메모에 든 숫자는 근거 문장 중 하나에 있어야 한다. 앱에서 "근거 주의"로 보인다.
3. `library_details.py check <파일> --id <id>`로 검사하고, 통과하면 `save`로 저장한다.
   검사를 통과하려고 문장이나 숫자를 바꾸지 않는다. 틀린 값을 고치거나 뺀다.
4. 저장된 정리는 "AI 정리 · 사람 확인 전"으로 보인다. 인용하기 전에 사용자가 PDF와 맞춰 보도록 안내한다.

## KCI 검색

```sh
python3 <skills>/study-kr-search/scripts/kr_search.py kci "근력 운동" --limit 20
python3 <skills>/study-kr-search/scripts/kr_search.py kci "근감소증" --field keyword --from 201801
```

- `--field`: `title`(기본), `keyword`, `abstract`, `author` 중 하나. KCI 문서는 제목을 필수로 적고 있어
  `title` 외의 검색이 거절될 수 있다. 거절되면 제목 검색으로 바꾼다.
- `--limit` 최대 100, `--page`로 다음 쪽, `--from`/`--to`는 `YYYYMM`.
- 출력은 JSON이다: `source`, `query`, `field`, `total`, `results`(각 항목: `id`, `title`, `authors`,
  `year`, `journal`, `volume`, `issue`, `pages`, `abstract`, `doi`, `url`). `orx discover` 결과처럼 다룬다.

## 종료 코드

| 코드 | 뜻 | 할 일 |
|---|---|---|
| 0 | 성공 | 결과를 읽는다 |
| 2 | 입력 오류 | 메시지대로 인자를 고친다 |
| 3 | 인증키 없음 | 검색을 멈추고 아래 발급 방법을 사용자에게 안내한다 |
| 4 | KCI 서버·응답 오류 | 메시지를 사용자에게 그대로 전하고, 지어낸 결과로 대신하지 않는다 |

인증키는 사용자가 직접 KCI 누리집(www.kci.go.kr)의 "OPEN API 키신청"에서 발급받아
**PreLab 설정 > 환경** 화면의 `KCI_API_KEY` 칸에 넣는다. 키는 컴퓨터마다 따로 넣어야 하고, 신청할 때 적은
인터넷 주소(IP)에서만 받아 주므로 다른 곳의 컴퓨터는 그 자리에서 신청한 키가 필요하다.
사용자에게 안내할 때는 "환경 변수"라는 말 대신 이 화면 이름을 쓴다.
PreLab 밖에서는 환경 변수 `KCI_API_KEY`나 `~/.config/research-pack/keys.json`의 `{"kci": "<키>"}`(권한 600)도 읽는다.
인증키를 대화, 파일, 커밋에 적지 않는다. 요청 주소가 바뀌었으면 환경 변수 `KCI_API_BASE`(http:// 또는 https:// 로 시작)로 덮어쓴다.

## 고른 문헌 기록

인용할 문헌은 원문 그대로 보관해야 인용 검증(`study-cite-check`)을 통과한다.

1. `ref_id`를 정한다(예: `kim2021`). 영문·숫자·`_`·`-`만 쓴다.
2. 그 문헌이 나오는 검색을 `--raw-out`을 붙여 다시 실행해 응답 원문을 저장한다.
   ```sh
   python3 <skills>/study-kr-search/scripts/kr_search.py kci "<그 논문의 제목>" --raw-out <study>/refs/raw/<ref_id>.xml
   ```
   오류 응답은 저장하지 않는다. 응답에 다른 논문이 함께 들어 있어도 인용 검증은 제목이 맞는 레코드만 본다.
3. `<study>/20-refs.csv`에 한 줄을 더한다. `source`는 `kci`, `source_id`는 결과의 `id`, `pages`는 결과의 `pages`(예: `995-999`).
   저자는 한글 이름 그대로 `;`로 구분한다.
4. 인용할 근거 구절은 초록에서 그대로 옮겨 `<study>/20-evidence.csv`에 적는다.

검색 결과에 없는 문헌을 지어내지 않는다. 결과의 초록만으로 근거가 부족하면 사용자에게 원문 PDF를 요청한다.

## KCI OpenAPI 이용 준수 사항

인증키를 받을 때 사용자가 동의한 조건이다. 어기면 키가 취소될 수 있다.

- **목적 외 사용 금지**: 신청한 목적(연구용 선행연구 검색과 인용 확인)에만 쓴다. KCI에서 받은 원본 응답
  (`refs/raw/*.xml`, `review/search/kci-*.json` 등)을 다른 사람에게 넘기거나 재배포하지 않는다.
  공개 저장소에 올리거나 다른 사람과 나누는 폴더에 두지 않는다.
- **데이터 공신력 유지**: 받은 서지 정보와 초록을 고치거나 지어낸 내용과 섞지 않는다. 근거 구절은 그대로 옮긴다.
- **출처 표기**: KCI 검색 결과를 쓴 원고와 결과물에는 'KCI(한국학술지인용색인) 데이터 활용' 사실을 밝힌다.
  원고에서는 AI 사용 고지 문단에 "국내 문헌 검색에 KCI(한국학술지인용색인) 데이터를 활용하였다."를 넣는다.
- **데이터 파기**: 연구가 끝나면(논문 게재 확정, 또는 사용자가 연구를 접을 때) 보관 중인 KCI 원본 응답을
  파기해야 한다. 이때 해당 파일 목록을 보여 주고 사용자 승인을 받은 뒤 지운다. 파기 날짜와 파일 수를
  `<study>/50-log.md`에 적는다. 재단이 요청하면 사용자가 확인서를 낸다.
