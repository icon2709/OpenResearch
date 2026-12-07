#!/usr/bin/env python3
"""한국체육학회지용 워드 서식 파일(reference.docx)을 pandoc 기본 서식에서 만든다.

  python3 tools/make_kjpe_reference_docx.py

근거: 한국체육학회지 편집양식(한글 2010, 2017-11-10 현재), 투고규정 제5조(휴먼명조 10 point).
  용지 190×260mm, 여백 사방 20mm, 머리말 15mm, 꼬리말 0, 본문 2단.
  장평 90%(영문 논문 제목 95%), 자간 -10%, 행간 본문 150%·제목 130%·표/그림 105%.
결과: skills/study-write/assets/journals/kjpe/reference.docx
단위: 글자 크기는 반 포인트(10pt = 20), 줄 간격은 240분의 1(150% = 360), 길이는 1/20pt(twip).
"""

from __future__ import annotations

import io
import re
import subprocess
import zipfile
from pathlib import Path

MYEONGJO, GOTHIC = "휴먼명조", "휴먼고딕"
OUT = Path(__file__).resolve().parent.parent / "skills/study-write/assets/journals/kjpe/reference.docx"
MM = 56.6929  # twips per mm


def tw(mm: float) -> int:
    return round(mm * MM)


# styleId: (이름, 글꼴, 크기pt, 장평%, 굵게, 줄간격%, 첫줄 들여쓰기pt, 내어쓰기pt, 정렬, 앞pt, 뒤pt, 개요수준)
STYLES = {
    "Normal":         ("Normal", MYEONGJO, 10, 90, False, 150, 0, 0, None, 0, 0, None),
    "BodyText":       ("Body Text", MYEONGJO, 10, 90, False, 150, 10, 0, "both", 0, 0, None),
    "FirstParagraph": ("First Paragraph", MYEONGJO, 10, 90, False, 150, 10, 0, "both", 0, 0, None),
    "Compact":        ("Compact", MYEONGJO, 9, 90, False, 105, 0, 0, None, 0, 0, None),
    "Title":          ("Title", MYEONGJO, 16, 90, True, 130, 0, 0, "left", 0, 6, None),
    "Subtitle":       ("Subtitle", MYEONGJO, 13, 95, False, 130, 0, 0, "left", 0, 12, None),
    "Heading1":       ("heading 1", MYEONGJO, 14, 90, True, 150, 0, 0, "left", 12, 6, 0),
    "Heading2":       ("heading 2", MYEONGJO, 10, 90, True, 150, 10, 0, "left", 6, 0, 1),
    "Heading3":       ("heading 3", MYEONGJO, 10, 90, True, 150, 10, 0, "left", 0, 0, 2),
    "Heading4":       ("heading 4", MYEONGJO, 10, 90, True, 150, 10, 0, "left", 0, 0, 3),
    "Bibliography":   ("Bibliography", MYEONGJO, 10, 90, False, 150, 0, 30, "both", 0, 0, None),
    "AbstractHeading": ("Abstract Heading", MYEONGJO, 9, 90, True, 150, 0, 0, "left", 6, 0, None),
    "AbstractText":   ("Abstract Text", MYEONGJO, 9, 90, False, 150, 0, 0, "both", 0, 0, None),
    "KeyWords":       ("Key Words", MYEONGJO, 9, 90, False, 130, 0, 0, "left", 0, 6, None),
    "TableCaption":   ("Table Caption", GOTHIC, 9, 90, False, 105, 0, 0, "left", 6, 3, None),
    "ImageCaption":   ("Image Caption", GOTHIC, 9, 90, False, 105, 0, 0, "center", 3, 6, None),
}


def run_props(font, size, width, bold) -> str:
    half = size * 2
    return ("<w:rPr>"
            f'<w:rFonts w:ascii="{font}" w:hAnsi="{font}" w:eastAsia="{font}" w:cs="{font}" />'
            + ("<w:b /><w:bCs />" if bold else '<w:b w:val="0" /><w:bCs w:val="0" />')
            + '<w:i w:val="0" /><w:iCs w:val="0" />'
            + f'<w:spacing w:val="-{half}" /><w:w w:val="{width}" />'  # 자간 -10% = 글자 크기의 1/10 pt
            f'<w:sz w:val="{half}" /><w:szCs w:val="{half}" />'
            '<w:lang w:val="en-US" w:eastAsia="ko-KR" />'
            "</w:rPr>")


def para_props(line, first, hanging, jc, before, after, outline) -> str:
    out = "<w:pPr>"
    if outline is not None:
        out += "<w:keepNext /><w:keepLines />"
    out += f'<w:spacing w:before="{before * 20}" w:after="{after * 20}" w:line="{round(line * 2.4)}" w:lineRule="auto" />'
    if first or hanging:
        out += (f'<w:ind w:left="{hanging * 20}" w:hanging="{hanging * 20}" />' if hanging
                else f'<w:ind w:firstLine="{first * 20}" />')
    if jc:
        out += f'<w:jc w:val="{jc}" />'
    if outline is not None:
        out += f'<w:outlineLvl w:val="{outline}" />'
    return out + "</w:pPr>"


def restyle(styles: str, sid: str, spec) -> str:
    name, font, size, width, bold, line, first, hanging, jc, before, after, outline = spec
    new_props = para_props(line, first, hanging, jc, before, after, outline) + run_props(font, size, width, bold)
    m = re.search(rf'<w:style [^>]*w:styleId="{sid}"[^>]*>.*?</w:style>', styles, re.S)
    if m:
        block = m.group(0)
        block = re.sub(r"<w:pPr\s*/>|<w:pPr>.*?</w:pPr>", "", block, flags=re.S)
        block = re.sub(r"<w:rPr\s*/>|<w:rPr>.*?</w:rPr>", "", block, flags=re.S)
        block = block.replace("</w:style>", new_props + "</w:style>")
        return styles[:m.start()] + block + styles[m.end():]
    block = (f'<w:style w:type="paragraph" w:customStyle="1" w:styleId="{sid}">'
             f'<w:name w:val="{name}" /><w:basedOn w:val="Normal" /><w:qFormat />{new_props}</w:style>')
    return styles.replace("</w:styles>", block + "</w:styles>")


def section_props() -> str:
    """본문 구역: 2단, 앞 구역(제목·초록, 1단)과 같은 쪽에서 이어진다."""
    return ('<w:sectPr><w:type w:val="continuous" />'
            f'<w:pgSz w:w="{tw(190)}" w:h="{tw(260)}" />'
            f'<w:pgMar w:top="{tw(20)}" w:right="{tw(20)}" w:bottom="{tw(20)}" w:left="{tw(20)}" '
            f'w:header="{tw(15)}" w:footer="0" w:gutter="0" />'
            f'<w:cols w:num="2" w:space="{tw(7.5)}" /></w:sectPr>')


def main():
    data = subprocess.run(["pandoc", "--print-default-data-file", "reference.docx"],
                          capture_output=True, check=True).stdout
    src = zipfile.ZipFile(io.BytesIO(data))
    styles = src.read("word/styles.xml").decode("utf-8")
    # 테마 글꼴·색 대신 휴먼명조, 검은 글자
    styles = re.sub(r"<w:rFonts [^>]*/>",
                    f'<w:rFonts w:ascii="{MYEONGJO}" w:hAnsi="{MYEONGJO}" w:eastAsia="{MYEONGJO}" w:cs="{MYEONGJO}" />',
                    styles)
    styles = re.sub(r"<w:color [^>]*/>", "", styles)
    styles = re.sub(r"<w:docDefaults>.*?</w:docDefaults>",
                    "<w:docDefaults><w:rPrDefault>" + run_props(MYEONGJO, 10, 90, False)
                    + "</w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after=\"0\" w:line=\"360\" "
                    "w:lineRule=\"auto\" /></w:pPr></w:pPrDefault></w:docDefaults>", styles, flags=re.S)
    for sid, spec in STYLES.items():
        styles = restyle(styles, sid, spec)
        # 연결된 글자 서식(TitleChar, Heading1Char …)도 같은 글자 모양으로 맞춘다
        m = re.search(rf'<w:style [^>]*w:styleId="{sid}Char"[^>]*>.*?</w:style>', styles, re.S)
        if m:
            _, font, size, width, bold = spec[:5]
            block = re.sub(r"<w:rPr\s*/>|<w:rPr>.*?</w:rPr>", "", m.group(0), flags=re.S)
            block = block.replace("</w:style>", run_props(font, size, width, bold) + "</w:style>")
            styles = styles[:m.start()] + block + styles[m.end():]
    document = src.read("word/document.xml").decode("utf-8")
    document = re.sub(r"<w:sectPr.*?</w:sectPr>", "", document, flags=re.S)
    document = document.replace("</w:body>", section_props() + "</w:body>")
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED) as dst:
        for info in src.infolist():
            if info.filename == "word/styles.xml":
                body = styles.encode("utf-8")
            elif info.filename == "word/document.xml":
                body = document.encode("utf-8")
            else:
                body = src.read(info.filename)
            info.date_time = (2026, 12, 7, 0, 0, 0)  # 같은 입력이면 같은 파일이 나오게
            dst.writestr(info, body)
    print(OUT)


if __name__ == "__main__":
    main()
