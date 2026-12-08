# PreLab 회원 서버 (gate)

PreLab 회원 가입, 운영자 승인, 그리고 승인된 회원의 Claude 사용을 맡는 작은 서버입니다.
회원의 Claude Code는 Anthropic에 직접 가지 않고 이 서버를 거칩니다. 서버가 운영자의
Anthropic API 키로 대신 요청하고, 답마다 비용을 계산해 회원별 한 달 한도(기본 50달러)를 지킵니다.

- 운영자의 Claude 구독 로그인은 다른 컴퓨터로 나가지 않습니다. API 키도 서버 안에만 있습니다.
- 회원 컴퓨터에는 회원 본인의 PreLab 로그인 표(토큰)만 저장됩니다.
- 한도는 요청을 보내기 **전에** 지킵니다. 요청마다 그 요청이 낼 수 있는 가장 큰 비용
  (요청 글자 수만큼 입력, `max_tokens`만큼 출력, 웹 검색 같은 서버 도구 몫)을 먼저 이번 달
  사용액에 잡아 두고, 남은 한도에 들어가지 않으면 Anthropic에 보내지 않습니다. 잡아 두기는
  저장소에서 한 번에 확인하고 더하므로, 동시에 온 요청들이 함께 한도를 넘을 수 없습니다.
  답이 끝나면(중간에 끊겨도) 잡아 둔 금액을 실제 비용으로 바꾸고, 실패한 요청은 0으로 돌립니다.
  Claude Code 질문 하나는 보통 3~6달러를 잠깐 잡아 두므로, 한도 끝의 몇 달러는 쓰지 못하고 남을 수 있습니다.
- 서버가 메기는 비용은 추정치입니다. 실제 청구는 Anthropic 콘솔에서 확인하고, 콘솔에도
  월 사용 한도를 걸어 두는 것을 권합니다.

## 구성

| 파일 | 하는 일 |
|---|---|
| `src/accounts.mjs` | 가입, 로그인, 승인 상태, 월 비용과 한도 |
| `src/pricing.mjs` | 모델별 요금표로 답 하나의 비용 계산 (모르는 모델은 가장 비싼 값으로) |
| `src/usage.mjs` | 흘러가는 답에서 사용량 읽기 |
| `src/app.mjs` | 주소별 처리와 Claude 중계 |
| `src/store-*.mjs` | 저장소 (테스트는 메모리, AWS는 DynamoDB) |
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

## 지우기

```bash
aws cloudformation delete-stack --region ap-northeast-2 --stack-name prelab-gate
aws ssm delete-parameters --region ap-northeast-2 --names /prelab/anthropic-api-key /prelab/operator-key
```

회원 기록(DynamoDB 표)도 함께 지워집니다.
