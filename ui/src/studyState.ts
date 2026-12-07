// Reads the research-pack study record (`study/STATE.md` and the documents
// beside it) for the study overview in the artifacts panel.

import type { ArtifactEntry } from "./api";

export const STUDY_STATE_PATH = "study/STATE.md";
export const STUDY_STAGES = [0, 1, 2, 3, 4, 5, 6, 7, 8] as const;

export interface StudySection {
  heading: string;
  items: string[];
}

export interface StudyState {
  title: string;
  stage: number;
  done: number[];
  /** The `updated:` date as written, or null. */
  updated: string | null;
  sections: StudySection[];
}

export interface StudyDocument {
  stage: number;
  /** Markdown source, artifacts-relative. */
  path: string;
  /** Word file made from it (opens in Word or Hangul), or null. */
  docx: string | null;
  /** PDF made from it, or null. */
  pdf: string | null;
  /** Lives under `study/sim/`: simulated or test data, not study results. */
  simulated: boolean;
}

const HEADER = /<!--\s*study-state\s*\n([\s\S]*?)-->/;

/** The STATE.md header and its `##` sections, or null when it is not one. */
export function parseStudyState(md: string): StudyState | null {
  const header = HEADER.exec(md);
  if (!header) return null;
  const fields = new Map<string, string>();
  for (const line of header[1].split("\n")) {
    const at = line.indexOf(":");
    if (at > 0) fields.set(line.slice(0, at).trim(), line.slice(at + 1).trim());
  }
  const stage = Number.parseInt(fields.get("stage") ?? "", 10);
  const done = (fields.get("done") ?? "")
    .split(",")
    .map((v) => Number.parseInt(v.trim(), 10))
    .filter((v) => Number.isInteger(v));

  const sections: StudySection[] = [];
  let current: StudySection | null = null;
  for (const raw of md.slice(header.index + header[0].length).split("\n")) {
    const line = raw.trimEnd();
    const heading = /^##\s+(.+)$/.exec(line);
    if (heading) {
      current = { heading: heading[1].trim(), items: [] };
      sections.push(current);
    } else if (current && /^\s*[-*]\s+/.test(line)) {
      current.items.push(line.replace(/^\s*[-*]\s+/, "").trim());
    } else if (current && current.items.length > 0 && /^\s+\S/.test(line)) {
      // A wrapped bullet continues on an indented line.
      current.items[current.items.length - 1] += ` ${line.trim()}`;
    }
  }
  return {
    title: fields.get("title") ?? "",
    stage: Number.isInteger(stage) ? stage : 0,
    done,
    updated: fields.get("updated") || null,
    sections,
  };
}

/** Folders that hold sources or raw records rather than documents to read. */
const SKIP_DIRS = new Set(["study/refs", "study/pdfs", "study/data", "study/review/search", "study/review/fulltext"]);

function stageOf(path: string): number | null {
  const rel = path.slice("study/".length);
  const numbered = /^(\d)\d-[^/]+\.md$/.exec(rel);
  if (numbered) return Number(numbered[1]);
  if (rel.startsWith("results/")) return 6;
  if (rel.startsWith("paper/")) return 7;
  if (rel.startsWith("review/")) return 8;
  if (rel.startsWith("sim/")) {
    if (/\/results\//.test(rel)) return 6;
    if (/\/paper\//.test(rel)) return 7;
    return 1;
  }
  return null;
}

/** The file of type `ext` (".docx", ".pdf") made from `md`: the one with the
 * same name, or else a folder's single such file when no document shares its
 * name, which belongs to the folder's only document or else to its paper
 * (review/paper.md and review/review.docx). */
function companionFor(md: ArtifactEntry, siblings: ArtifactEntry[], ext: string): string | null {
  const strip = (path: string, suffix: string) =>
    path.toLowerCase().endsWith(suffix) ? path.slice(0, -suffix.length) : path;
  const made = siblings.filter((e) => !e.isDir && e.name.toLowerCase().endsWith(ext));
  const stem = strip(md.path, ".md");
  const same = made.find((e) => strip(e.path, ext) === stem);
  if (same) return same.path;
  if (made.length !== 1) return null;
  const mds = siblings.filter((e) => !e.isDir && /\.md$/i.test(e.name) && e.path !== STUDY_STATE_PATH);
  if (mds.some((e) => strip(e.path, ".md") === strip(made[0].path, ext))) return null;
  if (mds.length === 1 || md.name.toLowerCase() === "paper.md") return made[0].path;
  return null;
}

/** Markdown documents in `study/`, by stage, each with its Word file. */
export function studyDocuments(entries: ArtifactEntry[]): StudyDocument[] {
  const docs: StudyDocument[] = [];
  const walk = (list: ArtifactEntry[]) => {
    for (const e of list) {
      if (e.isDir) {
        if (!SKIP_DIRS.has(e.path)) walk(e.children ?? []);
        continue;
      }
      if (!e.path.startsWith("study/") || !/\.md$/i.test(e.name) || e.path === STUDY_STATE_PATH) continue;
      const stage = stageOf(e.path);
      if (stage == null) continue;
      docs.push({
        stage,
        path: e.path,
        docx: companionFor(e, list, ".docx"),
        pdf: companionFor(e, list, ".pdf"),
        simulated: e.path.startsWith("study/sim/"),
      });
    }
  };
  walk(entries);
  return docs.sort((a, b) => a.stage - b.stage || a.path.localeCompare(b.path));
}

/** Title for a document card: YAML `title`, else the first `#` heading. */
export function documentTitle(md: string, fallback: string): string {
  const yaml = /^---\n([\s\S]*?)\n---/.exec(md);
  const yamlTitle = yaml && /^title:\s*(.+)$/m.exec(yaml[1]);
  if (yamlTitle) return yamlTitle[1].trim().replace(/^["']|["']$/g, "");
  const visible = md.replace(/<!--[\s\S]*?-->/g, "");
  const heading = /^#\s+(.+)$/m.exec(visible);
  return heading ? heading[1].trim() : fallback;
}

/** Split a bullet into its leading tag and the rest: a `YYYY-MM-DD` date, or
 * a short label before the first colon (`5단계: …`). */
export function splitItemTag(item: string): [string | null, string] {
  const dated = /^(\d{4}-\d{2}-\d{2})\s+(.+)$/s.exec(item);
  if (dated) return [dated[1], dated[2]];
  const at = item.indexOf(":");
  if (at > 0 && at <= 14 && !item.startsWith("(")) {
    return [item.slice(0, at).trim(), item.slice(at + 1).trim()];
  }
  return [null, item];
}
