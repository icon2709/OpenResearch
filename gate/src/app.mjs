import { createHash, timingSafeEqual } from "node:crypto";
import { AccountError } from "./accounts.mjs";
import { checkedBetas, knownReply, refusalFor } from "./policy.mjs";
import { costMicros, maxCostMicros } from "./pricing.mjs";
import { LibraryError, PaperLibrary } from "./library.mjs";
import { ShareError, Shares } from "./shares.mjs";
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

/** What maxCostMicros needs to know about a Messages request policy.mjs allowed. */
function requestShape(asked, body) {
  return { model: asked?.model, bodyBytes: body?.byteLength ?? 0, maxTokens: asked?.max_tokens };
}

/** Path segments after the first `skip`, decoded; undefined if one cannot be decoded. */
function segments(pathname, skip) {
  try {
    return pathname.split("/").slice(skip).map(decodeURIComponent);
  } catch {
    return undefined;
  }
}

const shareError = (error) => json({ code: error.code, message: error.message }, error.status);
const notFound = () => json({ code: "not_found", message: "없는 주소입니다." }, 404);

/** A shared file as the operator gets it: shown in place only when it cannot run anything. */
function fileResponse({ bytes, contentType, inline }, path) {
  const name = path.slice(path.lastIndexOf("/") + 1);
  return new Response(bytes, {
    headers: {
      "content-type": contentType,
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store",
      "content-disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(name)}`,
    },
  });
}

export function createApp({ accounts, blobs, operatorKey, anthropicKey, fetch = globalThis.fetch, upstream = UPSTREAM }) {
  const shares = blobs && new Shares({ store: accounts.store, blobs, now: accounts.now });
  const library = blobs && new PaperLibrary({ blobs, now: accounts.now });
  async function relay(request, url) {
    const body = request.method === "POST" ? new Uint8Array(await request.arrayBuffer()) : undefined;
    if (body && body.byteLength > MAX_BODY_BYTES) return anthropicError(413, "request_too_large", "요청이 너무 큽니다.");
    let asked;
    try {
      asked = body?.byteLength ? JSON.parse(new TextDecoder().decode(body)) : undefined;
    } catch {
      return anthropicError(400, "invalid_request_error", "요청 내용을 읽을 수 없습니다.");
    }

    // A reply that costs money holds its worst case against the cap before it
    // is sent; other calls (token counts, the model list) only need approval.
    const metered = url.pathname === "/v1/messages";
    let hold;
    try {
      if (metered) {
        const member = await accounts.authorizeRelay(bearer(request));
        const refusal = refusalFor(asked);
        if (refusal) {
          console.warn("refused request", member.id, refusal);
          return anthropicError(403, "permission_error", refusal);
        }
        ({ hold } = await accounts.openRequest(bearer(request), maxCostMicros(requestShape(asked, body))));
      } else {
        await accounts.authorizeRelay(bearer(request));
      }
    } catch (error) {
      if (!(error instanceof AccountError)) throw error;
      return error.code === "unauthenticated"
        ? anthropicError(401, "authentication_error", error.message)
        : anthropicError(403, "permission_error", error.message);
    }

    // Settled once: with the confirmed cost, 0 when Anthropic refused the
    // request, or undefined when the cost is unknown (the hold then stays).
    let settled = false;
    const settle = async (actualMicros) => {
      if (!hold || settled) return;
      settled = true;
      if (actualMicros === undefined) console.warn("cost unknown; hold kept", hold.key, hold.micros);
      else if (actualMicros > hold.micros) console.error("reply cost more than its hold", hold.key, actualMicros, hold.micros);
      await accounts.closeRequest(hold, actualMicros);
    };

    const headers = new Headers(request.headers);
    for (const name of DROPPED_REQUEST_HEADERS) headers.delete(name);
    headers.set("x-api-key", anthropicKey);
    if (metered) {
      const { kept, dropped } = checkedBetas(request.headers.get("anthropic-beta") ?? "");
      if (dropped.length) console.warn("betas taken off", dropped.join(","));
      if (kept.length) headers.set("anthropic-beta", kept.join(","));
      else headers.delete("anthropic-beta");
    }
    let reply;
    try {
      reply = await fetch(`${upstream}${url.pathname}${url.search}`, { method: request.method, headers, body });
    } catch (error) {
      // The request may have reached Anthropic before the connection failed.
      await settle(undefined);
      console.error("upstream unreachable", error);
      return anthropicError(502, "api_error", "Claude 서버에 연결하지 못했습니다. 잠시 뒤 다시 해 주세요.");
    }

    const replyHeaders = new Headers(reply.headers);
    for (const name of DROPPED_RESPONSE_HEADERS) replyHeaders.delete(name);
    if (!metered || !reply.ok || !reply.body) {
      // Anthropic does not charge for a request it refused.
      await settle(0);
      return new Response(reply.body, { status: reply.status, headers: replyHeaders });
    }

    const streamed = (reply.headers.get("content-type") ?? "").includes("text/event-stream");
    const meter = new SseUsage();
    const buffered = [];
    // Only a reply read to its end, from the allowed model in one attempt,
    // has a known cost. Anything else keeps the whole hold.
    const record = async () => {
      if (streamed) {
        meter.finish();
        const known = meter.complete && knownReply(meter.model, meter.usage);
        await settle(known ? costMicros(meter.model, meter.usage) : undefined);
        return;
      }
      let message;
      try {
        message = JSON.parse(new TextDecoder().decode(Buffer.concat(buffered)));
      } catch {
        message = undefined;
      }
      const known = message?.type === "message" && knownReply(message.model, message.usage);
      await settle(known ? costMicros(message.model, message.usage) : undefined);
    };

    const reader = reply.body.getReader();
    const passed = new ReadableStream({
      async pull(controller) {
        let part;
        try {
          part = await reader.read();
        } catch (error) {
          await record();
          controller.error(error);
          return;
        }
        if (part.done) {
          await record();
          controller.close();
          return;
        }
        if (streamed) meter.push(part.value);
        else buffered.push(part.value);
        controller.enqueue(part.value);
      },
      async cancel(reason) {
        await record();
        await reader.cancel(reason);
      },
    });
    return new Response(passed, { status: reply.status, headers: replyHeaders });
  }

  const noSharing = () => json({ code: "no_sharing", message: "이 서버에는 공유 기능이 준비되지 않았습니다." }, 503);

  // A member's study shared with the operator (shares.mjs).
  async function memberShares(request, url) {
    if (!shares) return noSharing();
    const member = await accounts.approvedMember(bearer(request));
    const parts = segments(url.pathname, 2);
    if (!parts) return json({ code: "not_found", message: "없는 주소입니다." }, 404);
    const route = `${request.method} ${parts.length}`;
    if (route === "GET 0" || (route === "GET 1" && parts[0] === "")) return json({ shares: await shares.mine(member.id) });
    if (route === "POST 1") {
      const body = await readJson(request);
      if (!body || typeof body !== "object") return json({ code: "bad_request", message: "요청 내용을 읽을 수 없습니다." }, 400);
      return json(await shares.start(member.id, parts[0], body), 201);
    }
    if (route === "DELETE 1") {
      await shares.stop(member.id, parts[0]);
      return json({ ok: true });
    }
    if (route === "PUT 3" && parts[2] === "file") {
      await shares.putFile(member.id, parts[0], parts[1], url.searchParams.get("path"), new Uint8Array(await request.arrayBuffer()));
      return json({ ok: true });
    }
    if (route === "POST 3" && parts[2] === "done") return json({ share: await shares.finish(member.id, parts[0], parts[1]) });
    return json({ code: "not_found", message: "없는 주소입니다." }, 404);
  }

  async function operatorShares(request, url) {
    if (!shares) return noSharing();
    const parts = segments(url.pathname, 3);
    if (!parts) return json({ code: "not_found", message: "없는 주소입니다." }, 404);
    if (request.method !== "GET") return json({ code: "not_found", message: "없는 주소입니다." }, 404);
    if (parts.length === 0 || (parts.length === 1 && parts[0] === "")) {
      const names = new Map((await accounts.listMembers()).map((member) => [member.id, member.name]));
      return json({ shares: (await shares.all()).map((share) => ({ ...share, memberName: names.get(share.memberId) ?? "" })) });
    }
    if (parts.length === 2) return json({ share: await shares.detail(parts[0], parts[1]) });
    if (parts.length === 3 && parts[2] === "file") {
      const path = url.searchParams.get("path") ?? "";
      return fileResponse(await shares.file(parts[0], parts[1], path), path);
    }
    return json({ code: "not_found", message: "없는 주소입니다." }, 404);
  }

  // The operator's paper library, published for members (library.mjs).
  async function memberLibrary(request, url) {
    if (!library) return noSharing();
    await accounts.approvedMember(bearer(request));
    const parts = segments(url.pathname, 2);
    if (request.method !== "GET" || !parts) return notFound();
    if (parts.length === 0) return json({ library: await library.manifest() });
    if (parts.length === 3 && parts[0] === "parts") {
      return new Response(await library.part(parts[1], parts[2]), {
        headers: { "content-type": "application/octet-stream", "cache-control": "private, no-store" },
      });
    }
    return notFound();
  }

  async function operatorLibrary(request, url) {
    if (!library) return noSharing();
    const parts = segments(url.pathname, 3);
    if (!parts) return notFound();
    const route = `${request.method} ${parts.length}`;
    if (route === "GET 0") return json({ library: await library.summary() });
    if (route === "POST 0") {
      const body = await readJson(request);
      if (!body || typeof body !== "object") return json({ code: "bad_request", message: "요청 내용을 읽을 수 없습니다." }, 400);
      return json({ library: await library.publish(body.files) });
    }
    if (route === "GET 1" && parts[0] === "parts") return json({ parts: await library.parts() });
    if (route === "PUT 3" && parts[0] === "parts") {
      await library.putPart(parts[1], parts[2], new Uint8Array(await request.arrayBuffer()));
      return json({ ok: true });
    }
    return notFound();
  }

  async function operator(request, url) {
    if (!sameSecret(bearer(request), operatorKey)) return json({ code: "not_operator", message: "운영자 키가 맞지 않습니다." }, 401);
    if (url.pathname === "/admin/shares" || url.pathname.startsWith("/admin/shares/")) return await operatorShares(request, url);
    if (url.pathname === "/admin/library" || url.pathname.startsWith("/admin/library/")) return await operatorLibrary(request, url);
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
      if (url.pathname === "/shares" || url.pathname.startsWith("/shares/")) return await memberShares(request, url);
      if (url.pathname === "/library" || url.pathname.startsWith("/library/")) return await memberLibrary(request, url);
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
      if (error instanceof ShareError || error instanceof LibraryError) return shareError(error);
      console.error(route, error);
      return json({ code: "server_error", message: "서버에 문제가 생겼습니다. 잠시 뒤 다시 해 주세요." }, 500);
    }
  };
}
