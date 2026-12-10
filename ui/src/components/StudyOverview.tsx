import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Download, FileText } from "lucide-react";
import { artifactUrl, type ArtifactEntry } from "../api";
import { m } from "../paraglide/messages.js";
import { getArtifactFileTextQuery } from "../queries/files";
import {
  STUDY_STAGES,
  documentTitle,
  splitItemTag,
  studyDocuments,
  type StudyDocument,
  type StudySection,
  type StudyState,
} from "../studyState";
import { StudyShare } from "./StudyShare";
import { Badge, Button, ButtonLink } from "./ui";
import { cn } from "./ui/cn";

const STAGE_NAMES = [
  m.study_stage_0,
  m.study_stage_1,
  m.study_stage_2,
  m.study_stage_3,
  m.study_stage_4,
  m.study_stage_5,
  m.study_stage_6,
  m.study_stage_7,
  m.study_stage_8,
];

export const stageName = (stage: number) => STAGE_NAMES[stage]?.() ?? String(stage);

/** The nine stages as dots that climb left to right, like the PreLab mark:
 * finished stages filled, the current one ringed, the rest outlined. */
function StagePath({ state }: { state: StudyState }) {
  const done = new Set(state.done);
  const last = STUDY_STAGES.length - 1;
  return (
    <ol
      className="study-path relative m-0 grid list-none grid-cols-9 gap-x-1 p-0 pt-2"
      aria-label={m.study_stages_label()}
    >
      {STUDY_STAGES.map((stage) => {
        const isCurrent = stage === state.stage;
        const isDone = done.has(stage) && !isCurrent;
        const lift = Math.round((stage / last) * 28);
        const label = isCurrent
          ? m.study_stage_current({ name: stageName(stage) })
          : isDone
            ? m.study_stage_done({ name: stageName(stage) })
            : m.study_stage_upcoming({ name: stageName(stage) });
        return (
          <li
            key={stage}
            className="flex min-w-0 flex-col items-center"
            aria-current={isCurrent ? "step" : undefined}
            title={label}
          >
            <span className="flex h-12 items-end" style={{ paddingBottom: lift }}>
              <span
                className={cn(
                  "block rounded-full",
                  isCurrent
                    ? "size-4 border-[3px] border-primary bg-background ring-5 ring-primary-subtle"
                    : isDone
                      ? "size-3 bg-primary"
                      : "size-3 border-2 border-border bg-background",
                )}
              />
            </span>
            <span
              className={cn(
                "mt-2 text-center text-xs leading-tight wrap-anywhere",
                isCurrent ? "font-semibold text-text" : isDone ? "text-subtext" : "text-muted",
              )}
            >
              <span className="block tabular-nums">{stage}</span>
              <span className={cn("block", !isCurrent && "hidden @xl:block")}>{stageName(stage)}</span>
            </span>
            <span className="sr-only">{label}</span>
          </li>
        );
      })}
    </ol>
  );
}

function SectionList({ section }: { section: StudySection }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
      {section.items.map((item, i) => {
        const [tag, text] = splitItemTag(item);
        return (
          <li key={i} className="border-s-2 border-s-border-variant ps-3 text-base leading-relaxed text-text wrap-anywhere">
            {tag && (
              <span className="me-2 inline-block rounded-sm bg-surface px-1.5 text-sm leading-normal text-subtext">
                {tag}
              </span>
            )}
            {text}
          </li>
        );
      })}
    </ul>
  );
}

const baseName = (path: string) => path.split("/").pop() ?? path;

/** One document: its title, then view (the PDF when there is one), download
 * the PDF, and download the Word file to edit in Word or Hangul. */
function DocumentRow({ projectId, doc, onView }: { projectId: string; doc: StudyDocument; onView: (path: string) => void }) {
  const text = useQuery(getArtifactFileTextQuery(projectId, doc.path));
  const fileName = baseName(doc.path);
  const title = text.data && !text.data.binary ? documentTitle(text.data.content, fileName) : fileName;
  return (
    <li className="study-doc flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-b-border-variant py-3 last:border-b-0">
      <FileText size={18} strokeWidth={1.6} className="shrink-0 text-muted" />
      <div className="min-w-0 flex-1 basis-56">
        <div className="flex min-w-0 items-center gap-2">
          <span className="line-clamp-2 text-base leading-snug font-medium text-text" title={title}>{title}</span>
          {doc.simulated && (
            <Badge variant="warning" size="small" title={m.study_simulated_hint()} className="shrink-0">
              {m.study_simulated()}
            </Badge>
          )}
        </div>
        <div className="truncate font-mono text-xs text-muted" dir="ltr">{doc.path}</div>
      </div>
      <div className="ms-auto flex shrink-0 flex-wrap items-center justify-end gap-1.5">
        {doc.docx && (
          <ButtonLink
            size="small"
            variant="ghost"
            className="text-subtext no-underline"
            href={artifactUrl(projectId, doc.docx)}
            download={baseName(doc.docx)}
            title={m.study_download_edit_hint()}
          >
            {m.study_download_edit()}
          </ButtonLink>
        )}
        {doc.pdf && (
          <ButtonLink
            size="small"
            variant="ghost"
            className="text-primary no-underline"
            href={artifactUrl(projectId, doc.pdf)}
            download={baseName(doc.pdf)}
          >
            <Download size={14} aria-hidden="true" />
            {m.study_download_pdf()}
          </ButtonLink>
        )}
        <Button size="small" onClick={() => onView(doc.pdf ?? doc.path)}>{m.study_open()}</Button>
      </div>
    </li>
  );
}

function Documents({ projectId, entries, onView }: { projectId: string; entries: ArtifactEntry[]; onView: (path: string) => void }) {
  const docs = studyDocuments(entries);
  if (docs.length === 0) return <p className="m-0 text-sm text-muted">{m.study_no_documents()}</p>;
  const stages = [...new Set(docs.map((d) => d.stage))];
  return (
    <div className="flex flex-col gap-5">
      {stages.map((stage) => (
        <div key={stage}>
          <h3 className="m-0 mb-1 text-sm font-medium text-subtext">
            {m.study_stage_label({ stage: String(stage) })} {stageName(stage)}
          </h3>
          <ul className="m-0 list-none p-0">
            {docs
              .filter((d) => d.stage === stage)
              .map((doc) => (
                <DocumentRow key={doc.path} projectId={projectId} doc={doc} onView={onView} />
              ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function Heading({ children }: { children: React.ReactNode }) {
  return <h2 className="m-0 mb-3 text-lg font-semibold text-text">{children}</h2>;
}

/** The study at a glance: where it stands, what is next, and its documents. */
export function StudyOverview({
  projectId,
  state,
  entries,
  onView,
}: {
  projectId: string;
  state: StudyState;
  entries: ArtifactEntry[];
  onView: (path: string) => void;
}) {
  const [first, ...rest] = state.sections;
  return (
    <div className="study-overview @container h-full min-h-0 overflow-y-auto bg-background">
      <div className="mx-auto flex max-w-180 flex-col gap-8 px-5 pt-6 pb-16 @2xl:px-8 @2xl:pt-9">
        <header className="flex flex-col gap-2">
          <h1 className="m-0 text-2xl leading-snug font-semibold text-balance text-text @2xl:text-3xl">{state.title}</h1>
          <p className="m-0 text-base text-subtext">
            <span className="font-medium text-primary">
              {m.study_now({ stage: String(state.stage), name: stageName(state.stage) })}
            </span>
            {state.updated && <span className="ms-3 text-muted">{m.study_updated({ date: state.updated })}</span>}
          </p>
          <StagePath state={state} />
        </header>

        {first && (
          <section>
            <Heading>{first.heading}</Heading>
            <SectionList section={first} />
          </section>
        )}

        <section>
          <Heading>{m.study_documents()}</Heading>
          <Documents projectId={projectId} entries={entries} onView={onView} />
        </section>

        {rest.map((section) => (
          <details key={section.heading} className="group">
            <summary className="flex cursor-pointer list-none items-center gap-1.5 text-lg font-semibold text-text [&::-webkit-details-marker]:hidden">
              <ChevronRight size={18} className="text-muted transition-transform duration-120 group-open:rotate-90 rtl:-scale-x-100 rtl:group-open:rotate-90" />
              {section.heading}
              <span className="text-sm font-normal text-muted tabular-nums">{section.items.length}</span>
            </summary>
            <div className="mt-3">
              <SectionList section={section} />
            </div>
          </details>
        ))}

        <StudyShare projectId={projectId} />
      </div>
    </div>
  );
}
