// A member's study shared with the operator: a snapshot of the project's
// study/ folder, kept in file storage (S3 on AWS) and replaced by the next
// share. See docs/superpowers/specs/2026-12-09-prelab-share-design.md.
import { randomUUID } from "node:crypto";

export const MAX_FILE_BYTES = 4 * 1024 * 1024;
export const MAX_FILES = 300;
export const MAX_SHARE_BYTES = 50 * 1024 * 1024;

// Kept on the member's computer: raw participant data and downloaded papers.
const PRIVATE_FOLDERS = ["data/", "refs/raw/"];
const PROJECT_KEY = /^[\w-]{1,80}$/;
const VERSION = /^[0-9a-f-]{36}$/;

const MESSAGES = {
  bad_path: [400, "공유할 수 없는 파일 위치입니다"],
  too_big: [400, "4MB가 넘는 파일은 공유하지 않습니다"],
  too_many: [400, "한 번에 300개가 넘는 파일은 공유할 수 없습니다."],
  share_too_big: [400, "한 번에 50MB가 넘게 공유할 수 없습니다."],
  duplicate: [400, "같은 파일이 두 번 들어 있습니다"],
  not_listed: [400, "공유 목록에 없는 파일입니다"],
  wrong_size: [400, "파일 크기가 목록과 다릅니다"],
  missing: [409, "아직 올라가지 않은 파일이 있습니다"],
  no_upload: [404, "진행 중인 공유가 없습니다. 처음부터 다시 공유해 주세요."],
  no_share: [404, "공유된 연구가 없습니다."],
  no_file: [404, "공유된 파일이 없습니다."],
};

export class ShareError extends Error {
  constructor(code, detail) {
    const [status, message] = MESSAGES[code];
    super(detail ? `${message}: ${detail}` : message);
    this.code = code;
    this.status = status;
  }
}
const fail = (code, detail) => {
  throw new ShareError(code, detail);
};

/** A path inside study/ that may be shared, or undefined. */
export function sharablePath(path) {
  if (typeof path !== "string" || !path || path.length > 300 || path.includes("\\") || /[\u0000-\u001f]/.test(path)) return undefined;
  const parts = path.split("/");
  if (parts.some((part) => !part || part === "." || part === ".." || part.startsWith("."))) return undefined;
  if (PRIVATE_FOLDERS.some((folder) => path.startsWith(folder))) return undefined;
  return path;
}

const TYPES = {
  md: "text/markdown; charset=utf-8",
  txt: "text/plain; charset=utf-8",
  csv: "text/csv; charset=utf-8",
  tsv: "text/tab-separated-values; charset=utf-8",
  json: "application/json; charset=utf-8",
  tex: "text/plain; charset=utf-8",
  bib: "text/plain; charset=utf-8",
  log: "text/plain; charset=utf-8",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};
// Shown in place; anything else (HTML, SVG, Word...) is sent as a download.
const INLINE = new Set(["md", "txt", "csv", "tsv", "json", "tex", "bib", "log", "png", "jpg", "jpeg", "gif"]);

/** Content type and whether to show it in place, by file extension. */
export function presentation(path) {
  const extension = path.includes(".") ? path.slice(path.lastIndexOf(".") + 1).toLowerCase() : "";
  return { contentType: TYPES[extension] ?? "application/octet-stream", inline: INLINE.has(extension) };
}

const recordKey = (memberId, projectKey) => `share#${memberId}#${projectKey}`;
const uploadKey = (memberId, projectKey, version) => `share-upload#${memberId}#${projectKey}#${version}`;
const folder = (memberId, projectKey) => `shares/${memberId}/${projectKey}/`;
const blobKey = (memberId, projectKey, version, path) => `${folder(memberId, projectKey)}${version}/${path}`;

const summary = (share) => ({
  memberId: share.memberId,
  projectKey: share.projectKey,
  title: share.title,
  sharedAt: share.sharedAt,
  fileCount: share.files.length,
  bytes: share.files.reduce((sum, file) => sum + file.size, 0),
});

function checkProjectKey(projectKey) {
  if (!PROJECT_KEY.test(projectKey ?? "")) fail("no_share");
}

export class Shares {
  constructor({ store, blobs, now = () => new Date() }) {
    this.store = store;
    this.blobs = blobs;
    this.now = now;
  }

  /** Starts a new snapshot; nothing the operator sees changes until it is done. */
  async start(memberId, projectKey, { title, files, skipped } = {}) {
    checkProjectKey(projectKey);
    if (!Array.isArray(files)) fail("bad_path");
    if (files.length > MAX_FILES) fail("too_many");
    const seen = new Set();
    let total = 0;
    const listed = files.map((file) => {
      const path = sharablePath(file?.path);
      if (!path) fail("bad_path", String(file?.path ?? ""));
      if (seen.has(path)) fail("duplicate", path);
      seen.add(path);
      const size = Number(file.size);
      if (!Number.isInteger(size) || size < 0) fail("wrong_size", path);
      if (size > MAX_FILE_BYTES) fail("too_big", path);
      total += size;
      return { path, size };
    });
    if (total > MAX_SHARE_BYTES) fail("share_too_big");
    const notShared = (Array.isArray(skipped) ? skipped : [])
      .slice(0, 1000)
      .map((item) => ({ path: String(item?.path ?? "").slice(0, 300), reason: String(item?.reason ?? "").slice(0, 40) }));
    const version = randomUUID();
    await this.store.put(uploadKey(memberId, projectKey, version), {
      memberId,
      projectKey,
      version,
      title: String(title ?? "").trim().slice(0, 200) || projectKey,
      files: listed,
      skipped: notShared,
      startedAt: this.now().toISOString(),
    });
    return { version };
  }

  async #upload(memberId, projectKey, version) {
    checkProjectKey(projectKey);
    const upload = VERSION.test(version ?? "") && (await this.store.get(uploadKey(memberId, projectKey, version)));
    if (!upload) fail("no_upload");
    return upload;
  }

  async putFile(memberId, projectKey, version, path, bytes) {
    const upload = await this.#upload(memberId, projectKey, version);
    const file = upload.files.find((item) => item.path === path);
    if (!file) fail("not_listed", String(path ?? ""));
    if (bytes.byteLength !== file.size) fail("wrong_size", path);
    await this.blobs.put(blobKey(memberId, projectKey, version, path), bytes, presentation(path).contentType);
  }

  /** Makes the snapshot current once every listed file has arrived, and drops the old one. */
  async finish(memberId, projectKey, version) {
    const upload = await this.#upload(memberId, projectKey, version);
    const prefix = `${folder(memberId, projectKey)}${version}/`;
    const stored = new Map((await this.blobs.list(prefix)).map((item) => [item.key.slice(prefix.length), item.size]));
    const missing = upload.files.filter((file) => stored.get(file.path) !== file.size).map((file) => file.path);
    if (missing.length) fail("missing", missing.slice(0, 5).join(", "));

    const previous = await this.store.get(recordKey(memberId, projectKey));
    const share = {
      memberId,
      projectKey,
      version,
      title: upload.title,
      files: upload.files,
      skipped: upload.skipped,
      sharedAt: this.now().toISOString(),
    };
    await this.store.put(recordKey(memberId, projectKey), share);
    await this.store.delete(uploadKey(memberId, projectKey, version));
    if (previous && previous.version !== version) {
      await this.blobs.deletePrefix(`${folder(memberId, projectKey)}${previous.version}/`);
    }
    return summary(share);
  }

  async mine(memberId) {
    const shares = await this.store.list(`share#${memberId}#`);
    return shares.map(summary).sort((a, b) => b.sharedAt.localeCompare(a.sharedAt));
  }

  /** Stops sharing: the snapshot and any unfinished upload are deleted. */
  async stop(memberId, projectKey) {
    checkProjectKey(projectKey);
    await this.store.delete(recordKey(memberId, projectKey));
    for (const upload of await this.store.list(`share-upload#${memberId}#${projectKey}#`)) {
      await this.store.delete(uploadKey(memberId, projectKey, upload.version));
    }
    await this.blobs.deletePrefix(folder(memberId, projectKey));
  }

  async all() {
    const shares = await this.store.list("share#");
    return shares.map(summary).sort((a, b) => b.sharedAt.localeCompare(a.sharedAt));
  }

  async detail(memberId, projectKey) {
    checkProjectKey(projectKey);
    const share = await this.store.get(recordKey(memberId, projectKey));
    if (!share) fail("no_share");
    return { ...summary(share), files: share.files, skipped: share.skipped };
  }

  async file(memberId, projectKey, path) {
    const share = await this.store.get(recordKey(memberId, projectKey));
    if (!share) fail("no_share");
    if (!share.files.some((file) => file.path === path)) fail("no_file");
    const blob = await this.blobs.get(blobKey(memberId, projectKey, share.version, path));
    if (!blob) fail("no_file");
    return { bytes: blob.bytes, ...presentation(path) };
  }
}
