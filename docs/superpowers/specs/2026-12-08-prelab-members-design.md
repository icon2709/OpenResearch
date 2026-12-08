# PreLab members: sign-up, operator approval, Claude through the operator's API key

## Why

PreLab is used by two people: the operator (who builds it, on a Mac) and one
colleague (송박사, on Windows). The operator wants the colleague to sign up,
wants to approve that account, and wants the colleague's Claude usage paid by
the operator. Sharing the operator's Claude subscription login is not allowed by
Anthropic's terms, so the colleague's Claude Code calls go through a small
server that holds the operator's Anthropic **API key** (pay per use).

## Decisions (from the operator)

- Claude for members is billed to the operator's Anthropic API key.
- The server runs on the operator's AWS account.
- Each member has a monthly cap, default **$50**; over the cap, AI chat stops for
  that month while the simulator and library keep working.

## Goals / non-goals

- Goals: sign-up from inside PreLab; operator approves, rejects, suspends and
  sets the cap from inside the operator's own PreLab; approved members' Claude
  Code works with no Claude login; the API key never reaches a member's PC;
  per-member monthly cost is visible.
- Non-goals: email verification, password reset by email, more than a handful
  of users, gating the local tools (simulator, library) behind approval.
- Anti-goals: the operator's subscription credentials on another PC; an API key
  in the installer or in any file on a member's PC.

## Approaches considered

1. **Gateway on AWS Lambda + DynamoDB (chosen).** A Node.js Lambda behind a
   function URL (HTTPS, response streaming, 15-minute limit) does accounts and
   relays `/v1/*` to `api.anthropic.com`. Cost at this scale is near zero; no
   server to patch. Claude Code supports this officially through
   `ANTHROPIC_BASE_URL` + `ANTHROPIC_AUTH_TOKEN`.
2. Small always-on VM (Lightsail/EC2) running the same code: monthly cost and
   TLS/domain setup for no gain at two users.
3. Server on the operator's Mac with a tunnel: free, but the colleague's AI
   stops whenever the Mac sleeps.

## Shape

### Gate server (`gate/`)

- Plain Node.js ESM, no build step, no dependencies beyond the AWS SDK that the
  Lambda runtime already ships. Core logic is pure and tested with `node --test`
  against an in-memory store and a fake Anthropic upstream.
- Accounts: `POST /signup {name, email, password}` → pending. `POST /login` →
  a random bearer token (stored hashed). `GET /me` → status, name, this month's
  cost and cap. Passwords hashed with scrypt.
- Operator: bearer **operator key** (random, generated at deploy, kept in SSM and
  in the operator's `~/.config/prelab/operator.json`). `GET /admin/members`,
  `POST /admin/members/{id}` with `approve | reject | suspend | limit`.
- Relay: `/v1/*` with a member token. Refused unless the member is approved and
  under the cap. Forwards with the operator's key, streams the response back,
  reads `usage` from the JSON body or from the SSE `message_start` /
  `message_delta` events, prices it, and adds it to the member's month.
- Pricing: per-model table (input, output, cache read; cache writes 1.25× input
  for 5-minute TTL, 2× for 1-hour; fast mode ×2). Unknown models are priced at
  the most expensive row so the cap errs on the safe side.
- Storage: one DynamoDB table (members, email index, token index, monthly usage
  counters updated with atomic adds).
- Secrets: the Anthropic API key and the operator key in SSM Parameter Store
  (SecureString). The operator types the API key into a command on their own
  machine; it is never pasted into a chat or a file in the repo.
- Deploy: CloudFormation template + a script that uploads the code. Removing it
  is one `delete-stack`.

### PreLab app

- The gate URL is a build constant (`brand::GATE_URL`), overridable with
  `PRELAB_GATE_URL` for local testing.
- `~/.config/prelab/member.json`: email, token, last known status. Settings gets
  a **PreLab 계정** section: sign up, log in, status, this month's usage, log out.
- When the cached status is approved, PreLab hands Claude Code
  `ANTHROPIC_BASE_URL` + `ANTHROPIC_AUTH_TOKEN`, so it needs no Claude login and
  shows as ready.
- `~/.config/prelab/operator.json` exists only on the operator's Mac. When it
  does, Settings gets an **운영자** section: pending and active members, approve /
  reject / suspend, cap, and this month's cost per member.
- The operator's own Claude Code keeps using the operator's own login.

## Left to the builder

Endpoint error wording, UI layout within the existing Settings style, retry
behaviour for status refreshes, and translations beyond Korean and English
(other locales start from the English text).

## Cap enforcement (revised after review)

The first version checked the cap before a request and added the cost after the
reply, so a long reply near the cap, or requests arriving together, could pass
it. Now every Messages request first holds its worst-case cost (body bytes as
1-hour cache writes, all of `max_tokens`, server-tool allowances, fast mode x2)
with one conditional add in the store (`addWithin`; DynamoDB `ConditionExpression`),
and is refused before it reaches Anthropic if the hold does not fit.

Second review: a hold is settled exactly once (`closeRequest` marks it closed).
It is replaced by the real cost only when the cost is known: a streamed reply
that saw `message_start`, a usage delta and `message_stop` with no `error`
event, or a complete JSON `message`, from the allowed model with a single
iteration. An HTTP error status from Anthropic settles to 0 (nothing was
generated; keeping holds through 529 retry bursts would eat the cap). Every
other case (cut-off stream, lost connection, unreadable usage, another model,
multiple iterations) keeps the whole hold. The body-bytes input estimate gets a
4,096-token margin for system text Anthropic adds.

So that the hold cannot be smaller than the bill, v1 only forwards requests
whose price was verified (`gate/src/policy.mjs`): model `claude-opus-5-5`; a
fixed allowlist of top-level fields; text, thinking and client tool blocks
only; standard speed. Fast mode, `inference_geo`, `fallbacks`, compaction,
server tools, `mcp_servers`, `container`, `service_tier`, images and documents
are refused with a 403 before forwarding. PreLab pins every Claude Code model
variable (`ANTHROPIC_MODEL`, the Opus/Sonnet/Haiku/Fable defaults,
`ANTHROPIC_SMALL_FAST_MODEL`, `CLAUDE_CODE_SUBAGENT_MODEL`) to that model in
`src/local/member.rs`, and a Rust test checks it matches `policy.mjs`.
Widening v1 means pricing the new option in `pricing.mjs` and allowing it in
`policy.mjs` together.

Own review after that: `anthropic-beta` is filtered to the eight betas Claude
Code 2.1.333 sends; any other is removed before forwarding (removing a feature
can only lower the price, and a request that needs it fails as a free 400).
The workspace's default inference geo is invisible to the request, so every
hold is multiplied by 1.1 (US-only price), and a reply whose usage reports
`inference_geo: "us"` is costed at 1.1x. Lambda's 15-minute limit cuts very long
replies; those keep their hold.
