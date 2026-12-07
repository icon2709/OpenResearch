import "pdfjs-dist/legacy/web/pdf_viewer.css";
import {
  EventBus,
  LinkTarget,
  PDFFindController,
  PDFLinkService,
  PDFViewer,
} from "pdfjs-dist/legacy/web/pdf_viewer.mjs";
import { ChevronDown, ChevronUp, Minus, MoveHorizontal, Plus, Search } from "lucide-react";
import { useContext, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { fmtNumber } from "../i18n";
import { m } from "../paraglide/messages.js";
import { openPdf } from "../pdfjsSetup";
import { MediaDownloadButton, MediaToolbarSlot } from "./mediaToolbar";
import { IconButton, Input } from "./ui";

type FindMatches = { current: number; total: number };

/** Every webview gets PDF.js: WebKitGTK has no PDF viewer of its own. */
export default function PdfPreview({
  url,
  name,
  download,
  onError,
  initialPage,
  initialQuery,
}: {
  url: string;
  name: string;
  download: boolean;
  onError: () => void;
  /** Page to open at (1-based); read once, when the document loads. */
  initialPage?: number;
  /** Words to find and highlight once the document loads. */
  initialQuery?: string;
}) {
  const paneRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const findInputRef = useRef<HTMLInputElement>(null);
  const viewerRef = useRef<PDFViewer | null>(null);
  const eventBusRef = useRef<EventBus | null>(null);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const initialRef = useRef({ page: initialPage, query: initialQuery });
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(0);
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<FindMatches | null>(null);
  const toolbarSlot = useContext(MediaToolbarSlot);

  useEffect(() => {
    const pane = paneRef.current;
    const container = containerRef.current;
    if (!pane || !container) return;
    const eventBus = new EventBus();
    const linkService = new PDFLinkService({
      eventBus,
      externalLinkTarget: LinkTarget.BLANK,
      externalLinkRel: "noopener noreferrer",
    });
    // One count once the scan finishes, not one per page for the live region.
    const findController = new PDFFindController({
      eventBus,
      linkService,
      updateMatchesCountOnProgress: false,
    });
    const listeners = new AbortController();
    // A variable, not a literal: the typings omit `abortSignal`, which tears down
    // the viewer's own scroll listener and ResizeObserver.
    const options = {
      container,
      eventBus,
      linkService,
      findController,
      abortSignal: listeners.signal,
    };
    const viewer = new PDFViewer(options);
    linkService.setViewer(viewer);
    eventBus.on("pagesinit", () => {
      viewer.currentScaleValue = "page-width";
      const { page: startPage, query: startQuery } = initialRef.current;
      if (startPage && startPage > 1) viewer.currentPageNumber = startPage;
      if (startQuery) {
        setQuery(startQuery);
        // Find starts from the current page, so the first hit is on startPage.
        find(startQuery, false);
      }
    });
    eventBus.on("pagechanging", ({ pageNumber }: { pageNumber: number }) => setPage(pageNumber));
    const onMatches = ({ matchesCount }: { matchesCount: FindMatches }) => setMatches(matchesCount);
    eventBus.on("updatefindmatchescount", onMatches);
    eventBus.on("updatefindcontrolstate", onMatches);
    viewerRef.current = viewer;
    eventBusRef.current = eventBus;

    // Page-width is a fit, not a size: keep fitting as the pane resizes. The
    // pane, not the scroller, whose width changes as its scrollbar comes and goes.
    const resize = new ResizeObserver(() => {
      if (viewer.currentScaleValue === "page-width") viewer.currentScaleValue = "page-width";
    });
    resize.observe(pane);

    const task = openPdf(url);
    let cancelled = false;
    task.promise.then(
      (pdf) => {
        if (cancelled) return;
        // The viewer hands the document to the find controller itself.
        viewer.setDocument(pdf);
        linkService.setDocument(pdf);
        setPageCount(pdf.numPages);
      },
      () => {
        if (!cancelled) onErrorRef.current();
      },
    );
    return () => {
      cancelled = true;
      resize.disconnect();
      // Cancels rendering and releases the text layers, which PDF.js otherwise
      // keeps in a module-level map. The typings don't admit null.
      Reflect.apply(viewer.setDocument, viewer, [null]);
      listeners.abort();
      void task.destroy();
      viewerRef.current = null;
      eventBusRef.current = null;
    };
  }, [url]);

  function find(text: string, again: boolean, previous = false) {
    eventBusRef.current?.dispatch("find", {
      source: null,
      type: again ? "again" : "",
      query: text,
      caseSensitive: false,
      entireWord: false,
      highlightAll: true,
      findPrevious: previous,
      matchDiacritics: false,
    });
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    // The page text is split across positioned spans, which the webview's own
    // find doesn't search as one document.
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "f") {
      event.preventDefault();
      findInputRef.current?.focus();
      findInputRef.current?.select();
    }
  }

  const controls = (
    <>
      <span className="px-1 text-xs text-muted tabular-nums whitespace-nowrap @max-xl:hidden">
        {pageCount ? `${fmtNumber(page)} / ${fmtNumber(pageCount)}` : ""}
      </span>
      <IconButton
        size="small"
        aria-label={m.image_zoom_out()}
        data-tip={m.image_zoom_out()}
        data-tip-align="end"
        onClick={() => viewerRef.current?.decreaseScale()}
      >
        <Minus size={13} />
      </IconButton>
      <IconButton
        size="small"
        className="@max-lg:hidden"
        aria-label={m.pdf_preview_fit_width()}
        data-tip={m.pdf_preview_fit_width()}
        data-tip-align="end"
        onClick={() => {
          if (viewerRef.current) viewerRef.current.currentScaleValue = "page-width";
        }}
      >
        <MoveHorizontal size={13} />
      </IconButton>
      <IconButton
        size="small"
        aria-label={m.image_zoom_in()}
        data-tip={m.image_zoom_in()}
        data-tip-align="end"
        onClick={() => viewerRef.current?.increaseScale()}
      >
        <Plus size={13} />
      </IconButton>
      <div className="flex h-7 w-36 min-w-20 shrink items-center overflow-hidden gap-0.5 rounded-md border border-border bg-background ps-2 pe-0.5 focus-within:border-text">
        <Search size={13} className="shrink-0 text-muted" />
        <Input
          ref={findInputRef}
          variant="inline"
          className="h-full min-w-0 flex-1 border-b-0 ps-1 text-xs [&::-webkit-search-cancel-button]:hidden"
          type="search"
          aria-label={m.pdf_preview_find()}
          data-tip={m.pdf_preview_find()}
          data-tip-align="end"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            // The new count arrives only once the whole document is scanned.
            setMatches(null);
            find(event.target.value, false);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              find(query, true, event.shiftKey);
            }
          }}
        />
        <span className="text-xs text-muted tabular-nums whitespace-nowrap" aria-live="polite">
          {query && matches
            ? matches.total
              ? `${fmtNumber(matches.current)} / ${fmtNumber(matches.total)}`
              : fmtNumber(0)
            : ""}
        </span>
        <IconButton
          size="small"
          className="size-6"
          aria-label={m.pdf_preview_previous_match()}
          data-tip={m.pdf_preview_previous_match()}
          data-tip-align="end"
          disabled={!query}
          onClick={() => find(query, true, true)}
        >
          <ChevronUp size={13} />
        </IconButton>
        <IconButton
          size="small"
          className="size-6"
          aria-label={m.pdf_preview_next_match()}
          data-tip={m.pdf_preview_next_match()}
          data-tip-align="end"
          disabled={!query}
          onClick={() => find(query, true)}
        >
          <ChevronDown size={13} />
        </IconButton>
      </div>
      {download && <MediaDownloadButton url={url} name={name} />}
    </>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col" onKeyDown={onKeyDown}>
      {toolbarSlot &&
        createPortal(<div className="flex min-w-0 shrink items-center gap-1">{controls}</div>, toolbarSlot)}
      {/* PDFViewer requires an absolutely positioned scroll container. */}
      <div ref={paneRef} className="relative min-h-0 flex-1 bg-panel">
        {/* Focusable, so a click in the pages keeps Cmd/Ctrl+F here and the keys scroll. */}
        <div
          ref={containerRef}
          role="document"
          aria-label={name}
          tabIndex={0}
          className="absolute inset-0 overflow-auto focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-text focus-visible:-outline-offset-2"
        >
          <div className="pdfViewer" />
        </div>
      </div>
    </div>
  );
}
