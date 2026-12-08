// AWS Lambda entry point (function URL, response streaming). The AWS SDK
// comes with the Lambda Node.js runtime, so nothing is bundled.
import { DeleteItemCommand, DynamoDBClient, GetItemCommand, PutItemCommand, ScanCommand, UpdateItemCommand } from "@aws-sdk/client-dynamodb";
import { GetParametersCommand, SSMClient } from "@aws-sdk/client-ssm";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { Accounts } from "./accounts.mjs";
import { requestFromUrlEvent } from "./adapters.mjs";
import { createApp } from "./app.mjs";
import { DynamoStore } from "./store-dynamo.mjs";

const COMMANDS = { GetItem: GetItemCommand, PutItem: PutItemCommand, DeleteItem: DeleteItemCommand, UpdateItem: UpdateItemCommand, Scan: ScanCommand };
const dynamo = new DynamoDBClient({});
const ssm = new SSMClient({});
const accounts = new Accounts({
  store: new DynamoStore({ table: process.env.TABLE_NAME, send: (name, input) => dynamo.send(new COMMANDS[name](input)) }),
});

// Secrets are read from Parameter Store and re-read every five minutes, so a
// replaced API key takes effect without a redeploy.
const SECRET_TTL_MS = 5 * 60 * 1000;
let cached;
async function currentApp() {
  if (cached && Date.now() - cached.at < SECRET_TTL_MS) return cached.app;
  const names = [process.env.ANTHROPIC_KEY_PARAM, process.env.OPERATOR_KEY_PARAM];
  const { Parameters = [] } = await ssm.send(new GetParametersCommand({ Names: names, WithDecryption: true }));
  const value = (name) => Parameters.find((parameter) => parameter.Name === name)?.Value;
  const app = createApp({ accounts, anthropicKey: value(names[0]), operatorKey: value(names[1]) });
  cached = { at: Date.now(), app };
  return app;
}

export const handler = awslambda.streamifyResponse(async (event, responseStream) => {
  const response = await (await currentApp())(requestFromUrlEvent(event));
  const stream = awslambda.HttpResponseStream.from(responseStream, {
    statusCode: response.status,
    headers: Object.fromEntries(response.headers),
  });
  if (response.body) await pipeline(Readable.fromWeb(response.body), stream);
  else stream.end();
});
