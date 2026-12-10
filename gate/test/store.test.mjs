import assert from "node:assert/strict";
import test from "node:test";
import { DynamoStore } from "../src/store-dynamo.mjs";
import { MemoryStore } from "../src/store-memory.mjs";

// A stand-in for DynamoDB that follows the real request and reply shapes
// for the five calls the store makes.
function fakeDynamo() {
  const table = new Map();
  const conditionFailed = () => Object.assign(new Error("The conditional request failed"), { name: "ConditionalCheckFailedException" });
  return async (command, input) => {
    assert.equal(input.TableName, "prelab-gate");
    const key = input.Key?.pk.S ?? input.Item?.pk.S;
    switch (command) {
      case "GetItem":
        return table.has(key) ? { Item: structuredClone(table.get(key)) } : {};
      case "PutItem":
        if (input.ConditionExpression === "attribute_not_exists(pk)" && table.has(key)) throw conditionFailed();
        table.set(key, structuredClone(input.Item));
        return {};
      case "DeleteItem":
        table.delete(key);
        return {};
      case "UpdateItem": {
        assert.match(input.UpdateExpression, /^ADD #field :amount$/);
        const field = input.ExpressionAttributeNames["#field"];
        const item = table.get(key) ?? { pk: { S: key } };
        const current = Number(item[field]?.N ?? 0);
        if (input.ConditionExpression) {
          assert.equal(input.ConditionExpression, "attribute_not_exists(#field) OR #field <= :room");
          const room = Number(input.ExpressionAttributeValues[":room"].N);
          if (item[field] !== undefined && current > room) throw conditionFailed();
        }
        const next = current + Number(input.ExpressionAttributeValues[":amount"].N);
        item[field] = { N: String(next) };
        table.set(key, item);
        return { Attributes: { [field]: { N: String(next) } } };
      }
      case "Scan": {
        const prefix = input.ExpressionAttributeValues[":prefix"].S;
        const items = [...table.values()].filter((item) => item.pk.S.startsWith(prefix));
        // Hand back one item a page to prove the store follows pages.
        const start = input.ExclusiveStartKey ? items.findIndex((item) => item.pk.S === input.ExclusiveStartKey.pk.S) + 1 : 0;
        const page = items.slice(start, start + 1);
        return { Items: structuredClone(page), ...(start + 1 < items.length ? { LastEvaluatedKey: { pk: page[0].pk } } : {}) };
      }
      default:
        throw new Error(`unexpected ${command}`);
    }
  };
}

for (const [name, make] of [["memory", () => new MemoryStore()], ["dynamo", () => new DynamoStore({ table: "prelab-gate", send: fakeDynamo() })]]) {
  test(`${name} store: get, put, create-once, delete, add and list`, async () => {
    const store = make();
    assert.equal(await store.get("member#1"), undefined);
    await store.put("member#1", { id: "1", name: "송박사", capMicros: 50_000_000 });
    assert.deepEqual(await store.get("member#1"), { id: "1", name: "송박사", capMicros: 50_000_000 });

    assert.equal(await store.create("email#a@b.c", { memberId: "1" }), true);
    assert.equal(await store.create("email#a@b.c", { memberId: "2" }), false);
    assert.deepEqual(await store.get("email#a@b.c"), { memberId: "1" });

    assert.equal(await store.add("usage#1#2026-12", "micros", 5), 5);
    assert.equal(await store.add("usage#1#2026-12", "micros", 7), 12);
    assert.deepEqual(await store.get("usage#1#2026-12"), { micros: 12 });

    await store.put("member#2", { id: "2" });
    await store.put("member#3", { id: "3" });
    const ids = (await store.list("member#")).map((member) => member.id).sort();
    assert.deepEqual(ids, ["1", "2", "3"]);

    assert.equal(await store.addWithin("usage#1#2026-12", "micros", 8, 20), 20);
    assert.equal(await store.addWithin("usage#1#2026-12", "micros", 1, 20), undefined);
    assert.equal(await store.addWithin("usage#9#2026-12", "micros", 21, 20), undefined);
    assert.equal(await store.addWithin("usage#9#2026-12", "micros", 20, 20), 20);
    assert.equal(await store.add("usage#1#2026-12", "micros", -15), 5);

    await store.delete("member#1");
    assert.equal(await store.get("member#1"), undefined);
  });
}
