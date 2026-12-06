---
name: study-cite-check
description: "인용 검증. 원고를 완료로 표시하기 전, 또는 참고문헌을 추가한 뒤에 쓴다. 인용한 문헌이 실재하는지와 근거 구절이 원문에 있는지 확인한다."
---

# 인용 검증

먼저 `study-flow`를 읽어 `<study>`와 `<skills>` 경로를 정한다. 확인되지 않은 인용은 참고문헌에
들어가면 안 된다. 원고의 인용은 하나하나 두 조건을 만족해야 한다.

- **실재 확인**: 조회 원문이 보관되어 있고 제목·연도·제1저자가 원문과 맞는다.
- **근거 확인**: 그 문헌을 인용한 주장마다 원문에서 그대로 옮긴 근거 구절이 있다.

## 문헌을 추가할 때마다

1. `ref_id`를 정한다. 영문·숫자·`_`·`-`만 쓴다(예: `kim2021`).
2. 조회 명령의 출력을 고치지 않고 `refs/raw/`에 저장한다.
   - 해외: `orx paper <id> > <study>/refs/raw/<ref_id>.txt` (또는 `orx discover`의 JSON 결과 중 그 문헌)
   - 국내: `kr_search.py kci … --raw-out <study>/refs/raw/<ref_id>.xml` (`study-kr-search` 참고)
3. 유료 논문처럼 원문을 조회로 못 받으면 사용자에게 PDF를 받아 본문을 텍스트로 뽑아
   `<study>/pdfs/<ref_id>.txt`에 둔다. PDF를 못 받으면 그 문헌은 인용하지 않는다.
4. `<study>/20-refs.csv`에 한 줄 더한다. 열은
   `ref_id,source,source_id,title,authors,year,journal,volume,issue,pages,doi,url`.
   `authors`는 `;`로 구분하고 영문은 `성, 이름`, 한글은 이름 그대로 쓴다.
5. 근거 구절은 원문에서 **그대로** 옮겨 `<study>/20-evidence.csv`(`ref_id,claim,quote,quote_location`)에 적는다.
   다듬거나 요약하거나 번역하지 않는다. 번역이 필요하면 원고에서 하고, 근거표에는 원문 구절을 둔다.

## 검사

원고의 LaTeX 인용(`\cite`, `\citep`, `\citet`…)과 마크다운 인용(`[@key]`)을 모두 읽는다.

```sh
python3 <skills>/study-cite-check/scripts/cite_check.py <study> <원고 파일> [<원고 파일>...]
```

| 코드 | 뜻 | 할 일 |
|---|---|---|
| `NO_CITATIONS` | 원고에 인용이 하나도 없다 | 원고 경로가 맞는지 확인한다. 인용 없는 원고는 통과로 보지 않는다 |
| `UNKNOWN_REF` | `20-refs.csv`에 없는 키 | 문헌을 기록하거나 인용을 고친다 |
| `DUP_REF` | 같은 `ref_id`가 여러 줄 | 하나로 합친다 |
| `NO_RAW` | 조회 원문도 PDF 본문도 없다 | 다시 조회해 저장하거나 PDF를 받는다 |
| `MISMATCH` | 제목·연도·제1저자가 원문과 다르다 | 원문 기준으로 `20-refs.csv`를 고친다. 원문이 다른 논문이면 인용을 빼고 사용자에게 알린다 |
| `NO_EVIDENCE` | 근거 구절이 없다 | 원문에서 구절을 찾아 적는다. 못 찾으면 그 주장을 고친다 |
| `QUOTE_NOT_FOUND` | 근거 구절이 원문에 없다 | 원문 그대로 다시 옮긴다. 원문에 없는 내용이면 주장을 고친다 |

## 결과 처리

- `PROBLEM`이 하나라도 남아 있으면 원고를 완료로 표시하지 않는다. 남은 목록을 사용자에게 그대로 보여 준다.
- 통과하지 못한 인용을 말없이 빼지 않는다. 빼거나 바꾼 인용은 무엇을 왜 바꿨는지 사용자에게 알린다.
- 검사를 통과하게 하려고 근거 구절이나 원문 파일을 지어내지 않는다.
