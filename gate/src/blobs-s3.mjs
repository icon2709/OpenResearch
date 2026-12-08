/**
 * Shared study files in a private S3 bucket. `send(commandName, input)` runs
 * one S3 call (see lambda.mjs), so this file needs no AWS SDK import and can
 * be tested with a fake.
 */
export class S3Blobs {
  constructor({ bucket, send }) {
    this.bucket = bucket;
    this.send = send;
  }

  async put(key, bytes, contentType) {
    await this.send("PutObject", { Bucket: this.bucket, Key: key, Body: bytes, ContentType: contentType });
  }

  async get(key) {
    try {
      const reply = await this.send("GetObject", { Bucket: this.bucket, Key: key });
      return { bytes: await reply.Body.transformToByteArray(), contentType: reply.ContentType };
    } catch (error) {
      if (error?.name === "NoSuchKey" || error?.$metadata?.httpStatusCode === 404) return undefined;
      throw error;
    }
  }

  async list(prefix) {
    const found = [];
    let token;
    do {
      const reply = await this.send("ListObjectsV2", { Bucket: this.bucket, Prefix: prefix, ContinuationToken: token });
      for (const item of reply.Contents ?? []) found.push({ key: item.Key, size: item.Size });
      token = reply.IsTruncated ? reply.NextContinuationToken : undefined;
    } while (token);
    return found;
  }

  async deletePrefix(prefix) {
    const keys = (await this.list(prefix)).map((item) => item.key);
    for (let start = 0; start < keys.length; start += 1000) {
      const batch = keys.slice(start, start + 1000).map((Key) => ({ Key }));
      await this.send("DeleteObjects", { Bucket: this.bucket, Delete: { Objects: batch, Quiet: true } });
    }
  }
}
