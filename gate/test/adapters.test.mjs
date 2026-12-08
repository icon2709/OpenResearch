import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import { nodeHandler, requestFromUrlEvent } from "../src/adapters.mjs";

test("a Lambda function URL event becomes the same request the app sees locally", async () => {
  const request = requestFromUrlEvent({
    rawPath: "/v1/messages",
    rawQueryString: "beta=true",
    headers: { authorization: "Bearer plm_x", "content-type": "application/json", host: "abc.lambda-url.ap-northeast-2.on.aws" },
    requestContext: { domainName: "abc.lambda-url.ap-northeast-2.on.aws", http: { method: "POST" } },
    body: Buffer.from('{"model":"m"}').toString("base64"),
    isBase64Encoded: true,
  });
  assert.equal(request.method, "POST");
  assert.equal(request.url, "https://abc.lambda-url.ap-northeast-2.on.aws/v1/messages?beta=true");
  assert.equal(request.headers.get("authorization"), "Bearer plm_x");
  assert.deepEqual(await request.json(), { model: "m" });

  const plain = requestFromUrlEvent({
    rawPath: "/me",
    headers: {},
    requestContext: { domainName: "g.test", http: { method: "GET" } },
  });
  assert.equal(plain.url, "https://g.test/me");
  assert.equal(plain.body, null);
});

test("the local server passes bodies in and streams replies out chunk by chunk", async (t) => {
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const app = async (request) => {
    const asked = await request.text();
    const body = new ReadableStream({
      async start(controller) {
        controller.enqueue(new TextEncoder().encode(`first:${asked}\n`));
        await gate;
        controller.enqueue(new TextEncoder().encode("second\n"));
        controller.close();
      },
    });
    return new Response(body, { status: 201, headers: { "content-type": "text/event-stream" } });
  };
  const server = createServer(nodeHandler(app));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());

  const response = await fetch(`http://127.0.0.1:${server.address().port}/x`, { method: "POST", body: "hi" });
  assert.equal(response.status, 201);
  assert.equal(response.headers.get("content-type"), "text/event-stream");
  const reader = response.body.getReader();
  const first = new TextDecoder().decode((await reader.read()).value);
  assert.equal(first, "first:hi\n"); // arrived before the reply was finished
  release();
  let rest = "";
  for (let part = await reader.read(); !part.done; part = await reader.read()) rest += new TextDecoder().decode(part.value);
  assert.equal(rest, "second\n");
});
