from __future__ import annotations

import ast
import os
import re
import subprocess
import sys
import unittest

from _load import ROOT, frontmatter

# Each skill task adds the phrases its SKILL.md must contain.
REQUIRED_PHRASES: dict[str, list[str]] = {
    "study-flow": ["study_state.py show", "STATE.md", "건너뛴 사유", "power_calc.py", "build_pdf.py", "library_search.py"],
    "study-simulate": ["sim_record.py write", "--backend local", "시뮬레이션", "power_calc.py", "gpower.json"],
    "study-kr-search": ["library_search.py", "--export-text", "library_details.py check", "사용자가 요청할 때만", "논문 서재", "kr_search.py kci", "--raw-out", "KCI_API_KEY", "PreLab 설정 > 환경",
                        "KCI(한국학술지인용색인) 데이터 활용", "재배포", "파기"],
    "study-cite-check": ["cite_check.py", "refs/raw", "말없이 빼지 않는다"],
    "study-plan": ["plan_check.py", "40-plan.md", "심의 통과를 뜻하지 않는다", "G*Power 방식:", "build_pdf.py",
                   "KCI(한국학술지인용색인) 데이터를 활용"],
    "study-checkin": ["data_check.py pii", "읽기 전에", "50-log.md", "--origin real", "same_value", "DIFFERENT"],
    "study-write": ["provenance_check.py", "cite_check.py", "paper_sync.py restore", "AI 사용 고지",
                    "refs_export.py", "build_docx.py", "build_pdf.py", "KCI(한국학술지인용색인) 데이터 활용"],
    "study-review": ["dedupe.py", "prisma_flow.py", "search-log.csv", "독립 선별"],
}


def skill_dirs():
    base = ROOT / "skills"
    return sorted(d for d in base.iterdir() if d.is_dir()) if base.is_dir() else []


class PackStructureTest(unittest.TestCase):
    def test_each_skill_has_valid_frontmatter(self):
        for d in skill_dirs():
            with self.subTest(skill=d.name):
                name, desc = frontmatter(d / "SKILL.md")
                self.assertEqual(name, d.name)
                self.assertRegex(name, r"^study-[a-z0-9]+(-[a-z0-9]+)*$")
                self.assertLessEqual(len(name), 64)
                self.assertTrue(1 <= len(desc) <= 2048)

    def test_scripts_import_stdlib_only(self):
        if not hasattr(sys, "stdlib_module_names"):
            self.skipTest("python 3.10 이상에서만 표준 모듈 목록을 알 수 있음")
        allowed = set(sys.stdlib_module_names)
        for d in skill_dirs():
            for py in (d / "scripts").glob("*.py") if (d / "scripts").is_dir() else []:
                tree = ast.parse(py.read_text(encoding="utf-8"))
                for node in ast.walk(tree):
                    names = []
                    if isinstance(node, ast.Import):
                        names = [a.name for a in node.names]
                    elif isinstance(node, ast.ImportFrom) and node.level == 0 and node.module:
                        names = [node.module]
                    for n in names:
                        with self.subTest(script=str(py), module=n):
                            self.assertIn(n.split(".")[0], allowed)

    def test_scripts_start_on_app_python(self):
        # 앱 실행기는 PATH=/usr/bin:/bin 으로 띄워 맥 기본 python3(3.9)가 잡힌다
        app_python = "/usr/bin/python3"
        if not os.path.exists(app_python):
            self.skipTest("맥 기본 python3 없음")
        for d in skill_dirs():
            for py in sorted((d / "scripts").glob("*.py")) if (d / "scripts").is_dir() else []:
                with self.subTest(script=py.name):
                    r = subprocess.run([app_python, "-B", str(py), "--help"], capture_output=True, text=True,
                                       env={"PATH": "/usr/bin:/bin"})
                    # --help 를 받지 않는 스크립트는 사용법을 알리고 2로 끝난다. 파이썬 오류만 아니면 된다.
                    self.assertIn(r.returncode, (0, 2), r.stderr[-500:])
                    self.assertNotIn("Traceback", r.stderr)

    def test_each_skill_within_upload_limits(self):
        for d in skill_dirs():
            files = [p for p in d.rglob("*") if p.is_file() and "__pycache__" not in p.parts]
            with self.subTest(skill=d.name):
                self.assertLessEqual(len(files), 500)
                self.assertLessEqual(sum(p.stat().st_size for p in files), 20 * 1024 * 1024)

    def test_all_eight_skills_present(self):
        self.assertEqual({d.name for d in skill_dirs()}, {
            "study-flow", "study-simulate", "study-kr-search", "study-plan",
            "study-checkin", "study-write", "study-review", "study-cite-check"})

    def test_required_phrases_cover_every_skill(self):
        self.assertEqual(set(REQUIRED_PHRASES), {d.name for d in skill_dirs()})

    def test_required_phrases_present(self):
        for skill, phrases in REQUIRED_PHRASES.items():
            text = (ROOT / "skills" / skill / "SKILL.md").read_text(encoding="utf-8")
            for phrase in phrases:
                with self.subTest(skill=skill, phrase=phrase):
                    self.assertIn(phrase, text)


if __name__ == "__main__":
    unittest.main()
