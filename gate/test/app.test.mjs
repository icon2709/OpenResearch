import assert from "node:assert/strict";
import test from "node:test";
import { Accounts } from "../src/accounts.mjs";
import { createApp } from "../src/app.mjs";
import { maxCostMicros } from "../src/pricing.mjs";
import { MemoryStore } from "../src/store-memory.mjs";

const OPERATOR_KEY = "op_test_operator_key_0123456789";
const ANTHROPIC_KEY = "sk-ant-test-not-real";
const event = (name, data) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;

function fakeAnthropic() {
  const calls = [];
  const fetch = async (url, init) => {
    const body = init.body ? JSON.parse(new TextDecoder().decode(init.body)) : undefined;
    calls.push({ url: String(url), method: init.method, headers: new Headers(init.headers), body });
    if (body?.stream) {
      const chunks = [
        event("message_start", { type: "message_start", message: { model: "claude-opus-5-5", usage: { input_tokens: 1000, output_tokens: 1 } } }),
        event("content_block_delta", { type: "content_block_delta", delta: { type: "text_delta", text: "네" } }),
        event("message_delta", { type: "message_delta", usage: { output_tokens: 500 } }),
        event("message_stop", { type: "message_stop" }),
      ];
      const stream = new ReadableStream({
        start(controller) {
          for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
          controller.close();
        },
      });
      return new Response(stream, { headers: { "content-type": "text/event-stream", "request-id": "req_1" } });
    }
    return Response.json(
      { type: "message", model: "claude-opus-5-5", usage: { input_tokens: 2000, output_tokens: 100 } },
      { headers: { "request-id": "req_2" } },
    );
  };
  return { calls, fetch };
}

async function setup() {
  const accounts = new Accounts({ store: new MemoryStore() });
  const upstream = fakeAnthropic();
  const app = createApp({ accounts, operatorKey: OPERATOR_KEY, anthropicKey: ANTHROPIC_KEY, fetch: upstream.fetch });
  const call = (method, path, { token, body, headers = {} } = {}) => app(new Request(`https://gate.test${path}`, {
    method,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { "content-type": "application/json" } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  }));
  return { accounts, upstream, call };
}

async function approvedMember(env) {
  const signup = await env.call("POST", "/signup", { body: { name: "송박사", email: "song@example.org", password: "correct horse 9" } });
  assert.equal(signup.status, 201);
  const { member } = await signup.json();
  const login = await env.call("POST", "/login", { body: { email: "song@example.org", password: "correct horse 9" } });
  const { token } = await login.json();
  return { member, token };
}

test("sign-up, operator approval and status all work over HTTP", async () => {
  const env = await setup();
  const { member, token } = await approvedMember(env);
  assert.equal((await (await env.call("GET", "/me", { token })).json()).member.status, "pending");

  assert.equal((await env.call("GET", "/admin/members", { token })).status, 401);
  assert.equal((await env.call("GET", "/admin/members", { token: "op_wrong" })).status, 401);
  const listed = await (await env.call("GET", "/admin/members", { token: OPERATOR_KEY })).json();
  assert.deepEqual(listed.members.map((m) => m.status), ["pending"]);

  const approved = await env.call("POST", `/admin/members/${member.id}`, { token: OPERATOR_KEY, body: { action: "approve" } });
  assert.equal((await approved.json()).member.status, "approved");
  assert.equal((await (await env.call("GET", "/me", { token })).json()).member.status, "approved");
});

test("errors come back in plain Korean with a code the app can act on", async () => {
  const env = await setup();
  const response = await env.call("POST", "/login", { body: { email: "x@example.org", password: "whatever1" } });
  assert.equal(response.status, 401);
  const body = await response.json();
  assert.equal(body.code, "bad_login");
  assert.match(body.message, /비밀번호/);
  assert.equal((await env.call("POST", "/signup", { body: "not json", headers: { "content-type": "application/json" } })).status, 400);
  assert.equal((await env.call("GET", "/nowhere")).status, 404);
});

test("Claude requests need an approved member and are refused in Anthropic's error shape", async () => {
  const env = await setup();
  const ask = { model: "claude-opus-5-5", max_tokens: 10, messages: [] };
  const anonymous = await env.call("POST", "/v1/messages", { body: ask });
  assert.equal(anonymous.status, 401);
  assert.equal((await anonymous.json()).error.type, "authentication_error");

  const { token } = await approvedMember(env);
  const pending = await env.call("POST", "/v1/messages", { token, body: ask });
  assert.equal(pending.status, 403);
  const refusal = await pending.json();
  assert.equal(refusal.type, "error");
  assert.equal(refusal.error.type, "permission_error");
  assert.match(refusal.error.message, /승인/);
  assert.equal(env.upstream.calls.length, 0);
});

test("an approved member's stream is passed through with the operator key and its cost recorded", async () => {
  const env = await setup();
  const { member, token } = await approvedMember(env);
  await env.accounts.act(member.id, "approve");

  const response = await env.call("POST", "/v1/messages?beta=true", {
    token,
    body: { model: "claude-opus-5-5", max_tokens: 10, stream: true, messages: [] },
    headers: { "anthropic-version": "2023-06-01", "anthropic-beta": "claude-code-20250219, some-beta", "x-api-key": token },
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "text/event-stream");
  const text = await response.text();
  assert.match(text, /message_stop/);

  const [sent] = env.upstream.calls;
  assert.equal(sent.url, "https://api.anthropic.com/v1/messages?beta=true");
  assert.equal(sent.headers.get("x-api-key"), ANTHROPIC_KEY);
  assert.equal(sent.headers.get("authorization"), null);
  // Betas the gate has not checked are taken off before the request is sent.
  assert.equal(sent.headers.get("anthropic-beta"), "claude-code-20250219");
  assert.equal(sent.body.model, "claude-opus-5-5");

  // 1000 in at $4 + 500 out at $20 per million.
  assert.equal((await env.accounts.me(token)).monthMicros, 4_000 + 10_000);
});

test("a plain JSON reply is priced from its usage", async () => {
  const env = await setup();
  const { member, token } = await approvedMember(env);
  await env.accounts.act(member.id, "approve");
  const response = await env.call("POST", "/v1/messages", { token, body: { model: "claude-opus-5-5", max_tokens: 10, messages: [] } });
  assert.equal((await response.json()).type, "message");
  // 2000 in at $4 + 100 out at $20.
  assert.equal((await env.accounts.me(token)).monthMicros, 8_000 + 2_000);
});

test("only the Claude calls Claude Code needs are relayed", async () => {
  const env = await setup();
  const { member, token } = await approvedMember(env);
  await env.accounts.act(member.id, "approve");
  for (const [method, path] of [["POST", "/v1/messages/batches"], ["GET", "/v1/files"], ["POST", "/v1/complete"], ["DELETE", "/v1/messages"]]) {
    const response = await env.call(method, path, { token, body: method === "POST" ? {} : undefined });
    assert.equal(response.status, 404, `${method} ${path}`);
  }
  assert.equal((await env.call("POST", "/v1/messages/count_tokens", { token, body: { model: "claude-opus-5-5", messages: [] } })).status, 200);
  assert.equal((await env.call("GET", "/v1/models", { token })).status, 200);
});

test("a reply cut off by the user keeps its whole hold, because its real cost is unknown", async () => {
  const env = await setup();
  const { member, token } = await approvedMember(env);
  await env.accounts.act(member.id, "approve");
  const body = { model: "claude-opus-5-5", stream: true, messages: [] };
  const response = await env.call("POST", "/v1/messages", { token, body });
  const reader = response.body.getReader();
  await reader.read();
  await reader.cancel();
  const held = maxCostMicros({ model: "claude-opus-5-5", bodyBytes: JSON.stringify(body).length });
  assert.equal((await env.accounts.me(token)).monthMicros, held);
});

async function relayWith(fetch, capUsd) {
  const accounts = new Accounts({ store: new MemoryStore() });
  const app = createApp({ accounts, operatorKey: OPERATOR_KEY, anthropicKey: ANTHROPIC_KEY, fetch });
  const { member } = await accounts.signup({ name: "송박사", email: "song@example.org", password: "correct horse 9" });
  await accounts.act(member.id, "approve");
  if (capUsd !== undefined) await accounts.act(member.id, "limit", { capUsd });
  const { token } = await accounts.login({ email: "song@example.org", password: "correct horse 9" });
  const ask = (body) => app(new Request("https://gate.test/v1/messages", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  }));
  return { accounts, token, ask, app };
}

test("requests sent at the same moment are held one by one, and those that would pass the cap never reach Anthropic", async () => {
  let release;
  const waiting = new Promise((resolve) => { release = resolve; });
  let forwarded = 0;
  const fetch = async () => {
    forwarded += 1;
    await waiting;
    return Response.json({ type: "message", model: "claude-opus-5-5", usage: { input_tokens: 10, output_tokens: 10 } });
  };
  // Each request can cost at most about $0.40 (body bytes x $8 + 20,000 x $20): two fit under $1, three do not.
  const { accounts, token, ask } = await relayWith(fetch, 1);
  const body = { model: "claude-opus-5-5", max_tokens: 20_000, messages: [{ role: "user", content: "안녕" }] };
  const pending = [ask(body), ask(body), ask(body), ask(body)];
  await new Promise((resolve) => setTimeout(resolve, 20));
  release();
  const responses = await Promise.all(pending);
  assert.deepEqual(responses.map((response) => response.status).sort(), [200, 200, 403, 403]);
  await Promise.all(responses.map((response) => response.text()));
  assert.equal(forwarded, 2);
  // Once settled only the real cost stays: 2 x (10 x $4 + 10 x $20).
  assert.equal((await accounts.me(token)).monthMicros, 2 * 240);
});

test("a request whose worst case does not fit is refused with the reason, not sent", async () => {
  let forwarded = 0;
  const fetch = async () => {
    forwarded += 1;
    return Response.json({});
  };
  const { ask } = await relayWith(fetch, 0.5);
  const response = await ask({ model: "claude-opus-5-5", max_tokens: 64_000, messages: [] });
  assert.equal(response.status, 403);
  assert.match((await response.json()).error.message, /남은 한도/);
  assert.equal(forwarded, 0);
});

test("while a reply streams its worst case stays held, and the real cost replaces it at the end", async () => {
  const upstream = fakeAnthropic();
  const { accounts, token, ask } = await relayWith(upstream.fetch);
  const response = await ask({ model: "claude-opus-5-5", max_tokens: 1_000, stream: true, messages: [] });
  const reader = response.body.getReader();
  await reader.read();
  assert.ok((await accounts.me(token)).monthMicros >= 20_000); // at least 1,000 out x $20
  while (!(await reader.read()).done);
  assert.equal((await accounts.me(token)).monthMicros, 14_000);
});

const SMALL = { model: "claude-opus-5-5", max_tokens: 100, messages: [] };
const heldFor = (body) => maxCostMicros({ model: body.model, bodyBytes: JSON.stringify(body).length, maxTokens: body.max_tokens });

test("an error status from Anthropic releases the hold, since nothing was generated", async () => {
  const failing = await relayWith(async () => Response.json({ type: "error", error: { type: "overloaded_error", message: "busy" } }, { status: 529 }));
  assert.equal((await failing.ask(SMALL)).status, 529);
  assert.equal((await failing.accounts.me(failing.token)).monthMicros, 0);
});

test("when the real cost cannot be known, the whole hold stays on the books", async () => {
  const sse = (...events) => new Response(new ReadableStream({
    start(controller) {
      for (const [name, data] of events) controller.enqueue(new TextEncoder().encode(event(name, data)));
      controller.close();
    },
  }), { headers: { "content-type": "text/event-stream" } });
  const start = ["message_start", { type: "message_start", message: { model: "claude-opus-5-5", usage: { input_tokens: 10, output_tokens: 1 } } }];
  const delta = ["message_delta", { type: "message_delta", usage: { output_tokens: 5 } }];
  const stop = ["message_stop", { type: "message_stop" }];
  const cases = {
    "a lost connection": async () => {
      throw new TypeError("fetch failed");
    },
    "a stream that ends before message_stop": async () => sse(start, delta),
    "an error event in the middle of the stream": async () => sse(start, ["error", { type: "error", error: { type: "overloaded_error", message: "busy" } }]),
    "a stream answered by another model": async () => sse(["message_start", { type: "message_start", message: { model: "claude-haiku-5-5", usage: { input_tokens: 10, output_tokens: 1 } } }], delta, stop),
    "a stream whose usage lists several attempts": async () => sse(start, ["message_delta", { type: "message_delta", usage: { output_tokens: 5, iterations: [{ type: "message" }, { type: "fallback_message" }] } }], stop),
    "a JSON reply without usage": async () => Response.json({ type: "message", model: "claude-opus-5-5" }),
    "a JSON reply that is cut off": async () => new Response('{"type":"message","model":"claude-opus-5-5","usa', { headers: { "content-type": "application/json" } }),
  };
  for (const [name, fetch] of Object.entries(cases)) {
    const env = await relayWith(fetch);
    const body = { ...SMALL, stream: name.includes("stream") };
    const response = await env.ask(body);
    await response.text().catch(() => {});
    assert.equal((await env.accounts.me(env.token)).monthMicros, heldFor(body), name);
  }
});

test("a finished reply is settled once, even if the reader cancels afterwards", async () => {
  const upstream = fakeAnthropic();
  const env = await relayWith(upstream.fetch);
  let closes = 0;
  const close = env.accounts.closeRequest.bind(env.accounts);
  env.accounts.closeRequest = async (...args) => {
    closes += 1;
    return close(...args);
  };
  const response = await env.ask({ ...SMALL, stream: true });
  const reader = response.body.getReader();
  while (!(await reader.read()).done);
  await reader.cancel();
  assert.equal(closes, 1);
  assert.equal((await env.accounts.me(env.token)).monthMicros, 14_000);
});

test("only the verified model, text and standard-price options reach Anthropic", async () => {
  const upstream = fakeAnthropic();
  const env = await relayWith(upstream.fetch);
  // What Claude Code sends, as seen from its real requests.
  const claudeCode = {
    model: "claude-opus-5-5",
    max_tokens: 128_000,
    stream: true,
    system: [{ type: "text", text: "You are Claude Code.", cache_control: { type: "ephemeral" } }],
    tools: [{ name: "Bash", description: "Run a command", input_schema: { type: "object" } }],
    metadata: { user_id: "x" },
    thinking: { type: "adaptive", display: "omitted" },
    output_config: { effort: "medium" },
    context_management: { edits: [{ type: "clear_thinking_20251015", keep: "all" }] },
    messages: [
      { role: "user", content: "안녕" },
      { role: "assistant", content: [{ type: "thinking", thinking: "", signature: "s" }, { type: "tool_use", id: "t1", name: "Bash", input: {} }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: [{ type: "text", text: "ok" }] }, { type: "text", text: "계속" }] },
    ],
  };
  const sent = await env.ask(claudeCode);
  assert.equal(sent.status, 200);
  await sent.text();

  const image = { type: "image", source: { type: "url", url: "https://example.org/a.png" } };
  const refused = {
    "another model": { model: "claude-sonnet-5-5" },
    "fast mode": { speed: "fast" },
    "US-only processing": { inference_geo: "us" },
    "server-side fallback": { fallbacks: [{ model: "claude-opus-4-8" }] },
    "an unknown option": { something_new: true },
    "a server tool": { tools: [{ type: "web_search_20260209", name: "web_search" }] },
    "an Anthropic-defined tool": { tools: [{ type: "bash_20250124", name: "bash" }] },
    "an image": { messages: [{ role: "user", content: [image] }] },
    "an image in a tool result": { messages: [{ role: "user", content: [{ type: "tool_result", tool_use_id: "t", content: [image] }] }] },
    "a document": { messages: [{ role: "user", content: [{ type: "document", source: { type: "text", media_type: "text/plain", data: "x" } }] }] },
    "server-side compaction": { context_management: { edits: [{ type: "compact_20260112" }] } },
    "MCP servers": { mcp_servers: [{ type: "url", url: "https://mcp.example.org" }] },
  };
  const before = upstream.calls.length;
  for (const [name, change] of Object.entries(refused)) {
    const response = await env.ask({ ...claudeCode, ...change });
    assert.equal(response.status, 403, name);
    assert.match((await response.json()).error.message, /PreLab/, name);
  }
  assert.equal(upstream.calls.length, before);
  assert.equal((await env.accounts.me(env.token)).monthMicros, 14_000);

  // Only the betas Claude Code was seen sending reach Anthropic; any other
  // (fast mode, fallbacks, ones that do not exist yet) is taken off.
  const withBetas = (beta) => env.app(new Request("https://gate.test/v1/messages", {
    method: "POST",
    headers: { authorization: `Bearer ${env.token}`, "content-type": "application/json", "anthropic-beta": beta },
    body: JSON.stringify(claudeCode),
  }));
  for (const beta of ["fast-mode-2026-02-01", "server-side-fallback-2026-07-01", "something-new-2027-01-01"]) {
    const response = await withBetas(`claude-code-20250219,${beta},effort-2025-11-24`);
    assert.equal(response.status, 200, beta);
    await response.text();
    assert.equal(upstream.calls.at(-1).headers.get("anthropic-beta"), "claude-code-20250219,effort-2025-11-24", beta);
  }
  const unchecked = await withBetas("fast-mode-2026-02-01");
  await unchecked.text();
  assert.equal(upstream.calls.at(-1).headers.get("anthropic-beta"), null);
});
