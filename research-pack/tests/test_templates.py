from __future__ import annotations

import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

from _load import ROOT

KR = ROOT / "templates" / "study-kr-article" / "study-kr-article.tex"
EN = ROOT / "templates" / "study-en-article" / "study-en-article.tex"


class TemplatesTest(unittest.TestCase):
    def test_kr_template_first_line_selects_xelatex_and_loads_kotex(self):
        text = KR.read_text(encoding="utf-8")
        self.assertEqual(text.splitlines()[0], "% !TeX program = xelatex")
        self.assertIn(r"\usepackage{kotex}", text)

    def test_templates_have_document_and_sections(self):
        for path, words in [(KR, ["국문초록", "서론", "연구방법", "결과", "논의", "결론", "참고문헌"]),
                            (EN, ["Abstract", "Introduction", "Methods", "Results", "Discussion"])]:
            text = path.read_text(encoding="utf-8")
            with self.subTest(template=path.name):
                self.assertIn(r"\begin{document}", text)
                self.assertIn(r"\end{document}", text)
                for w in words:
                    self.assertIn(w, text)

    def test_en_template_uses_default_engine(self):
        self.assertNotIn("!TeX program", EN.read_text(encoding="utf-8"))

    @unittest.skipUnless(shutil.which("tectonic"), "tectonic 없음")
    def test_templates_compile(self):
        for path in (KR, EN):
            with self.subTest(template=path.name), tempfile.TemporaryDirectory() as tmp:
                shutil.copy(path, tmp)
                r = subprocess.run(["tectonic", "--keep-logs", path.name], cwd=tmp, capture_output=True, text=True)
                self.assertEqual(r.returncode, 0, r.stderr[-2000:])
                self.assertTrue((Path(tmp) / path.with_suffix(".pdf").name).exists())

    @unittest.skipUnless(shutil.which("tectonic"), "tectonic 없음")
    def test_kr_template_has_bold_hangul_font(self):
        # 굵은 한글 글꼴이 없으면 XeLaTeX가 보통 굵기로 바꿔 찍고 로그에 경고만 남긴다.
        with tempfile.TemporaryDirectory() as tmp:
            shutil.copy(KR, tmp)
            r = subprocess.run(["tectonic", "--keep-logs", KR.name], cwd=tmp, capture_output=True, text=True)
            self.assertEqual(r.returncode, 0, r.stderr[-2000:])
            log = (Path(tmp) / KR.with_suffix(".log").name).read_text(encoding="utf-8", errors="replace")
            self.assertNotRegex(log, r"Font shape `[^']*' undefined")


if __name__ == "__main__":
    unittest.main()
