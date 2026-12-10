#!/usr/bin/env bash
# Deploys the PreLab gate to the operator's AWS account and writes the
# operator's ~/.config/prelab/operator.json. Run set-anthropic-key.sh first.
#
# Removing everything: aws cloudformation delete-stack --stack-name prelab-gate
#   (then delete the two /prelab/* parameters in Parameter Store).
set -euo pipefail
REGION="${AWS_REGION:-ap-northeast-2}"
STACK=prelab-gate
HERE="$(cd "$(dirname "$0")" && pwd)"
CONFIG_DIR="$HOME/.config/prelab"

if ! aws ssm get-parameter --region "$REGION" --name /prelab/anthropic-api-key >/dev/null 2>&1; then
  echo "먼저 ./set-anthropic-key.sh 로 Anthropic API 키를 저장해 주세요." >&2
  exit 1
fi

# The operator key is made once and kept in Parameter Store.
if ! aws ssm get-parameter --region "$REGION" --name /prelab/operator-key >/dev/null 2>&1; then
  umask 077
  INPUT="$(mktemp)"
  trap 'rm -f "$INPUT"' EXIT
  node -e '
    const crypto = require("node:crypto");
    const value = "op_" + crypto.randomBytes(24).toString("base64url");
    require("node:fs").writeFileSync(process.argv[1], JSON.stringify({ Name: "/prelab/operator-key", Type: "SecureString", Value: value }));
  ' "$INPUT"
  aws ssm put-parameter --region "$REGION" --cli-input-json "file://$INPUT" >/dev/null
  echo "운영자 키를 새로 만들었습니다."
fi

echo "서버를 만들거나 고칩니다 (CloudFormation)..."
aws cloudformation deploy --region "$REGION" --stack-name "$STACK" \
  --template-file "$HERE/template.yaml" --capabilities CAPABILITY_IAM --no-fail-on-empty-changeset

echo "코드를 올립니다..."
BUNDLE="$(mktemp -d)/gate.zip"
(cd "$HERE" && zip -qr "$BUNDLE" package.json src)
aws lambda update-function-code --region "$REGION" --function-name prelab-gate --zip-file "fileb://$BUNDLE" >/dev/null
aws lambda wait function-updated --region "$REGION" --function-name prelab-gate

URL="$(aws cloudformation describe-stacks --region "$REGION" --stack-name "$STACK" \
  --query "Stacks[0].Outputs[?OutputKey=='GateUrl'].OutputValue" --output text)"
URL="${URL%/}"

mkdir -p "$CONFIG_DIR"
umask 077
aws ssm get-parameter --region "$REGION" --name /prelab/operator-key --with-decryption \
  --query Parameter.Value --output text \
  | GATE_URL="$URL" node -e '
      let key = "";
      process.stdin.on("data", (chunk) => (key += chunk)).on("end", () => {
        const file = require("node:path").join(process.argv[1], "operator.json");
        require("node:fs").writeFileSync(file, JSON.stringify({ gateUrl: process.env.GATE_URL, operatorKey: key.trim() }, null, 2) + "\n", { mode: 0o600 });
      });
    ' "$CONFIG_DIR"

echo "확인합니다..."
curl -fsS "$URL/health" && echo
echo "완료: $URL"
echo "운영자 설정: $CONFIG_DIR/operator.json"
