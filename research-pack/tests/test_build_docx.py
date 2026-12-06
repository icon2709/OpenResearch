import json
import re
import shutil
import tempfile
import unittest
import zipfile
from pathlib import Path

from _load import load, run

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
        text = re.sub(r"<[^>]+>", "", xml)
        self.assertIn("(김민수, 이영희, 2021)", text)
        self.assertIn("(김민수 외, 2020)", text)
        self.assertNotIn(" and ", text)


if __name__ == "__main__":
    unittest.main()
