// 논문 서재: the researcher's own paper PDFs, organized and searchable.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, ChevronRight, Download, FolderInput, X } from "lucide-react";
import { lazy, Suspense, useDeferredValue, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  importLibraryFolder,
  libraryPaperUrl,
  listLibrary,
  pickProjectFolder,
  searchLibrary,
  type LibraryHit,
  type LibraryImportReport,
  type LibraryPaper,
} from "../api";
import { getLocale } from "../paraglide/runtime.js";
import { m } from "../paraglide/messages.js";
import {
  AXES,
  detailRows,
  expandQuery,
  findPhrase,
  highlightParts,
  TAXONOMY,
  taxonomyLabel,
  type Axis,
  type PaperDetails,
} from "../library";
import { indexPapers, indexProgress, subscribeIndex } from "../libraryIndexer";
import { MediaToolbarSlot } from "./mediaToolbar";
import { Badge, Button, ButtonLink, IconButton, Input, LoadingRow, Spinner } from "./ui";

const PdfPreview = lazy(() => import("./PdfPreview"));

const LIBRARY_KEY = ["library"] as const;

type Kind = "papers" | "materials" | "all";
type Sort = "relevance" | "newest" | "oldest";
type Opened = { paper: LibraryPaper; page?: number; query?: string };

const AXIS_LABEL: Record<Axis, () => string> = {
  ems_tech: m.library_axis_ems_tech,
  subject: m.library_axis_subject,
  outcome: m.library_axis_outcome,
  exercise_mode: m.library_axis_exercise_mode,
};

const SELECT_CLASS =
  "h-8 rounded-md border border-border bg-background px-2 text-sm text-text focus:border-text";

function titleOf(paper: LibraryPaper) {
  return paper.meta.title || paper.fileName.replace(/\.pdf$/i, "");
}

export function LibraryView({ remote = false }: { remote?: boolean }) {
  const queryClient = useQueryClient();
  const korean = getLocale() === "ko";
  const list = useQuery({ queryKey: LIBRARY_KEY, queryFn: ({ signal }) => listLibrary(signal) });
  const papers = list.data?.papers;
  const progress = useSyncExternalStore(subscribeIndex, indexProgress);

  const [text, setText] = useState("");
  const query = useDeferredValue(text.trim());
  const groups = useMemo(() => expandQuery(query), [query]);
  const search = useQuery({
    queryKey: ["library-search", groups, progress.running ? progress.done : -1],
    queryFn: ({ signal }) => searchLibrary(groups, signal),
    enabled: groups.length > 0,
    placeholderData: (previous) => previous,
  });

  const [collection, setCollection] = useState("");
  const [category, setCategory] = useState("");
  const [kind, setKind] = useState<Kind>("papers");
  const [sort, setSort] = useState<Sort>("relevance");
  const [opened, setOpened] = useState<Opened | null>(null);
  const [importing, setImporting] = useState(false);
  const [report, setReport] = useState<LibraryImportReport | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  // Read the text of new papers in the background.
  useEffect(() => {
    if (!papers) return;
    indexPapers(papers, (paper) => {
      queryClient.setQueryData<{ root: string; papers: LibraryPaper[] }>(LIBRARY_KEY, (current) =>
        current && { ...current, papers: current.papers.map((p) => (p.id === paper.id ? paper : p)) },
      );
    });
  }, [papers, queryClient]);

  const collections = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of papers ?? []) for (const c of p.collections) counts.set(c, (counts.get(c) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1]);
  }, [papers]);

  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of papers ?? []) {
      for (const axis of AXES) for (const key of p.meta.categories[axis] ?? []) {
        counts.set(`${axis}:${key}`, (counts.get(`${axis}:${key}`) ?? 0) + 1);
      }
    }
    return counts;
  }, [papers]);

  const hits = useMemo(() => new Map((search.data ?? []).map((h) => [h.id, h])), [search.data]);
  const searching = groups.length > 0;

  const shown = useMemo(() => {
    const [axis, key] = category.split(":") as [Axis, string];
    const rows = (papers ?? []).filter((p) => {
      if (searching && !hits.has(p.id)) return false;
      if (collection && !p.collections.includes(collection)) return false;
      if (kind === "papers" && p.meta.material) return false;
      if (kind === "materials" && !p.meta.material) return false;
      if (category && !(p.meta.categories[axis] ?? []).includes(key)) return false;
      return true;
    });
    const year = (p: LibraryPaper) => p.meta.year ?? 0;
    if (searching && sort === "relevance") {
      rows.sort((a, b) => (hits.get(b.id)?.score ?? 0) - (hits.get(a.id)?.score ?? 0));
    } else if (sort === "oldest") {
      rows.sort((a, b) => (year(a) || 9999) - (year(b) || 9999) || titleOf(a).localeCompare(titleOf(b)));
    } else {
      rows.sort((a, b) => year(b) - year(a) || titleOf(a).localeCompare(titleOf(b)));
    }
    return rows;
  }, [papers, searching, hits, collection, kind, category, sort]);

  const materials = (papers ?? []).filter((p) => p.meta.material).length;
  const extraTerms = useMemo(() => {
    const typed = new Set(query.toLowerCase().split(/\s+/));
    return [...new Set(groups.flat())].filter((t) => !typed.has(t.toLowerCase())).slice(0, 14);
  }, [groups, query]);

  async function importFolder() {
    setImportError(null);
    setReport(null);
    try {
      const path = await pickProjectFolder();
      if (!path) return;
      setImporting(true);
      setReport(await importLibraryFolder(path));
      await queryClient.invalidateQueries({ queryKey: LIBRARY_KEY });
    } catch (error) {
      setImportError(error instanceof Error ? error.message : String(error));
    } finally {
      setImporting(false);
    }
  }

  const importButton = !remote && (
    <Button variant={papers?.length ? "default" : "primary"} onClick={() => void importFolder()} disabled={importing}>
      {importing ? <Spinner /> : <FolderInput size={14} />}
      {importing ? m.library_importing() : m.library_import()}
    </Button>
  );

  return (
    <div className="library-view flex h-full min-h-0">
      <div className={`flex min-h-0 min-w-0 flex-col ${opened ? "w-[44%] min-w-90 shrink-0" : "flex-1"}`}>
        <div className="shrink-0 px-8 pt-6 pb-3">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h1 className="m-0 text-3xl">{m.library_title()}</h1>
              {papers && papers.length > 0 && (
                <p className="mt-1 mb-0 text-sm text-subtext">
                  {m.library_summary({ papers: String(papers.length - materials), materials: String(materials) })}
                  {progress.running && (
                    <span className="ms-3 inline-flex items-center gap-1.5 text-primary">
                      <Spinner /> {m.library_reading({ done: String(progress.done), total: String(progress.total) })}
                    </span>
                  )}
                </p>
              )}
            </div>
            {papers && papers.length > 0 && importButton}
          </div>

          {importError && <p className="mt-3 mb-0 text-sm text-accent-red whitespace-pre-wrap">{importError}</p>}
          {report && <ImportNotice report={report} onClose={() => setReport(null)} />}

          {papers && papers.length > 0 && (
            <>
              <Input
                type="search"
                autoFocus
                className="mt-4 h-10 w-full text-base"
                placeholder={m.library_search_placeholder()}
                aria-label={m.library_search_placeholder()}
                value={text}
                onChange={(event) => setText(event.target.value)}
              />
              {extraTerms.length > 0 && (
                <p className="mt-1.5 mb-0 text-xs leading-relaxed text-muted">
                  {m.library_search_also()} {extraTerms.join(", ")}
                </p>
              )}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <select className={SELECT_CLASS} value={collection} onChange={(e) => setCollection(e.target.value)} aria-label={m.library_filter_collection_all()}>
                  <option value="">{m.library_filter_collection_all()}</option>
                  {collections.map(([name, count]) => (
                    <option key={name} value={name}>{`${name} (${count})`}</option>
                  ))}
                </select>
                <select className={SELECT_CLASS} value={category} onChange={(e) => setCategory(e.target.value)} aria-label={m.library_filter_category_all()}>
                  <option value="">{m.library_filter_category_all()}</option>
                  {AXES.map((axis) => (
                    <optgroup key={axis} label={AXIS_LABEL[axis]()}>
                      {TAXONOMY[axis]
                        .filter((item) => categoryCounts.has(`${axis}:${item.key}`))
                        .map((item) => (
                          <option key={item.key} value={`${axis}:${item.key}`}>
                            {`${korean ? item.ko : item.en} (${categoryCounts.get(`${axis}:${item.key}`)})`}
                          </option>
                        ))}
                    </optgroup>
                  ))}
                </select>
                <select className={SELECT_CLASS} value={kind} onChange={(e) => setKind(e.target.value as Kind)} aria-label={m.library_filter_kind_all()}>
                  <option value="papers">{m.library_filter_kind_papers()}</option>
                  <option value="materials">{m.library_filter_kind_materials()}</option>
                  <option value="all">{m.library_filter_kind_all()}</option>
                </select>
                <select className={SELECT_CLASS} value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label={m.library_sort_relevance()}>
                  {searching && <option value="relevance">{m.library_sort_relevance()}</option>}
                  <option value="newest">{m.library_sort_newest()}</option>
                  <option value="oldest">{m.library_sort_oldest()}</option>
                </select>
                <span className="ms-auto text-sm text-subtext tabular-nums">
                  {search.isFetching && searching ? <Spinner /> : m.library_results({ count: String(shown.length) })}
                </span>
              </div>
            </>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-8 pb-12">
          {list.isPending ? (
            <LoadingRow><Spinner /> {m.settings_page_loading()}</LoadingRow>
          ) : list.isError ? (
            <p className="text-accent-red">{String(list.error)}</p>
          ) : !papers?.length ? (
            <EmptyLibrary importButton={importButton} />
          ) : shown.length === 0 ? (
            <p className="mt-6 text-subtext">{m.library_no_results()}</p>
          ) : (
            shown.map((paper) => (
              <PaperRow
                key={paper.id}
                paper={paper}
                hit={hits.get(paper.id)}
                korean={korean}
                active={opened?.paper.id === paper.id}
                onOpen={(page, find) => setOpened({ paper, page, query: find })}
              />
            ))
          )}
          {progress.unreadable.length > 0 && !progress.running && (
            <p className="mt-6 text-xs text-muted">{m.library_unreadable({ count: String(progress.unreadable.length) })}</p>
          )}
        </div>
      </div>

      {opened && <PaperViewer opened={opened} onClose={() => setOpened(null)} />}
    </div>
  );
}

function EmptyLibrary({ importButton }: { importButton: ReactNode }) {
  return (
    <div className="mt-10 max-w-lg">
      <BookOpen size={28} className="text-muted" />
      <h2 className="mt-3 mb-1.5 text-xl font-medium">{m.library_empty_title()}</h2>
      <p className="mt-0 mb-5 text-base leading-relaxed text-subtext">{m.library_empty_body()}</p>
      {importButton}
    </div>
  );
}

function ImportNotice({ report, onClose }: { report: LibraryImportReport; onClose: () => void }) {
  return (
    <div className="mt-3 flex items-start gap-2 rounded-md border border-border bg-surface px-3 py-2 text-sm">
      <div className="min-w-0 flex-1 leading-relaxed">
        <div>{m.library_import_done({ added: String(report.added), already: String(report.already) })}</div>
        {report.skipped.length > 0 && (
          <div className="text-subtext">
            {m.library_import_skipped({ count: String(report.skipped.length), names: report.skipped.slice(0, 3).join(", ") })}
          </div>
        )}
        {report.failed.length > 0 && (
          <div className="text-accent-red">
            {m.library_import_failed({ count: String(report.failed.length), names: report.failed.slice(0, 3).join(", ") })}
          </div>
        )}
      </div>
      <IconButton size="small" aria-label={m.library_close()} onClick={onClose}>
        <X size={13} />
      </IconButton>
    </div>
  );
}

function PaperRow({
  paper,
  hit,
  korean,
  active,
  onOpen,
}: {
  paper: LibraryPaper;
  hit: LibraryHit | undefined;
  korean: boolean;
  active: boolean;
  onOpen: (page?: number, find?: string) => void;
}) {
  const title = titleOf(paper);
  const terms = hit?.matched ?? [];
  const categories = AXES.flatMap((axis) =>
    (paper.meta.categories[axis] ?? []).map((key) => ({ axis, key })),
  );
  return (
    <article className={`border-b border-border-muted py-4 ${active ? "bg-surface -mx-3 px-3 rounded-md border-transparent" : ""}`}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <button
            type="button"
            className="text-start text-base leading-snug font-medium text-text [&:hover]:underline"
            onClick={() => onOpen(undefined, terms[0])}
          >
            {highlightParts(title, terms).map((part, i) =>
              part.hit ? <mark key={i} className="rounded-xs bg-accent-amber-subtle text-text">{part.text}</mark> : part.text,
            )}
          </button>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-subtext">
            <span className="tabular-nums">{paper.meta.year ?? m.library_year_unknown()}</span>
            <span>{paper.collections.join(", ")}</span>
            {paper.meta.lang && <span>{paper.meta.lang === "ko" ? m.library_lang_ko() : m.library_lang_en()}</span>}
            {paper.meta.pages > 0 && <span className="tabular-nums">{m.library_pages({ count: String(paper.meta.pages) })}</span>}
            {paper.meta.doi && <span className="font-mono">doi:{paper.meta.doi}</span>}
          </div>
          {categories.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1">
              {categories.map(({ axis, key }) => (
                <Badge key={`${axis}:${key}`} size="small" title={AXIS_LABEL[axis]()}>
                  {taxonomyLabel(axis, key, korean)}
                </Badge>
              ))}
            </div>
          )}
          {hit?.snippets.map((snippet) => (
            <p key={snippet.page} className="mt-2 mb-0 text-sm leading-relaxed text-subtext">
              <button
                type="button"
                className="me-2 rounded-sm border border-border px-1.5 text-xs text-text tabular-nums [&:hover]:bg-surface"
                onClick={() => onOpen(snippet.page, terms.find((t) => snippet.text.toLowerCase().includes(t.toLowerCase())) ?? terms[0])}
              >
                {m.library_page({ page: String(snippet.page) })}
              </button>
              {highlightParts(snippet.text, terms).map((part, i) =>
                part.hit ? <mark key={i} className="rounded-xs bg-accent-amber-subtle text-text">{part.text}</mark> : part.text,
              )}
            </p>
          ))}
          {paper.details && <StudyDetails details={paper.details} korean={korean} onOpen={onOpen} />}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button size="small" onClick={() => onOpen(hit?.snippets[0]?.page, terms[0])}>{m.library_view()}</Button>
          <ButtonLink
            size="small"
            variant="ghost"
            className="text-subtext no-underline"
            href={libraryPaperUrl(paper.id)}
            download={paper.fileName}
            aria-label={m.library_download()}
            title={m.library_download()}
          >
            <Download size={13} />
          </ButtonLink>
        </div>
      </div>
    </article>
  );
}

function StudyDetails({
  details,
  korean,
  onOpen,
}: {
  details: PaperDetails;
  korean: boolean;
  onOpen: (page?: number, find?: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const rows = detailRows(details, korean);
  const results = details.results ?? [];
  if (!rows.length && !results.length) return null;
  const pageButton = (page: number, quote: string) => (
    <button
      type="button"
      className="ms-1.5 rounded-sm border border-border px-1 text-xs text-subtext tabular-nums [&:hover]:bg-surface [&:hover]:text-text"
      title={quote}
      onClick={() => onOpen(page, findPhrase(quote))}
    >
      {m.library_page({ page: String(page) })}
    </button>
  );
  return (
    <div className="mt-3">
      <button
        type="button"
        aria-expanded={open}
        className="inline-flex items-center gap-1 text-sm font-medium text-text [&:hover]:text-primary"
        onClick={() => setOpen(!open)}
      >
        <ChevronRight size={14} className={`transition-transform duration-120 ${open ? "rotate-90" : ""}`} />
        {m.library_details_toggle()}
        <Badge size="small" variant={details.checked_by_person ? "success" : "warning"} className="ms-1">
          {details.checked_by_person ? m.library_details_checked() : m.library_details_unchecked()}
        </Badge>
      </button>
      {open && (
        <div className="mt-2 rounded-md border border-border px-3.5 py-3">
          <dl className="m-0 grid grid-cols-[minmax(6rem,auto)_1fr] gap-x-4 gap-y-1.5 text-sm">
            {rows.map((row) => (
              <div key={row.key} className="contents">
                <dt className="text-subtext">{row.label}</dt>
                <dd className="m-0 leading-relaxed text-text">
                  {row.value}
                  {pageButton(row.page, row.quote)}
                </dd>
              </div>
            ))}
          </dl>
          {results.length > 0 && (
            <>
              <div className="mt-4 mb-1.5 text-sm font-medium">{m.library_details_results()}</div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-sm tabular-nums">
                  <thead>
                    <tr className="border-b border-border text-start text-xs text-subtext">
                      <th className="py-1 pe-3 text-start font-medium">{m.library_details_measure()}</th>
                      <th className="py-1 pe-3 text-start font-medium">{m.library_details_group()}</th>
                      <th className="py-1 pe-3 text-start font-medium">{m.library_details_before()}</th>
                      <th className="py-1 pe-3 text-start font-medium">{m.library_details_after()}</th>
                      <th className="py-1 pe-3 text-start font-medium">p</th>
                      <th className="py-1 text-start font-medium" />
                    </tr>
                  </thead>
                  <tbody>
                    {results.map((row, i) => (
                      <tr key={i} className="border-b border-border-muted last:border-b-0">
                        <td className="py-1 pe-3">{row.measure}</td>
                        <td className="py-1 pe-3 text-subtext">{row.group ?? ""}</td>
                        <td className="py-1 pe-3">{row.before ?? ""}</td>
                        <td className="py-1 pe-3">{row.after ?? ""}</td>
                        <td className="py-1 pe-3">{row.p ?? ""}</td>
                        <td className="py-1">{pageButton(row.page, row.quote)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          <p className="mt-3 mb-0 text-xs leading-relaxed text-muted">
            {m.library_details_note({ by: details.made_by ?? "AI", date: details.made_at ?? "" })}
          </p>
        </div>
      )}
    </div>
  );
}

function PaperViewer({ opened, onClose }: { opened: Opened; onClose: () => void }) {
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const [failed, setFailed] = useState(false);
  const { paper, page, query } = opened;
  const url = libraryPaperUrl(paper.id);
  return (
    <aside className="flex min-h-0 min-w-0 flex-1 flex-col border-s border-border bg-background">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-border ps-4 pe-2">
        <div className="min-w-0 flex-1 truncate text-sm font-medium" title={titleOf(paper)}>{titleOf(paper)}</div>
        <div ref={setSlot} className="flex min-w-0 shrink items-center" />
        <IconButton size="small" aria-label={m.library_close()} data-tip={m.library_close()} data-tip-align="end" onClick={onClose}>
          <X size={14} />
        </IconButton>
      </div>
      {failed ? (
        <div className="p-6 text-sm text-subtext">
          <ButtonLink href={url} download={paper.fileName}><Download size={13} /> {m.library_download()}</ButtonLink>
        </div>
      ) : (
        <MediaToolbarSlot.Provider value={slot}>
          <Suspense fallback={<LoadingRow className="p-6"><Spinner /></LoadingRow>}>
            <PdfPreview
              key={`${paper.id}:${page ?? 1}:${query ?? ""}`}
              url={url}
              name={paper.fileName}
              download
              onError={() => setFailed(true)}
              initialPage={page}
              initialQuery={query}
            />
          </Suspense>
        </MediaToolbarSlot.Provider>
      )}
    </aside>
  );
}
