from __future__ import annotations

import shutil
import tempfile
import unittest
from pathlib import Path

from _load import ROOT, run

TEMPLATE = ROOT / "skills" / "study-plan" / "assets" / "plan-template.md"
FILLED = {
    "## 연구 질문과 가설": "8주 EMS 훈련이 근력을 높이는가. H1: 실험군의 악력 증가가 대조군보다 크다.",
    "## 연구 설계": "무작위 대조 시험, 2군 사전-사후 설계.",
    "## 대상과 선정·제외 기준": "40~60세 여성. 제외: 심박조율기 사용자.",
    "## 표본 수와 근거": "군당 30명. 실험: exp_ab12 (study/sim/baseline/assumptions.csv)\n"
                     "G*Power 방식: study/sim/baseline/gpower.json",
    "## 측정 변수와 도구": "악력(kg), 디지털 악력계.",
    "## 분석 계획": "공분산분석, 유의수준 0.05. 중간 분석 없음.",
    "## 일정": "2027년 1월~4월.",
    "## 윤리 점검표": "- [x] 동의서 초안",
    "## 위험 요소": "탈락률 20% 가정.",
}


def plan_text(sections):
    return "# 연구계획서\n\n" + "\n\n".join(f"{h}\n\n{b}" for h, b in sections.items()) + "\n"


class PlanCheckTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)

    def check(self, sections):
        p = self.tmp / "40-plan.md"
        p.write_text(plan_text(sections), encoding="utf-8")
        return run("study-plan", "plan_check", p)

    def test_template_itself_fails_until_filled(self):
        r = run("study-plan", "plan_check", TEMPLATE)
        self.assertEqual(r.returncode, 1)

    def test_template_has_every_required_heading(self):
        text = TEMPLATE.read_text(encoding="utf-8")
        for h in FILLED:
            self.assertIn(h + "\n", text)
        self.assertIn("심의 통과를 뜻하지 않는다", text)

    def test_filled_plan_passes(self):
        r = self.check(FILLED)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def test_missing_heading_is_named(self):
        s = dict(FILLED)
        del s["## 분석 계획"]
        r = self.check(s)
        self.assertEqual(r.returncode, 1)
        self.assertIn("## 분석 계획", r.stdout)

    def test_simulated_sample_size_also_needs_the_gpower_calculation(self):
        r = self.check(dict(FILLED, **{"## 표본 수와 근거": "군당 30명. 실험: exp_ab12 (study/sim/baseline/assumptions.csv)"}))
        self.assertEqual(r.returncode, 1)
        self.assertIn("NO_GPOWER", r.stdout)

    def test_gpower_can_be_skipped_with_a_reason(self):
        r = self.check(dict(FILLED, **{"## 표본 수와 근거": "실험: exp_ab12 (study/sim/a/assumptions.csv)\n"
                                                         "G*Power 해당 없음: 군집 무작위 설계라 G*Power 식이 맞지 않음"}))
        self.assertEqual(r.returncode, 0, r.stdout)

    def test_escaped_gpower_in_markdown_counts(self):
        r = self.check(dict(FILLED, **{"## 표본 수와 근거": "실험: exp_ab12 (study/sim/a/assumptions.csv)\n"
                                                         "G\\*Power 방식: study/sim/a/gpower.json"}))
        self.assertEqual(r.returncode, 0, r.stdout)

    def test_no_simulation_needs_no_gpower_line(self):
        r = self.check(dict(FILLED, **{"## 표본 수와 근거": "시뮬레이션 없음: 질적 연구"}))
        self.assertEqual(r.returncode, 0, r.stdout)

    def test_placeholder_only_section_fails(self):
        r = self.check(dict(FILLED, **{"## 일정": "(작성 필요)"}))
        self.assertEqual(r.returncode, 1)
        self.assertIn("## 일정", r.stdout)

    def test_empty_section_fails(self):
        self.assertEqual(self.check(dict(FILLED, **{"## 위험 요소": ""})).returncode, 1)

    def test_sample_size_needs_experiment_or_reason(self):
        self.assertEqual(self.check(dict(FILLED, **{"## 표본 수와 근거": "군당 30명."})).returncode, 1)
        ok = self.check(dict(FILLED, **{"## 표본 수와 근거": "군당 12명. 시뮬레이션 없음: 질적 연구"}))
        self.assertEqual(ok.returncode, 0, ok.stdout)

    def test_missing_file_exits_2(self):
        self.assertEqual(run("study-plan", "plan_check", self.tmp / "none.md").returncode, 2)


if __name__ == "__main__":
    unittest.main()
