// Shared PDF.js setup for the viewer and the paper library's text reader. The
// legacy build polyfills the newest JS the modern one requires, so 2024-era
// Safari, WebKitGTK, and Chromium work.
import { getDocument, PDFWorker, version } from "pdfjs-dist/legacy/build/pdf.mjs";
import PdfWorker from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker";

// WebKit's streams aren't async-iterable, and PDF.js iterates one to extract page
// text; without this, find silently matches nothing in WKWebView and WebKitGTK.
if (!(Symbol.asyncIterator in ReadableStream.prototype)) {
  Object.defineProperty(ReadableStream.prototype, Symbol.asyncIterator, {
    configurable: true,
    writable: true,
    value: async function* (this: ReadableStream) {
      const reader = this.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) return;
          yield value;
        }
      } finally {
        reader.releaseLock();
      }
    },
  });
}

// Passed to every load, so destroying one document's task leaves the worker to
// the next; a task that made its own would tear it down with it.
export const pdfWorker = PDFWorker.create({ port: new PdfWorker() });

// Versioned because the server caches these unhashed files as immutable; see
// the pdfjs plugin in vite.config.ts.
const ASSETS = `/pdfjs/${version}/`;

/** Open a PDF with the fonts and character maps Korean and other CJK text needs. */
export function openPdf(url: string) {
  return getDocument({
    url,
    worker: pdfWorker,
    cMapUrl: `${ASSETS}cmaps/`,
    standardFontDataUrl: `${ASSETS}standard_fonts/`,
    wasmUrl: `${ASSETS}wasm/`,
    iccUrl: `${ASSETS}iccs/`,
  });
}

/** The text of every page, in order. */
export async function readPdfPages(url: string): Promise<string[]> {
  const task = openPdf(url);
  try {
    const pdf = await task.promise;
    const pages: string[] = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const content = await page.getTextContent();
      let text = "";
      for (const item of content.items) {
        if ("str" in item) text += item.str + (item.hasEOL ? "\n" : "");
      }
      pages.push(text);
      page.cleanup();
    }
    return pages;
  } finally {
    void task.destroy();
  }
}
