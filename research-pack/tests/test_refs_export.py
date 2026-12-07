from __future__ import annotations

import json
import shutil
import tempfile
import unittest
from pathlib import Path

from _load import run

HEADER = "ref_id,source,source_id,title,authors,year,journal,volume,issue,pages,doi,url\n"
ROWS = (
    'k1,doi,10.1/a,Solo Paper,"Kim, Minsu",2021,J A,1,2,1-9,10.1/a,\n'
    'k2,doi,10.1/b,Pair Paper,"Kim, Minsu;Lee, Younghee",2021,J B,,,,,\n'
    'k3,doi,10.1/c,Group Paper,"Kim, Minsu;Lee, Younghee;Park, Jihoon",2021,J C,,,,,\n'
    'h1,kci,ART1,전신 전기근육자극의 효과,홍길동,2020,가상학회지,3,1,5-10,,\n'
    's1,doi,10.1/d,"Costs & 50% of R_D #1 $",Choi,2019,J D,,,,,\n'
)


class RefsExportTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)
        self.s = self.tmp / "study"
        self.s.mkdir()
        (self.s / "20-refs.csv").write_text(HEADER + ROWS, encoding="utf-8")

    def export(self, fmt):
        out = self.tmp / ("refs.tex" if fmt == "latex" else "refs.json")
        args = ["--format", fmt, "--out", out]
        if fmt == "latex":
            paper = self.tmp / "all.tex"
            paper.write_text(r"\citep{k1,k2,k3} \citet{h1} \cite{s1}", encoding="utf-8")
            args += ["--cited-in", paper]
        r = run("study-write", "refs_export", self.s, *args)
        self.assertEqual(r.returncode, 0, r.stderr)
        return out.read_text(encoding="utf-8")

    def test_bibitem_labels(self):
        t = self.export("latex")
        self.assertIn(r"\bibitem[Kim(2021)]{k1}", t)
        self.assertIn(r"\bibitem[Kim and Lee(2021)]{k2}", t)
        self.assertIn(r"\bibitem[Kim et al.(2021)]{k3}", t)
        self.assertTrue(t.lstrip().startswith(r"\begin{thebibliography}"))
        self.assertTrue(t.rstrip().endswith(r"\end{thebibliography}"))

    def test_korean_single_name_label(self):
        self.assertIn(r"\bibitem[홍길동(2020)]{h1}", self.export("latex"))

    def test_latex_special_characters_escaped(self):
        t = self.export("latex")
        self.assertIn(r"Costs \& 50\% of R\_D \#1 \$", t)

    def test_csljson_fields(self):
        out = json.loads(self.export("csljson"))
        it = out[0]
        self.assertEqual(it["id"], "k1")
        self.assertEqual(it["issued"]["date-parts"], [[2021]])
        self.assertEqual(it["author"][0], {"family": "Kim", "given": "Minsu"})
        self.assertEqual(it["DOI"], "10.1/a")
        self.assertEqual(it["container-title"], "J A")
        korean = next(i for i in out if i["id"] == "h1")
        self.assertEqual(korean["author"][0], {"literal": "홍길동"})

    def test_missing_refs_exits_2(self):
        (self.s / "20-refs.csv").unlink()
        r = run("study-write", "refs_export", self.s, "--format", "latex", "--out", self.tmp / "x.tex")
        self.assertEqual(r.returncode, 2)
        self.assertNotIn("Traceback", r.stderr)

    # --- final review fixes ---
    def test_latex_requires_cited_in(self):
        r = run("study-write", "refs_export", self.s, "--format", "latex", "--out", self.tmp / "x.tex")
        self.assertEqual(r.returncode, 2)

    def test_latex_exports_only_cited_refs(self):
        paper = self.tmp / "p.tex"
        paper.write_text(r"\citep{k1} \citet{h1}", encoding="utf-8")
        out = self.tmp / "r.tex"
        r = run("study-write", "refs_export", self.s, "--format", "latex", "--out", out, "--cited-in", paper)
        self.assertEqual(r.returncode, 0, r.stderr)
        t = out.read_text(encoding="utf-8")
        self.assertIn("{k1}", t)
        self.assertIn("{h1}", t)
        self.assertNotIn("{k2}", t)

    # --- deferred minors ---
    def latex_for(self, rows, cite):
        (self.s / "20-refs.csv").write_text(HEADER + rows, encoding="utf-8")
        paper = self.tmp / "one.tex"
        paper.write_text(cite, encoding="utf-8")
        out = self.tmp / "one-refs.tex"
        r = run("study-write", "refs_export", self.s, "--format", "latex", "--out", out, "--cited-in", paper)
        self.assertEqual(r.returncode, 0, r.stderr)
        return out.read_text(encoding="utf-8")

    def test_label_escaped_once(self):
        t = self.latex_for('u1,doi,,Title,"O_Brien, Pat",2020,,,,,,\n', r"\cite{u1}")
        self.assertIn(r"\bibitem[O\_Brien(2020)]{u1}", t)

    def test_doi_special_characters_are_url_encoded(self):
        t = self.latex_for('d1,doi,,Title,Kim,2020,,,,,10.1/a{b}#c%d e,\n', r"\cite{d1}")
        self.assertIn(r"\url{https://doi.org/10.1/a%7Bb%7D%23c%25d%20e}", t)

    # --- 한국어 인용 표기 ---
    def test_korean_two_and_three_author_labels(self):
        t = self.latex_for('a2,kci,,제목,김민수;이영희,2021,,,,,,\n'
                           'a3,kci,,제목,김민수;이영희;박지훈,2021,,,,,,\n', r"\cite{a2,a3}")
        self.assertIn(r"\bibitem[김민수, 이영희(2021)]{a2}", t)
        self.assertIn(r"\bibitem[김민수 외(2021)]{a3}", t)

    # --- 한국체육학회지 양식용 언어 표시 ---
    def test_csljson_marks_only_non_korean_items_as_english(self):
        items = {i["id"]: i for i in json.loads(self.export("csljson"))}
        self.assertEqual(items["k1"]["language"], "en")
        self.assertNotIn("language", items["h1"])


if __name__ == "__main__":
    unittest.main()
