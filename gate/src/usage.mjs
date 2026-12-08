/** Reads the token usage out of a streamed Messages reply as it passes through. */
export class SseUsage {
  #decoder = new TextDecoder();
  #pending = "";
  model = undefined;
  usage = {};
  #started = false;
  #delta = false;
  #stopped = false;
  #failed = false;

  /** Whether the stream ran to message_stop with its final usage and no error. */
  get complete() {
    return this.#started && this.#delta && this.#stopped && !this.#failed;
  }

  push(bytes) {
    this.#pending += this.#decoder.decode(bytes, { stream: true });
    this.#drain();
  }

  finish() {
    this.#pending += this.#decoder.decode();
    this.#pending += "\n\n";
    this.#drain();
  }

  #drain() {
    this.#pending = this.#pending.replace(/\r\n/g, "\n");
    let end;
    while ((end = this.#pending.indexOf("\n\n")) !== -1) {
      const block = this.#pending.slice(0, end);
      this.#pending = this.#pending.slice(end + 2);
      const data = block.split("\n").filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trimStart()).join("\n");
      if (data) this.#read(data);
    }
  }

  #read(data) {
    let event;
    try {
      event = JSON.parse(data);
    } catch {
      return;
    }
    if (event?.type === "message_start") {
      this.#started = true;
      this.model = event.message?.model ?? this.model;
      Object.assign(this.usage, event.message?.usage ?? {});
    } else if (event?.type === "message_delta" && event.usage) {
      this.#delta = true;
      Object.assign(this.usage, event.usage);
    } else if (event?.type === "message_stop") {
      this.#stopped = true;
    } else if (event?.type === "error") {
      this.#failed = true;
    }
  }
}
