import assert from "node:assert/strict";
import test from "node:test";
import { formatUsd, signupProblem, statusTone, capFromInput } from "../src/components/memberView.ts";

test("costs in millionths of a dollar read as dollars and cents, rounded up", () => {
  assert.equal(formatUsd(0), "$0.00");
  assert.equal(formatUsd(50_000_000), "$50.00");
  assert.equal(formatUsd(1_234_567), "$1.24");
  assert.equal(formatUsd(1), "$0.01");
  assert.equal(formatUsd(undefined), "$0.00");
});

test("sign-up says which field to fix before anything is sent", () => {
  const ok = { name: "송박사", email: "song@example.org", password: "correct horse 9", confirm: "correct horse 9" };
  assert.equal(signupProblem(ok), null);
  assert.equal(signupProblem({ ...ok, name: " " }), "name");
  assert.equal(signupProblem({ ...ok, email: "song" }), "email");
  assert.equal(signupProblem({ ...ok, password: "short", confirm: "short" }), "password");
  assert.equal(signupProblem({ ...ok, confirm: "different 99" }), "confirm");
});

test("each approval state gets its own badge colour", () => {
  assert.equal(statusTone("approved"), "success");
  assert.equal(statusTone("pending"), "warning");
  assert.equal(statusTone("suspended"), "error");
  assert.equal(statusTone("rejected"), "error");
  assert.equal(statusTone("anything else"), "default");
});

test("the cap field takes plain dollar amounts only", () => {
  assert.equal(capFromInput("50"), 50);
  assert.equal(capFromInput(" 12.5 "), 12.5);
  assert.equal(capFromInput("0"), 0);
  assert.equal(capFromInput("-3"), null);
  assert.equal(capFromInput(""), null);
  assert.equal(capFromInput("오십"), null);
});
