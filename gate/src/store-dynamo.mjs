/**
 * The store in one DynamoDB table keyed by `pk`. Records are kept as JSON in
 * `data`; counters are number attributes so they can be added to in one step.
 * `send(commandName, input)` runs one DynamoDB call (see lambda.mjs).
 */
export class DynamoStore {
  constructor({ table, send }) {
    this.table = table;
    this.send = send;
  }

  async get(key) {
    const { Item } = await this.send("GetItem", { TableName: this.table, Key: { pk: { S: key } }, ConsistentRead: true });
    return Item ? fromItem(Item) : undefined;
  }

  async put(key, item) {
    await this.send("PutItem", { TableName: this.table, Item: toItem(key, item) });
  }

  async create(key, item) {
    try {
      await this.send("PutItem", { TableName: this.table, Item: toItem(key, item), ConditionExpression: "attribute_not_exists(pk)" });
      return true;
    } catch (error) {
      if (error?.name === "ConditionalCheckFailedException") return false;
      throw error;
    }
  }

  async delete(key) {
    await this.send("DeleteItem", { TableName: this.table, Key: { pk: { S: key } } });
  }

  async add(key, field, amount) {
    const { Attributes } = await this.send("UpdateItem", {
      TableName: this.table,
      Key: { pk: { S: key } },
      UpdateExpression: "ADD #field :amount",
      ExpressionAttributeNames: { "#field": field },
      ExpressionAttributeValues: { ":amount": { N: String(amount) } },
      ReturnValues: "UPDATED_NEW",
    });
    return Number(Attributes[field].N);
  }

  /**
   * Adds only if the total stays at or under `limit`, in one conditional
   * write, so DynamoDB refuses whichever of two simultaneous requests would
   * pass it. Returns the new total, or undefined when it would not fit.
   */
  async addWithin(key, field, amount, limit) {
    const room = limit - amount;
    if (room < 0) return undefined;
    try {
      const { Attributes } = await this.send("UpdateItem", {
        TableName: this.table,
        Key: { pk: { S: key } },
        UpdateExpression: "ADD #field :amount",
        ConditionExpression: "attribute_not_exists(#field) OR #field <= :room",
        ExpressionAttributeNames: { "#field": field },
        ExpressionAttributeValues: { ":amount": { N: String(amount) }, ":room": { N: String(room) } },
        ReturnValues: "UPDATED_NEW",
      });
      return Number(Attributes[field].N);
    } catch (error) {
      if (error?.name === "ConditionalCheckFailedException") return undefined;
      throw error;
    }
  }

  async list(prefix) {
    const items = [];
    let start;
    do {
      const page = await this.send("Scan", {
        TableName: this.table,
        FilterExpression: "begins_with(pk, :prefix)",
        ExpressionAttributeValues: { ":prefix": { S: prefix } },
        ...(start ? { ExclusiveStartKey: start } : {}),
      });
      items.push(...(page.Items ?? []).map(fromItem));
      start = page.LastEvaluatedKey;
    } while (start);
    return items;
  }
}

function toItem(key, item) {
  return { pk: { S: key }, data: { S: JSON.stringify(item) } };
}

function fromItem(item) {
  const value = item.data?.S ? JSON.parse(item.data.S) : {};
  for (const [name, attribute] of Object.entries(item)) {
    if (attribute?.N !== undefined) value[name] = Number(attribute.N);
  }
  return value;
}
