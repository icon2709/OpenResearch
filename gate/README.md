# PreLab 회원 서버 (gate)

PreLab 회원 가입, 운영자 승인, 그리고 승인된 회원의 Claude 사용을 맡는 작은 서버입니다.
회원의 Claude Code는 Anthropic에 직접 가지 않고 이 서버를 거칩니다. 서버가 운영자의
Anthropic API 키로 대신 요청하고, 답마다 비용을 계산해 회원별 한 달 한도(기본 50달러)를 지킵니다.

- 운영자의 Claude 구독 로그인은 다른 컴퓨터로 나가지 않습니다. API 키도 서버 안에만 있습니다.
- 회원 컴퓨터에는 회원 본인의 PreLab 로그인 표(토큰)만 저장됩니다.
- 한도는 요청을 보내기 **전에** 지킵니다. 요청마다 그 요청이 낼 수 있는 가장 큰 비용
  (요청 글자 수에 여유 4,096토큰을 더한 만큼 입력, `max_tokens`만큼 출력)을 먼저 이번 달
  사용액에 잡아 두고, 남은 한도에 들어가지 않으면 Anthropic에 보내지 않습니다. 잡아 두기는
  저장소에서 한 번에 확인하고 더하므로, 동시에 온 요청들이 함께 한도를 넘을 수 없습니다.
- 잡아 둔 금액은 **한 번만** 정산합니다. 답이 끝까지 왔고 실제 비용을 확실히 알 때만 실제
  비용으로 바꿉니다. Anthropic이 오류 상태로 거절한 요청은 만든 답이 없으므로 0으로 돌립니다.
  답이 중간에 끊기거나, 연결이 끊기거나, 사용량을 읽을 수 없는 등 **비용을 모를 때는 잡아 둔
  금액을 그대로 둡니다**(안전한 쪽). Claude Code 질문 하나는 보통 3~6달러를 잠깐 잡아 두므로,
  한도 끝의 몇 달러는 쓰지 못하고 남을 수 있습니다.

## 첫 버전에서 허용하는 요청

잡아 두는 금액이 실제 비용보다 작아지지 않도록, 첫 버전은 값을 확인한 경우만 통과시킵니다.
나머지는 Anthropic에 보내기 전에 "PreLab 회원 계정에서는 아직 쓸 수 없는 요청입니다"로 거절합니다.

- 모델: `claude-opus-5-5` 하나. 회원 PreLab은 Claude Code의 모든 모델 설정(기본, Sonnet·Haiku
  별칭, 보조 작업, 하위 에이전트)을 이 모델로 고정합니다. 그래서 가벼운 보조 작업도 Opus 값으로 나갑니다.
- 내용: 글, 생각(thinking), 회원 컴퓨터에서 도는 도구(tool_use / tool_result의 글). 그림, PDF,
  문서 첨부는 거절합니다.
- 속도와 옵션: 일반 속도만. 빠른 모드(`speed`), 미국 전용 처리(`inference_geo`),
  다른 모델로 넘기기(`fallbacks`), 서버 쪽 압축, 웹 검색·코드 실행 같은 Anthropic
  서버 도구, `mcp_servers`, `container`, `service_tier`는 거절합니다.
- 베타 기능(`anthropic-beta`): Claude Code가 보내는 것으로 확인한 8개만 그대로 보내고, 나머지는
  떼고 보냅니다(서버 기록에 `betas taken off`). 기능을 떼면 비용은 줄기만 하고, 그 기능이 꼭
  필요한 요청은 Anthropic이 무료 오류로 돌려보냅니다.
- 요청 항목은 정해 둔 목록(`src/policy.mjs`의 `ALLOWED_FIELDS`)만 받습니다. Claude Code가
  새 항목을 보내기 시작하면 그 요청은 거절되고 서버 기록에 `refused request`가 남습니다.
  그 항목의 값을 확인한 뒤 `policy.mjs`와 `pricing.mjs`를 함께 고쳐 열어 주세요.
- Anthropic 작업 공간 기본 설정이 "미국 전용 처리"이면 모든 요금이 1.1배입니다. 요청만 보고는
  알 수 없으므로 잡아 두는 금액에 늘 1.1배를 곱해 두고, 답의 사용량에 `inference_geo: "us"`가
  있으면 실제 비용도 1.1배로 계산합니다. 작업 공간 기본값은 global로 두는 것을 권합니다.
- AWS Lambda는 한 요청을 15분까지만 이어 갑니다. 그보다 긴 답은 끊기고, 비용을 모르므로
  잡아 둔 금액이 그대로 남습니다.
- 서버가 메기는 비용은 추정치입니다. 실제 청구는 Anthropic 콘솔에서 확인하고, 콘솔에도
  월 사용 한도를 걸어 두는 것을 권합니다.

## 구성

| 파일 | 하는 일 |
|---|---|
| `src/accounts.mjs` | 가입, 로그인, 승인 상태, 월 비용과 한도 |
| `src/policy.mjs` | 첫 버전에서 통과시키는 모델·내용·옵션 목록 |
| `src/pricing.mjs` | 모델별 요금표로 답 하나의 비용 계산 (모르는 모델은 가장 비싼 값으로) |
| `src/usage.mjs` | 흘러가는 답에서 사용량 읽기 |
| `src/app.mjs` | 주소별 처리와 Claude 중계 |
| `src/store-*.mjs` | 저장소 (테스트는 메모리, AWS는 DynamoDB) |
| `src/shares.mjs`, `src/blobs-*.mjs` | 운영자와 공유한 연구 파일 (테스트는 메모리, AWS는 S3) |
| `src/library.mjs` | 회원에게 보내는 운영자 논문 서재 |
| `src/lambda.mjs`, `template.yaml` | AWS Lambda 함수 주소(스트리밍) + DynamoDB |
| `src/local.mjs` | 이 컴퓨터에서 시험할 때 |

## 시험

```bash
node --test gate/test/*.test.mjs
```

## AWS에 올리기 (운영자가 한 번)

1. Anthropic API 키 저장 (키는 화면에 보이지 않습니다):

   ```bash
   ./gate/set-anthropic-key.sh
   ```

2. 서버 만들기. 끝나면 서버 주소가 나오고, 운영자 컴퓨터에 `~/.config/prelab/operator.json`이 생깁니다:

   ```bash
   ./gate/deploy.sh
   ```

3. 나온 서버 주소를 `src/brand.rs`의 `GATE_URL`에 넣고 설치 파일을 다시 만듭니다.

기본 지역은 서울(`ap-northeast-2`)입니다. 다른 지역은 `AWS_REGION=...`을 앞에 붙입니다.

## 운영자와 공유

회원이 연구 화면에서 [운영자와 공유]를 누르면, 그 프로젝트의 `study/` 기록이 이 서버의
비공개 S3 저장소에 올라가고 운영자 PreLab의 설정 → 공유받은 연구에 보입니다.

- 다시 누르면 최신 내용으로 바뀌고, [공유 멈추기]를 누르면 서버에서 지워집니다.
- `study/data/`(원자료)와 `study/refs/raw/`(내려받은 논문 원문), 숨김 파일, 4MB 넘는 파일은 올리지 않습니다.
  서버도 이 위치의 파일은 받지 않습니다.
- 한 번에 300개, 50MB까지입니다. AI 대화는 공유하지 않습니다.
- 설계: `docs/superpowers/specs/2026-12-09-prelab-share-design.md`

## 운영자 논문 서재

운영자가 논문 서재에서 [회원에게 서재 보내기]를 누르면 서재 목록(`library.json`), 논문 PDF,
연구 정보(`details/`), 글자 파일(`text/`)이 같은 비공개 S3 저장소의 `library/` 아래에 올라갑니다.
승인된 회원의 PreLab은 논문 서재를 열 때 새 서재가 있으면 알아서 받아 옵니다.

- 파일은 내용(sha256)별로 3MB 조각으로 저장해, 다시 보낼 때 바뀐 파일만 올라갑니다.
- 이 네 종류 말고 다른 파일(백업 폴더, 메모)은 서버가 받지 않습니다.
- 회원이 직접 넣은 논문은 그대로 두고, 운영자 논문만 더하거나 바꿉니다.
- 설계: `docs/superpowers/specs/2026-12-09-prelab-library-sync-design.md`

## 지우기

공유 저장소(S3)를 먼저 비워야 서버를 지울 수 있습니다.

```bash
BUCKET=$(aws cloudformation describe-stack-resource --region ap-northeast-2 --stack-name prelab-gate --logical-resource-id Shares --query StackResourceDetail.PhysicalResourceId --output text)
aws s3 rm "s3://$BUCKET" --recursive
aws cloudformation delete-stack --region ap-northeast-2 --stack-name prelab-gate
aws ssm delete-parameters --region ap-northeast-2 --names /prelab/anthropic-api-key /prelab/operator-key
```

회원 기록(DynamoDB 표)과 공유 저장소도 함께 지워집니다.
