from __future__ import annotations

import re
import unittest

from _load import ROOT

KJPE = ROOT / "skills" / "study-write" / "assets" / "journals" / "kjpe"


class KjpeAssetsTest(unittest.TestCase):
    def test_manuscript_sections_follow_article_9_order(self):
        text = (KJPE / "manuscript.md").read_text(encoding="utf-8")
        heads = [h.strip() for h in re.findall(r"(?m)^# (.+)$", text)]
        order = ["서론", "연구방법", "연구결과", "논의", "결론 및 제언", "참고문헌"]
        positions = [heads.index(name) for name in order]
        self.assertEqual(positions, sorted(positions))
        # 요약·Abstract 제목은 편집양식상 9pt 라서 장 제목(#)이 아니라 전용 서식으로 둔다
        body = re.sub(r"(?s)<!--.*?-->", "", text)
        front = [body.index(s) for s in ('custom-style="Abstract Heading"', "\n요약\n", "\nAbstract\n", "# 서론")]
        self.assertEqual(front, sorted(front))
        self.assertIn("주요어:", text)
        self.assertIn("Key words:", text)

    def test_manuscript_title_block_is_single_column_then_body_two_columns(self):
        text = (KJPE / "manuscript.md").read_text(encoding="utf-8")
        # 제목·초록 뒤에 단 나누기(1단 구역 끝)가 있어야 본문만 2단이 된다
        self.assertRegex(text, r"(?s)Key words:.*```\{=openxml\}.*<w:sectPr>.*```.*# 서론")

    def test_manuscript_has_no_author_fields(self):
        text = (KJPE / "manuscript.md").read_text(encoding="utf-8")
        front = text.split("---")[1]
        self.assertNotRegex(front, r"(?m)^(author|affiliation|저자|소속)\s*:")

    def test_manuscript_ai_notice_credits_kci_data(self):
        # KCI OpenAPI 이용 준수 사항: 결과물에 'KCI 데이터 활용' 사실을 밝힌다
        text = (KJPE / "manuscript.md").read_text(encoding="utf-8")
        notice = text.split("# AI 사용 고지", 1)[1].split("# 참고문헌", 1)[0]
        self.assertIn("KCI(한국학술지인용색인) 데이터를 활용", re.sub(r"(?s)<!--.*?-->", "", notice))

    def test_assets_present(self):
        for name in ("kjpe.csl", "reference.docx", "manuscript.md"):
            self.assertTrue((KJPE / name).is_file(), name)


if __name__ == "__main__":
    unittest.main()
