// Pure helpers for 운영자와 공유 (StudyShare.tsx) and 공유받은 연구 (SharedStudies.tsx).

/** A byte count as "1.5 KB" or "4.0 MB". */
export function formatBytes(bytes: number | undefined): string {
  const value = Math.max(0, bytes ?? 0);
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / 1024 / 1024).toFixed(1)} MB`;
}

const TEXT = new Set(["txt", "csv", "tsv", "json", "tex", "bib", "log"]);
const IMAGE = new Set(["png", "jpg", "jpeg", "gif"]);

/** How the operator sees a shared file: rendered, as text, as a picture, or downloaded.
 * Matches what the gate serves in place (gate/src/shares.mjs). */
export function previewKind(path: string): "markdown" | "text" | "image" | "download" {
  const dot = path.lastIndexOf(".");
  const extension = dot >= 0 ? path.slice(dot + 1).toLowerCase() : "";
  if (extension === "md") return "markdown";
  if (TEXT.has(extension)) return "text";
  if (IMAGE.has(extension)) return "image";
  return "download";
}
