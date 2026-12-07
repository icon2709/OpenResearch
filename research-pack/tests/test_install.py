from __future__ import annotations

import os
import shutil
import stat
import subprocess
import tempfile
import unittest
import zipfile
from pathlib import Path

from _load import ROOT

INSTALL = ROOT / "install.sh"


class InstallTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)
        pack = self.tmp / "pack"
        skill = pack / "skills" / "study-demo"
        (skill / "scripts" / "__pycache__").mkdir(parents=True)
        (skill / "SKILL.md").write_text("---\nname: study-demo\ndescription: d\n---\n", encoding="utf-8")
        (skill / "scripts" / "a.py").write_text("print(1)\n", encoding="utf-8")
        (skill / "scripts" / "__pycache__" / "a.pyc").write_bytes(b"x")
        tpl = pack / "templates" / "study-demo-tex"
        tpl.mkdir(parents=True)
        (tpl / "study-demo-tex.tex").write_text("\\documentclass{article}\n", encoding="utf-8")
        self.pack = pack

    def sh(self, *args, **env):
        full = dict(os.environ, PACK_ROOT=str(self.pack), **env)
        return subprocess.run(["bash", str(INSTALL), *args], text=True, capture_output=True, env=full)

    def test_dry_run_prints_one_absolute_path_command_per_item(self):
        r = self.sh("--dry-run", ORX_BIN="/bin/echo")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertRegex(r.stdout, r"skills add /.+/study-demo\.zip")
        self.assertRegex(r.stdout, r"templates add /.+/study-demo-tex\.tex")

    def test_zip_has_single_top_folder_and_no_pycache(self):
        catch = self.tmp / "caught"
        catch.mkdir()
        fake = self.tmp / "fake-orx"
        fake.write_text(f'#!/bin/bash\nif [ "$1" = skills ]; then cp "$3" "{catch}/"; fi\necho "{{}}"\n')
        fake.chmod(fake.stat().st_mode | stat.S_IXUSR)
        r = self.sh(ORX_BIN=str(fake))
        self.assertEqual(r.returncode, 0, r.stderr)
        names = zipfile.ZipFile(catch / "study-demo.zip").namelist()
        self.assertIn("study-demo/SKILL.md", names)
        self.assertTrue(all(n.startswith("study-demo/") for n in names))
        self.assertFalse(any("__pycache__" in n or n.endswith(".pyc") for n in names))

    def test_missing_orx_exits_3_and_names_ORX_BIN(self):
        r = self.sh(ORX_BIN="/nonexistent/orx")
        self.assertEqual(r.returncode, 3)
        self.assertIn("ORX_BIN", r.stderr)


if __name__ == "__main__":
    unittest.main()
