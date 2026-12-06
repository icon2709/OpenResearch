#!/usr/bin/env python3
"""한국체육학회지용 워드 서식 파일(reference.docx)을 pandoc 기본 서식에서 만든다.

  python3 tools/make_kjpe_reference_docx.py

투고규정 제5조: 휴먼명조, 10 point. 제목 크기·줄 간격 등은 규정에 없어 학회 샘플을 받으면 맞춘다.
결과: skills/study-write/assets/journals/kjpe/reference.docx
"""
import io
import re
import subprocess
import zipfile
from pathlib import Path

FONT = "휴먼명조"
OUT = Path(__file__).resolve().parent.parent / "skills/study-write/assets/journals/kjpe/reference.docx"
# 반 포인트 단위: 본문 10pt, 제목 14pt, 절 제목 12pt/11pt/10pt
SIZES = {"Title": 28, "Heading1": 24, "Heading2": 22, "Heading3": 20, "Heading4": 20}


def style_block(xml: str, style_id: str) -> tuple[int, int] | None:
    m = re.search(rf'<w:style [^>]*w:styleId="{style_id}"[^>]*>.*?</w:style>', xml, re.S)
    return m.span() if m else None


def add_run_property(block: str, prop: str) -> str:
    """스타일의 글자 서식 칸(w:rPr)에 속성을 넣는다. 칸이 비어 있거나 없으면 하나만 만든다."""
    block = re.sub(r"<w:rPr\s*/>", "<w:rPr></w:rPr>", block)
    if "<w:rPr>" in block:
        return block.replace("<w:rPr>", "<w:rPr>" + prop, 1)
    return block.replace("</w:style>", f"<w:rPr>{prop}</w:rPr></w:style>")


def set_size(block: str, half_points: int) -> str:
    block = re.sub(r'<w:sz w:val="\d+"\s*/>', f'<w:sz w:val="{half_points}" />', block)
    block = re.sub(r'<w:szCs w:val="\d+"\s*/>', f'<w:szCs w:val="{half_points}" />', block)
    if "<w:sz " not in block:
        block = add_run_property(block, f'<w:sz w:val="{half_points}" /><w:szCs w:val="{half_points}" />')
    return block


def set_bold(block: str) -> str:
    if re.search(r"<w:b\s*/>", block):
        return block
    return add_run_property(block, "<w:b />")


def main():
    data = subprocess.run(["pandoc", "--print-default-data-file", "reference.docx"],
                          capture_output=True, check=True).stdout
    src = zipfile.ZipFile(io.BytesIO(data))
    styles = src.read("word/styles.xml").decode("utf-8")
    fonts = f'<w:rFonts w:ascii="{FONT}" w:hAnsi="{FONT}" w:eastAsia="{FONT}" w:cs="{FONT}" />'
    styles = re.sub(r"<w:rFonts [^>]*/>", fonts, styles)
    styles = re.sub(r"<w:color [^>]*/>", "", styles)  # 기본 서식의 파란 제목 색을 없앤다
    head, rest = styles.split("<w:docDefaults>", 1)
    defaults, tail = rest.split("</w:docDefaults>", 1)
    defaults = re.sub(r'<w:sz w:val="\d+"\s*/>', '<w:sz w:val="20" />', defaults)
    defaults = re.sub(r'<w:szCs w:val="\d+"\s*/>', '<w:szCs w:val="20" />', defaults)
    if "<w:sz " not in defaults:
        defaults = defaults.replace("</w:rPr>", '<w:sz w:val="20" /><w:szCs w:val="20" /></w:rPr>', 1)
    styles = head + "<w:docDefaults>" + defaults + "</w:docDefaults>" + tail
    for style_id, size in SIZES.items():
        span = style_block(styles, style_id)
        if span:
            styles = styles[:span[0]] + set_bold(set_size(styles[span[0]:span[1]], size)) + styles[span[1]:]
    for style_id in ("BodyText", "FirstParagraph", "Compact", "Bibliography"):
        span = style_block(styles, style_id)
        if span:
            styles = styles[:span[0]] + set_size(styles[span[0]:span[1]], 20) + styles[span[1]:]
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED) as dst:
        for info in src.infolist():
            body = styles.encode("utf-8") if info.filename == "word/styles.xml" else src.read(info.filename)
            info.date_time = (2026, 12, 7, 0, 0, 0)  # 같은 입력이면 같은 파일이 나오게
            dst.writestr(info, body)
    print(OUT)


if __name__ == "__main__":
    main()
