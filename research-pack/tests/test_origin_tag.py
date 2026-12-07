from __future__ import annotations

import json
import shutil
import tempfile
import unittest
from pathlib import Path

from _load import run


def tag(*args):
    return run("study-flow", "origin_tag", *args)


class OriginTagTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)
        self.s = self.tmp / "study"

    def make(self, rel):
        p = self.s / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text("a,b\n1,2\n", encoding="utf-8")
        return p

    def test_tag_writes_sidecar(self):
        f = self.make("sim/run1/power.csv")
        r = tag("tag", f, "--origin", "simulated", "--source", "exp_abc")
        self.assertEqual(r.returncode, 0, r.stderr)
        meta = json.loads(Path(str(f) + ".meta.json").read_text(encoding="utf-8"))
        self.assertEqual(meta["origin"], "simulated")
        self.assertEqual(meta["source"], "exp_abc")
        self.assertRegex(meta["created"], r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$")
        self.assertEqual(json.loads(tag("read", f).stdout)["origin"], "simulated")

    def test_tag_refuses_real_under_sim(self):
        f = self.make("sim/x.csv")
        r = tag("tag", f, "--origin", "real", "--source", "s")
        self.assertEqual(r.returncode, 1)
        self.assertFalse(Path(str(f) + ".meta.json").exists())

    def test_tag_refuses_simulated_under_results_or_data(self):
        for rel in ["results/t1.csv", "data/raw/d.csv"]:
            with self.subTest(rel=rel):
                f = self.make(rel)
                self.assertEqual(tag("tag", f, "--origin", "simulated", "--source", "s").returncode, 1)

    def test_tag_ignores_data_in_parent_path(self):
        p = self.tmp / "data" / "files" / "p" / "study" / "sim" / "a.csv"
        p.parent.mkdir(parents=True)
        p.write_text("x\n", encoding="utf-8")
        r = tag("tag", p, "--origin", "simulated", "--source", "s")
        self.assertEqual(r.returncode, 0, r.stderr)

    def test_tag_works_with_korean_path(self):
        f = self.make("results/결과 표.csv")
        r = tag("tag", f, "--origin", "real", "--source", "data/raw/측정.csv")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertTrue(Path(str(f) + ".meta.json").exists())

    def test_tag_missing_file_exits_2(self):
        r = tag("tag", self.s / "sim" / "none.csv", "--origin", "simulated", "--source", "s")
        self.assertEqual(r.returncode, 2)
        self.assertNotIn("Traceback", r.stderr)

    def test_read_untagged_exits_1(self):
        f = self.make("results/t.csv")
        self.assertEqual(tag("read", f).returncode, 1)

    # --- final review fixes ---
    def test_case_variant_sim_folder_refuses_real(self):
        f = self.make("Sim/run1/t.csv")
        self.assertEqual(tag("tag", f, "--origin", "real", "--source", "s").returncode, 1)

    def test_refuses_to_overwrite_simulated_tag_with_real(self):
        f = self.make("other/t.csv")
        tag("tag", f, "--origin", "simulated", "--source", "s")
        self.assertEqual(tag("tag", f, "--origin", "real", "--source", "s").returncode, 1)
        self.assertEqual(json.loads(tag("read", f).stdout)["origin"], "simulated")


if __name__ == "__main__":
    unittest.main()
