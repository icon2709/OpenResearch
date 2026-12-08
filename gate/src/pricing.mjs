// Dollars per million tokens. Cache writes are priced from `input`
// (1.25x for the 5-minute cache, 2x for the 1-hour cache).
const PRICES = {
  "claude-fable-5-2": { input: 8, output: 40, cacheRead: 0.2 },
  "claude-fable-5-1": { input: 10, output: 50, cacheRead: 0.25 },
  "claude-fable-5": { input: 10, output: 50, cacheRead: 1 },
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2 },
  "claude-opus-5": { input: 5, output: 25, cacheRead: 0.5 },
  "claude-opus-4-8": { input: 5, output: 25, cacheRead: 0.5 },
  "claude-opus-4-7": { input: 5, output: 25, cacheRead: 0.5 },
  "claude-opus-4-6": { input: 5, output: 25, cacheRead: 0.5 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1 },
  "claude-sonnet-5": { input: 2, output: 10, cacheRead: 0.2 },
  "claude-sonnet-4-6": { input: 3, output: 15, cacheRead: 0.3 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01, longPrompt: { over: 100_000, input: 0.5, output: 2.5 } },
  "claude-haiku-4-5": { input: 1, output: 5, cacheRead: 0.1 },
};

// A model this table does not know is charged at the highest price of
// every kind, so a new model can never slip under the monthly cap.
const UNKNOWN = Object.values(PRICES).reduce(
  (max, p) => ({
    input: Math.max(max.input, p.input),
    output: Math.max(max.output, p.output),
    cacheRead: Math.max(max.cacheRead, p.cacheRead),
  }),
  { input: 0, output: 0, cacheRead: 0 },
);

export function priceFor(model) {
  const name = String(model ?? "");
  let best;
  for (const key of Object.keys(PRICES)) {
    if ((name === key || name.startsWith(`${key}-`) || name.startsWith(`${key}[`) || name.startsWith(`${key}@`))
      && (!best || key.length > best.length)) best = key;
  }
  return best ? PRICES[best] : UNKNOWN;
}

// US-only processing, asked for per request or set as the workspace default,
// costs 1.1x on every token.
const US_ONLY = 1.1;

// $10 per 1,000 searches.
const WEB_SEARCH_MICROS = 10_000;

const count = (value) => (Number.isFinite(value) && value > 0 ? value : 0);

/** Cost of one reply in millionths of a dollar, rounded up. */
export function costMicros(model, usage = {}) {
  const price = priceFor(model);
  const input = count(usage.input_tokens);
  const output = count(usage.output_tokens);
  const read = count(usage.cache_read_input_tokens);
  const written = count(usage.cache_creation_input_tokens);
  const hour = count(usage.cache_creation?.ephemeral_1h_input_tokens);
  const fiveMinutes = usage.cache_creation ? count(usage.cache_creation.ephemeral_5m_input_tokens) : written;

  let inPrice = price.input;
  let outPrice = price.output;
  if (price.longPrompt && input + read + written > price.longPrompt.over) {
    inPrice = price.longPrompt.input;
    outPrice = price.longPrompt.output;
  }
  let total = input * inPrice + output * outPrice + read * price.cacheRead
    + fiveMinutes * inPrice * 1.25 + hour * inPrice * 2;
  if (usage.speed === "fast") total *= 2;
  if (usage.inference_geo === "us") total *= US_ONLY;
  total += count(usage.server_tool_use?.web_search_requests) * WEB_SEARCH_MICROS;
  return Math.ceil(total - 1e-6);
}

// The largest reply any model allows, for a request without max_tokens.
const LARGEST_OUTPUT = 128_000;
// Tokens Anthropic adds that are not in the request body: the tool-use system
// prompt (286 on Claude Opus 5.5) and message formatting, with room to spare.
const PROMPT_MARGIN_TOKENS = 4_096;
// What one server-tool use (a web search, a fetched page) can add to the
// input: its results, generously.
const TOKENS_PER_TOOL_RESULT = 100_000;

/**
 * The most a request can cost before Anthropic has answered it, in millionths
 * of a dollar. A prompt never holds more tokens than its bytes, and the dearest
 * way to send them is as a 1-hour cache write (2x input). The output is all of
 * max_tokens, and all of it may be US-only processing (1.1x). Held against the
 * cap before the request is sent.
 */
export function maxCostMicros({ model, bodyBytes = 0, maxTokens, fast = false, serverToolUses = 0 }) {
  const price = priceFor(model);
  const inPrice = Math.max(price.input, price.longPrompt?.input ?? 0);
  const outPrice = Math.max(price.output, price.longPrompt?.output ?? 0);
  const output = Number.isFinite(maxTokens) && maxTokens >= 0 ? maxTokens : LARGEST_OUTPUT;
  const uses = count(serverToolUses);
  const input = count(bodyBytes) + PROMPT_MARGIN_TOKENS;
  let total = input * inPrice * 2 + output * outPrice + uses * TOKENS_PER_TOOL_RESULT * inPrice;
  if (fast) total *= 2;
  // The workspace may default to US-only processing, which the request cannot see.
  total *= US_ONLY;
  total += uses * WEB_SEARCH_MICROS;
  return Math.ceil(total - 1e-6);
}
