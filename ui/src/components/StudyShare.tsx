// 운영자와 공유: a member sends this study's record to the operator through
// the members gate (src/local/share.rs). Shown on a member's computer only.
import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { useState } from "react";
import { shareProject, stopProjectShare, type ShareSkipped } from "../api";
import { m } from "../paraglide/messages.js";
import { getMemberStatusQuery, getProjectShareQuery } from "../queries/settings";
import { Button } from "./ui";
import { formatBytes } from "./shareView";

const REASONS: Record<string, () => string> = {
  data: () => m.share_reason_data(),
  refs_raw: () => m.share_reason_refs_raw(),
  hidden: () => m.share_reason_hidden(),
  link: () => m.share_reason_link(),
  too_big: () => m.share_reason_too_big(),
  name: () => m.share_reason_name(),
};

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));
const when = (iso: string) => new Date(iso).toLocaleString();

function SkippedList({ skipped }: { skipped: ShareSkipped[] }) {
  if (skipped.length === 0) return null;
  return (
    <details className="group mt-2">
      <summary className="flex cursor-pointer list-none items-center gap-1 text-sm text-subtext [&::-webkit-details-marker]:hidden">
        <ChevronRight size={14} className="text-muted transition-transform duration-120 group-open:rotate-90 rtl:-scale-x-100 rtl:group-open:rotate-90" />
        {m.share_skipped_title({ count: String(skipped.length) })}
      </summary>
      <ul className="m-0 mt-1 list-none p-0 ps-5 text-sm text-subtext">
        {skipped.map((item) => (
          <li key={item.path} className="break-all">
            {item.path} <span className="text-muted">({REASONS[item.reason]?.() ?? item.reason})</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

export function StudyShare({ projectId }: { projectId: string }) {
  const member = useQuery(getMemberStatusQuery()).data;
  const signedIn = member?.signedIn === true;
  const query = useQuery({ ...getProjectShareQuery(projectId), enabled: signedIn });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  // The operator's own computer has nothing to share with itself.
  if (!member || (!signedIn && (member.operator || !member.gateConfigured))) return null;

  const run = (action: () => Promise<unknown>, message: string) => {
    setBusy(true);
    setError(null);
    setDone(null);
    action()
      .then(() => setDone(message))
      .catch((err) => setError(errorText(err)))
      .finally(() => {
        setBusy(false);
        void query.refetch();
      });
  };

  const status = query.data;
  return (
    <section className="study-share">
      <h2 className="m-0 mb-3 text-lg font-semibold text-text">{m.share_title()}</h2>
      {!signedIn ? (
        <p className="m-0 text-sm text-subtext">{m.share_sign_in_first()}</p>
      ) : (
        <div className="rounded-lg border border-border bg-background px-4 py-4">
          <p className="m-0 text-sm leading-relaxed text-subtext">{m.share_intro()}</p>
          {status && (
            <>
              <p className="m-0 mt-3 text-sm">
                {status.share ? m.share_last({ date: when(status.share.sharedAt) }) : m.share_never()}
              </p>
              <p className="m-0 mt-1 text-sm text-subtext">
                {m.share_will_send({ count: String(status.fileCount), size: formatBytes(status.bytes) })}
              </p>
              <SkippedList skipped={status.skipped} />
              {status.notice && <p className="m-0 mt-2 text-sm text-accent-red">{status.notice}</p>}
            </>
          )}
          {error && <p className="m-0 mt-2 whitespace-pre-wrap text-sm text-accent-red">{error}</p>}
          {done && <p className="m-0 mt-2 text-sm text-primary">{done}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              type="button"
              variant="primary"
              disabled={busy || !status || status.fileCount === 0}
              onClick={() => run(() => shareProject(projectId), m.share_done())}
            >
              {status?.share ? m.share_again() : m.share_button()}
            </Button>
            {status?.share && (
              <Button type="button" variant="ghost" disabled={busy} onClick={() => run(() => stopProjectShare(projectId), m.share_stopped())}>
                {m.share_stop()}
              </Button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
