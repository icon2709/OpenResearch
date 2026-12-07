from __future__ import annotations

import json
import shutil
import tempfile
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path

from _load import run

COUNTS = {
    "identified": {"pubmed": 100, "kci": 60},
    "duplicates_removed": 30,
    "screened": 130,
    "excluded_title_abstract": 90,
    "fulltext_sought": 40,
    "fulltext_not_retrieved": 5,
    "fulltext_assessed": 35,
    "fulltext_excluded": {"대상 불일치": 10, "중재 불일치": 7},
    "included": 18,
}


class PrismaFlowTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)
        self.out = self.tmp / "flow.svg"

    def flow(self, counts, *extra):
        p = self.tmp / "counts.json"
        p.write_text(json.dumps(counts, ensure_ascii=False), encoding="utf-8")
        return run("study-review", "prisma_flow", p, "--out", self.out, *extra)

    def test_consistent_counts_produce_svg_with_numbers(self):
        r = self.flow(COUNTS)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        svg = self.out.read_text(encoding="utf-8")
        ET.fromstring(svg)
        for n in ["160", "130", "35", "18"]:
            self.assertIn(f"{n}", svg)
        self.assertIn("최종 포함", svg)

    def test_arithmetic_mismatch_fails_and_names_step(self):
        r = self.flow(dict(COUNTS, screened=120))
        self.assertEqual(r.returncode, 1)
        self.assertIn("screened", r.stdout)
        self.assertFalse(self.out.exists())

    def test_included_mismatch_names_included(self):
        r = self.flow(dict(COUNTS, included=20))
        self.assertEqual(r.returncode, 1)
        self.assertIn("included", r.stdout)

    def test_fulltext_excluded_reasons_listed(self):
        self.flow(COUNTS)
        svg = self.out.read_text(encoding="utf-8")
        self.assertIn("대상 불일치", svg)
        self.assertIn("중재 불일치", svg)

    def test_missing_field_exits_2(self):
        counts = dict(COUNTS)
        del counts["fulltext_sought"]
        r = self.flow(counts)
        self.assertEqual(r.returncode, 2)
        self.assertIn("fulltext_sought", r.stderr)

    def test_left_column_connectors_touch_both_boxes(self):
        # The exclusion box beside "전문 검토" lists reasons, so it is taller than
        # the left box. The arrow down must still start at the left box itself.
        self.assertEqual(self.flow(COUNTS).returncode, 0)
        root = ET.fromstring(self.out.read_text(encoding="utf-8"))
        ns = "{http://www.w3.org/2000/svg}"
        left = sorted(
            (float(r.get("y")), float(r.get("height")))
            for r in root.iter(ns + "rect")
            if r.get("x") == "20"
        )
        self.assertEqual(len(left), 5)
        vertical = {
            (float(l.get("y1")), float(l.get("y2")))
            for l in root.iter(ns + "line")
            if l.get("x1") == l.get("x2")
        }
        for (y, h), (next_y, _) in zip(left, left[1:]):
            self.assertIn((y + h, next_y), vertical, f"gap below box at y={y}")

    def test_english_labels(self):
        self.flow(COUNTS, "--lang", "en")
        self.assertIn("Records screened", self.out.read_text(encoding="utf-8"))

    def test_special_characters_escaped(self):
        counts = dict(COUNTS, fulltext_excluded={"A & B <C>": 17})
        self.assertEqual(self.flow(counts).returncode, 0)
        ET.fromstring(self.out.read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
