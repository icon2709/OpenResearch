from __future__ import annotations

import html
import json
import re
import shutil
import tempfile
import unittest
import zipfile
from pathlib import Path

from _load import FIXTURES, load, run

m = load("study-write", "build_docx")


class BuildDocxTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)
        self.md = self.tmp / "paper.md"
        self.md.write_text("# 서론\n\n근력이 증가했다.\n", encoding="utf-8")

    def test_command_minimal(self):
        cmd = m.command(self.md, self.tmp / "o.docx", None, None, None)
        self.assertEqual(cmd[0], "pandoc")
        self.assertIn(str(self.md), cmd)
        self.assertIn(str(self.tmp / "o.docx"), cmd)
        self.assertNotIn("--citeproc", cmd)

    def test_command_includes_citeproc_only_with_bibliography(self):
        cmd = m.command(self.md, self.tmp / "o.docx", Path("ref.docx"), Path("refs.json"), Path("apa.csl"))
        self.assertIn("--citeproc", cmd)
        self.assertIn("--bibliography=refs.json", cmd)
        self.assertIn("--csl=apa.csl", cmd)
        self.assertIn("--reference-doc=ref.docx", cmd)
        no_bib = m.command(self.md, self.tmp / "o.docx", None, None, Path("apa.csl"))
        self.assertNotIn("--citeproc", no_bib)
        self.assertFalse(any(a.startswith("--csl") for a in no_bib))

    def test_pandoc_missing_exits_3_with_install_hint(self):
        r = run("study-write", "build_docx", self.md, "--out", self.tmp / "o.docx",
                env={"PATH": "", "RESEARCH_PACK_TOOL_DIRS": ""})
        self.assertEqual(r.returncode, 3)
        self.assertIn("pandoc", r.stderr)

    def test_find_tool_looks_outside_path(self):
        # 앱은 PATH=/usr/bin:/bin 으로 띄우므로 brew 로 깐 pandoc 이 PATH 에 없다
        tools = self.tmp / "bin"
        tools.mkdir()
        fake = tools / "pandoc"
        fake.write_text("#!/bin/sh\n", encoding="utf-8")
        fake.chmod(0o755)
        self.assertEqual(m.find_tool("pandoc", path="", extra_dirs=[str(tools)]), str(fake))
        self.assertIsNone(m.find_tool("pandoc", path="", extra_dirs=[str(self.tmp / "none")]))

    def test_tool_dirs_env_overrides_defaults(self):
        self.assertEqual(m.tool_dirs({"RESEARCH_PACK_TOOL_DIRS": "/a:/b"}), ["/a", "/b"])
        self.assertEqual(m.tool_dirs({"RESEARCH_PACK_TOOL_DIRS": ""}), [])
        self.assertIn("/opt/homebrew/bin", m.tool_dirs({}))

    @unittest.skipUnless(any(Path(d, "pandoc").exists() for d in ("/opt/homebrew/bin", "/usr/local/bin")),
                         "brew 기본 위치에 pandoc 없음")
    def test_builds_with_app_path(self):
        out = self.tmp / "o.docx"
        r = run("study-write", "build_docx", self.md, "--out", out, env={"PATH": "/usr/bin:/bin"})
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertTrue(out.is_file())

    def test_missing_input_exits_2(self):
        r = run("study-write", "build_docx", self.tmp / "none.md", "--out", self.tmp / "o.docx")
        self.assertEqual(r.returncode, 2)

    @unittest.skipUnless(shutil.which("pandoc"), "pandoc 없음")
    def test_builds_docx_containing_korean_heading(self):
        out = self.tmp / "o.docx"
        r = run("study-write", "build_docx", self.md, "--out", out)
        self.assertEqual(r.returncode, 0, r.stderr)
        xml = zipfile.ZipFile(out).read("word/document.xml").decode("utf-8")
        self.assertIn("서론", xml)

    @unittest.skipUnless(shutil.which("pandoc"), "pandoc 없음")
    def test_default_citation_style_is_korean_friendly(self):
        md = self.tmp / "k.md"
        md.write_text("근력이 증가했다 [@a2]. 다른 연구 [@a3].\n", encoding="utf-8")
        refs = self.tmp / "refs.json"
        refs.write_text(json.dumps([
            {"id": "a2", "type": "article-journal", "title": "제목", "issued": {"date-parts": [[2021]]},
             "author": [{"literal": "김민수"}, {"literal": "이영희"}]},
            {"id": "a3", "type": "article-journal", "title": "제목", "issued": {"date-parts": [[2020]]},
             "author": [{"literal": "김민수"}, {"literal": "이영희"}, {"literal": "박지훈"}]}],
            ensure_ascii=False), encoding="utf-8")
        out = self.tmp / "k.docx"
        r = run("study-write", "build_docx", md, "--out", out, "--bibliography", refs)
        self.assertEqual(r.returncode, 0, r.stderr)
        xml = zipfile.ZipFile(out).read("word/document.xml").decode("utf-8")
        text = html.unescape(re.sub(r"<[^>]+>", "", xml))
        self.assertIn("(김민수, 이영희, 2021)", text)
        self.assertIn("(김민수 외, 2020)", text)
        self.assertNotIn(" and ", text)

    # --- 한국체육학회지(--journal kjpe) ---
    def build_kjpe(self, text):
        md = self.tmp / "kj.md"
        md.write_text(text + "\n\n# 참고문헌\n", encoding="utf-8")
        out = self.tmp / "kj.docx"
        r = run("study-write", "build_docx", md, "--out", out, "--journal", "kjpe",
                "--bibliography", FIXTURES / "kjpe_refs.json")
        self.assertEqual(r.returncode, 0, r.stderr)
        z = zipfile.ZipFile(out)
        return z.read("word/document.xml").decode("utf-8"), z.read("word/styles.xml").decode("utf-8")

    @unittest.skipUnless(shutil.which("pandoc"), "pandoc 없음")
    def test_kjpe_in_text_citations_follow_journal_rules(self):
        xml, _ = self.build_kjpe("A [@hong2]. B [@hong3]. C [@hong3]. D [@hong6]. "
                                 "E [@gide]. F [@will]. G [@will]. H [@muller].")
        text = html.unescape(re.sub(r"<[^>]+>", "", xml))
        for expected in ["(홍길동, 김길수, 2019)", "(홍길동, 홍춘희, 김길수, 2016)", "(홍길동 등, 2016)",
                         "(가 등, 2019)", "(Gide & Rist, 1994)", "(Williams, Johnes, & Lee, 2016)",
                         "(Williams et al., 2016)", "(Muller, 2000)"]:
            self.assertIn(expected, text)

    @unittest.skipUnless(shutil.which("pandoc"), "pandoc 없음")
    def test_kjpe_reference_list_korean_first_with_journal_formats(self):
        xml, _ = self.build_kjpe("[@hong2] [@gide] [@will]")
        text = html.unescape(re.sub(r"<[^>]+>", "", xml))
        self.assertIn("홍길동, 김길수(2019). 두 저자 논문.", text)
        self.assertIn("Gide, C., & Rist, C. (1994). The ADA and the hiring process.", text)
        self.assertIn("doi: 10.1/x", text)
        self.assertLess(text.index("홍길동, 김길수(2019)"), text.index("Gide, C."))
        self.assertRegex(xml, r"<w:b\s*/>(?:(?!</w:r>).)*한국체육학회지")
        self.assertRegex(xml, r"<w:i\s*/>(?:(?!</w:r>).)*Consulting Psychology Journal")

    @unittest.skipUnless(shutil.which("pandoc"), "pandoc 없음")
    def test_kjpe_body_font_is_human_myeongjo_10pt(self):
        _, styles = self.build_kjpe("본문 [@hong2]")
        self.assertIn('w:eastAsia="휴먼명조"', styles)
        defaults = styles.split("<w:docDefaults>")[1].split("</w:docDefaults>")[0]
        self.assertIn('<w:sz w:val="20"', defaults)

    @unittest.skipUnless(shutil.which("pandoc"), "pandoc 없음")
    def test_kjpe_references_10pt_and_headings_bold(self):
        _, styles = self.build_kjpe("본문 [@hong2]")
        def style(style_id):
            return re.search(rf'<w:style [^>]*w:styleId="{style_id}"[^>]*>.*?</w:style>', styles, re.S).group(0)
        self.assertIn('<w:sz w:val="20"', style("Bibliography"))
        for sid in ("Bibliography", "BodyText", "Heading1", "Title"):
            self.assertEqual(style(sid).count("<w:rPr"), 1, sid)  # 서식 칸이 둘이면 워드는 첫 칸만 읽는다
        for sid in ("Heading1", "Heading2"):
            self.assertRegex(style(sid), r"<w:b\s*/>")

    @unittest.skipUnless(shutil.which("pandoc"), "pandoc 없음")
    def test_kjpe_styles_follow_edit_form(self):
        # 한국체육학회지 편집양식(2017-11-10): 장평 90, 자간 -10, 행간 150%, 본문 들여쓰기 10pt
        _, styles = self.build_kjpe("본문 [@hong2]")
        ids = {"Body Text": "BodyText", "Heading 1": "Heading1", "Heading 2": "Heading2",
               "Table Caption": "TableCaption", "Image Caption": "ImageCaption",
               "Abstract Text": "AbstractText", "Key Words": "KeyWords", "Abstract Heading": "AbstractHeading"}
        def style(name):
            sid = ids.get(name, name)
            return re.search(rf'<w:style [^>]*w:styleId="{sid}"[^>]*>.*?</w:style>', styles, re.S).group(0)
        def has(block, *parts):
            for part in parts:
                self.assertRegex(block, part)
        has(style("Body Text"), r'w:sz w:val="20"', r'<w:w w:val="90"', r'<w:spacing w:val="-20"',
            r'w:line="360"', r'w:firstLine="200"')
        has(style("Title"), r'w:sz w:val="32"', r'w:line="312"')
        has(style("Subtitle"), r'w:sz w:val="26"', r'<w:w w:val="95"')
        has(style("Heading 1"), r'w:sz w:val="28"', r"<w:b\s*/>")
        has(style("Heading 2"), r'w:sz w:val="20"', r"<w:b\s*/>", r'w:firstLine="200"')
        has(style("Bibliography"), r'w:sz w:val="20"', r'w:hanging="600"', r'w:line="360"')
        has(style("Abstract Text"), r'w:sz w:val="18"', r'w:line="360"')
        has(style("Key Words"), r'w:sz w:val="18"', r'w:line="312"')
        has(style("Abstract Heading"), r'w:sz w:val="18"', r"<w:b\s*/>")
        has(style("Table Caption"), r'w:sz w:val="18"', r'w:eastAsia="휴먼고딕"', r'w:line="252"')
        has(style("Image Caption"), r'w:sz w:val="18"', r'w:eastAsia="휴먼고딕"')
        # 기반 서식(Title, Caption)의 굵게·기울임을 물려받지 않게 끈다
        has(style("Subtitle"), r'<w:b w:val="0"')
        has(style("Table Caption"), r'<w:i w:val="0"')
        # 제목과 연결된 글자 서식도 같은 크기여야 한다(워드가 이쪽을 쓰는 경우가 있다)
        has(style("Heading1Char"), r'w:sz w:val="28"', r"<w:b\s*/>")
        has(style("TitleChar"), r'w:sz w:val="32"')
        for name in ("Body Text", "Title", "Heading 1", "Bibliography", "Table Caption"):
            self.assertEqual(style(name).count("<w:rPr"), 1, name)
            self.assertEqual(style(name).count("<w:pPr"), 1, name)

    @unittest.skipUnless(shutil.which("pandoc"), "pandoc 없음")
    def test_kjpe_page_is_190x260_with_20mm_margins_and_two_column_body(self):
        xml, _ = self.build_kjpe("본문 [@hong2]")
        last = xml[xml.rindex("<w:sectPr"):]
        self.assertRegex(last, r'<w:pgSz w:w="10772" w:h="14740"')
        self.assertRegex(last, r'w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="850" w:footer="0"')
        self.assertRegex(last, r'<w:cols [^>]*w:num="2"')

    def test_unknown_journal_exits_2(self):
        r = run("study-write", "build_docx", self.md, "--out", self.tmp / "o.docx", "--journal", "nope")
        self.assertEqual(r.returncode, 2)


if __name__ == "__main__":
    unittest.main()
