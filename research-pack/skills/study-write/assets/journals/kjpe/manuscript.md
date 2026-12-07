---
title: 국문 논문 제목
subtitle: English Title of the Paper
---

<!-- 한국체육학회지 원고 틀.
     근거: 투고규정(2019-06-01 개정) 제5·8·9조, 편집양식(한글 2010, 2017-11-10), 학회 샘플 논문.
     - 저자 이름·소속·이메일·사사는 원고에 넣지 않는다(제8조). 투고 시스템에 직접 입력한다.
     - 요약·Abstract는 각각 한 쪽 이내(제5조).
     - 장 제목(서론, 연구방법 …)에는 번호를 붙이지 않는다. 그 아래는 "## 1. 제목", "### 1) 제목".
     - 표: 표 아래 줄에 ": 표 1. 표 제목"을 쓰면 표 위에 제목이 붙는다. 본문에서는 <표 1>로 가리킨다.
       그림: ![그림 1. 그림 제목](figs/fig1.png) — 본문에서는 <그림 1>로 가리킨다.
     - 인용: 괄호 인용은 [@ref_id], 문장 속 인용은 "홍길동, 김길수[-@ref_id]의 연구" → 홍길동, 김길수(2019)의 연구.
     - 아래 openxml 블록은 지우지 않는다. 제목·초록은 1단, 그 뒤 본문은 2단(편집양식)으로 나누는 구역 경계다.
     - 워드 변환: build_docx.py 원고.md --out 원고.docx --journal kjpe --bibliography refs.json
       학회는 한글(HWP) 파일만 받으므로 한글 프로그램에서 열어 HWP로 저장한 뒤 투고한다. -->

::: {custom-style="Abstract Heading"}
요약
:::

::: {custom-style="Abstract Text"}
(한 쪽 이내: 목적, 방법, 결과, 결론)
:::

::: {custom-style="Key Words"}
**주요어:** 주요어1, 주요어2, 주요어3
:::

::: {custom-style="Abstract Heading"}
Abstract
:::

::: {custom-style="Abstract Text"}
(Within one page: purpose, methods, results, conclusion)
:::

::: {custom-style="Key Words"}
**Key words:** keyword1, keyword2, keyword3
:::

```{=openxml}
<w:p><w:pPr><w:sectPr><w:pgSz w:w="10772" w:h="14740" /><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="850" w:footer="0" w:gutter="0" /><w:cols w:space="425" /></w:sectPr></w:pPr></w:p>
```

# 서론

## 1. 연구의 필요성 및 목적

## 2. 연구 가설

# 연구방법

## 1. 연구대상

## 2. 측정도구

## 3. 자료처리

# 연구결과

# 논의

# 결론 및 제언

# AI 사용 고지

이 원고의 작성에 AI 도구를 사용하였다. 국내 문헌 검색에 KCI(한국학술지인용색인) 데이터를 활용하였다.
저자는 모든 내용을 검토하였으며 그에 대한 책임을 진다.
<!-- KCI 문헌을 인용하지 않았으면 KCI 문장만 뺀다. 인용했으면 이 고지를 빼더라도 KCI 문장은 남긴다(KCI OpenAPI 이용 조건). -->

# 참고문헌
