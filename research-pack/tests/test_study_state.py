from __future__ import annotations

import json
import shutil
import tempfile
import unittest
from pathlib import Path

from _load import run


def state(*args):
    return run("study-flow", "study_state", *args)


class StudyStateTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)
        self.s = self.tmp / "study"

    def test_init_creates_state_and_folders(self):
        r = state("init", self.s, "--title", "예시 연구")
        self.assertEqual(r.returncode, 0, r.stderr)
        for d in ["sim", "data/raw", "results", "refs/raw", "pdfs", "paper", "review"]:
            self.assertTrue((self.s / d).is_dir(), d)
        shown = json.loads(state("show", self.s).stdout)
        self.assertEqual(shown["stage"], 0)
        self.assertEqual(shown["title"], "예시 연구")
        self.assertEqual(shown["done"], [])
        self.assertRegex(shown["updated"], r"^\d{4}-\d{2}-\d{2}$")

    def test_init_refuses_existing_state(self):
        state("init", self.s, "--title", "첫 연구")
        before = (self.s / "STATE.md").read_text(encoding="utf-8")
        r = state("init", self.s, "--title", "두 번째")
        self.assertEqual(r.returncode, 2)
        self.assertEqual((self.s / "STATE.md").read_text(encoding="utf-8"), before)

    def test_advance_keeps_human_sections(self):
        state("init", self.s, "--title", "예시")
        path = self.s / "STATE.md"
        path.write_text(path.read_text(encoding="utf-8").replace(
            "## 열린 질문\n", "## 열린 질문\n- 대조군을 둘지 정해야 함\n"), encoding="utf-8")
        r = state("advance", self.s, "--done", "0", "--stage", "1")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("- 대조군을 둘지 정해야 함", path.read_text(encoding="utf-8"))
        shown = json.loads(state("show", self.s).stdout)
        self.assertEqual(shown["done"], [0])
        self.assertEqual(shown["stage"], 1)

    def test_advance_done_is_sorted_and_unique(self):
        state("init", self.s, "--title", "예시")
        state("advance", self.s, "--done", "2", "--stage", "3")
        state("advance", self.s, "--done", "0", "--stage", "3")
        state("advance", self.s, "--done", "2", "--stage", "3")
        self.assertEqual(json.loads(state("show", self.s).stdout)["done"], [0, 2])

    def test_stage_out_of_range_exits_2(self):
        state("init", self.s, "--title", "예시")
        self.assertEqual(state("advance", self.s, "--done", "0", "--stage", "9").returncode, 2)

    def test_show_without_state_exits_2_with_korean_hint(self):
        r = state("show", self.s)
        self.assertEqual(r.returncode, 2)
        self.assertIn("STATE.md", r.stderr)
        self.assertNotIn("Traceback", r.stderr)


if __name__ == "__main__":
    unittest.main()
