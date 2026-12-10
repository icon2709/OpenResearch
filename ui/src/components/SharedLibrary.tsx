// 논문 서재: the operator sends their library to members; a member's PreLab
// receives it on its own when the operator has sent a newer one.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CloudDownload, CloudUpload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { getSharedLibrary, startSharedLibrary } from "../api";
import { m } from "../paraglide/messages.js";
import { sharedLibraryState, type SharedLibraryStatus } from "./sharedLibraryView";
import { formatBytes } from "./shareView";
import { Button, Spinner } from "./ui";

const KEY = ["library", "shared"] as const;

export function SharedLibrary({ libraryKey }: { libraryKey: readonly unknown[] }) {
  const queryClient = useQueryClient();
  const status = useQuery({
    queryKey: KEY,
    queryFn: ({ signal }) => getSharedLibrary(signal),
    refetchInterval: (query) => (query.state.data?.job?.running ? 1000 : false),
    refetchOnWindowFocus: false,
  });
  const [startError, setStartError] = useState<string | null>(null);
  const autoStarted = useRef(false);
  const wasRunning = useRef(false);

  async function start() {
    setStartError(null);
    try {
      queryClient.setQueryData<SharedLibraryStatus>(KEY, await startSharedLibrary());
    } catch (error) {
      setStartError(error instanceof Error ? error.message : String(error));
    }
  }

  const state = status.data ? sharedLibraryState(status.data) : { kind: "hidden" as const };

  // A member receives a newer library once per visit without being asked.
  useEffect(() => {
    if (state.kind === "receive" && !autoStarted.current) {
      autoStarted.current = true;
      void start();
    }
  });

  // When a receive finishes, the paper list on this page is out of date.
  const running = Boolean(status.data?.job?.running);
  useEffect(() => {
    if (wasRunning.current && !running) void queryClient.invalidateQueries({ queryKey: libraryKey, exact: true });
    wasRunning.current = running;
  }, [running, queryClient, libraryKey]);

  if (state.kind === "hidden" && !startError) return null;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-subtext">
      {state.kind === "running" && (
        <span className="inline-flex items-center gap-1.5 text-primary">
          <Spinner />
          {state.job === "send"
            ? m.shared_library_sending({ percent: String(state.percent) })
            : m.shared_library_receiving({ percent: String(state.percent) })}
        </span>
      )}
      {state.kind === "receive" && (
        <span className="inline-flex items-center gap-1.5 text-primary"><Spinner /> {m.shared_library_receiving({ percent: "0" })}</span>
      )}
      {state.kind === "current" && (
        <span className="inline-flex items-center gap-1.5"><CloudDownload size={14} /> {m.shared_library_current({ papers: String(state.papers) })}</span>
      )}
      {state.kind === "send" && (
        <>
          <span>
            {state.sent
              ? m.shared_library_sent({
                papers: String(state.sent.papers),
                size: formatBytes(state.sent.bytes),
                date: new Date(state.sent.publishedAt).toLocaleString(),
              })
              : m.shared_library_never()}
          </span>
          <Button variant="neu" size="small" className="rounded-lg px-3" onClick={() => void start()}>
            <CloudUpload size={13} /> {m.shared_library_send()}
          </Button>
        </>
      )}
      {state.kind === "failed" && (
        <>
          <span className="whitespace-pre-wrap text-accent-red">{state.message}</span>
          {state.retry && (
            <Button variant="neu" size="small" className="rounded-lg px-3" onClick={() => void start()}>
              {m.shared_library_retry()}
            </Button>
          )}
        </>
      )}
      {startError && <span className="whitespace-pre-wrap text-accent-red">{startError}</span>}
    </div>
  );
}
