from __future__ import annotations

import json
import shutil
import tempfile
import unittest
from pathlib import Path

from _load import run


def sync(*args):
    return run("study-write", "paper_sync", *args)


class PaperSyncTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)
        self.work = self.tmp / "work"
        self.s = self.tmp / "study"
        (self.work / "figs").mkdir(parents=True)
        self.s.mkdir()
        (self.work / "paper.tex").write_text("v1", encoding="utf-8")
        (self.work / "figs" / "a.pdf").write_bytes(b"%PDF-1")

    def save(self, *files):
        return sync("save", self.work, self.s, "--files", *(files or ["paper.tex", "figs/a.pdf"]))

    def test_save_then_restore_round_trip(self):
        self.assertEqual(self.save().returncode, 0)
        meta = json.loads((self.s / "paper" / "src" / ".sync.json").read_text(encoding="utf-8"))
        self.assertEqual({f["path"] for f in meta["files"]}, {"paper.tex", "figs/a.pdf"})
        new_work = self.tmp / "work2"
        r = sync("restore", new_work, self.s)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual((new_work / "paper.tex").read_text(encoding="utf-8"), "v1")
        self.assertEqual((new_work / "figs" / "a.pdf").read_bytes(), b"%PDF-1")

    def test_save_moves_previous_snapshot_to_history(self):
        self.save()
        (self.work / "paper.tex").write_text("v2", encoding="utf-8")
        self.save()
        self.assertEqual((self.s / "paper" / "src" / "paper.tex").read_text(encoding="utf-8"), "v2")
        history = list((self.s / "paper" / "history").iterdir())
        self.assertEqual(len(history), 1)
        self.assertEqual((history[0] / "paper.tex").read_text(encoding="utf-8"), "v1")

    def test_restore_refuses_to_overwrite_different_file(self):
        self.save()
        (self.work / "paper.tex").write_text("작업 중인 다른 원고", encoding="utf-8")
        r = sync("restore", self.work, self.s)
        self.assertEqual(r.returncode, 1)
        self.assertIn("paper.tex", r.stdout + r.stderr)
        self.assertEqual((self.work / "paper.tex").read_text(encoding="utf-8"), "작업 중인 다른 원고")

    def test_restore_force_overwrites(self):
        self.save()
        (self.work / "paper.tex").write_text("other", encoding="utf-8")
        self.assertEqual(sync("restore", self.work, self.s, "--force").returncode, 0)
        self.assertEqual((self.work / "paper.tex").read_text(encoding="utf-8"), "v1")

    def test_restore_without_snapshot_exits_2(self):
        self.assertEqual(sync("restore", self.work, self.s).returncode, 2)

    def test_save_rejects_missing_or_escaping_paths(self):
        self.assertEqual(self.save("none.tex").returncode, 2)
        self.assertEqual(self.save("../outside.tex").returncode, 2)

    def test_korean_filenames(self):
        (self.work / "원고.md").write_text("# 서론", encoding="utf-8")
        self.assertEqual(self.save("원고.md").returncode, 0)
        new_work = self.tmp / "새 작업"
        self.assertEqual(sync("restore", new_work, self.s).returncode, 0)
        self.assertEqual((new_work / "원고.md").read_text(encoding="utf-8"), "# 서론")

    # --- deferred minors ---
    def test_partial_save_reports_files_left_only_in_history(self):
        self.save()
        r = self.save("paper.tex")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(json.loads(r.stdout)["not_saved"], ["figs/a.pdf"])
        self.assertIn("figs/a.pdf", r.stderr)

    def test_restore_reports_other_manuscripts_in_work(self):
        self.save()
        other = self.tmp / "work3"
        other.mkdir()
        (other / "main.tex").write_text("다른 원고", encoding="utf-8")
        r = sync("restore", other, self.s)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(json.loads(r.stdout)["other_manuscripts"], ["main.tex"])
        self.assertIn("main.tex", r.stderr)


if __name__ == "__main__":
    unittest.main()
