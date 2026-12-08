import assert from "node:assert/strict";
import test from "node:test";
import { costMicros } from "../src/pricing.mjs";

const usage = (over = {}) => ({ input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, ...over });

test("input and output are priced per million tokens, in millionths of a dollar", () => {
  // Claude Opus 5.5: $4 in, $20 out.
  assert.equal(costMicros("claude-opus-5-5", usage({ input_tokens: 1_000_000 })), 4_000_000);
  assert.equal(costMicros("claude-opus-5-5", usage({ output_tokens: 1_000 })), 20_000);
  // Claude Sonnet 5.5: $2 in, $10 out.
  assert.equal(costMicros("claude-sonnet-5-5", usage({ input_tokens: 500_000, output_tokens: 100_000 })), 2_000_000);
});

test("cache reads use the model's read price and writes 1.25x or 2x input", () => {
  // Opus 5.5 cache read $0.20.
  assert.equal(costMicros("claude-opus-5-5", usage({ cache_read_input_tokens: 1_000_000 })), 200_000);
  // A 5-minute write without a breakdown: 1.25 x $4.
  assert.equal(costMicros("claude-opus-5-5", usage({ cache_creation_input_tokens: 1_000_000 })), 5_000_000);
  // A 1-hour write: 2 x $4.
  const hour = usage({
    cache_creation_input_tokens: 1_000_000,
    cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 1_000_000 },
  });
  assert.equal(costMicros("claude-opus-5-5", hour), 8_000_000);
});

test("model names with dates or suffixes find their family, and fast mode doubles", () => {
  assert.equal(costMicros("claude-sonnet-5-5[1m]", usage({ input_tokens: 1_000_000 })), 2_000_000);
  assert.equal(costMicros("claude-haiku-4-5-20251001", usage({ input_tokens: 1_000_000 })), 1_000_000);
  assert.equal(costMicros("claude-opus-5-5", usage({ output_tokens: 1_000_000, speed: "fast" })), 40_000_000);
});

test("an unknown model is priced like the most expensive one, so the cap errs safe", () => {
  assert.equal(costMicros("claude-something-new", usage({ input_tokens: 1_000_000 })), 10_000_000);
  assert.equal(costMicros(undefined, usage({ output_tokens: 1_000_000 })), 50_000_000);
});

test("each web search costs one cent on top of the tokens", () => {
  assert.equal(costMicros("claude-opus-5-5", usage({ server_tool_use: { web_search_requests: 3 } })), 30_000);
});
