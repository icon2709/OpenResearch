from __future__ import annotations

import json
import shutil
import tempfile
import unicodedata
import unittest
from pathlib import Path

from _load import load, run

ls = load("study-kr-search", "library_search")


def make_library(root: Path) -> Path:
    lib = root / "library"
    (lib / "text").mkdir(parents=True)
    papers = [
        {"id": "a" * 16, "fileName": "2013_older.pdf", "collections": ["EMS논문"], "indexed": True,
         "meta": {"title": "WB-EMS in older women", "year": 2013, "doi": "10.1/x", "material": False, "pages": 2}},
        {"id": "b" * 16, "fileName": "2018_빈도 홍길동 박사.pdf", "collections": ["홍길동 논문"], "indexed": True,
         "meta": {"title": "WB-EMS 트레이닝 빈도에 따른 근력 변화", "year": 2018, "material": False, "pages": 1}},
        {"id": "c" * 16, "fileName": "바디텍 브로셔.pdf", "collections": ["EMS논문"], "indexed": True,
         "meta": {"title": "바디텍 브로셔", "material": True, "pages": 1}},
    ]
    (lib / "library.json").write_text(json.dumps({"papers": papers}, ensure_ascii=False), encoding="utf-8")
    texts = {
        "a" * 16: ["Background in Spain.", "Muscle strength increased by 12% in elderly women after WB-EMS."],
        "b" * 16: ["중년여성의 근력은 증가하였다. 체지방은 감소하였다."],
        "c" * 16: ["근력 향상 EMS 장비 소개"],
    }
    for pid, pages in texts.items():
        (lib / "text" / f"{pid}.json").write_text(json.dumps({"pages": pages}, ensure_ascii=False), encoding="utf-8")
    return lib


class LibrarySearchTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)
        self.lib = make_library(self.tmp)

    def test_every_group_must_match_and_any_word_within_a_group(self):
        hits = ls.search(self.lib, [["근력", "muscle strength"], ["노인", "elderly", "older"]])
        self.assertEqual([h["id"] for h in hits], ["a" * 16])
        self.assertEqual(hits[0]["snippets"][0]["page"], 2)
        self.assertIn("Muscle strength", hits[0]["snippets"][0]["text"])

    def test_manuals_are_left_out_unless_asked(self):
        self.assertEqual([h["id"] for h in ls.search(self.lib, [["근력"]])], ["b" * 16])
        both = ls.search(self.lib, [["근력"]], include_materials=True)
        self.assertEqual(sorted(h["id"] for h in both), ["b" * 16, "c" * 16])

    def test_collection_filter_and_short_words(self):
        self.assertEqual(ls.search(self.lib, [["ems"]], collection="홍길동 논문")[0]["id"], "b" * 16)
        self.assertEqual(ls.search(self.lib, [["pain"]]), [])

    def test_collection_names_match_in_either_letter_form(self):
        catalog = json.loads((self.lib / "library.json").read_text(encoding="utf-8"))
        catalog["papers"][1]["collections"] = [unicodedata.normalize("NFD", "홍길동 논문")]
        (self.lib / "library.json").write_text(json.dumps(catalog, ensure_ascii=False), encoding="utf-8")
        hits = ls.search(self.lib, [["wb-ems"]], collection="홍길동 논문")
        self.assertEqual([h["id"] for h in hits], ["b" * 16])
        self.assertEqual(hits[0]["collections"], ["홍길동 논문"])

    def test_groups_come_from_bar_separated_arguments(self):
        self.assertEqual(ls.parse_groups(["근력|muscle strength", " 노인 | elderly "]),
                         [["근력", "muscle strength"], ["노인", "elderly"]])

    def test_library_folder_follows_the_app_settings(self):
        home = self.tmp / "home"
        (home / ".config" / "prelab").mkdir(parents=True)
        (home / ".config" / "prelab" / "settings.json").write_text(json.dumps({"dataDir": str(self.tmp / "moved")}))
        self.assertEqual(ls.default_library({}, home), self.tmp / "moved" / "library")
        self.assertEqual(ls.default_library({"ORX_DATA_DIR": "/d"}, home), Path("/d/library"))
        self.assertEqual(ls.default_library({}, self.tmp / "nobody"), self.tmp / "nobody" / ".local/share/prelab/library")

    def test_command_prints_json_with_titles_and_exit_codes(self):
        r = run("study-kr-search", "library_search", "근력|muscle strength", "--library", self.lib)
        self.assertEqual(r.returncode, 0, r.stderr)
        out = json.loads(r.stdout)
        self.assertEqual(out["total"], 2)
        first = out["results"][0]
        self.assertIn(first["title"], ("WB-EMS in older women", "WB-EMS 트레이닝 빈도에 따른 근력 변화"))
        self.assertIn("pdf", first)
        self.assertEqual(run("study-kr-search", "library_search", "근력", "--library", self.tmp / "none").returncode, 3)
        self.assertEqual(run("study-kr-search", "library_search", "  ", "--library", self.lib).returncode, 2)

    def test_results_carry_the_cautions_saved_with_a_papers_details(self):
        (self.lib / "details").mkdir()
        caution = {"note": "대조군 없음", "evidence": [{"page": 1, "quote": "중년여성의 근력은 증가하였다"}]}
        (self.lib / "details" / f"{'b' * 16}.json").write_text(
            json.dumps({"fields": {}, "cautions": [caution]}, ensure_ascii=False), encoding="utf-8")
        hits = {h["id"]: h for h in ls.search(self.lib, [["근력", "strength"]], include_materials=True)}
        self.assertEqual(hits["b" * 16]["cautions"], [{"note": "대조군 없음", "pages": [1]}])
        self.assertEqual(hits["a" * 16]["cautions"], [])
        self.assertEqual(hits["c" * 16]["cautions"], [])

    def test_paper_text_is_saved_for_citation_checking(self):
        out = self.tmp / "study" / "pdfs" / "hong2018.txt"
        r = run("study-kr-search", "library_search", "--export-text", "b" * 16, "--out", out, "--library", self.lib)
        self.assertEqual(r.returncode, 0, r.stderr)
        text = out.read_text(encoding="utf-8")
        self.assertIn("중년여성의 근력은 증가하였다", text)
        self.assertIn("[1쪽]", text)
        bad = run("study-kr-search", "library_search", "--export-text", "f" * 16, "--out", out, "--library", self.lib)
        self.assertEqual(bad.returncode, 2)


if __name__ == "__main__":
    unittest.main()
