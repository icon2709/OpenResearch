import assert from "node:assert/strict";
import test from "node:test";
import { AUTO_INSTALL_AGENT, finishHarness, shouldAutoInstall, canContinue } from "../src/components/onboardingGate.ts";

const harness = (id, over = {}) => ({
  id,
  installed: false,
  installBroken: false,
  agentReady: false,
  catalogPending: false,
  ...over,
});

test("PreLab never downloads an agent on its own", () => {
  assert.equal(AUTO_INSTALL_AGENT, false);
  const nothingInstalled = [harness("claude-code"), harness("codex"), harness("opencode")];
  assert.equal(shouldAutoInstall(nothingInstalled, false), false);
});

test("with Git ready, the first step continues even with no AI tool", () => {
  const nothing = [harness("claude-code"), harness("opencode")];
  assert.equal(canContinue({ harnesses: nothing, preferred: null, gitReady: true, checking: false }), true);
  // Git is still required, and a check in flight still holds the button.
  assert.equal(canContinue({ harnesses: nothing, preferred: null, gitReady: false, checking: false }), false);
  assert.equal(canContinue({ harnesses: nothing, preferred: null, gitReady: true, checking: true }), false);
  // A tool whose detection is still running is inconclusive, not missing.
  const pending = [harness("claude-code", { catalogPending: true })];
  assert.equal(canContinue({ harnesses: pending, preferred: null, gitReady: true, checking: false }), false);
});

test("a ready tool still has to be picked before continuing", () => {
  const ready = [harness("claude-code", { installed: true, agentReady: true })];
  assert.equal(canContinue({ harnesses: ready, preferred: null, gitReady: true, checking: false }), false);
  assert.equal(canContinue({ harnesses: ready, preferred: "claude-code", gitReady: true, checking: false }), true);
});

test("finishing uses the picked ready tool, else the first listed one", () => {
  const ready = [harness("claude-code"), harness("codex", { installed: true, agentReady: true })];
  assert.equal(finishHarness(ready, "codex")?.id, "codex");
  // Nothing ready: the first tool is remembered so chat can offer to set it up later.
  const nothing = [harness("claude-code"), harness("opencode")];
  assert.equal(finishHarness(nothing, null)?.id, "claude-code");
  assert.equal(finishHarness([], null), undefined);
});
