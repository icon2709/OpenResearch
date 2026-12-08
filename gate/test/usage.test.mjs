import assert from "node:assert/strict";
import test from "node:test";
import { SseUsage } from "../src/usage.mjs";

const event = (name, data) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;

test("streamed usage comes from message_start and the last message_delta, across chunk splits", () => {
  const stream = [
    event("message_start", { type: "message_start", message: { model: "claude-opus-5-5", usage: { input_tokens: 10, cache_read_input_tokens: 90, output_tokens: 1 } } }),
    event("content_block_delta", { type: "content_block_delta", delta: { type: "text_delta", text: "안녕" } }),
    event("message_delta", { type: "message_delta", usage: { output_tokens: 40 } }),
    event("message_delta", { type: "message_delta", usage: { output_tokens: 75 } }),
    event("message_stop", { type: "message_stop" }),
  ].join("");
  const reader = new SseUsage();
  const bytes = new TextEncoder().encode(stream);
  // Split mid-event and mid-character.
  for (const cut of [[0, 37], [37, 120], [120, bytes.length]]) reader.push(bytes.slice(...cut));
  assert.equal(reader.model, "claude-opus-5-5");
  assert.deepEqual(reader.usage, { input_tokens: 10, cache_read_input_tokens: 90, output_tokens: 75 });
});

test("a message_delta that repeats input counts does not lose them", () => {
  const reader = new SseUsage();
  reader.push(new TextEncoder().encode(
    event("message_start", { type: "message_start", message: { model: "m", usage: { input_tokens: 5, output_tokens: 1 } } })
    + event("message_delta", { type: "message_delta", usage: { input_tokens: 5, cache_creation_input_tokens: 7, output_tokens: 9 } }),
  ));
  assert.deepEqual(reader.usage, { input_tokens: 5, cache_creation_input_tokens: 7, output_tokens: 9 });
});

test("a stream counts as complete only with its final usage, message_stop and no error", () => {
  const read = (...events) => {
    const reader = new SseUsage();
    reader.push(new TextEncoder().encode(events.map(([name, data]) => event(name, data)).join("")));
    reader.finish();
    return reader.complete;
  };
  const start = ["message_start", { type: "message_start", message: { model: "m", usage: { input_tokens: 1 } } }];
  const delta = ["message_delta", { type: "message_delta", usage: { output_tokens: 2 } }];
  const stop = ["message_stop", { type: "message_stop" }];
  assert.equal(read(start, delta, stop), true);
  assert.equal(read(start, delta), false);
  assert.equal(read(start, stop), false);
  assert.equal(read(start, delta, ["error", { type: "error", error: { type: "overloaded_error" } }], stop), false);
});
