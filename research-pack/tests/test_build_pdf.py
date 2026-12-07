from __future__ import annotations

import os
import shutil
import tempfile
import unittest
from pathlib import Path

from _load import load, run

bp = load("study-write", "build_pdf")


class PartsTest(unittest.TestCase):
    def test_documents_under_study_sim_are_marked_simulated(self):
        self.assertTrue(bp.is_simulated(Path("/a/files/ems/study/sim/test-run/results/results.md")))
        self.assertFalse(bp.is_simulated(Path("/a/files/ems/study/40-plan.md")))
        self.assertFalse(bp.is_simulated(Path("/a/files/ems/study/simple/notes.md")))

    def test_relative_path_from_inside_the_study_folder_is_still_simulated(self):
        tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, tmp)
        (tmp / "study" / "sim" / "run").mkdir(parents=True)
        here = os.getcwd()
        os.chdir(tmp / "study")
        self.addCleanup(os.chdir, here)
        self.assertTrue(bp.is_simulated(Path("sim/run/results.md")))

    def test_style_has_page_numbers_and_banner_only_when_asked(self):
        plain = bp.style(None)
        self.assertIn("counter(page)", plain)
        self.assertIn("A4", plain)
        self.assertNotIn("실제 연구 결과가 아닙니다", plain)
        # pandoc 기본 서식은 표를 block 으로 바꿔 가로줄이 표 너비만큼 이어지지 않는다
        self.assertIn("display: table", plain)
        self.assertIn("padding: 0", plain)
        marked = bp.style("시뮬레이션 자료입니다. 실제 연구 결과가 아닙니다.")
        self.assertIn("실제 연구 결과가 아닙니다", marked)
        # 쪽 아래에는 짧은 문구를 써서 쪽 번호와 겹치지 않게 한다
        short = bp.style(bp.SIM_BANNER, bp.SIM_FOOTER)
        self.assertIn('@bottom-left { content: "' + bp.SIM_FOOTER + '"', short)
        self.assertIn("@bottom-right", short)

    def test_pandoc_command_embeds_images_and_cites_when_given_references(self):
        cmd = bp.pandoc_command(Path("/s/40-plan.md"), Path("/t/x.html"), Path("/t/head.html"),
                                Path("/t/before.html"), "refs.json", "kr.csl", pandoc="pandoc")
        self.assertEqual(cmd[:2], ["pandoc", "/s/40-plan.md"])
        self.assertIn("--embed-resources", cmd)
        self.assertIn("--resource-path=/s", cmd)
        self.assertIn("--citeproc", cmd)
        self.assertIn("--bibliography=refs.json", cmd)
        self.assertIn("--csl=kr.csl", cmd)
        no_refs = bp.pandoc_command(Path("/s/a.md"), Path("/t/x.html"), Path("/t/h.html"), None, None, None)
        self.assertNotIn("--citeproc", no_refs)

    def test_browser_command_prints_without_the_browser_header(self):
        cmd = bp.browser_command("/chrome", Path("/t/x.html"), Path("/o/a.pdf"), Path("/t/profile"))
        self.assertEqual(cmd[0], "/chrome")
        self.assertIn("--headless=new", cmd)
        self.assertIn("--no-pdf-header-footer", cmd)
        self.assertIn("--print-to-pdf=/o/a.pdf", cmd)
        self.assertIn("--user-data-dir=/t/profile", cmd)
        self.assertEqual(cmd[-1], "file:///t/x.html")

    def test_browser_comes_from_env_then_known_places(self):
        tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, tmp)
        fake = tmp / "chrome"
        fake.write_text("#!/bin/sh\n")
        fake.chmod(0o755)
        self.assertEqual(bp.find_browser({"RESEARCH_PACK_CHROME": str(fake)}, []), str(fake))
        self.assertEqual(bp.find_browser({}, [str(tmp / "none"), str(fake)]), str(fake))
        self.assertIsNone(bp.find_browser({}, [str(tmp / "none")]))


class CommandTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)

    def test_missing_markdown_is_an_input_error(self):
        r = run("study-write", "build_pdf", self.tmp / "none.md", "--out", self.tmp / "a.pdf")
        self.assertEqual(r.returncode, 2)

    def test_no_browser_exits_3_with_a_korean_message(self):
        md = self.tmp / "a.md"
        md.write_text("# 제목\n", encoding="utf-8")
        r = run("study-write", "build_pdf", md, "--out", self.tmp / "a.pdf",
                env={"RESEARCH_PACK_CHROME": str(self.tmp / "none"), "RESEARCH_PACK_BROWSERS": ""})
        self.assertEqual(r.returncode, 3, r.stderr)
        self.assertIn("크롬", r.stderr)

    @unittest.skipUnless(shutil.which("pandoc") or os.path.exists("/opt/homebrew/bin/pandoc"), "pandoc 없음")
    def test_builds_a_real_pdf_when_tools_exist(self):
        if bp.find_browser(os.environ, bp.BROWSERS) is None:
            self.skipTest("크롬 없음")
        md = self.tmp / "study" / "sim" / "run" / "results.md"
        md.parent.mkdir(parents=True)
        md.write_text("# 결과\n\n| 집단 | 평균 |\n|---|---|\n| EMS | 10.2 |\n", encoding="utf-8")
        out = md.with_suffix(".pdf")
        r = run("study-write", "build_pdf", md, "--out", out)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertTrue(out.read_bytes().startswith(b"%PDF"))


if __name__ == "__main__":
    unittest.main()
