// What the 논문 서재 page shows about the operator's library sent to members.
// Kept free of React so tests can run it directly.

export interface SharedLibraryJob {
  kind: "send" | "receive";
  running: boolean;
  doneBytes: number;
  totalBytes: number;
  papers: number | null;
  error: string | null;
}

export interface SharedLibrarySummary {
  version: string;
  /** ISO 8601. */
  publishedAt: string;
  files: number;
  papers: number;
  bytes: number;
}

export type SharedLibraryStatus =
  | { role: "operator"; sent: SharedLibrarySummary | null; error: string | null; job: SharedLibraryJob | null }
  | { role: "member"; remote: SharedLibrarySummary | null; received: string | null; error: string | null; job: SharedLibraryJob | null }
  | { role: "none"; job: SharedLibraryJob | null };

export type SharedLibraryState =
  | { kind: "hidden" }
  | { kind: "running"; job: "send" | "receive"; percent: number }
  | { kind: "failed"; message: string; retry: boolean }
  /** A member's copy is older than the operator's: receive it now. */
  | { kind: "receive" }
  | { kind: "current"; papers: number }
  /** The operator's send button, with what was last sent. */
  | { kind: "send"; sent: SharedLibrarySummary | null };

export function sharedLibraryState(status: SharedLibraryStatus): SharedLibraryState {
  const job = status.job;
  if (job?.running) {
    const percent = job.totalBytes > 0 ? Math.floor((job.doneBytes / job.totalBytes) * 100) : 0;
    return { kind: "running", job: job.kind, percent: Math.min(100, percent) };
  }
  if (status.role === "none") return { kind: "hidden" };
  if (status.role === "member") {
    if (!status.remote) return { kind: "hidden" };
    if (status.received === status.remote.version) return { kind: "current", papers: status.remote.papers };
    if (job?.kind === "receive" && job.error) return { kind: "failed", message: job.error, retry: true };
    return { kind: "receive" };
  }
  if (job?.kind === "send" && job.error) return { kind: "failed", message: job.error, retry: true };
  if (status.error) return { kind: "failed", message: status.error, retry: false };
  return { kind: "send", sent: status.sent };
}
