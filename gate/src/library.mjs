// The operator's paper library, published for approved members: files stored
// by content (sha256) in parts, and a manifest naming the current set.
// See docs/superpowers/specs/2026-12-09-prelab-library-sync-design.md.
import { randomUUID } from "node:crypto";

// A function URL request is at most 6 MB and a binary body arrives base64
// encoded (x4/3), so parts stay well below that.
export const PART_BYTES = 3 * 1024 * 1024;
export const MAX_LIBRARY_FILES = 30000;
export const MAX_LIBRARY_BYTES = 4 * 1024 * 1024 * 1024;

const PREFIX = "library/blobs/";
const MANIFEST = "library/manifest.json";
const SHA = /^[0-9a-f]{64}$/;
const PATHS = [/^library\.json$/, /^papers\/[0-9a-f]{16}\.pdf$/, /^details\/[0-9a-f]{16}\.json$/, /^text\/[0-9a-f]{16}\.json$/];

const MESSAGES = {
  bad_path: [400, "서재에 올릴 수 없는 파일 위치입니다"],
  bad_part: [400, "파일 조각 정보가 맞지 않습니다"],
  part_too_big: [400, "파일 조각이 너무 큽니다"],
  duplicate: [400, "같은 파일이 두 번 들어 있습니다"],
  no_catalog: [400, "서재 목록(library.json)이 빠졌습니다."],
  too_big: [400, "서재가 너무 큽니다."],
  missing: [409, "아직 올라가지 않은 파일이 있습니다"],
  no_part: [404, "서재에 없는 파일입니다."],
};

export class LibraryError extends Error {
  constructor(code, detail) {
    const [status, message] = MESSAGES[code];
    super(detail ? `${message}: ${detail}` : message);
    this.code = code;
    this.status = status;
  }
}
const fail = (code, detail) => {
  throw new LibraryError(code, detail);
};

/** A path in the library folder that may be published, or undefined. */
export function libraryPath(path) {
  return typeof path === "string" && PATHS.some((pattern) => pattern.test(path)) ? path : undefined;
}

/** How many parts a file of `size` bytes is stored in (an empty file is one empty part). */
export const partCount = (size) => Math.max(1, Math.ceil(size / PART_BYTES));

function partNumber(sha, n) {
  const number = Number(n);
  if (!SHA.test(sha ?? "") || !/^\d{1,6}$/.test(String(n)) || !Number.isSafeInteger(number)) fail("bad_part");
  return number;
}

const partKey = (sha, n) => `${PREFIX}${sha}/${n}`;

function summarize(manifest) {
  return {
    version: manifest.version,
    publishedAt: manifest.publishedAt,
    files: manifest.files.length,
    papers: manifest.files.filter((file) => file.path.startsWith("papers/")).length,
    bytes: manifest.files.reduce((sum, file) => sum + file.size, 0),
  };
}

export class PaperLibrary {
  constructor({ blobs, now = () => Date.now() }) {
    this.blobs = blobs;
    this.now = now;
  }

  /** Every stored part as `<sha>/<n>`. */
  async parts() {
    return (await this.blobs.list(PREFIX)).map((item) => item.key.slice(PREFIX.length));
  }

  async putPart(sha, n, bytes) {
    const number = partNumber(sha, n);
    if (bytes.byteLength > PART_BYTES) fail("part_too_big");
    await this.blobs.put(partKey(sha, number), bytes, "application/octet-stream");
  }

  /** Makes `files` ({path, sha, size}) the published library once every part is stored. */
  async publish(files) {
    if (!Array.isArray(files) || files.length > MAX_LIBRARY_FILES) fail("too_big");
    const seen = new Set();
    const clean = files.map((file) => {
      const path = libraryPath(file?.path);
      if (!path) fail("bad_path", String(file?.path ?? ""));
      if (seen.has(path)) fail("duplicate", path);
      seen.add(path);
      if (!SHA.test(file.sha ?? "") || !Number.isSafeInteger(file.size) || file.size < 0) fail("bad_part", path);
      return { path, sha: file.sha, size: file.size };
    });
    if (!seen.has("library.json")) fail("no_catalog");
    if (clean.reduce((sum, file) => sum + file.size, 0) > MAX_LIBRARY_BYTES) fail("too_big");

    const stored = new Map((await this.blobs.list(PREFIX)).map((item) => [item.key, item.size]));
    for (const file of clean) {
      for (let n = 0; n < partCount(file.size); n += 1) {
        const expected = Math.min(PART_BYTES, file.size - n * PART_BYTES);
        if (stored.get(partKey(file.sha, n)) !== expected) fail("missing", file.path);
      }
    }

    const manifest = { version: randomUUID(), publishedAt: new Date(this.now()).toISOString(), files: clean };
    await this.blobs.put(MANIFEST, new TextEncoder().encode(JSON.stringify(manifest)), "application/json");

    const kept = new Set(clean.map((file) => file.sha));
    const dropped = new Set([...stored.keys()].map((key) => key.slice(PREFIX.length).split("/")[0]).filter((sha) => !kept.has(sha)));
    for (const sha of dropped) await this.blobs.deletePrefix(`${PREFIX}${sha}/`);
    return summarize(manifest);
  }

  /** The published manifest, or null. */
  async manifest() {
    const item = await this.blobs.get(MANIFEST);
    return item ? JSON.parse(new TextDecoder().decode(item.bytes)) : null;
  }

  async summary() {
    const manifest = await this.manifest();
    return manifest && summarize(manifest);
  }

  /** One part of a published file. */
  async part(sha, n) {
    const number = partNumber(sha, n);
    const manifest = await this.manifest();
    const file = manifest?.files.find((entry) => entry.sha === sha);
    if (!file || number >= partCount(file.size)) fail("no_part");
    const item = await this.blobs.get(partKey(sha, number));
    if (!item) fail("no_part");
    return item.bytes;
  }
}
