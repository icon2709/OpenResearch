import assert from "node:assert/strict";
import test from "node:test";
import { costMicros, maxCostMicros } from "../src/pricing.mjs";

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

// Tokens Anthropic adds that are not in the body: the tool-use system prompt
// (286 on Opus 5.5) and message formatting, with room to spare.
const MARGIN = 4_096;
// US-only processing (set per request or as the workspace default) costs 1.1x.
const geo = (micros) => Math.ceil(micros * 1.1 - 1e-6);

test("US-only processing costs 1.1x", () => {
  assert.equal(costMicros("claude-opus-5-5", usage({ input_tokens: 1_000_000, inference_geo: "us" })), 4_400_000);
  assert.equal(costMicros("claude-opus-5-5", usage({ input_tokens: 1_000_000, inference_geo: "global" })), 4_000_000);
});

test("the most a request can cost counts every body byte as a token written to the 1-hour cache, plus all of max_tokens", () => {
  // Opus 5.5: (1000 bytes + margin) x $4 x 2 + 100 out x $20.
  assert.equal(maxCostMicros({ model: "claude-opus-5-5", bodyBytes: 1000, maxTokens: 100 }), geo((1000 + MARGIN) * 8 + 2_000));
  assert.equal(maxCostMicros({ model: "claude-opus-5-5", bodyBytes: 1000, maxTokens: 100, fast: true }), geo(2 * ((1000 + MARGIN) * 8 + 2_000)));
  // Without max_tokens the largest output any model allows is assumed.
  assert.equal(maxCostMicros({ model: "claude-opus-5-5", bodyBytes: 0 }), geo(MARGIN * 8 + 128_000 * 20));
  // An unknown model is held at the highest prices.
  assert.equal(maxCostMicros({ model: "new-model", bodyBytes: 1000, maxTokens: 100 }), geo((1000 + MARGIN) * 10 * 2 + 100 * 50));
});

test("server tools add their per-use fee and the input their results bring", () => {
  // Each use: one cent plus 100,000 result tokens at the input price ($4).
  assert.equal(maxCostMicros({ model: "claude-opus-5-5", bodyBytes: 0, maxTokens: 0, serverToolUses: 2 }), geo(MARGIN * 8 + 2 * 400_000) + 2 * 10_000);
});

test("the long-prompt price is used when it is the higher one", () => {
  // Haiku 5.5: $0.5 in and $2.5 out over 100K prompt tokens.
  assert.equal(maxCostMicros({ model: "claude-haiku-5-5", bodyBytes: 1000, maxTokens: 1000 }), geo((1000 + MARGIN) * 0.5 * 2 + 1000 * 2.5));
});

test("the held amount is never below what the reply can really cost", () => {
  const bodyBytes = 40_000; // a prompt can never hold more tokens than bytes
  const held = maxCostMicros({ model: "claude-opus-5-5", bodyBytes, maxTokens: 2_000 });
  const worst = costMicros("claude-opus-5-5", usage({
    input_tokens: 0,
    cache_creation_input_tokens: bodyBytes,
    cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: bodyBytes },
    output_tokens: 2_000,
    inference_geo: "us",
  }));
  assert.ok(held >= worst, `${held} < ${worst}`);
});
