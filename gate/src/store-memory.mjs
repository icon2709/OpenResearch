/** The store in memory, for tests and local runs. Same calls as the DynamoDB store. */
export class MemoryStore {
  items = new Map();

  async get(key) {
    const item = this.items.get(key);
    return item && structuredClone(item);
  }

  async put(key, item) {
    this.items.set(key, structuredClone(item));
  }

  /** Writes only if nothing is stored under the key yet; says whether it wrote. */
  async create(key, item) {
    if (this.items.has(key)) return false;
    this.items.set(key, structuredClone(item));
    return true;
  }

  async delete(key) {
    this.items.delete(key);
  }

  /** Adds to a number field in one step and returns the new value. */
  async add(key, field, amount) {
    const item = this.items.get(key) ?? {};
    item[field] = (item[field] ?? 0) + amount;
    this.items.set(key, item);
    return item[field];
  }

  /**
   * Adds only if the total stays at or under `limit`; returns the new total, or
   * undefined when it would not fit. Check and write happen with no await in
   * between, so requests arriving together cannot both slip under the limit.
   */
  async addWithin(key, field, amount, limit) {
    const item = this.items.get(key) ?? {};
    const next = (item[field] ?? 0) + amount;
    if (next > limit) return undefined;
    item[field] = next;
    this.items.set(key, item);
    return next;
  }

  async list(prefix) {
    return [...this.items].filter(([key]) => key.startsWith(prefix)).map(([, item]) => structuredClone(item));
  }
}
