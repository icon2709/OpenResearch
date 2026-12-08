import assert from "node:assert/strict";
import test from "node:test";
import { Accounts } from "../src/accounts.mjs";
import { createApp } from "../src/app.mjs";
import { MemoryBlobs } from "../src/blobs-memory.mjs";
import { MemoryStore } from "../src/store-memory.mjs";

const OPERATOR_KEY = "op_test_operator_key_0123456789";
const PROJECT = "proj-1";

async function setup() {
  const accounts = new Accounts({ store: new MemoryStore() });
  const blobs = new MemoryBlobs();
  const app = createApp({ accounts, blobs, operatorKey: OPERATOR_KEY, anthropicKey: "sk-ant-test", fetch: async () => new Response("{}") });
  const call = (method, path, { token, body, raw } = {}) => app(new Request(`https://gate.test${path}`, {
    method,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { "content-type": "application/json" } : {}) },
    body: raw ?? (body ? JSON.stringify(body) : undefined),
  }));
  return { accounts, blobs, call };
}

async function member(env, { approve = true, email = "song@example.org", name = "송박사" } = {}) {
  const { member } = await (await env.call("POST", "/signup", { body: { name, email, password: "correct horse 9" } })).json();
  const { token } = await (await env.call("POST", "/login", { body: { email, password: "correct horse 9" } })).json();
  if (approve) await env.call("POST", `/admin/members/${member.id}`, { token: OPERATOR_KEY, body: { action: "approve" } });
  return { id: member.id, token };
}

const bytes = (text) => new TextEncoder().encode(text);

/** Shares files ({path: text}) the way PreLab does: start, one PUT per file, done. */
async function share(env, token, files, { title = "EMS 연구", skipped = [], project = PROJECT } = {}) {
  const list = Object.entries(files).map(([path, text]) => ({ path, size: bytes(text).byteLength }));
  const started = await env.call("POST", `/shares/${project}`, { token, body: { title, files: list, skipped } });
  assert.equal(started.status, 201, await started.clone().text());
  const { version } = await started.json();
  for (const [path, text] of Object.entries(files)) {
    const put = await env.call("PUT", `/shares/${project}/${version}/file?path=${encodeURIComponent(path)}`, { token, raw: bytes(text) });
    assert.equal(put.status, 200, path);
  }
  const done = await env.call("POST", `/shares/${project}/${version}/done`, { token });
  assert.equal(done.status, 200, await done.clone().text());
  return version;
}

test("a member's shared study can be listed and read by the operator", async () => {
  const env = await setup();
  const song = await member(env);
  await share(env, song.token, { "40-plan.md": "# 연구 계획\n표본 45명", "sim/n45/summary.json": "{\"n\":45}" }, {
    skipped: [{ path: "data/raw.csv", reason: "data" }],
  });

  assert.equal((await env.call("GET", "/admin/shares", { token: song.token })).status, 401);
  const { shares } = await (await env.call("GET", "/admin/shares", { token: OPERATOR_KEY })).json();
  assert.equal(shares.length, 1);
  assert.equal(shares[0].memberName, "송박사");
  assert.equal(shares[0].memberId, song.id);
  assert.equal(shares[0].projectKey, PROJECT);
  assert.equal(shares[0].title, "EMS 연구");
  assert.equal(shares[0].fileCount, 2);
  assert.ok(shares[0].sharedAt);

  const detail = await (await env.call("GET", `/admin/shares/${song.id}/${PROJECT}`, { token: OPERATOR_KEY })).json();
  assert.deepEqual(detail.share.files.map((f) => f.path), ["40-plan.md", "sim/n45/summary.json"]);
  assert.deepEqual(detail.share.skipped, [{ path: "data/raw.csv", reason: "data" }]);

  const file = await env.call("GET", `/admin/shares/${song.id}/${PROJECT}/file?path=40-plan.md`, { token: OPERATOR_KEY });
  assert.equal(file.status, 200);
  assert.match(file.headers.get("content-type"), /text\/markdown/);
  assert.equal(await file.text(), "# 연구 계획\n표본 45명");

  const mine = await (await env.call("GET", "/shares", { token: song.token })).json();
  assert.deepEqual(mine.shares.map((s) => [s.projectKey, s.fileCount]), [[PROJECT, 2]]);
});

test("only an approved member can share, and only their own shares", async () => {
  const env = await setup();
  const pending = await member(env, { approve: false });
  const refused = await env.call("POST", `/shares/${PROJECT}`, { token: pending.token, body: { title: "x", files: [] } });
  assert.equal(refused.status, 403);
  assert.equal((await env.call("POST", `/shares/${PROJECT}`, { body: { title: "x", files: [] } })).status, 401);

  const song = await member(env, { email: "a@example.org" });
  const other = await member(env, { email: "b@example.org", name: "다른 사람" });
  await share(env, song.token, { "00-brief.md": "질문" });
  const theirs = await (await env.call("GET", "/shares", { token: other.token })).json();
  assert.deepEqual(theirs.shares, []);
  // Another member cannot finish or remove someone else's share: keys are per member.
  assert.equal((await env.call("DELETE", `/shares/${PROJECT}`, { token: other.token })).status, 200);
  const { shares } = await (await env.call("GET", "/admin/shares", { token: OPERATOR_KEY })).json();
  assert.equal(shares.length, 1);
});

test("paths outside the shared part of the study, and oversized shares, are refused", async () => {
  const env = await setup();
  const song = await member(env);
  const start = (files) => env.call("POST", `/shares/${PROJECT}`, { token: song.token, body: { title: "x", files } });
  for (const path of ["../secret.txt", "/etc/passwd", "a/../../b", "data/raw.csv", "refs/raw/kci.json", ".hidden/x", "a\\b", "", "sim//x"]) {
    const response = await start([{ path, size: 1 }]);
    assert.equal(response.status, 400, path);
  }
  assert.equal((await start([{ path: "big.pdf", size: 4 * 1024 * 1024 + 1 }])).status, 400);
  assert.equal((await start(Array.from({ length: 301 }, (_, i) => ({ path: `f${i}.md`, size: 1 })))).status, 400);
  assert.equal((await start(Array.from({ length: 13 }, (_, i) => ({ path: `f${i}.pdf`, size: 4 * 1024 * 1024 })))).status, 400);
  assert.equal((await start([{ path: "a.md", size: 1 }, { path: "a.md", size: 1 }])).status, 400);
  assert.equal((await env.call("POST", "/shares/bad key!", { token: song.token, body: { title: "x", files: [] } })).status, 404);
  assert.equal((await env.call("POST", "/shares/%E0%A4%A", { token: song.token, body: { title: "x", files: [] } })).status, 404);
  assert.equal((await env.call("GET", "/admin/shares/%E0%A4%A/x", { token: OPERATOR_KEY })).status, 404);
});

test("uploads must match the list, and an unfinished share changes nothing", async () => {
  const env = await setup();
  const song = await member(env);
  await share(env, song.token, { "40-plan.md": "첫 계획" });

  const started = await env.call("POST", `/shares/${PROJECT}`, {
    token: song.token,
    body: { title: "EMS 연구", files: [{ path: "40-plan.md", size: 3 }, { path: "50-log.md", size: 2 }] },
  });
  const { version } = await started.json();
  const put = (path, raw) => env.call("PUT", `/shares/${PROJECT}/${version}/file?path=${encodeURIComponent(path)}`, { token: song.token, raw });
  assert.equal((await put("other.md", bytes("x"))).status, 400);
  assert.equal((await put("40-plan.md", bytes("too long"))).status, 400);
  assert.equal((await put("40-plan.md", bytes("새것"))).status, 400); // 6 bytes, listed as 3
  assert.equal((await put("40-plan.md", bytes("새"))).status, 200);
  const early = await env.call("POST", `/shares/${PROJECT}/${version}/done`, { token: song.token });
  assert.equal(early.status, 409);
  assert.match((await early.json()).message, /50-log\.md/);

  const still = await env.call("GET", `/admin/shares/${song.id}/${PROJECT}/file?path=40-plan.md`, { token: OPERATOR_KEY });
  assert.equal(await still.text(), "첫 계획");
  assert.equal((await env.call("POST", `/shares/${PROJECT}/not-a-version/done`, { token: song.token })).status, 404);
});

test("sharing again replaces the snapshot, and stopping removes it", async () => {
  const env = await setup();
  const song = await member(env);
  const first = await share(env, song.token, { "40-plan.md": "첫 계획", "old.md": "지울 것" });
  const second = await share(env, song.token, { "40-plan.md": "새 계획" });
  assert.notEqual(first, second);

  const detail = await (await env.call("GET", `/admin/shares/${song.id}/${PROJECT}`, { token: OPERATOR_KEY })).json();
  assert.deepEqual(detail.share.files.map((f) => f.path), ["40-plan.md"]);
  assert.equal(await (await env.call("GET", `/admin/shares/${song.id}/${PROJECT}/file?path=40-plan.md`, { token: OPERATOR_KEY })).text(), "새 계획");
  assert.equal((await env.call("GET", `/admin/shares/${song.id}/${PROJECT}/file?path=old.md`, { token: OPERATOR_KEY })).status, 404);
  assert.deepEqual([...env.blobs.items.keys()].filter((key) => key.includes(first)), []);

  assert.equal((await env.call("DELETE", `/shares/${PROJECT}`, { token: song.token })).status, 200);
  assert.deepEqual((await (await env.call("GET", "/admin/shares", { token: OPERATOR_KEY })).json()).shares, []);
  assert.equal((await env.call("GET", `/admin/shares/${song.id}/${PROJECT}`, { token: OPERATOR_KEY })).status, 404);
  assert.equal(env.blobs.items.size, 0);
});

test("files that a browser could run are sent as downloads", async () => {
  const env = await setup();
  const song = await member(env);
  await share(env, song.token, { "fig.svg": "<svg/>", "page.html": "<p>x</p>", "plan.docx": "PK" });
  const get = (path) => env.call("GET", `/admin/shares/${song.id}/${PROJECT}/file?path=${path}`, { token: OPERATOR_KEY });
  for (const path of ["fig.svg", "page.html", "plan.docx"]) {
    assert.match((await get(path)).headers.get("content-disposition") ?? "", /attachment/, path);
  }
  assert.equal((await get("fig.svg")).headers.get("x-content-type-options"), "nosniff");
});
