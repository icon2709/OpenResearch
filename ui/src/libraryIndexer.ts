// Reads the text of library papers in the background, one at a time, and
// stores it with the details worked out from it. Module-level, so leaving the
// library screen doesn't stop a long first pass.
import { indexLibraryPaper, libraryPaperText, libraryPaperUrl, type LibraryPaper } from "./api";
import { buildMeta, pagesToIndex, RULES_VERSION, tidyPageText } from "./library";

export interface IndexProgress {
  running: boolean;
  done: number;
  total: number;
  /** File names whose text could not be read. */
  unreadable: string[];
}

let progress: IndexProgress = { running: false, done: 0, total: 0, unreadable: [] };
const listeners = new Set<() => void>();
const queue: LibraryPaper[] = [];
const queued = new Set<string>();
let onIndexed: (paper: LibraryPaper) => void = () => {};

function update(next: Partial<IndexProgress>) {
  progress = { ...progress, ...next };
  for (const listener of listeners) listener();
}

export function subscribeIndex(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const indexProgress = () => progress;

export const needsIndex = (paper: LibraryPaper) => !paper.indexed || paper.meta.rules < RULES_VERSION;

/** Queue papers whose text hasn't been read yet (or was read by older rules). */
export function indexPapers(papers: LibraryPaper[], indexed: (paper: LibraryPaper) => void) {
  onIndexed = indexed;
  const fresh = papers.filter((p) => needsIndex(p) && !queued.has(p.id));
  if (!fresh.length) return;
  for (const paper of fresh) {
    queued.add(paper.id);
    queue.push(paper);
  }
  update({ total: progress.running ? progress.total + fresh.length : fresh.length, done: progress.running ? progress.done : 0 });
  void run();
}

async function run() {
  if (progress.running) return;
  update({ running: true });
  const { readPdfPages } = await import("./pdfjsSetup");
  while (queue.length) {
    const paper = queue.shift()!;
    let pages: string[] = [];
    try {
      // Already-read papers keep their stored text (OCR of scans included);
      // only papers without any are read from the PDF.
      pages = await pagesToIndex(
        paper,
        () => libraryPaperText(paper.id),
        async () => (await readPdfPages(libraryPaperUrl(paper.id))).map(tidyPageText),
      );
    } catch {
      update({ unreadable: [...progress.unreadable, paper.fileName] });
    }
    try {
      // Stored even when unreadable, so the paper is found by its name and
      // isn't read again on every visit.
      onIndexed(await indexLibraryPaper(paper.id, pages, buildMeta(paper.fileName, pages)));
    } catch {
      queued.delete(paper.id);
    }
    update({ done: progress.done + 1 });
  }
  update({ running: false });
}
