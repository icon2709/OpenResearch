from __future__ import annotations

import json
import shutil
import tempfile
import unittest
from pathlib import Path

from _load import run


class ProvenanceCheckTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)
        self.s = self.tmp / "study"
        (self.s / "paper").mkdir(parents=True)
        self.put("results/table1.csv", "real")
        self.put("sim/baseline/power.csv", "simulated")

    def put(self, rel, origin=None):
        p = self.s / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(f"{rel}\n", encoding="utf-8")  # 파일마다 내용이 달라야 sim 복사본 검사에 안 걸린다
        if origin:
            Path(str(p) + ".meta.json").write_text(
                json.dumps({"origin": origin, "source": "t", "created": "2027-01-01T00:00:00"}), encoding="utf-8")

    def manifest(self, items):
        (self.s / "paper" / "results-manifest.json").write_text(json.dumps({"items": items}), encoding="utf-8")

    def check(self):
        return run("study-write", "provenance_check", self.s)

    def ok_items(self):
        return [{"id": "table1", "section": "results", "source": "results/table1.csv"},
                {"id": "fig_power", "section": "methods", "source": "sim/baseline/power.csv"}]

    def test_clean_manifest_passes(self):
        self.manifest(self.ok_items())
        r = self.check()
        self.assertEqual(r.returncode, 0, r.stdout)

    def test_results_item_from_simulated_source_fails(self):
        self.manifest([{"id": "fig2", "section": "results", "source": "sim/baseline/power.csv"}])
        r = self.check()
        self.assertEqual(r.returncode, 1)
        self.assertIn("PROBLEM fig2", r.stdout)

    def test_methods_item_from_simulated_source_passes(self):
        self.manifest(self.ok_items())
        self.assertNotIn("fig_power", self.check().stdout)

    def test_missing_manifest_fails(self):
        r = self.check()
        self.assertEqual(r.returncode, 1)
        self.assertIn("results-manifest.json", r.stdout)

    def test_manifest_without_results_items_fails(self):
        self.manifest([self.ok_items()[1]])
        self.assertEqual(self.check().returncode, 1)

    def test_source_without_tag_fails(self):
        self.put("results/table2.csv")
        self.manifest(self.ok_items() + [{"id": "table2", "section": "results", "source": "results/table2.csv"}])
        r = self.check()
        self.assertEqual(r.returncode, 1)
        self.assertIn("PROBLEM table2", r.stdout)

    def test_missing_source_file_fails(self):
        self.manifest(self.ok_items() + [{"id": "t3", "section": "results", "source": "results/none.csv"}])
        self.assertIn("PROBLEM t3", self.check().stdout)

    def test_tag_contradicting_folder_fails(self):
        self.put("results/fake.csv", "simulated")
        self.manifest(self.ok_items() + [{"id": "t4", "section": "methods", "source": "results/fake.csv"}])
        self.assertIn("PROBLEM t4", self.check().stdout)

    def test_source_escaping_study_fails(self):
        self.manifest(self.ok_items() + [{"id": "t5", "section": "results", "source": "../outside.csv"}])
        self.assertIn("PROBLEM t5", self.check().stdout)

    def test_malformed_manifest_fails_without_traceback(self):
        (self.s / "paper" / "results-manifest.json").write_text("{bad", encoding="utf-8")
        r = self.check()
        self.assertEqual(r.returncode, 1)
        self.assertNotIn("Traceback", r.stderr)

    # --- final review fixes ---
    def test_results_source_outside_data_or_results_fails(self):
        self.put("paper/figs/t.csv", "real")
        self.manifest(self.ok_items() + [{"id": "copy", "section": "results", "source": "paper/figs/t.csv"}])
        self.assertIn("PROBLEM copy", self.check().stdout)

    def test_results_source_identical_to_sim_file_fails(self):
        (self.s / "results" / "dup.csv").write_bytes((self.s / "sim" / "baseline" / "power.csv").read_bytes())
        Path(str(self.s / "results" / "dup.csv") + ".meta.json").write_text(
            json.dumps({"origin": "real", "source": "t", "created": "x"}), encoding="utf-8")
        self.manifest(self.ok_items() + [{"id": "dup", "section": "results", "source": "results/dup.csv"}])
        self.assertIn("PROBLEM dup", self.check().stdout)

    def test_case_variant_of_sim_folder_fails(self):
        self.manifest(self.ok_items() + [{"id": "case", "section": "results", "source": "SIM/baseline/power.csv"}])
        r = self.check()
        self.assertEqual(r.returncode, 1)

    def test_symlink_into_sim_fails(self):
        link = self.s / "results" / "link.csv"
        link.symlink_to(self.s / "sim" / "baseline" / "power.csv")
        Path(str(link) + ".meta.json").write_text(json.dumps({"origin": "real", "source": "t", "created": "x"}),
                                                  encoding="utf-8")
        self.manifest(self.ok_items() + [{"id": "lnk", "section": "results", "source": "results/link.csv"}])
        self.assertIn("PROBLEM lnk", self.check().stdout)


if __name__ == "__main__":
    unittest.main()
