"""Shared helpers for research-pack tests (stdlib only)."""

from __future__ import annotations

import importlib.util
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FIXTURES = Path(__file__).resolve().parent / "fixtures"


def script_path(skill: str, script: str) -> Path:
    name = script if script.endswith(".py") else script + ".py"
    return ROOT / "skills" / skill / "scripts" / name


def load(skill: str, script: str):
    path = script_path(skill, script)
    spec = importlib.util.spec_from_file_location(f"{skill}_{path.stem}".replace("-", "_"), path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def run(skill: str, script: str, *args: str, env: dict | None = None, input: str | None = None):
    full_env = dict(os.environ)
    if env:
        full_env.update(env)
    return subprocess.run(
        [sys.executable, "-B", str(script_path(skill, script)), *map(str, args)],
        text=True,
        capture_output=True,
        env=full_env,
        input=input,
    )


def frontmatter(path: Path) -> tuple[str, str]:
    text = path.read_text(encoding="utf-8")
    if not text.startswith("---\n"):
        raise ValueError(f"{path}: no frontmatter")
    block = text[4 : text.index("\n---", 4)]
    fields = {}
    for line in block.splitlines():
        if ":" in line:
            key, value = line.split(":", 1)
            fields[key.strip()] = value.strip().strip('"')
    return fields.get("name", ""), fields.get("description", "")
