from __future__ import annotations

import json
import shutil
import tempfile
import unittest
from pathlib import Path

from _load import load, run

m = load("study-cite-check", "cite_check")
REFS_HEADER = "ref_id,source,source_id,title,authors,year,journal,volume,issue,pages,doi,url\n"
EV_HEADER = "ref_id,claim,quote,quote_location\n"


class CiteCheckTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)
        s = self.s = self.tmp / "study"
        (s / "refs" / "raw").mkdir(parents=True)
        (s / "pdfs").mkdir()
        self.write_refs(
            'kim2021,doi,10.1/x,"Effects of EMS on strength","Kim, Minsu;Lee, Younghee",2021,J Sports,1,2,1-9,10.1/x,\n'
            'hong2020,kci,ART1,전신 전기근육자극의 효과,홍길동;김철수,2020,가상학회지,3,1,5-10,,\n')
        (s / "refs" / "raw" / "kim2021.json").write_text(json.dumps({
            "title": "Effects of EMS on Strength", "year": 2021,
            "authors": [{"name": "Minsu Kim"}],
            "abstract": "Strength increased by 12% after eight weeks."}), encoding="utf-8")
        (s / "refs" / "raw" / "hong2020.xml").write_text(
            "<r><t>전신 전기근육자극의 효과</t><y>2020</y><a>홍길동(가상대)</a>"
            "<ab>근력이 유의하게 증가하였다 &amp; 유지되었다.</ab></r>", encoding="utf-8")
        self.write_ev('kim2021,EMS improves strength,"Strength increased by 12%",abstract\n'
                      'hong2020,근력 증가,근력이 유의하게 증가하였다 & 유지되었다,초록\n')
        self.paper = self.tmp / "paper.tex"
        self.paper.write_text(r"EMS works \citep{kim2021}. 국내 연구도 같다 \citet{hong2020}.", encoding="utf-8")

    def write_refs(self, rows):
        (self.s / "20-refs.csv").write_text(REFS_HEADER + rows, encoding="utf-8")

    def write_ev(self, rows):
        (self.s / "20-evidence.csv").write_text(EV_HEADER + rows, encoding="utf-8")

    def check(self, *papers):
        return run("study-cite-check", "cite_check", self.s, *(papers or [self.paper]))

    def problems(self, r):
        return [l.split(" ", 3)[1:3] for l in r.stdout.splitlines() if l.startswith("PROBLEM ")]

    def test_cited_keys_latex_and_markdown(self):
        self.assertEqual(m.cited_keys(r"\citep{a,b} \citet[p.3]{c} \cite{d} [@e; @f, p. 4]"), set("abcdef"))

    def test_normalize_drops_case_space_punctuation(self):
        self.assertEqual(m.normalize("Effects of  EMS: 근력-운동!"), "effectsofems근력운동")

    def test_record_text_flattens_json_escapes(self):
        p = self.tmp / "r.json"
        p.write_text('{"title": "\\uadfc\\ub825"}', encoding="utf-8")
        self.assertIn("근력", m.record_text(p))

    def test_record_text_unescapes_xml_entities(self):
        p = self.tmp / "r.xml"
        p.write_text("<t>A &amp; B</t>", encoding="utf-8")
        self.assertIn("A & B", m.record_text(p))

    def test_clean_study_passes(self):
        r = self.check()
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def test_no_citations_fails(self):
        self.paper.write_text("인용이 없는 원고", encoding="utf-8")
        r = self.check()
        self.assertEqual(r.returncode, 1)
        self.assertIn(["NO_CITATIONS", "-"], self.problems(r))

    def test_unknown_ref(self):
        self.paper.write_text(r"\cite{ghost2022}", encoding="utf-8")
        self.assertIn(["UNKNOWN_REF", "ghost2022"], self.problems(self.check()))

    def test_duplicate_ref_id(self):
        self.write_refs('kim2021,doi,10.1/x,"Effects of EMS on strength","Kim, Minsu",2021,,,,,,\n' * 2
                        + 'hong2020,kci,ART1,전신 전기근육자극의 효과,홍길동,2020,,,,,,\n')
        self.assertIn(["DUP_REF", "kim2021"], self.problems(self.check()))

    def test_no_raw_and_no_pdf(self):
        (self.s / "refs" / "raw" / "kim2021.json").unlink()
        self.assertIn(["NO_RAW", "kim2021"], self.problems(self.check()))

    def test_pdf_text_alone_counts_as_record(self):
        (self.s / "refs" / "raw" / "kim2021.json").unlink()
        (self.s / "pdfs" / "kim2021.txt").write_text(
            "Effects of EMS on strength. Minsu Kim. 2021. Strength increased by 12% after training.",
            encoding="utf-8")
        self.assertEqual(self.check().returncode, 0)

    def test_title_year_or_first_author_mismatch(self):
        self.write_refs('kim2021,doi,10.1/x,"A Different Invented Title","Kim, Minsu",2019,,,,,,\n'
                        'hong2020,kci,ART1,전신 전기근육자극의 효과,박영수,2020,,,,,,\n')
        p = self.problems(self.check())
        self.assertIn(["MISMATCH", "kim2021"], p)
        self.assertIn(["MISMATCH", "hong2020"], p)

    def test_korean_author_without_comma_is_matched_whole(self):
        r = self.check()
        self.assertNotIn(["MISMATCH", "hong2020"], self.problems(r))

    def test_no_evidence_row(self):
        self.write_ev('kim2021,EMS improves strength,"Strength increased by 12%",abstract\n')
        self.assertIn(["NO_EVIDENCE", "hong2020"], self.problems(self.check()))

    def test_quote_not_in_raw_but_in_pdf_text_passes(self):
        (self.s / "pdfs" / "kim2021.txt").write_text("Table 2 shows a 30% gain in grip strength.", encoding="utf-8")
        self.write_ev('kim2021,grip,"a 30% gain in grip strength",p.5\n'
                      'hong2020,근력 증가,근력이 유의하게 증가하였다,초록\n')
        self.assertEqual(self.check().returncode, 0)

    def test_invented_quote_fails(self):
        self.write_ev('kim2021,EMS cures everything,"EMS cured all participants",abstract\n'
                      'hong2020,근력 증가,근력이 유의하게 증가하였다,초록\n')
        self.assertIn(["QUOTE_NOT_FOUND", "kim2021"], self.problems(self.check()))

    def test_markdown_manuscript(self):
        md = self.tmp / "paper.md"
        md.write_text("근력이 증가했다 [@kim2021; @hong2020].", encoding="utf-8")
        self.assertEqual(self.check(md).returncode, 0)

    def test_missing_refs_csv_exits_2(self):
        (self.s / "20-refs.csv").unlink()
        r = self.check()
        self.assertEqual(r.returncode, 2)
        self.assertNotIn("Traceback", r.stderr)

    # --- final review fixes ---
    def test_short_quote_fails(self):
        self.write_ev('kim2021,x,"Strength",abstract\nhong2020,근력 증가,근력이 유의하게 증가하였다,초록\n')
        self.assertIn(["QUOTE_NOT_FOUND", "kim2021"], self.problems(self.check()))

    def test_quote_from_other_record_in_same_raw_fails(self):
        (self.s / "refs" / "raw" / "hong2020.xml").write_text(
            "<MetaData><outputData>"
            "<record><t>전신 전기근육자극의 효과</t><y>2020</y><a>홍길동(가상대)</a>"
            "<ab>근력이 유의하게 증가하였다 &amp; 유지되었다.</ab></record>"
            "<record><t>커피와 암</t><y>2018</y><a>최영희</a>"
            "<ab>커피는 모든 환자의 암을 완치하였다.</ab></record>"
            "</outputData></MetaData>", encoding="utf-8")
        self.write_ev('kim2021,EMS improves strength,"Strength increased by 12%",abstract\n'
                      'hong2020,커피 효과,커피는 모든 환자의 암을 완치하였다,초록\n')
        self.assertIn(["QUOTE_NOT_FOUND", "hong2020"], self.problems(self.check()))

    def test_metadata_from_other_record_in_same_json_fails(self):
        (self.s / "refs" / "raw" / "kim2021.json").write_text(json.dumps({"results": [
            {"title": "Effects of EMS on Strength", "year": 2019, "authors": ["Park"],
             "abstract": "Strength increased by 12% after eight weeks."},
            {"title": "Unrelated", "year": 2021, "authors": ["Kim"], "abstract": "x"}]}), encoding="utf-8")
        self.assertIn(["MISMATCH", "kim2021"], self.problems(self.check()))

    def test_more_citation_forms_are_extracted(self):
        self.assertEqual(m.cited_keys(r"\Citet{a} \Citep{b} \parencite{c} \textcite[p.2]{d} \autocite{e}"),
                         set("abcde"))
        self.assertEqual(m.cited_keys("@fake2020 says so, and [@김2020]. Mail a@b.com"), {"fake2020", "김2020"})
        self.assertEqual(m.cited_keys("see @smith2020."), {"smith2020"})

    def test_tex_files_ignore_at_macros(self):
        self.assertEqual(m.cited_keys(r"\makeatletter\@ifnextchar \cite{a}", markdown=False), {"a"})

    def test_in_text_markdown_citation_of_unknown_ref_fails(self):
        md = self.tmp / "p.md"
        md.write_text("[@kim2021; @hong2020] and @ghost2020 says.", encoding="utf-8")
        self.assertIn(["UNKNOWN_REF", "ghost2020"], self.problems(self.check(md)))

    # --- deferred minors ---
    def test_doi_differing_from_raw_record_fails(self):
        (self.s / "refs" / "raw" / "kim2021.json").write_text(json.dumps({
            "title": "Effects of EMS on Strength", "year": 2021, "authors": [{"name": "Minsu Kim"}],
            "doi": "https://doi.org/10.9/other", "abstract": "Strength increased by 12% after eight weeks."}),
            encoding="utf-8")
        self.assertIn(["MISMATCH", "kim2021"], self.problems(self.check()))

    def test_matching_doi_in_raw_record_passes(self):
        (self.s / "refs" / "raw" / "kim2021.json").write_text(json.dumps({
            "title": "Effects of EMS on Strength", "year": 2021, "authors": [{"name": "Minsu Kim"}],
            "doi": "https://doi.org/10.1/X", "abstract": "Strength increased by 12% after eight weeks."}),
            encoding="utf-8")
        r = self.check()
        self.assertEqual(r.returncode, 0, r.stdout)

    def test_kci_cdata_doi_matches(self):
        # 실제 KCI 응답은 DOI를 <![CDATA[http://dx.doi.org/…]]> 로 준다 (2026-12-07 확인)
        (self.s / "refs" / "raw" / "kim2021.xml").write_text(
            "<MetaData><outputData><record><journalInfo><pub-year>2021</pub-year></journalInfo>"
            "<articleInfo article-id=\"ART1\"><title-group>"
            "<article-title lang=\"original\"><![CDATA[Effects of EMS on Strength]]></article-title></title-group>"
            "<author-group><author>Minsu Kim(가상대학교)</author></author-group>"
            "<abstract-group><abstract lang=\"original\"><![CDATA[Strength increased by 12% after eight weeks.]]>"
            "</abstract></abstract-group><doi><![CDATA[http://dx.doi.org/10.1/x]]></doi>"
            "</articleInfo></record></outputData></MetaData>", encoding="utf-8")
        r = self.check()
        self.assertEqual(r.returncode, 0, r.stdout)


if __name__ == "__main__":
    unittest.main()
