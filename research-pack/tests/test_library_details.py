from __future__ import annotations

import json
import shutil
import tempfile
import unicodedata
import unittest
from pathlib import Path

from _load import load, run

ld = load("study-kr-search", "library_details")
PID = "b" * 16


def make_library(root: Path) -> Path:
    lib = root / "library"
    (lib / "text").mkdir(parents=True)
    papers = [{"id": PID, "fileName": "2018_빈도.pdf", "collections": ["홍길동 논문"], "indexed": True,
               "meta": {"title": "빈도", "pages": 2}}]
    (lib / "library.json").write_text(json.dumps({"papers": papers}, ensure_ascii=False), encoding="utf-8")
    pages = ["연구대상은 40-59세 중년여성 30명으로 주 1회군 10명, 주 2회군 10명, 통제군 10명이었다.",
             "골격근량 주 2회군 21.3±2.0 22.1±1.9 p<.05 로 증가하였다. 주파수는 85 Hz였다."]
    (lib / "text" / f"{PID}.json").write_text(json.dumps({"pages": pages}, ensure_ascii=False), encoding="utf-8")
    return lib


def good_details() -> dict:
    return {
        "version": 1,
        "made_by": "claude-opus-5-5",
        "fields": {
            "sample_size": {"value": 30, "page": 1, "quote": "중년여성 30명으로"},
            "frequency_hz": {"value": 85, "page": 2, "quote": "주파수는 85 Hz였다"},
            "groups": {"value": "주 1회군 10명, 주 2회군 10명, 통제군 10명", "page": 1,
                       "quote": "주 1회군 10명, 주 2회군 10명, 통제군 10명"},
        },
        "results": [{"measure": "골격근량", "group": "주 2회군", "before": "21.3±2.0", "after": "22.1±1.9",
                     "p": "<.05", "page": 2, "quote": "골격근량 주 2회군 21.3±2.0 22.1±1.9 p<.05"}],
    }


class DetailsCheckTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)
        self.lib = make_library(self.tmp)
        self.pages = json.loads((self.lib / "text" / f"{PID}.json").read_text(encoding="utf-8"))["pages"]

    def test_values_backed_by_quotes_on_their_page_pass(self):
        self.assertEqual(ld.check(good_details(), self.pages), [])

    def test_a_quote_not_in_the_paper_is_a_problem(self):
        d = good_details()
        d["fields"]["sample_size"]["quote"] = "중년여성 32명으로"
        problems = ld.check(d, self.pages)
        self.assertEqual(len(problems), 1)
        self.assertIn("QUOTE_NOT_FOUND sample_size", problems[0])

    def test_a_quote_on_another_page_names_the_right_page(self):
        d = good_details()
        d["fields"]["frequency_hz"]["page"] = 1
        self.assertIn("WRONG_PAGE frequency_hz", ld.check(d, self.pages)[0])
        self.assertIn("2쪽", ld.check(d, self.pages)[0])

    def test_numbers_must_appear_in_their_quote(self):
        d = good_details()
        d["fields"]["sample_size"]["value"] = 31
        self.assertIn("VALUE_NOT_IN_QUOTE sample_size", ld.check(d, self.pages)[0])
        d = good_details()
        d["results"][0]["after"] = "23.0±1.9"
        self.assertIn("VALUE_NOT_IN_QUOTE results[0].after", ld.check(d, self.pages)[0])

    def test_invisible_control_characters_in_the_pdf_text_are_ignored(self):
        self.assertEqual(ld.norm("both by \x192.3%"), ld.norm("both by 2.3%"))

    def test_a_change_value_must_also_appear_in_its_quote(self):
        d = good_details()
        d["results"][0]["change"] = "0.8"
        self.assertIn("VALUE_NOT_IN_QUOTE results[0].change", ld.check(d, self.pages)[0])

    def test_unknown_fields_and_missing_quotes_are_problems(self):
        d = good_details()
        d["fields"]["favourite_colour"] = {"value": "blue", "page": 1, "quote": "중년여성"}
        d["fields"]["weeks"] = {"value": 8}
        codes = sorted(p.split()[0] for p in ld.check(d, self.pages))
        self.assertEqual(codes, ["NO_QUOTE", "UNKNOWN_FIELD"])

    def test_hand_set_categories_need_a_known_axis_and_a_list_of_keys(self):
        d = good_details()
        d["categories"] = {"ems_tech": ["local_ems", "low_frequency"]}
        self.assertEqual(ld.check(d, self.pages), [])
        d["categories"] = {"colour": ["blue"], "ems_tech": "local_ems"}
        codes = sorted(p.split()[0] + " " + p.split()[1] for p in ld.check(d, self.pages))
        self.assertEqual(codes, ["BAD_CATEGORY categories.colour", "BAD_CATEGORY categories.ems_tech"])

    def test_cautions_need_a_note_and_quotes_that_back_its_numbers(self):
        d = good_details()
        d["cautions"] = [{"note": "통제군 10명은 운동을 하지 않음. 85 Hz 한 가지만 씀",
                          "evidence": [{"page": 1, "quote": "통제군 10명이었다"},
                                       {"page": 2, "quote": "주파수는 85 Hz였다"}]}]
        self.assertEqual(ld.check(d, self.pages), [])

        d["cautions"] = [{"note": "주 3회군 12명", "evidence": [{"page": 1, "quote": "주 1회군 10명"}]}]
        self.assertIn("VALUE_NOT_IN_QUOTE cautions[0]", ld.check(d, self.pages)[0])

        d["cautions"] = [{"note": "문장이 본문에 없음", "evidence": [{"page": 1, "quote": "무작위로 배정하지 않았다"}]}]
        self.assertIn("QUOTE_NOT_FOUND cautions[0].evidence[0]", ld.check(d, self.pages)[0])

        d["cautions"] = [{"note": "근거 없음", "evidence": []}, {"evidence": [{"page": 1, "quote": "통제군 10명이었다"}]}, "글"]
        codes = [p.split()[0] + " " + p.split()[1] for p in ld.check(d, self.pages)]
        self.assertEqual(codes, ["BAD_CAUTION cautions[0]", "BAD_CAUTION cautions[1]", "BAD_CAUTION cautions[2]"])

    def test_spacing_and_letter_form_differences_are_ignored(self):
        d = good_details()
        d["fields"]["sample_size"]["quote"] = unicodedata.normalize("NFD", "중년여성  30명으로")
        self.assertEqual(ld.check(d, self.pages), [])

    def test_save_writes_only_checked_details(self):
        good = self.tmp / "good.json"
        good.write_text(json.dumps(good_details(), ensure_ascii=False), encoding="utf-8")
        r = run("study-kr-search", "library_details", "save", good, "--id", PID, "--library", self.lib)
        self.assertEqual(r.returncode, 0, r.stderr)
        saved = json.loads((self.lib / "details" / f"{PID}.json").read_text(encoding="utf-8"))
        self.assertEqual(saved["fields"]["sample_size"]["value"], 30)
        self.assertFalse(saved["checked_by_person"])
        bad = good_details()
        bad["fields"]["sample_size"]["quote"] = "없는 문장입니다"
        good.write_text(json.dumps(bad, ensure_ascii=False), encoding="utf-8")
        r = run("study-kr-search", "library_details", "save", good, "--id", PID, "--library", self.lib)
        self.assertEqual(r.returncode, 1)
        self.assertIn("QUOTE_NOT_FOUND", r.stdout)

    def test_brief_shows_the_abstract_and_method_sentences_with_pages(self):
        r = run("study-kr-search", "library_details", "brief", PID, "--library", self.lib)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("[1쪽] 연구대상은 40-59세 중년여성 30명으로", r.stdout)
        self.assertIn("[2쪽]", r.stdout)
        self.assertIn("85 Hz", r.stdout)
        self.assertIn("21.3±2.0", r.stdout)

    def test_show_prints_a_papers_text_by_page(self):
        r = run("study-kr-search", "library_details", "show", PID, "--pages", "2", "--library", self.lib)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("[2쪽]", r.stdout)
        self.assertNotIn("[1쪽]", r.stdout)


if __name__ == "__main__":
    unittest.main()
