import { createHash, timingSafeEqual } from "node:crypto";
import { AccountError } from "./accounts.mjs";
import { costMicros } from "./pricing.mjs";
import { SseUsage } from "./usage.mjs";

const UPSTREAM = "https://api.anthropic.com";
const MAX_BODY_BYTES = 6 * 1024 * 1024;

// Only what Claude Code needs. Batches, files and the rest are not relayed:
// batches would cost money this gate cannot meter.
const RELAYED = [
  ["POST", /^\/v1\/messages$/],
  ["POST", /^\/v1\/messages\/count_tokens$/],
  ["GET", /^\/v1\/models(\/[\w.@:-]+)?$/],
];

// Headers the gate sets or that must not reach Anthropic from a member.
const DROPPED_REQUEST_HEADERS = ["authorization", "x-api-key", "host", "content-length", "connection", "cookie", "accept-encoding"];
const DROPPED_RESPONSE_HEADERS = ["content-encoding", "content-length", "transfer-encoding", "connection", "anthropic-organization-id"];

const json = (body, status = 200) => Response.json(body, { status });
const accountError = (error) => json({ code: error.code, message: error.message }, error.status);
const anthropicError = (status, type, message) => json({ type: "error", error: { type, message } }, status);

function bearer(request) {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match ? match[1].trim() : request.headers.get("x-api-key")?.trim() || undefined;
}

function sameSecret(given, expected) {
  if (!given || !expected) return false;
  const digest = (value) => createHash("sha256").update(String(value)).digest();
  return timingSafeEqual(digest(given), digest(expected));
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}

export function createApp({ accounts, operatorKey, anthropicKey, fetch = globalThis.fetch, upstream = UPSTREAM }) {
  async function relay(request, url) {
    let member;
    try {
      member = await accounts.authorizeRelay(bearer(request));
    } catch (error) {
      if (!(error instanceof AccountError)) throw error;
      return error.code === "unauthenticated"
        ? anthropicError(401, "authentication_error", error.message)
        : anthropicError(403, "permission_error", error.message);
    }

    const body = request.method === "POST" ? new Uint8Array(await request.arrayBuffer()) : undefined;
    if (body && body.byteLength > MAX_BODY_BYTES) return anthropicError(413, "request_too_large", "요청이 너무 큽니다.");
    let asked;
    try {
      asked = body?.byteLength ? JSON.parse(new TextDecoder().decode(body)) : undefined;
    } catch {
      return anthropicError(400, "invalid_request_error", "요청 내용을 읽을 수 없습니다.");
    }

    const headers = new Headers(request.headers);
    for (const name of DROPPED_REQUEST_HEADERS) headers.delete(name);
    headers.set("x-api-key", anthropicKey);
    const reply = await fetch(`${upstream}${url.pathname}${url.search}`, { method: request.method, headers, body });

    const replyHeaders = new Headers(reply.headers);
    for (const name of DROPPED_RESPONSE_HEADERS) replyHeaders.delete(name);
    const metered = url.pathname === "/v1/messages" && reply.ok && reply.body;
    if (!metered) return new Response(reply.body, { status: reply.status, headers: replyHeaders });

    const streamed = (reply.headers.get("content-type") ?? "").includes("text/event-stream");
    const meter = new SseUsage();
    const buffered = [];
    let recorded = false;
    const record = async () => {
      if (recorded) return;
      recorded = true;
      let model = meter.model;
      let usage = meter.usage;
      if (streamed) {
        meter.finish();
        model = meter.model;
        usage = meter.usage;
      } else {
        const whole = new TextDecoder().decode(Buffer.concat(buffered));
        try {
          const message = JSON.parse(whole);
          model = message.model;
          usage = message.usage ?? {};
        } catch {
          usage = {};
        }
      }
      await accounts.recordUsage(member.id, costMicros(model ?? asked?.model, usage));
    };

    const reader = reply.body.getReader();
    const passed = new ReadableStream({
      async pull(controller) {
        const { done, value } = await reader.read();
        if (done) {
          await record();
          controller.close();
          return;
        }
        if (streamed) meter.push(value);
        else buffered.push(value);
        controller.enqueue(value);
      },
      async cancel(reason) {
        await record();
        await reader.cancel(reason);
      },
    });
    return new Response(passed, { status: reply.status, headers: replyHeaders });
  }

  async function operator(request, url) {
    if (!sameSecret(bearer(request), operatorKey)) return json({ code: "not_operator", message: "운영자 키가 맞지 않습니다." }, 401);
    if (request.method === "GET" && url.pathname === "/admin/members") {
      return json({ members: await accounts.listMembers() });
    }
    const match = /^\/admin\/members\/([\w-]+)$/.exec(url.pathname);
    if (request.method === "POST" && match) {
      const body = await readJson(request);
      if (!body) return json({ code: "bad_request", message: "요청 내용을 읽을 수 없습니다." }, 400);
      return json({ member: await accounts.act(match[1], body.action, { capUsd: body.capUsd }) });
    }
    return json({ code: "not_found", message: "없는 주소입니다." }, 404);
  }

  return async function handle(request) {
    const url = new URL(request.url);
    const route = `${request.method} ${url.pathname}`;
    try {
      if (url.pathname.startsWith("/v1/")) {
        if (!RELAYED.some(([method, path]) => method === request.method && path.test(url.pathname))) {
          return anthropicError(404, "not_found_error", "PreLab에서 쓰지 않는 기능입니다.");
        }
        return await relay(request, url);
      }
      if (url.pathname.startsWith("/admin/")) return await operator(request, url);
      if (route === "GET /health") return json({ ok: true });
      if (route === "GET /me") return json({ member: await accounts.me(bearer(request)) });
      if (route === "POST /logout") {
        await accounts.logout(bearer(request));
        return json({ ok: true });
      }
      if (route === "POST /signup" || route === "POST /login") {
        const body = await readJson(request);
        if (!body || typeof body !== "object") return json({ code: "bad_request", message: "요청 내용을 읽을 수 없습니다." }, 400);
        if (route === "POST /signup") return json(await accounts.signup(body), 201);
        return json(await accounts.login(body));
      }
      return json({ code: "not_found", message: "없는 주소입니다." }, 404);
    } catch (error) {
      if (error instanceof AccountError) return accountError(error);
      console.error(route, error);
      return json({ code: "server_error", message: "서버에 문제가 생겼습니다. 잠시 뒤 다시 해 주세요." }, 500);
    }
  };
}
