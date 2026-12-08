/** File storage in memory, for tests and local runs. Same calls as the S3 storage. */
export class MemoryBlobs {
  items = new Map();

  async put(key, bytes, contentType) {
    this.items.set(key, { bytes: new Uint8Array(bytes), contentType });
  }

  /** The stored bytes, or undefined. */
  async get(key) {
    const item = this.items.get(key);
    return item && { bytes: new Uint8Array(item.bytes), contentType: item.contentType };
  }

  /** Every key under a prefix with its size in bytes. */
  async list(prefix) {
    return [...this.items].filter(([key]) => key.startsWith(prefix)).map(([key, item]) => ({ key, size: item.bytes.byteLength }));
  }

  async deletePrefix(prefix) {
    for (const key of [...this.items.keys()]) if (key.startsWith(prefix)) this.items.delete(key);
  }
}
