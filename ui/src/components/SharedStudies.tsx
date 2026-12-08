// 공유받은 연구: on the operator's computer, the studies members shared
// (src/local/share.rs) and a reader for their files.
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, Download, FileText } from "lucide-react";
import { useEffect, useState } from "react";
import { operatorShareFileUrl, type ShareDetail, type ShareSummary } from "../api";
import { m } from "../paraglide/messages.js";
import { getOperatorShareQuery, getOperatorSharesQuery } from "../queries/settings";
import { Md } from "./Md";
import { Button, ButtonLink, LoadingRow, Spinner } from "./ui";
import { cn } from "./ui/cn";
import { formatBytes, previewKind } from "./shareView";

const CARD = "bg-background border border-border rounded-lg py-4 px-4 mb-4";
const ERROR = "text-accent-red text-sm whitespace-pre-wrap mt-2";
const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));
const when = (iso: string) => new Date(iso).toLocaleString();

export function SharedStudies() {
  const query = useQuery(getOperatorSharesQuery());
  const [open, setOpen] = useState<ShareSummary | null>(null);
  const shares = query.data?.shares;
  return (
    <>
      <h2 className="mt-6">{m.operator_shares_title()}</h2>
      <p className="text-sm text-subtext mt-0 mb-3 leading-relaxed">{m.operator_shares_intro()}</p>
      {open ? (
        <ShareReader share={open} onBack={() => setOpen(null)} />
      ) : (
        <div className={CARD}>
          {!shares ? (
            query.error ? (
              <div className={ERROR}>{errorText(query.error)}</div>
            ) : (
              <LoadingRow>
                <Spinner />
              </LoadingRow>
            )
          ) : shares.length === 0 ? (
            <p className="m-0 text-sm">{m.operator_shares_empty()}</p>
          ) : (
            <ul className="list-none m-0 p-0 flex flex-col">
              {shares.map((share) => (
                <li key={`${share.memberId}/${share.projectKey}`} className="py-3 border-t border-border first:border-t-0 first:pt-0 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="text-base font-medium break-words">{share.title}</div>
                    <div className="text-sm text-subtext">
                      {m.operator_shares_meta({ name: share.memberName ?? "", count: String(share.fileCount), date: when(share.sharedAt) })}
                    </div>
                  </div>
                  <Button type="button" size="small" onClick={() => setOpen(share)}>
                    {m.operator_shares_open()}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-3">
            <Button type="button" size="small" onClick={() => void query.refetch()} disabled={query.isFetching}>
              {m.operator_refresh()}
            </Button>
          </div>
        </div>
      )}
    </>
  );
}

function ShareReader({ share, onBack }: { share: ShareSummary; onBack: () => void }) {
  const query = useQuery(getOperatorShareQuery(share.memberId, share.projectKey));
  const detail = query.data?.share;
  const [path, setPath] = useState<string | null>(null);
  useEffect(() => {
    if (!detail || path) return;
    const first = detail.files.find((file) => /(^|\/)40-plan\.md$/.test(file.path)) ?? detail.files.find((file) => previewKind(file.path) === "markdown");
    if (first) setPath(first.path);
  }, [detail, path]);

  return (
    <div className={CARD}>
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="text-base font-medium break-words">{share.title}</div>
          <div className="text-sm text-subtext">
            {m.operator_shares_meta({ name: share.memberName ?? "", count: String(share.fileCount), date: when(share.sharedAt) })}
          </div>
        </div>
        <Button type="button" size="small" variant="ghost" onClick={onBack}>
          <ChevronLeft size={14} aria-hidden="true" />
          {m.operator_shares_back()}
        </Button>
      </div>
      {!detail ? (
        query.error ? (
          <div className={ERROR}>{errorText(query.error)}</div>
        ) : (
          <LoadingRow>
            <Spinner />
          </LoadingRow>
        )
      ) : (
        <div className="mt-3 flex flex-col gap-3 @container">
          <div className="grid gap-3 grid-cols-1 @2xl:grid-cols-[14rem_1fr]">
            <FileList detail={detail} path={path} onPick={setPath} />
            <div className="min-w-0 rounded-md border border-border p-3 max-h-[36rem] overflow-auto">
              {path ? (
                <SharedFile memberId={share.memberId} projectKey={share.projectKey} path={path} />
              ) : (
                <p className="m-0 text-sm text-muted">{m.operator_shares_pick()}</p>
              )}
            </div>
          </div>
          {detail.skipped.length > 0 && (
            <p className="m-0 text-sm text-muted">{m.operator_shares_not_here({ count: String(detail.skipped.length) })}</p>
          )}
        </div>
      )}
    </div>
  );
}

function FileList({ detail, path, onPick }: { detail: ShareDetail; path: string | null; onPick: (path: string) => void }) {
  return (
    <ul className="m-0 list-none p-0 text-sm max-h-[36rem] overflow-auto">
      {detail.files.map((file) => (
        <li key={file.path}>
          <button
            type="button"
            onClick={() => onPick(file.path)}
            className={cn(
              "flex w-full items-start gap-1.5 rounded-sm px-2 py-1 text-start break-all [&:hover]:bg-hover",
              file.path === path ? "bg-primary-subtle text-primary" : "text-text",
            )}
          >
            <FileText size={14} className="mt-0.5 shrink-0 text-muted" aria-hidden="true" />
            <span className="min-w-0 flex-1">{file.path}</span>
            <span className="shrink-0 text-xs text-muted tabular-nums">{formatBytes(file.size)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function SharedFile({ memberId, projectKey, path }: { memberId: string; projectKey: string; path: string }) {
  const url = operatorShareFileUrl(memberId, projectKey, path);
  const kind = previewKind(path);
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setText(null);
    setError(null);
    if (kind !== "markdown" && kind !== "text") return;
    const controller = new AbortController();
    fetch(url, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(((await response.json().catch(() => null)) as { error?: string } | null)?.error ?? response.statusText);
        setText(await response.text());
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(errorText(err));
      });
    return () => controller.abort();
  }, [url, kind]);

  if (kind === "image") return <img src={url} alt={path} className="max-w-full" />;
  if (kind === "download") {
    return (
      <ButtonLink href={url} download={path.slice(path.lastIndexOf("/") + 1)} size="small">
        <Download size={14} aria-hidden="true" />
        {m.operator_shares_download()}
      </ButtonLink>
    );
  }
  if (error) return <div className={ERROR}>{error}</div>;
  if (text === null) {
    return (
      <LoadingRow>
        <Spinner />
      </LoadingRow>
    );
  }
  return kind === "markdown" ? <Md text={text} /> : <pre className="m-0 whitespace-pre-wrap break-all text-xs">{text}</pre>;
}
