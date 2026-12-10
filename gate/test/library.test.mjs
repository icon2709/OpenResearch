import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { Accounts } from "../src/accounts.mjs";
import { createApp } from "../src/app.mjs";
import { MemoryBlobs } from "../src/blobs-memory.mjs";
import { libraryPath, PART_BYTES } from "../src/library.mjs";
import { MemoryStore } from "../src/store-memory.mjs";

const OPERATOR_KEY = "op_test_operator_key_0123456789";
const ID = "00700a5d90a96188";

async function setup() {
  const accounts = new Accounts({ store: new MemoryStore() });
  const blobs = new MemoryBlobs();
  const app = createApp({ accounts, blobs, operatorKey: OPERATOR_KEY, anthropicKey: "sk-ant-test", fetch: async () => new Response("{}") });
  const call = (method, path, { token, body, raw } = {}) => app(new Request(`https://gate.test${path}`, {
    method,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { "content-type": "application/json" } : {}) },
    body: raw ?? (body ? JSON.stringify(body) : undefined),
  }));
  return { blobs, call };
}

async function member(env, { approve = true } = {}) {
  const { member } = await (await env.call("POST", "/signup", { body: { name: "송박사", email: "song@example.org", password: "correct horse 9" } })).json();
  const { token } = await (await env.call("POST", "/login", { body: { email: "song@example.org", password: "correct horse 9" } })).json();
  if (approve) await env.call("POST", `/admin/members/${member.id}`, { token: OPERATOR_KEY, body: { action: "approve" } });
  return { id: member.id, token };
}

const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const text = (value) => new TextEncoder().encode(value);

/** Publishes files ({path: bytes}) the way PreLab does: parts first, then the list. */
async function publish(env, files) {
  const list = [];
  for (const [path, bytes] of Object.entries(files)) {
    const hash = sha(bytes);
    list.push({ path, sha: hash, size: bytes.byteLength });
    for (let n = 0; n * PART_BYTES < Math.max(bytes.byteLength, 1); n += 1) {
      const put = await env.call("PUT", `/admin/library/parts/${hash}/${n}`, { token: OPERATOR_KEY, raw: bytes.slice(n * PART_BYTES, (n + 1) * PART_BYTES) });
      assert.equal(put.status, 200, await put.clone().text());
    }
  }
  return env.call("POST", "/admin/library", { token: OPERATOR_KEY, body: { files: list } });
}

test("only the catalog, papers, study details and page text may be published", () => {
  assert.equal(libraryPath("library.json"), "library.json");
  assert.equal(libraryPath(`papers/${ID}.pdf`), `papers/${ID}.pdf`);
  assert.equal(libraryPath(`details/${ID}.json`), `details/${ID}.json`);
  assert.equal(libraryPath(`text/${ID}.json`), `text/${ID}.json`);
  for (const bad of [`text_before_ocr/${ID}.json`, `papers/${ID}.json`, "papers/../library.json", `papers/${ID.toUpperCase()}.pdf`, "확인_순서.md", "", undefined]) {
    assert.equal(libraryPath(bad), undefined, String(bad));
  }
});

test("an approved member gets the published library, part by part", async () => {
  const env = await setup();
  const song = await member(env);
  const big = new Uint8Array(PART_BYTES + 10).map((_, i) => i % 251);
  const catalog = text(JSON.stringify({ papers: [{ id: ID }] }));
  const published = await publish(env, { "library.json": catalog, [`papers/${ID}.pdf`]: big, [`text/${ID}.json`]: text("{\"pages\":[]}") });
  assert.equal(published.status, 200, await published.clone().text());
  const { library: summary } = await published.json();
  assert.equal(summary.papers, 1);
  assert.match(summary.publishedAt, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  assert.equal(summary.files, 3);
  assert.equal(summary.bytes, catalog.byteLength + big.byteLength + 12);

  const { library } = await (await env.call("GET", "/library", { token: song.token })).json();
  assert.equal(library.version, summary.version);
  const paper = library.files.find((file) => file.path === `papers/${ID}.pdf`);
  assert.deepEqual(paper, { path: `papers/${ID}.pdf`, sha: sha(big), size: big.byteLength });

  const parts = [];
  for (let n = 0; n < 2; n += 1) {
    const reply = await env.call("GET", `/library/parts/${paper.sha}/${n}`, { token: song.token });
    assert.equal(reply.status, 200);
    assert.equal(reply.headers.get("cache-control"), "private, no-store");
    parts.push(new Uint8Array(await reply.arrayBuffer()));
  }
  assert.equal(sha(Buffer.concat(parts)), paper.sha);
  assert.equal((await env.call("GET", `/library/parts/${paper.sha}/2`, { token: song.token })).status, 404);
});

test("the library is closed to members not yet approved and to members' tokens on operator routes", async () => {
  const env = await setup();
  await publish(env, { "library.json": text("{\"papers\":[]}") });
  const waiting = await member(env, { approve: false });
  assert.equal((await env.call("GET", "/library", { token: waiting.token })).status, 403);
  assert.equal((await env.call("GET", "/library")).status, 401);
  assert.equal((await env.call("GET", "/admin/library", { token: waiting.token })).status, 401);
  assert.equal((await env.call("PUT", `/admin/library/parts/${sha(text("x"))}/0`, { token: waiting.token, raw: text("x") })).status, 401);
});

test("before anything is published a member gets no library", async () => {
  const env = await setup();
  const song = await member(env);
  assert.deepEqual(await (await env.call("GET", "/library", { token: song.token })).json(), { library: null });
  assert.deepEqual(await (await env.call("GET", "/admin/library", { token: OPERATOR_KEY })).json(), { library: null });
});

test("publishing refuses missing parts, odd paths and a library without its catalog", async () => {
  const env = await setup();
  const pdf = text("%PDF-1.4 tiny");
  const missing = await env.call("POST", "/admin/library", {
    token: OPERATOR_KEY,
    body: { files: [{ path: "library.json", sha: sha(text("{}")), size: 2 }] },
  });
  assert.equal(missing.status, 409);
  assert.equal((await missing.json()).code, "missing");

  const odd = await publish(env, { "library.json": text("{}"), "text_before_ocr/x.json": pdf });
  assert.equal(odd.status, 400);
  assert.equal((await odd.json()).code, "bad_path");

  const noCatalog = await publish(env, { [`papers/${ID}.pdf`]: pdf });
  assert.equal(noCatalog.status, 400);
  assert.equal((await noCatalog.json()).code, "no_catalog");

  const tooBig = await env.call("PUT", `/admin/library/parts/${sha(pdf)}/0`, { token: OPERATOR_KEY, raw: new Uint8Array(PART_BYTES + 1) });
  assert.equal(tooBig.status, 400);
  assert.equal((await env.call("PUT", "/admin/library/parts/not-a-hash/0", { token: OPERATOR_KEY, raw: pdf })).status, 400);
});

test("a new publish keeps unchanged parts and drops the ones no longer listed", async () => {
  const env = await setup();
  const song = await member(env);
  const first = text("first paper");
  const second = text("second paper");
  await publish(env, { "library.json": text("{\"v\":1}"), [`papers/${ID}.pdf`]: first });
  const { parts: stored } = await (await env.call("GET", "/admin/library/parts", { token: OPERATOR_KEY })).json();
  assert.ok(stored.includes(`${sha(first)}/0`));

  const other = "1111111111111111";
  const again = await publish(env, { "library.json": text("{\"v\":2}"), [`papers/${other}.pdf`]: second });
  assert.equal(again.status, 200);
  const { parts } = await (await env.call("GET", "/admin/library/parts", { token: OPERATOR_KEY })).json();
  assert.ok(!parts.includes(`${sha(first)}/0`), "old paper dropped");
  assert.ok(!parts.includes(`${sha(text("{\"v\":1}"))}/0`), "old catalog dropped");
  assert.ok(parts.includes(`${sha(second)}/0`));
  assert.equal((await env.call("GET", `/library/parts/${sha(first)}/0`, { token: song.token })).status, 404);
});
