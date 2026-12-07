from __future__ import annotations

import hashlib
import json
import shutil
import tempfile
import unittest
from pathlib import Path

from _load import run

RULES = {"id_column": "pid", "columns": {
    "근력_전": {"type": "number", "required": True, "min": 0, "max": 100},
    "군": {"type": "category", "required": True, "allowed": ["실험", "대조"]},
}}


class DataCheckTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)
        self.rules = self.tmp / "rules.json"
        self.rules.write_text(json.dumps(RULES, ensure_ascii=False), encoding="utf-8")

    def csv(self, text, encoding="utf-8", name="d.csv"):
        p = self.tmp / name
        p.write_bytes(text.encode(encoding))
        return p

    def pii(self, p):
        return run("study-checkin", "data_check", "pii", p)

    def check(self, p):
        return run("study-checkin", "data_check", "check", p, "--rules", self.rules)

    def test_pii_header_names_are_flagged(self):
        r = self.pii(self.csv("pid,이름,연락처,email\nP01,a,b,c\n"))
        self.assertEqual(r.returncode, 1)
        for col in ["이름", "연락처", "email"]:
            self.assertIn(col, r.stdout)

    def test_pii_values_are_flagged_but_never_printed(self):
        r = self.pii(self.csv("pid,메모\nP01,010-1234-5678\nP02,900101-1234567\nP03,a@b.com\n"))
        self.assertEqual(r.returncode, 1)
        self.assertIn("메모", r.stdout)
        for value in ["010-1234-5678", "900101-1234567", "a@b.com"]:
            self.assertNotIn(value, r.stdout + r.stderr)

    def test_clean_file_passes_pii(self):
        r = self.pii(self.csv("pid,근력_전,근력_후\nP01,30,35\n"))
        self.assertEqual(r.returncode, 0, r.stdout)

    def test_check_stops_on_pii(self):
        r = self.check(self.csv("pid,이름,근력_전,군\nP01,가,250,실험\n"))
        self.assertEqual(r.returncode, 1)
        self.assertNotIn("RANGE", r.stdout)

    def test_clean_data_passes_check(self):
        r = self.check(self.csv("pid,근력_전,군\nP01,30,실험\nP02,28.5,대조\n"))
        self.assertEqual(r.returncode, 0, r.stdout)

    def test_missing_markers_counted(self):
        rows = "".join(f"P{i:02d},{v},실험\n" for i, v in
                       enumerate(["", " ", "NA", "N/A", "-", ".", "측정불가", "결측", "30"]))
        r = self.check(self.csv("pid,근력_전,군\n" + rows))
        self.assertEqual(r.returncode, 1)
        self.assertIn("MISSING_VALUE 근력_전 8", r.stdout)
        self.assertNotIn("FORMAT", r.stdout)

    def test_non_numeric_in_number_column_reported_not_crash(self):
        r = self.check(self.csv("pid,근력_전,군\nP01,12kg,실험\n"))
        self.assertEqual(r.returncode, 1)
        self.assertIn("FORMAT 근력_전 1", r.stdout)
        self.assertNotIn("Traceback", r.stderr)

    def test_out_of_range_lists_row_ids(self):
        r = self.check(self.csv("pid,근력_전,군\nP01,30,실험\nP07,250,대조\n"))
        self.assertIn("RANGE 근력_전 1", r.stdout)
        self.assertIn("P07", r.stdout)
        self.assertNotIn("P01", r.stdout)

    def test_category_not_allowed(self):
        r = self.check(self.csv("pid,근력_전,군\nP01,30,기타\n"))
        self.assertIn("CATEGORY 군 1", r.stdout)

    def test_duplicate_ids_and_missing_columns_reported(self):
        r = self.check(self.csv("pid,근력_전\nP01,30\nP01,31\n"))
        self.assertIn("DUP_ID P01", r.stdout)
        self.assertIn("MISSING_COLUMN 군", r.stdout)

    def test_bom_and_cp949_files_are_read(self):
        for enc, label in [("utf-8-sig", "utf-8"), ("cp949", "cp949")]:
            with self.subTest(enc=enc):
                r = self.check(self.csv("pid,근력_전,군\nP01,30,실험\n", encoding=enc, name=f"{enc}.csv"))
                self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
                self.assertIn(f"ENCODING {label}", r.stdout)

    def test_original_file_is_not_modified(self):
        p = self.csv("pid,근력_전,군\nP01,250,실험\n")
        before = hashlib.sha256(p.read_bytes()).hexdigest()
        self.check(p)
        self.assertEqual(hashlib.sha256(p.read_bytes()).hexdigest(), before)

    def test_bad_rules_exits_2(self):
        self.rules.write_text("{bad", encoding="utf-8")
        r = self.check(self.csv("pid,근력_전,군\nP01,30,실험\n"))
        self.assertEqual(r.returncode, 2)
        self.assertNotIn("Traceback", r.stderr)

    # --- final review fixes ---
    def test_more_korean_pii_headers(self):
        for col in ["대상자명", "참여자명", "핸드폰", "생일", "DOB", "tel", "메일", "우편번호"]:
            with self.subTest(col=col):
                self.assertEqual(self.pii(self.csv(f"pid,{col}\nP01,x\n", name="h.csv")).returncode, 1)

    def test_measurement_name_columns_are_not_flagged(self):
        self.assertEqual(self.pii(self.csv("pid,운동명,진단명\nP01,스쿼트,요통\n")).returncode, 0)

    def test_international_and_landline_numbers_flagged(self):
        for v in ["+82 10-1234-5678", "02-123-4567", "031-1234-5678"]:
            with self.subTest(v=v):
                r = self.pii(self.csv(f"pid,메모\nP01,{v}\n", name="v.csv"))
                self.assertEqual(r.returncode, 1)
                self.assertNotIn(v, r.stdout)

    def test_bad_rule_types_exit_2(self):
        for bad in [{"columns": {"근력_전": {"type": "number", "min": "0"}}},
                    {"columns": {"근력_전": "number"}},
                    {"columns": {"근력_전": {"type": "weird"}}},
                    {"id_column": 3, "columns": {}}]:
            with self.subTest(rules=bad):
                self.rules.write_text(json.dumps(bad, ensure_ascii=False), encoding="utf-8")
                r = self.check(self.csv("pid,근력_전,군\nP01,30,실험\n"))
                self.assertEqual(r.returncode, 2)
                self.assertNotIn("Traceback", r.stderr)

    # --- deferred minors ---
    def test_more_missing_markers_are_missing_not_format(self):
        rows = "".join(f"P{i:02d},{v},실험\n" for i, v in enumerate(["#N/A", "NaN", "없음", "미측정", "30"]))
        r = self.check(self.csv("pid,근력_전,군\n" + rows))
        self.assertIn("MISSING_VALUE 근력_전 4", r.stdout)
        self.assertNotIn("FORMAT", r.stdout)

    def test_allowed_category_value_is_not_missing(self):
        self.rules.write_text(json.dumps({"columns": {"부상": {"type": "category", "required": True,
                                                              "allowed": ["있음", "없음"]}}},
                                         ensure_ascii=False), encoding="utf-8")
        r = self.check(self.csv("pid,부상\nP01,없음\nP02,있음\n"))
        self.assertEqual(r.returncode, 0, r.stdout)

    def test_optional_column_gaps_are_noted_but_pass(self):
        rules = dict(RULES, columns=dict(RULES["columns"], 메모={"type": "text"}))
        self.rules.write_text(json.dumps(rules, ensure_ascii=False), encoding="utf-8")
        r = self.check(self.csv("pid,근력_전,군,메모\nP01,30,실험,\nP02,31,대조,좋음\n"))
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertIn("NOTE MISSING_VALUE 메모 1", r.stdout)

    # --- 같은 값이어야 하는 열 묶음 (예: 사전·사후 측정기) ---
    def same_rules(self, same):
        self.rules.write_text(json.dumps(dict(RULES, same_value=same), ensure_ascii=False), encoding="utf-8")

    def test_same_value_pair_reports_differing_rows_without_values(self):
        self.same_rules([["기기_전", "기기_후"]])
        r = self.check(self.csv("pid,근력_전,군,기기_전,기기_후\n"
                                "P01,30,실험,기기알파,기기알파\nP02,31,대조,기기알파,기기베타\n"))
        self.assertEqual(r.returncode, 1, r.stdout)
        self.assertIn("DIFFERENT 기기_전 기기_후 1건 값이 다름 (행: P02)", r.stdout)
        self.assertNotIn("기기베타", r.stdout + r.stderr)

    def test_same_value_pair_skips_rows_with_a_missing_side(self):
        self.same_rules([["기기_전", "기기_후"]])
        r = self.check(self.csv("pid,근력_전,군,기기_전,기기_후\nP01,30,실험,기기알파,\nP02,31,대조,기기알파,NA\n"))
        self.assertEqual(r.returncode, 0, r.stdout)

    def test_same_value_pair_ignores_surrounding_spaces(self):
        self.same_rules([["기기_전", "기기_후"]])
        r = self.check(self.csv("pid,근력_전,군,기기_전,기기_후\nP01,30,실험,기기알파 , 기기알파\n"))
        self.assertEqual(r.returncode, 0, r.stdout)

    def test_same_value_pair_missing_column_reported(self):
        self.same_rules([["기기_전", "기기_후"]])
        r = self.check(self.csv("pid,근력_전,군,기기_전\nP01,30,실험,기기알파\n"))
        self.assertEqual(r.returncode, 1)
        self.assertIn("MISSING_COLUMN 기기_후", r.stdout)

    def test_bad_same_value_rules_exit_2(self):
        for bad in ["기기_전", [["기기_전"]], [["기기_전", 3]], [["a", "b", "c"]]]:
            with self.subTest(same=bad):
                self.same_rules(bad)
                r = self.check(self.csv("pid,근력_전,군\nP01,30,실험\n"))
                self.assertEqual(r.returncode, 2, r.stdout)
                self.assertNotIn("Traceback", r.stderr)


if __name__ == "__main__":
    unittest.main()
