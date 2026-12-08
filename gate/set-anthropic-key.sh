#!/usr/bin/env bash
# Stores the operator's Anthropic API key in AWS Parameter Store (encrypted).
# Run it yourself; the key is typed in, never shown, and never saved on disk
# except for a moment in a private temporary file.
set -euo pipefail
REGION="${AWS_REGION:-ap-northeast-2}"
NAME=/prelab/anthropic-api-key

printf 'Anthropic API 키를 붙여 넣고 Enter (화면에 보이지 않습니다): '
read -rs KEY
echo
case "$KEY" in
  sk-ant-*) ;;
  *) echo "sk-ant- 로 시작하는 키가 아닙니다. 다시 실행해 주세요." >&2; exit 1 ;;
esac

umask 077
INPUT="$(mktemp)"
trap 'rm -f "$INPUT"' EXIT
KEY="$KEY" NAME="$NAME" node -e '
  const fs = require("node:fs");
  fs.writeFileSync(process.argv[1], JSON.stringify({ Name: process.env.NAME, Type: "SecureString", Overwrite: true, Value: process.env.KEY }));
' "$INPUT"
aws ssm put-parameter --region "$REGION" --cli-input-json "file://$INPUT" >/dev/null
echo "저장했습니다: $NAME ($REGION)"
