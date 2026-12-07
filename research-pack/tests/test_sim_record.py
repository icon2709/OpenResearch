from __future__ import annotations

import json
import shutil
import tempfile
import unittest
from pathlib import Path

from _load import run

HEADER = "name,value,basis,ref_id,note\n"


def record(*args):
    return run("study-simulate", "sim_record", "write", *args)


class SimRecordTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)
        self.out = self.tmp / "study" / "sim" / "run1"
        self.out.mkdir(parents=True)
        (self.out / "power.csv").write_text("n,power\n30,0.81\n", encoding="utf-8")
        self.summary = self.tmp / "summary.json"
        self.summary.write_text(json.dumps({"n_required": 30}), encoding="utf-8")

    def assumptions(self, rows, encoding="utf-8"):
        p = self.tmp / "assumptions.csv"
        p.write_text(HEADER + rows, encoding=encoding)
        return p

    def args(self, a, out=None, seed="42"):
        return ["--out", out or self.out, "--assumptions", a, "--seed", seed, "--summary", self.summary]

    def test_write_records_and_tags_everything_simulated(self):
        a = self.assumptions("effect_size,0.5,문헌,kim2021,\nsd,10,추정,,경험치\n")
        r = record(*self.args(a))
        self.assertEqual(r.returncode, 0, r.stderr)
        run_json = json.loads((self.out / "run.json").read_text(encoding="utf-8"))
        self.assertEqual(run_json["seed"], 42)
        self.assertEqual(run_json["summary"], {"n_required": 30})
        self.assertRegex(run_json["created"], r"^\d{4}-\d{2}-\d{2}T")
        self.assertIn("effect_size", (self.out / "assumptions.csv").read_text(encoding="utf-8"))
        for f in ["assumptions.csv", "run.json", "power.csv"]:
            meta = json.loads((self.out / (f + ".meta.json")).read_text(encoding="utf-8"))
            self.assertEqual(meta["origin"], "simulated", f)

    def test_literature_basis_requires_ref_id(self):
        a = self.assumptions("effect_size,0.5,문헌,,\n")
        r = record(*self.args(a))
        self.assertEqual(r.returncode, 1)
        self.assertIn("effect_size", r.stderr)
        self.assertFalse((self.out / "run.json").exists())

    def test_unknown_basis_exits_1(self):
        self.assertEqual(record(*self.args(self.assumptions("sd,10,감,,\n"))).returncode, 1)

    def test_missing_column_exits_1(self):
        p = self.tmp / "bad.csv"
        p.write_text("name,value\nsd,10\n", encoding="utf-8")
        r = record(*self.args(p))
        self.assertEqual(r.returncode, 1)
        self.assertIn("basis", r.stderr)

    def test_out_must_be_under_sim(self):
        bad = self.tmp / "study" / "results" / "x"
        bad.mkdir(parents=True)
        r = record(*self.args(self.assumptions("sd,10,추정,,\n"), out=bad))
        self.assertEqual(r.returncode, 2)

    def test_out_under_sim_with_data_in_parent_path_passes(self):
        out = self.tmp / "data" / "files" / "p" / "study" / "sim" / "run1"
        out.mkdir(parents=True)
        r = record(*self.args(self.assumptions("sd,10,추정,,\n"), out=out))
        self.assertEqual(r.returncode, 0, r.stderr)

    def test_missing_seed_exits_2(self):
        a = self.assumptions("sd,10,추정,,\n")
        r = record("--out", self.out, "--assumptions", a, "--summary", self.summary)
        self.assertEqual(r.returncode, 2)

    def test_bom_csv_is_read(self):
        a = self.assumptions("sd,10,추정,,\n", encoding="utf-8-sig")
        self.assertEqual(record(*self.args(a)).returncode, 0)

    def test_bad_summary_json_exits_2(self):
        self.summary.write_text("{not json", encoding="utf-8")
        r = record(*self.args(self.assumptions("sd,10,추정,,\n")))
        self.assertEqual(r.returncode, 2)
        self.assertNotIn("Traceback", r.stderr)


if __name__ == "__main__":
    unittest.main()
