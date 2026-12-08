import assert from "node:assert/strict";
import test from "node:test";
import { sharedLibraryState } from "../src/components/sharedLibraryView.ts";

const summary = { version: "v2", publishedAt: "2026-12-09T00:00:00.000Z", files: 556, papers: 183, bytes: 236_000_000 };
const job = (fields) => ({ kind: "receive", running: false, doneBytes: 0, totalBytes: 0, papers: null, error: null, ...fields });

test("nothing shows for someone who is neither the operator nor a member", () => {
  assert.deepEqual(sharedLibraryState({ role: "none", job: null }), { kind: "hidden" });
});

test("a member with an older or no copy receives the new library on its own", () => {
  assert.deepEqual(sharedLibraryState({ role: "member", remote: summary, received: null, error: null, job: null }), { kind: "receive" });
  assert.deepEqual(sharedLibraryState({ role: "member", remote: summary, received: "v1", error: null, job: null }), { kind: "receive" });
});

test("a member whose copy is current sees how many papers came from the operator", () => {
  assert.deepEqual(sharedLibraryState({ role: "member", remote: summary, received: "v2", error: null, job: null }), { kind: "current", papers: 183 });
});

test("a failed receive waits for the member to retry instead of looping", () => {
  const state = sharedLibraryState({ role: "member", remote: summary, received: "v1", error: null, job: job({ error: "끊겼습니다" }) });
  assert.deepEqual(state, { kind: "failed", message: "끊겼습니다", retry: true });
});

test("a member not approved yet or offline sees nothing about the library", () => {
  assert.deepEqual(sharedLibraryState({ role: "member", remote: null, received: null, error: "승인 대기 중입니다.", job: null }), { kind: "hidden" });
});

test("progress is shown in whole percent while a job runs", () => {
  const running = job({ running: true, doneBytes: 50, totalBytes: 200 });
  assert.deepEqual(sharedLibraryState({ role: "member", remote: summary, received: null, error: null, job: running }), { kind: "running", job: "receive", percent: 25 });
  const nothingToSend = job({ kind: "send", running: true });
  assert.deepEqual(sharedLibraryState({ role: "operator", sent: summary, error: null, job: nothingToSend }), { kind: "running", job: "send", percent: 0 });
});

test("the operator sees what was last sent, or that nothing was, with the send button", () => {
  assert.deepEqual(sharedLibraryState({ role: "operator", sent: null, error: null, job: null }), { kind: "send", sent: null });
  assert.deepEqual(sharedLibraryState({ role: "operator", sent: summary, error: null, job: null }), { kind: "send", sent: summary });
  assert.deepEqual(
    sharedLibraryState({ role: "operator", sent: summary, error: null, job: job({ kind: "send", error: "서버에 연결하지 못했습니다." }) }),
    { kind: "failed", message: "서버에 연결하지 못했습니다.", retry: true },
  );
  assert.deepEqual(sharedLibraryState({ role: "operator", sent: null, error: "운영자 키가 맞지 않습니다.", job: null }), {
    kind: "failed",
    message: "운영자 키가 맞지 않습니다.",
    retry: false,
  });
});
