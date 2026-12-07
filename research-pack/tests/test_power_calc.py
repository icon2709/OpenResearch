"""power_calc.py: G*Power 3.1 과 같은 식으로 최소 표본 수를 구한다.

기대값은 G*Power 3.1 이 같은 입력에 내는 널리 알려진 결과다(양측, α=.05, 검정력 .80).
"""

from __future__ import annotations

import json
import shutil
import tempfile
import unittest
from pathlib import Path

from _load import load, run

pc = load("study-simulate", "power_calc")


class DistributionTest(unittest.TestCase):
    def test_f_critical_values_match_tables(self):
        self.assertAlmostEqual(pc.f_crit(0.05, 1, 30), 4.1709, places=3)
        self.assertAlmostEqual(pc.f_crit(0.05, 2, 156), 3.0540, places=3)
        # t(100) 양측 5% = 1.984 → F(1,100) = 1.984²
        self.assertAlmostEqual(pc.f_crit(0.05, 1, 100) ** 0.5, 1.9840, places=3)

    def test_noncentral_f_power_without_effect_is_alpha(self):
        self.assertAlmostEqual(pc.power_f(0.0, 1, 40, 0.05), 0.05, places=4)


class GPowerResultsTest(unittest.TestCase):
    def test_independent_t_test(self):
        r = pc.solve("ttest", d=0.5)
        self.assertEqual((r["n_per_group"], r["total"]), (64, 128))
        self.assertAlmostEqual(r["actual_power"], 0.8015, places=3)
        self.assertEqual(pc.solve("ttest", d=0.8)["n_per_group"], 26)
        self.assertEqual(pc.solve("ttest", d=0.2)["n_per_group"], 394)

    def test_paired_t_test(self):
        r = pc.solve("paired", dz=0.5)
        self.assertEqual(r["total"], 34)
        self.assertAlmostEqual(r["actual_power"], 0.8078, places=3)

    def test_one_way_anova(self):
        self.assertEqual(pc.solve("anova", f=0.25, groups=3)["total"], 159)
        self.assertEqual(pc.solve("anova", f=0.25, groups=2)["total"], 128)
        # 집단별 인원을 같게 두므로 총인원은 집단 수의 배수다
        self.assertEqual(pc.solve("anova", f=0.25, groups=4)["total"], 180)

    def test_ancova(self):
        r = pc.solve("ancova", f=0.25, groups=2, covariates=1)
        self.assertEqual(r["total"], 128)
        # G*Power 화면에 넣을 분자 자유도도 남긴다
        self.assertEqual(r["settings"]["df1"], 1)

    def test_repeated_measures_within_between_interaction(self):
        # 체육학 논문에서 가장 흔한 설정: 2집단 × 2회 측정, r = .5
        r = pc.solve("rm-interaction", f=0.25, groups=2, measures=2, corr=0.5)
        self.assertEqual(r["total"], 34)

    def test_dropout_rounds_recruitment_up_per_group(self):
        r = pc.solve("ttest", d=0.54, dropout=0.15)
        self.assertEqual(r["n_per_group"], 55)
        self.assertEqual(r["recruit_per_group"], 65)
        self.assertEqual(r["recruit_total"], 130)

    def test_partial_eta_squared_converts_to_f(self):
        self.assertAlmostEqual(pc.f_from_eta2(0.06), 0.2526, places=4)


class CommandTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)

    def test_writes_json_with_settings_and_korean_sentence(self):
        out = self.tmp / "gpower.json"
        r = run("study-simulate", "power_calc", "ttest", "--d", "0.54", "--dropout", "0.15", "--json", out)
        self.assertEqual(r.returncode, 0, r.stderr)
        data = json.loads(out.read_text(encoding="utf-8"))
        self.assertEqual(data["recruit_total"], 130)
        # G*Power 화면의 두 칸(Test family, Statistical test)에 그대로 넣을 값
        self.assertEqual(data["settings"]["test_family"], "t tests")
        self.assertEqual(data["settings"]["test"], "Means: Difference between two independent means (two groups)")
        self.assertIn("집단당 55명", data["sentence"])
        self.assertIn("G*Power", data["sentence"])
        self.assertIn("유의수준 α = .05(양측), 검정력 .80으로", data["sentence"])
        self.assertIn("130", r.stdout)
        self.assertIn("G\\*Power 3.1", data["sentence_md"])

    def test_rejects_out_of_range_values(self):
        r = run("study-simulate", "power_calc", "ttest", "--d", "0", "--json", self.tmp / "x.json")
        self.assertEqual(r.returncode, 2)
        r = run("study-simulate", "power_calc", "ttest", "--d", "0.5", "--power", "1.2")
        self.assertEqual(r.returncode, 2)


if __name__ == "__main__":
    unittest.main()
