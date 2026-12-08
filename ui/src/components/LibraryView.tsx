// 논문 서재: the researcher's own paper PDFs, organized and searchable.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, BookOpen, Calendar, Check, ChevronRight, Download, FolderInput, Search, TriangleAlert, Users, X } from "lucide-react";
import { lazy, Suspense, useDeferredValue, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  importLibraryFolder,
  libraryPaperUrl,
  listLibrary,
  pickProjectFolder,
  searchLibrary,
  setLibraryChecked,
  type LibraryHit,
  type LibraryImportReport,
  type LibraryPaper,
} from "../api";
import { getLocale } from "../paraglide/runtime.js";
import { m } from "../paraglide/messages.js";
import {
  AXES,
  cardFacts,
  detailCautions,
  detailRows,
  expandQuery,
  findPhrase,
  highlightParts,
  localDate,
  needsCheck,
  paperCategories,
  TAXONOMY,
  taxonomyLabel,
  type Axis,
  type PaperDetails,
} from "../library";
import { indexPapers, indexProgress, subscribeIndex } from "../libraryIndexer";
import { MediaToolbarSlot } from "./mediaToolbar";
import { SharedLibrary } from "./SharedLibrary";
import { Badge, Button, ButtonLink, Input, LoadingRow, Spinner } from "./ui";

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
  "h-8 rounded-lg border border-transparent bg-neu px-2.5 text-sm text-text shadow-neu-raised-sm focus:border-primary";

function titleOf(paper: LibraryPaper) {
  return paper.meta.title || paper.fileName.replace(/\.pdf$/i, "");
}

/** 논문 서재 as a popup over PreLab: the rail button opens it, Esc or ✕ closes it. */
export function LibraryPopup({ remote, onClose }: { remote: boolean; onClose: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      // Esc in a filled search box clears the box first.
      if (event.target instanceof HTMLInputElement && event.target.value) return;
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div
      className="fixed inset-0 z-100 bg-modal-backdrop"
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={m.library_title()}
        className="absolute inset-x-6 top-10 bottom-6 overflow-hidden rounded-3xl bg-neu shadow-modal"
      >
        <LibraryView remote={remote} onClose={onClose} />
      </div>
    </div>
  );
}

function CloseButton({ onClose }: { onClose: () => void }) {
  return (
    <Button variant="neu" className="size-10 rounded-full px-0" aria-label={m.library_close()} title={m.library_close()} onClick={onClose}>
      <X size={16} />
    </Button>
  );
}

export function LibraryView({ remote = false, onClose }: { remote?: boolean; onClose?: () => void }) {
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
  const [onlyDetails, setOnlyDetails] = useState(false);
  const [onlyUnchecked, setOnlyUnchecked] = useState(false);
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
      const categories = paperCategories(p);
      for (const axis of AXES) for (const key of categories[axis]) {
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
      if (category && !paperCategories(p)[axis].includes(key)) return false;
      if (onlyDetails && !p.details) return false;
      if (onlyUnchecked && !needsCheck(p)) return false;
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
  }, [papers, searching, hits, collection, kind, category, onlyDetails, onlyUnchecked, sort]);

  const materials = (papers ?? []).filter((p) => p.meta.material).length;
  const withDetails = (papers ?? []).filter((p) => p.details).length;
  const unchecked = (papers ?? []).filter(needsCheck).length;
  const filtered = Boolean(collection || category || onlyDetails || onlyUnchecked || kind !== "papers");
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

  function clearFilters() {
    setCollection("");
    setCategory("");
    setOnlyDetails(false);
    setOnlyUnchecked(false);
    setKind("papers");
  }

  const importButton = !remote && (
    <Button variant={papers?.length ? "neu" : "neu-primary"} className="h-10 rounded-xl px-4" onClick={() => void importFolder()} disabled={importing}>
      {importing ? <Spinner /> : <FolderInput size={14} />}
      {importing ? m.library_importing() : m.library_import()}
    </Button>
  );

  if (opened) {
    return (
      <PaperDetailPage
        opened={opened}
        hit={hits.get(opened.paper.id)}
        korean={korean}
        onOpen={(page, find) => setOpened({ paper: opened.paper, page, query: find })}
        onBack={() => setOpened(null)}
        onClose={onClose}
        onDetails={(details) => {
          const id = opened.paper.id;
          queryClient.setQueryData<{ root: string; papers: LibraryPaper[] }>(LIBRARY_KEY, (current) =>
            current && { ...current, papers: current.papers.map((p) => (p.id === id ? { ...p, details } : p)) },
          );
          setOpened({ ...opened, paper: { ...opened.paper, details } });
        }}
      />
    );
  }

  const hasPapers = Boolean(papers && papers.length > 0);
  return (
    <div className="library-view flex h-full min-h-0 flex-col bg-neu">
      <header className="shrink-0 px-6 pt-5 pb-4">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <div className="min-w-0">
            <h1 className="m-0 flex items-center gap-2 text-2xl">
              <BookOpen size={20} className="text-primary" />
              {m.library_title()}
            </h1>
            {hasPapers && (
              <p className="mt-0.5 mb-0 text-sm text-subtext">
                {m.library_summary({ papers: String(papers!.length - materials), materials: String(materials) })}
                {progress.running && (
                  <span className="ms-3 inline-flex items-center gap-1.5 text-primary">
                    <Spinner /> {m.library_reading({ done: String(progress.done), total: String(progress.total) })}
                  </span>
                )}
              </p>
            )}
          </div>
          {hasPapers && (
            <div className="flex min-w-80 flex-1 items-center gap-2">
              <div className="relative min-w-0 flex-1">
                <Search size={15} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-muted" />
                <Input
                  type="search"
                  autoFocus
                  className="h-11 w-full rounded-xl border-transparent bg-neu ps-9 text-base shadow-neu-inset"
                  placeholder={m.library_search_placeholder()}
                  aria-label={m.library_search_placeholder()}
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                />
              </div>
              {importButton}
            </div>
          )}
          {onClose && <CloseButton onClose={onClose} />}
        </div>
        {extraTerms.length > 0 && (
          <p className="mt-1.5 mb-0 text-xs leading-relaxed text-muted">
            {m.library_search_also()} {extraTerms.join(", ")}
          </p>
        )}
        {importError && <p className="mt-3 mb-0 text-sm whitespace-pre-wrap text-accent-red">{importError}</p>}
        {report && <ImportNotice report={report} onClose={() => setReport(null)} />}
        {!remote && <SharedLibrary libraryKey={LIBRARY_KEY} />}
      </header>

      {list.isPending ? (
        <LoadingRow className="p-6"><Spinner /> {m.settings_page_loading()}</LoadingRow>
      ) : list.isError ? (
        <p className="p-6 text-accent-red">{String(list.error)}</p>
      ) : !hasPapers ? (
        <div className="px-8"><EmptyLibrary importButton={importButton} /></div>
      ) : (
        <div className="flex min-h-0 flex-1">
          <nav className="w-60 shrink-0 overflow-y-auto px-4 py-3 text-sm" aria-label={m.library_title()}>
            <RailGroup label={m.library_collections()}>
              <RailItem label={m.library_all()} count={papers!.length} active={!collection} onClick={() => setCollection("")} />
              {collections.map(([name, count]) => (
                <RailItem key={name} label={name} count={count} active={collection === name} onClick={() => setCollection(collection === name ? "" : name)} />
              ))}
            </RailGroup>
            {AXES.map((axis) => {
              const items = TAXONOMY[axis].filter((item) => categoryCounts.has(`${axis}:${item.key}`));
              if (!items.length) return null;
              return (
                <RailGroup key={axis} label={AXIS_LABEL[axis]()}>
                  {items.map((item) => {
                    const value = `${axis}:${item.key}`;
                    return (
                      <RailItem
                        key={item.key}
                        label={korean ? item.ko : item.en}
                        count={categoryCounts.get(value) ?? 0}
                        active={category === value}
                        onClick={() => setCategory(category === value ? "" : value)}
                      />
                    );
                  })}
                </RailGroup>
              );
            })}
          </nav>

          <main className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="flex shrink-0 flex-wrap items-center gap-2 px-6 pt-4 pb-3">
              <span className="me-2 text-base font-medium tabular-nums">
                {search.isFetching && searching ? <Spinner /> : m.library_results({ count: String(shown.length) })}
              </span>
              <Button
                variant="neu"
                size="small"
                className="rounded-xl font-normal"
                active={onlyDetails}
                aria-pressed={onlyDetails}
                onClick={() => setOnlyDetails(!onlyDetails)}
              >
                <span className={`flex size-4 items-center justify-center rounded-sm ${onlyDetails ? "shadow-neu-chip-inset" : "shadow-neu-chip"}`}>
                  {onlyDetails && <Check size={11} strokeWidth={3} />}
                </span>
                {m.library_only_details()}
                <span className="tabular-nums text-subtext">({withDetails})</span>
              </Button>
              <Button
                variant="neu"
                size="small"
                className="rounded-xl font-normal"
                active={onlyUnchecked}
                aria-pressed={onlyUnchecked}
                onClick={() => setOnlyUnchecked(!onlyUnchecked)}
              >
                <span className={`flex size-4 items-center justify-center rounded-sm ${onlyUnchecked ? "shadow-neu-chip-inset" : "shadow-neu-chip"}`}>
                  {onlyUnchecked && <Check size={11} strokeWidth={3} />}
                </span>
                {m.library_only_unchecked()}
                <span className="tabular-nums text-subtext">({unchecked})</span>
              </Button>
              {filtered && (
                <Button size="small" variant="neu" className="rounded-xl font-normal" onClick={clearFilters}>
                  <X size={12} /> {m.library_clear()}
                </Button>
              )}
              <div className="ms-auto flex items-center gap-2">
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
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-6 pt-1 pb-10">
              {shown.length === 0 ? (
                <p className="mt-6 text-subtext">{m.library_no_results()}</p>
              ) : (
                <div className="grid grid-cols-[repeat(auto-fill,minmax(20rem,1fr))] gap-5 pt-1">
                  {shown.map((paper) => (
                    <PaperCard
                      key={paper.id}
                      paper={paper}
                      hit={hits.get(paper.id)}
                      korean={korean}
                      onOpen={(page, find) => setOpened({ paper, page, query: find })}
                    />
                  ))}
                </div>
              )}
              {progress.unreadable.length > 0 && !progress.running && (
                <p className="mt-6 text-xs text-muted">{m.library_unreadable({ count: String(progress.unreadable.length) })}</p>
              )}
            </div>
          </main>
        </div>
      )}
    </div>
  );
}

function RailGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="mb-4">
      <div className="mb-1.5 px-2.5 text-xs font-medium text-subtext">{label}</div>
      <div className="flex flex-col gap-0.5">{children}</div>
    </div>
  );
}

function RailItem({ label, count, active, onClick }: { label: string; count: number; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-start transition-shadow duration-150 ${active ? "font-medium text-primary shadow-neu-inset" : "text-text [&:hover]:shadow-neu-raised-sm"}`}
      onClick={onClick}
    >
      <span className="min-w-0 truncate">{label}</span>
      <span className={`shrink-0 text-xs tabular-nums ${active ? "text-primary" : "text-subtext"}`}>{count}</span>
    </button>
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
    <div className="mt-3 flex items-start gap-2 rounded-xl bg-neu px-4 py-2.5 text-sm shadow-neu-inset">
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
      <Button variant="neu" size="small" className="size-7 rounded-full px-0" aria-label={m.library_close()} onClick={onClose}>
        <X size={13} />
      </Button>
    </div>
  );
}

function Highlighted({ text, terms }: { text: string; terms: string[] }) {
  return (
    <>
      {highlightParts(text, terms).map((part, i) =>
        part.hit ? <mark key={i} className="rounded-xs bg-accent-amber-subtle text-text">{part.text}</mark> : part.text,
      )}
    </>
  );
}

function CardBlock({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-1">
      <span className="w-16 shrink-0 text-xs text-subtext">{label}</span>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">{children}</div>
    </div>
  );
}

function categoryBadges(paper: LibraryPaper, axis: Axis, korean: boolean, accent = false) {
  return paperCategories(paper)[axis].slice(0, 4).map((key) => (
    <Badge key={`${axis}:${key}`} size="small" variant={accent ? "neu-accent" : "neu"}>{taxonomyLabel(axis, key, korean)}</Badge>
  ));
}

function DetailsBadge({ details, className = "" }: { details: PaperDetails; className?: string }) {
  const checked = details.checked_by_person;
  return (
    <Badge size="small" variant="neu" className={`${checked ? "text-accent-green" : "text-accent-amber"} ${className}`}>
      {checked ? m.library_details_checked() : m.library_details_unchecked()}
    </Badge>
  );
}

function PaperCard({
  paper,
  hit,
  korean,
  onOpen,
}: {
  paper: LibraryPaper;
  hit: LibraryHit | undefined;
  korean: boolean;
  onOpen: (page?: number, find?: string) => void;
}) {
  const title = titleOf(paper);
  const terms = hit?.matched ?? [];
  const facts = cardFacts(paper.details, korean);
  const cautions = detailCautions(paper.details);
  const snippet = hit?.snippets[0];
  const subjects = categoryBadges(paper, "subject", korean);
  const intervention = [
    ...categoryBadges(paper, "ems_tech", korean, true),
    ...categoryBadges(paper, "exercise_mode", korean),
  ];
  const outcomes = categoryBadges(paper, "outcome", korean);
  return (
    <article className="flex min-w-0 flex-col rounded-2xl bg-neu p-5 shadow-neu-raised">
      <div className="mb-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-subtext">
        <span className="inline-flex items-center gap-1 tabular-nums"><Calendar size={12} />{paper.meta.year ?? m.library_year_unknown()}</span>
        {facts.sampleSize && (
          <span className="inline-flex items-center gap-1 tabular-nums"><Users size={12} />{m.library_sample({ count: facts.sampleSize })}</span>
        )}
        {paper.meta.lang && <span>{paper.meta.lang === "ko" ? m.library_lang_ko() : m.library_lang_en()}</span>}
        {cautions.length > 0 && (
          <Badge size="small" variant="neu" className="ms-auto gap-1 text-accent-red" title={cautions.map((c) => c.note).join("\n")}>
            <TriangleAlert size={11} aria-hidden="true" />
            {m.library_caution()}
          </Badge>
        )}
        {paper.details && <DetailsBadge details={paper.details} className={cautions.length ? "" : "ms-auto"} />}
      </div>
      <button
        type="button"
        className="mb-1 line-clamp-2 text-start text-base leading-snug font-semibold text-text [&:hover]:text-primary"
        title={title}
        onClick={() => onOpen(snippet?.page, terms[0])}
      >
        <Highlighted text={title} terms={terms} />
      </button>
      {paper.collections.length > 0 && (
        <p className="mt-0 mb-3 line-clamp-1 text-xs text-muted">{paper.collections.join(", ")}</p>
      )}
      <div className="flex flex-col gap-1.5 text-sm">
        {subjects.length > 0 && <CardBlock label={m.library_axis_subject()}>{subjects}</CardBlock>}
        {intervention.length > 0 && <CardBlock label={m.library_block_intervention()}>{intervention}</CardBlock>}
        {facts.schedule.length > 0 && (
          <CardBlock label={m.library_block_design()}><span className="text-subtext">{facts.schedule.join(" · ")}</span></CardBlock>
        )}
        {facts.protocol.length > 0 && (
          <CardBlock label={m.library_block_protocol()}><span className="text-subtext tabular-nums">{facts.protocol.join(" · ")}</span></CardBlock>
        )}
        {facts.finding && (
          <CardBlock label={m.library_block_finding()}><span className="line-clamp-2 leading-relaxed text-text">{facts.finding}</span></CardBlock>
        )}
        {outcomes.length > 0 && <CardBlock label={m.library_axis_outcome()}>{outcomes}</CardBlock>}
      </div>
      {snippet && (
        <p className="mt-3 mb-0 line-clamp-3 rounded-xl bg-neu px-3 py-2.5 text-xs leading-relaxed text-subtext shadow-neu-inset">
          <button
            type="button"
            className="me-1.5 rounded-md bg-neu px-1.5 text-xs tabular-nums shadow-neu-chip transition-shadow [&:hover]:text-primary [&:active]:shadow-neu-chip-inset text-text"
            onClick={() => onOpen(snippet.page, terms.find((t) => snippet.text.toLowerCase().includes(t.toLowerCase())) ?? terms[0])}
          >
            {m.library_page({ page: String(snippet.page) })}
          </button>
          <Highlighted text={snippet.text} terms={terms} />
        </p>
      )}
      <div className="mt-auto flex items-center gap-1 pt-4">
        <Button size="small" variant="neu-primary" className="rounded-xl px-3.5" onClick={() => onOpen(snippet?.page, terms[0])}>{m.library_view()}</Button>
        <ButtonLink
          size="small"
          variant="neu"
          className="ms-1.5 rounded-xl font-normal text-subtext no-underline"
          href={libraryPaperUrl(paper.id)}
          download={paper.fileName}
        >
          <Download size={13} /> {m.library_download()}
        </ButtonLink>
        {paper.meta.pages > 0 && (
          <span className="ms-auto text-xs text-muted tabular-nums">{m.library_pages({ count: String(paper.meta.pages) })}</span>
        )}
      </div>
    </article>
  );
}

function PaperDetailPage({
  opened,
  hit,
  korean,
  onOpen,
  onBack,
  onClose,
  onDetails,
}: {
  opened: Opened;
  hit: LibraryHit | undefined;
  korean: boolean;
  onOpen: (page?: number, find?: string) => void;
  onBack: () => void;
  onClose?: () => void;
  onDetails: (details: PaperDetails) => void;
}) {
  const { paper } = opened;
  const terms = hit?.matched ?? [];
  const paperCats = paperCategories(paper);
  const categories = AXES.flatMap((axis) => paperCats[axis].map((key) => ({ axis, key })));
  return (
    <div className="library-view flex h-full min-h-0 bg-neu">
      <section className="flex w-[40%] min-w-96 shrink-0 flex-col">
        <div className="flex shrink-0 items-center justify-between px-5 pt-4 pb-2">
          <Button variant="neu" className="rounded-xl" onClick={onBack}>
            <ArrowLeft size={14} /> {m.library_back()}
          </Button>
          {onClose && <CloseButton onClose={onClose} />}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
          <h1 className="m-0 text-xl leading-snug">{titleOf(paper)}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-subtext">
            <span className="tabular-nums">{paper.meta.year ?? m.library_year_unknown()}</span>
            <span>{paper.collections.join(", ")}</span>
            {paper.meta.lang && <span>{paper.meta.lang === "ko" ? m.library_lang_ko() : m.library_lang_en()}</span>}
            {paper.meta.pages > 0 && <span className="tabular-nums">{m.library_pages({ count: String(paper.meta.pages) })}</span>}
            {paper.meta.doi && <span className="font-mono">doi:{paper.meta.doi}</span>}
          </div>
          {categories.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {categories.map(({ axis, key }) => (
                <Badge key={`${axis}:${key}`} size="small" variant={axis === "ems_tech" ? "neu-accent" : "neu"} title={AXIS_LABEL[axis]()}>{taxonomyLabel(axis, key, korean)}</Badge>
              ))}
            </div>
          )}
          {hit?.snippets.map((snippet) => (
            <p key={snippet.page} className="mt-3 mb-0 text-sm leading-relaxed text-subtext">
              <button
                type="button"
                className="me-2 rounded-md bg-neu px-1.5 text-xs tabular-nums shadow-neu-chip transition-shadow [&:hover]:text-primary [&:active]:shadow-neu-chip-inset text-text"
                onClick={() => onOpen(snippet.page, terms.find((t) => snippet.text.toLowerCase().includes(t.toLowerCase())) ?? terms[0])}
              >
                {m.library_page({ page: String(snippet.page) })}
              </button>
              <Highlighted text={snippet.text} terms={terms} />
            </p>
          ))}
          {paper.details && (
            <StudyDetails
              details={paper.details}
              korean={korean}
              onOpen={onOpen}
              startOpen
              onCheck={async (checked) => onDetails(await setLibraryChecked(paper.id, checked, localDate(new Date())))}
            />
          )}
        </div>
      </section>
      <PaperViewer opened={opened} />
    </div>
  );
}

function StudyDetails({
  details,
  korean,
  onOpen,
  startOpen = false,
  onCheck,
}: {
  details: PaperDetails;
  korean: boolean;
  onOpen: (page?: number, find?: string) => void;
  startOpen?: boolean;
  /** Save a person's check of these details against the PDF. */
  onCheck?: (checked: boolean) => Promise<void>;
}) {
  const [open, setOpen] = useState(startOpen);
  const [saving, setSaving] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  async function check(checked: boolean) {
    if (!onCheck) return;
    setSaving(true);
    setCheckError(null);
    try {
      await onCheck(checked);
    } catch (error) {
      setCheckError(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  }
  const rows = detailRows(details, korean);
  const results = details.results ?? [];
  const cautions = detailCautions(details);
  const hasChange = results.some((row) => row.change);
  if (!rows.length && !results.length && !cautions.length) return null;
  const pageButton = (page: number, quote: string) => (
    <button
      type="button"
      className="ms-1.5 rounded-md bg-neu px-1.5 text-xs tabular-nums shadow-neu-chip transition-shadow [&:hover]:text-primary [&:active]:shadow-neu-chip-inset text-subtext"
      title={quote}
      onClick={() => onOpen(page, findPhrase(quote))}
    >
      {m.library_page({ page: String(page) })}
    </button>
  );
  return (
    <div className="mt-5">
      <Button variant="neu" className="rounded-xl" active={open} aria-expanded={open} onClick={() => setOpen(!open)}>
        <ChevronRight size={14} className={`transition-transform duration-120 ${open ? "rotate-90" : ""}`} />
        {m.library_details_toggle()}
        <DetailsBadge details={details} className="ms-1" />
      </Button>
      {cautions.length > 0 && (
        <div className="mt-3 rounded-2xl bg-accent-red-subtle px-4 py-3 text-sm">
          <div className="mb-1.5 flex items-center gap-1.5 font-medium text-accent-red">
            <TriangleAlert size={14} aria-hidden="true" />
            {m.library_caution()}
          </div>
          <ul className="m-0 flex list-disc flex-col gap-1 ps-5">
            {cautions.map((caution, i) => (
              <li key={i} className="leading-relaxed text-text">
                {caution.note}
                {caution.evidence.map((quote, j) => (
                  <span key={j}>{pageButton(quote.page, quote.quote)}</span>
                ))}
              </li>
            ))}
          </ul>
          <p className="mt-2 mb-0 text-xs text-subtext">{m.library_caution_hint()}</p>
        </div>
      )}
      {open && (
        <div className="mt-3 rounded-2xl bg-neu px-4 py-3.5 shadow-neu-raised">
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
                      {hasChange && (
                        <th className="py-1 pe-3 text-start font-medium">{m.library_details_change()}</th>
                      )}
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
                        {hasChange && <td className="py-1 pe-3">{row.change ?? ""}</td>}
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
          {onCheck && (
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-border-muted pt-3">
              {details.checked_by_person ? (
                <>
                  <span className="inline-flex items-center gap-1 text-sm text-accent-green">
                    <Check size={14} strokeWidth={2.5} />
                    {details.checked_at ? m.library_checked_on({ date: details.checked_at }) : m.library_details_checked()}
                  </span>
                  <Button size="small" variant="neu" className="ms-auto rounded-xl font-normal" disabled={saving} onClick={() => void check(false)}>
                    {saving ? <Spinner /> : null}
                    {m.library_unmark_checked()}
                  </Button>
                </>
              ) : (
                <>
                  <span className="min-w-0 flex-1 text-xs leading-relaxed text-subtext">{m.library_check_hint()}</span>
                  <Button size="small" variant="neu-primary" className="rounded-xl" disabled={saving} onClick={() => void check(true)}>
                    {saving ? <Spinner /> : <Check size={13} strokeWidth={2.5} />}
                    {m.library_mark_checked()}
                  </Button>
                </>
              )}
              {checkError && <p className="m-0 w-full text-xs text-accent-red">{m.library_check_failed({ error: checkError })}</p>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function PaperViewer({ opened }: { opened: Opened }) {
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const [failed, setFailed] = useState(false);
  const { paper, page, query } = opened;
  const url = libraryPaperUrl(paper.id);
  return (
    <aside className="m-4 ms-0 flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-2xl bg-background shadow-neu-raised">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-border ps-4 pe-2">
        <div className="min-w-0 flex-1 truncate text-sm font-medium" title={titleOf(paper)}>{titleOf(paper)}</div>
        <div ref={setSlot} className="flex min-w-0 shrink items-center" />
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
