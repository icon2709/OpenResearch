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
        r = run("study-write", "build_docx", self.md, "--out", self.tmp / "o.docx", env={"PATH": ""})
        self.assertEqual(r.returncode, 3)
        self.assertIn("pandoc", r.stderr)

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

    def test_unknown_journal_exits_2(self):
        r = run("study-write", "build_docx", self.md, "--out", self.tmp / "o.docx", "--journal", "nope")
        self.assertEqual(r.returncode, 2)


if __name__ == "__main__":
    unittest.main()
