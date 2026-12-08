// Runs the gate on this computer, with members kept in memory. For trying the
// whole flow before anything is deployed.
//
//   PRELAB_GATE_OPERATOR_KEY=... PRELAB_GATE_UPSTREAM=http://127.0.0.1:9 node src/local.mjs
//
// PRELAB_GATE_UPSTREAM points Claude requests somewhere other than Anthropic
// (a fake server in tests). PRELAB_GATE_ANTHROPIC_KEY is only needed when it
// does point at Anthropic, and that costs money.
import { createServer } from "node:http";
import { Accounts } from "./accounts.mjs";
import { nodeHandler } from "./adapters.mjs";
import { createApp } from "./app.mjs";
import { MemoryBlobs } from "./blobs-memory.mjs";
import { MemoryStore } from "./store-memory.mjs";

const port = Number(process.env.PRELAB_GATE_PORT ?? 4793);
const operatorKey = process.env.PRELAB_GATE_OPERATOR_KEY;
if (!operatorKey) {
  console.error("PRELAB_GATE_OPERATOR_KEY is required.");
  process.exit(2);
}
const app = createApp({
  accounts: new Accounts({ store: new MemoryStore() }),
  blobs: new MemoryBlobs(),
  operatorKey,
  anthropicKey: process.env.PRELAB_GATE_ANTHROPIC_KEY ?? "not-set",
  upstream: process.env.PRELAB_GATE_UPSTREAM ?? "https://api.anthropic.com",
});
createServer(nodeHandler(app)).listen(port, "127.0.0.1", () => {
  console.log(`PreLab gate on http://127.0.0.1:${port}`);
});
