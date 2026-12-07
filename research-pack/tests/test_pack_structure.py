import ast
import re
import sys
import unittest

from _load import ROOT, frontmatter

# Each skill task adds the phrases its SKILL.md must contain.
REQUIRED_PHRASES: dict[str, list[str]] = {
    "study-flow": ["study_state.py show", "STATE.md", "건너뛴 사유"],
    "study-simulate": ["sim_record.py write", "--backend local", "시뮬레이션"],
    "study-kr-search": ["kr_search.py kci", "--raw-out", "KCI_API_KEY",
                        "KCI(한국학술지인용색인) 데이터 활용", "재배포", "파기"],
    "study-cite-check": ["cite_check.py", "refs/raw", "말없이 빼지 않는다"],
    "study-plan": ["plan_check.py", "40-plan.md", "심의 통과를 뜻하지 않는다"],
    "study-checkin": ["data_check.py pii", "읽기 전에", "50-log.md", "--origin real"],
    "study-write": ["provenance_check.py", "cite_check.py", "paper_sync.py restore", "AI 사용 고지",
                    "refs_export.py", "build_docx.py", "KCI(한국학술지인용색인) 데이터 활용"],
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
