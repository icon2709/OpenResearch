from __future__ import annotations

import json
import shutil
import tempfile
import unittest
from pathlib import Path

from _load import run


class DedupeTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)

    def dedupe(self, *inputs):
        paths = []
        for i, data in enumerate(inputs):
            p = self.tmp / f"in{i}.json"
            p.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
            paths.append(p)
        out = self.tmp / "out.json"
        r = run("study-review", "dedupe", out, *paths)
        self.assertEqual(r.returncode, 0, r.stderr)
        return json.loads(out.read_text(encoding="utf-8"))

    def item(self, source, id, title, year, doi=""):
        return {"source": source, "id": id, "title": title, "year": year, "doi": doi}

    def test_same_doi_different_case_and_prefix_is_one(self):
        d = self.dedupe([self.item("pubmed", "1", "A", "2020", "10.1/AB")],
                        [self.item("openalex", "W1", "A study", "2020", "https://doi.org/10.1/ab")])
        self.assertEqual(len(d["records"]), 1)

    def test_same_title_and_year_without_doi_is_one(self):
        d = self.dedupe([self.item("kci", "K1", "EMS Training: Effects!", "2021")],
                        [self.item("openalex", "W2", "ems training effects", "2021")])
        self.assertEqual(len(d["records"]), 1)

    def test_same_title_different_year_is_two(self):
        d = self.dedupe([self.item("kci", "K1", "EMS", "2021"), self.item("kci", "K2", "EMS", "2019")])
        self.assertEqual(len(d["records"]), 2)

    def test_removed_count_and_merged_sources(self):
        d = self.dedupe([self.item("pubmed", "1", "A", "2020", "10.1/x"), self.item("pubmed", "2", "B", "2020")],
                        [self.item("openalex", "W1", "A", "2020", "10.1/X")])
        self.assertEqual(d["removed"], 1)
        self.assertEqual(d["by_source"], {"pubmed": 2, "openalex": 1})
        merged = next(r for r in d["records"] if r["id"] == "1")
        self.assertEqual(merged["sources"], ["pubmed", "openalex"])

    def test_accepts_bare_list_and_results_object(self):
        d = self.dedupe({"source": "kci", "results": [{"id": "K1", "title": "가", "year": "2020"}]},
                        [self.item("pubmed", "1", "나", "2020")])
        self.assertEqual(len(d["records"]), 2)
        self.assertEqual(d["by_source"], {"kci": 1, "pubmed": 1})

    def test_bad_input_exits_2(self):
        p = self.tmp / "bad.json"
        p.write_text("{bad", encoding="utf-8")
        r = run("study-review", "dedupe", self.tmp / "o.json", p)
        self.assertEqual(r.returncode, 2)
        self.assertNotIn("Traceback", r.stderr)

    # --- deferred minors ---
    def test_same_title_year_but_different_dois_stay_apart(self):
        d = self.dedupe([self.item("pubmed", "1", "Editorial", "2020", "10.1/a")],
                        [self.item("openalex", "W2", "Editorial", "2020", "10.1/b")])
        self.assertEqual(len(d["records"]), 2)
        self.assertEqual(d["removed"], 0)


if __name__ == "__main__":
    unittest.main()
