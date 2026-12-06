import re
import unittest

from _load import ROOT

KJPE = ROOT / "skills" / "study-write" / "assets" / "journals" / "kjpe"


class KjpeAssetsTest(unittest.TestCase):
    def test_manuscript_sections_follow_article_9_order(self):
        text = (KJPE / "manuscript.md").read_text(encoding="utf-8")
        heads = [h.strip() for h in re.findall(r"(?m)^# (.+)$", text)]
        order = ["국문 초록", "영문 초록", "Key Words", "서론", "연구방법", "연구결과", "논의", "결론", "참고문헌"]
        positions = [next(i for i, h in enumerate(heads) if name in h) for name in order]
        self.assertEqual(positions, sorted(positions))

    def test_manuscript_has_no_author_fields(self):
        text = (KJPE / "manuscript.md").read_text(encoding="utf-8")
        front = text.split("---")[1]
        self.assertNotRegex(front, r"(?m)^(author|affiliation|저자|소속)\s*:")

    def test_assets_present(self):
        for name in ("kjpe.csl", "reference.docx", "manuscript.md"):
            self.assertTrue((KJPE / name).is_file(), name)


if __name__ == "__main__":
    unittest.main()
