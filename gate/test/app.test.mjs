import assert from "node:assert/strict";
import test from "node:test";
import { Accounts } from "../src/accounts.mjs";
import { createApp } from "../src/app.mjs";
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
      { type: "message", model: "claude-sonnet-5-5", usage: { input_tokens: 2000, output_tokens: 100, server_tool_use: { web_search_requests: 2 } } },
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
    headers: { "anthropic-version": "2023-06-01", "anthropic-beta": "some-beta", "x-api-key": token },
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "text/event-stream");
  const text = await response.text();
  assert.match(text, /message_stop/);

  const [sent] = env.upstream.calls;
  assert.equal(sent.url, "https://api.anthropic.com/v1/messages?beta=true");
  assert.equal(sent.headers.get("x-api-key"), ANTHROPIC_KEY);
  assert.equal(sent.headers.get("authorization"), null);
  assert.equal(sent.headers.get("anthropic-beta"), "some-beta");
  assert.equal(sent.body.model, "claude-opus-5-5");

  // 1000 in at $4 + 500 out at $20 per million.
  assert.equal((await env.accounts.me(token)).monthMicros, 4_000 + 10_000);
});

test("a plain JSON reply is priced too, web searches included", async () => {
  const env = await setup();
  const { member, token } = await approvedMember(env);
  await env.accounts.act(member.id, "approve");
  const response = await env.call("POST", "/v1/messages", { token, body: { model: "claude-sonnet-5-5", max_tokens: 10, messages: [] } });
  assert.equal((await response.json()).type, "message");
  // 2000 in at $2 + 100 out at $10 + 2 searches at $0.01.
  assert.equal((await env.accounts.me(token)).monthMicros, 4_000 + 1_000 + 20_000);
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

test("a reply cut off by the user still counts what was generated", async () => {
  const env = await setup();
  const { member, token } = await approvedMember(env);
  await env.accounts.act(member.id, "approve");
  const response = await env.call("POST", "/v1/messages", { token, body: { model: "claude-opus-5-5", stream: true, messages: [] } });
  const reader = response.body.getReader();
  await reader.read();
  await reader.cancel();
  assert.ok((await env.accounts.me(token)).monthMicros >= 4_000);
});
