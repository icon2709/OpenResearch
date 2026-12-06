#!/usr/bin/env bash
# research-pack 설치: 스킬과 LaTeX 틀을 오픈리서치에 넣는다.
#   ORX_BIN   오픈리서치 명령 (기본: orx)
#   PACK_ROOT 묶음 폴더 (기본: 이 스크립트가 있는 폴더)
#   --dry-run 실행할 명령만 보여 준다.
set -euo pipefail

ORX_BIN="${ORX_BIN:-orx}"
PACK_ROOT="${PACK_ROOT:-$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)}"
DRY_RUN=0
[ "${1:-}" = "--dry-run" ] && DRY_RUN=1

if ! command -v "$ORX_BIN" >/dev/null 2>&1; then
  echo "오픈리서치 명령을 찾지 못했습니다: $ORX_BIN" >&2
  echo "ORX_BIN에 OpenResearch.command 같은 실행 파일 경로를 넣어 다시 실행하세요." >&2
  exit 3
fi

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

run() {
  if [ "$DRY_RUN" = 1 ]; then
    echo "$ORX_BIN $*"
  else
    "$ORX_BIN" "$@"
  fi
}

for dir in "$PACK_ROOT"/skills/*/; do
  [ -f "$dir/SKILL.md" ] || continue
  name="$(basename "$dir")"
  (cd "$PACK_ROOT/skills" && zip -r -q "$WORK/$name.zip" "$name" \
    -x '*/__pycache__/*' -x '*.pyc' -x '*/.DS_Store')
  run skills add "$WORK/$name.zip"
done

for tex in "$PACK_ROOT"/templates/*/*.tex; do
  [ -f "$tex" ] || continue
  run templates add "$(cd "$(dirname "$tex")" && pwd)/$(basename "$tex")"
done
