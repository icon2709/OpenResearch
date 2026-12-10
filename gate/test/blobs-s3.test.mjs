import assert from "node:assert/strict";
import test from "node:test";
import { S3Blobs } from "../src/blobs-s3.mjs";

/** A fake S3 that answers the four calls S3Blobs makes, with small pages. */
function fakeS3() {
  const objects = new Map();
  const calls = [];
  const send = async (name, input) => {
    calls.push(name);
    if (name === "PutObject") objects.set(input.Key, { body: input.Body, type: input.ContentType });
    if (name === "GetObject") {
      const item = objects.get(input.Key);
      if (!item) throw Object.assign(new Error("missing"), { name: "NoSuchKey" });
      return { ContentType: item.type, Body: { transformToByteArray: async () => item.body } };
    }
    if (name === "ListObjectsV2") {
      const keys = [...objects.keys()].filter((key) => key.startsWith(input.Prefix)).sort();
      const start = Number(input.ContinuationToken ?? 0);
      const page = keys.slice(start, start + 2);
      const more = start + 2 < keys.length;
      return { Contents: page.map((Key) => ({ Key, Size: objects.get(Key).body.byteLength })), IsTruncated: more, NextContinuationToken: more ? String(start + 2) : undefined };
    }
    if (name === "DeleteObjects") for (const { Key } of input.Delete.Objects) objects.delete(Key);
    return {};
  };
  return { objects, calls, send };
}

test("S3 storage puts, reads, lists across pages and deletes a folder", async () => {
  const s3 = fakeS3();
  const blobs = new S3Blobs({ bucket: "b", send: s3.send });
  for (const name of ["a", "b", "c", "d", "e"]) await blobs.put(`shares/m/p/v/${name}.md`, new TextEncoder().encode(name), "text/markdown");
  await blobs.put("shares/m/other/v/x.md", new Uint8Array([1]), "text/markdown");

  const got = await blobs.get("shares/m/p/v/c.md");
  assert.equal(new TextDecoder().decode(got.bytes), "c");
  assert.equal(got.contentType, "text/markdown");
  assert.equal(await blobs.get("shares/m/p/v/none.md"), undefined);

  assert.equal((await blobs.list("shares/m/p/")).length, 5);
  await blobs.deletePrefix("shares/m/p/");
  assert.deepEqual([...s3.objects.keys()], ["shares/m/other/v/x.md"]);
});
