//! 논문 서재 (paper library): the PDFs a researcher owns, kept on this machine
//! under `<data dir>/library/`.
//!
//! - `papers/<id>.pdf` — copies of imported PDFs. The id comes from the file's
//!   content hash, so a paper imported twice (or found in two folders) is
//!   stored once and simply gains a second collection.
//! - `library.json` — one entry per paper: file name, collections, metadata.
//! - `text/<id>.json` — the page texts the dashboard extracted with pdf.js.
//!
//! Classification and query expansion (synonyms, categories) live in the
//! dashboard (`ui/src/library.ts`); this module stores, serves and searches.
//! Nothing here talks to a network.

use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::SystemTime;

use serde::{Deserialize, Serialize};
use sha2::{Digest as _, Sha256};

use crate::error::{anyhow, Result};

/// Folders below the picked one that are still walked.
const MAX_DEPTH: usize = 8;
/// A picked folder with more PDFs than this is almost certainly the wrong one.
const MAX_FILES: usize = 5000;
const SNIPPETS_PER_PAPER: usize = 3;

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct PaperMeta {
    pub title: Option<String>,
    pub year: Option<i32>,
    pub doi: Option<String>,
    pub lang: Option<String>,
    /// Axis (`subject`, `ems_tech`, …) → category keys.
    pub categories: BTreeMap<String, Vec<String>>,
    /// Manuals, brochures and other non-paper material.
    pub material: bool,
    pub pages: usize,
    /// Version of the dashboard's classification rules that produced this.
    pub rules: u32,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Paper {
    pub id: String,
    pub file_name: String,
    pub collections: Vec<String>,
    pub size: u64,
    pub added_ms: i64,
    #[serde(default)]
    pub indexed: bool,
    #[serde(default)]
    pub meta: PaperMeta,
    /// Study details (participants, EMS settings, results) saved by the
    /// research pack's `library_details.py` in `details/<id>.json`, each value
    /// with the page and sentence it came from. Read on listing, never stored
    /// in `library.json`.
    #[serde(default, skip_deserializing, skip_serializing_if = "Option::is_none")]
    pub details: Option<serde_json::Value>,
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct Catalog {
    #[serde(default)]
    papers: Vec<Paper>,
}

#[derive(Debug, Default, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ImportReport {
    pub added: usize,
    /// Already in the library (same content).
    pub already: usize,
    /// Files that are not PDFs, by name relative to the picked folder.
    pub skipped: Vec<String>,
    /// PDFs that could not be read or copied, with the reason.
    pub failed: Vec<String>,
}

#[derive(Debug, Serialize, PartialEq)]
pub struct Snippet {
    /// 1-based page number.
    pub page: usize,
    pub text: String,
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Hit {
    pub id: String,
    pub score: u32,
    pub in_title: bool,
    /// Search terms that occur in this paper, for highlighting.
    pub matched: Vec<String>,
    pub snippets: Vec<Snippet>,
}

#[derive(Serialize, Deserialize)]
struct PageText {
    pages: Vec<String>,
}

/// `<data dir>/library/`.
pub fn library_dir() -> PathBuf {
    crate::store::data_dir().join("library")
}

/// Serializes read-modify-write of `library.json` within this process.
static WRITE: Mutex<()> = Mutex::new(());

pub struct Library {
    root: PathBuf,
}

impl Library {
    pub fn open(root: impl Into<PathBuf>) -> Self {
        Self { root: root.into() }
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    fn catalog_path(&self) -> PathBuf {
        self.root.join("library.json")
    }

    fn text_path(&self, id: &str) -> PathBuf {
        self.root.join("text").join(format!("{id}.json"))
    }

    fn load(&self) -> Result<Catalog> {
        match std::fs::read(self.catalog_path()) {
            Ok(bytes) => serde_json::from_slice(&bytes)
                .map_err(|e| anyhow!("library.json is unreadable: {e}")),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Catalog::default()),
            Err(e) => Err(anyhow!("cannot read library.json: {e}")),
        }
    }

    fn save(&self, catalog: &Catalog) -> Result<()> {
        std::fs::create_dir_all(&self.root)?;
        write_atomic(&self.catalog_path(), &serde_json::to_vec_pretty(catalog)?)
    }

    pub fn list(&self) -> Result<Vec<Paper>> {
        let mut papers = self.load()?.papers;
        for paper in &mut papers {
            paper.details = self.details(&paper.id);
        }
        Ok(papers)
    }

    fn details(&self, id: &str) -> Option<serde_json::Value> {
        let bytes = std::fs::read(self.root.join("details").join(format!("{id}.json"))).ok()?;
        serde_json::from_slice(&bytes).ok()
    }

    /// Where a stored paper's PDF lives. Ids are checked so a request can't
    /// name a path outside `papers/`.
    pub fn paper_path(&self, id: &str) -> Result<PathBuf> {
        if !is_paper_id(id) {
            return Err(anyhow!("not a paper id"));
        }
        let path = self.root.join("papers").join(format!("{id}.pdf"));
        if path.is_file() {
            Ok(path)
        } else {
            Err(anyhow!("paper not found"))
        }
    }

    /// Adds or replaces the papers in the operator's `library.json`; papers
    /// only this machine has stay, after the operator's. Returns how many
    /// papers the operator's catalog has.
    pub fn merge_catalog(&self, operator: &[u8]) -> Result<usize> {
        let theirs: Catalog = serde_json::from_slice(operator)
            .map_err(|e| anyhow!("the operator's library.json is unreadable: {e}"))?;
        let _guard = WRITE.lock().unwrap_or_else(|e| e.into_inner());
        let mine = self.load()?;
        let count = theirs.papers.len();
        let mut papers = theirs.papers;
        let ids: std::collections::HashSet<String> = papers.iter().map(|p| p.id.clone()).collect();
        papers.extend(mine.papers.into_iter().filter(|p| !ids.contains(&p.id)));
        self.save(&Catalog { papers })?;
        Ok(count)
    }

    pub fn file_name(&self, id: &str) -> Result<String> {
        self.load()?
            .papers
            .into_iter()
            .find(|p| p.id == id)
            .map(|p| p.file_name)
            .ok_or_else(|| anyhow!("paper not found"))
    }

    /// Copy every PDF under `folder` into the library. A PDF directly in the
    /// folder joins a collection named after the folder; one in a subfolder
    /// joins a collection named after that top-level subfolder (so
    /// `EMS논문/홍길동 논문/a.pdf` lands in "홍길동 논문").
    pub fn import(&self, folder: &Path) -> Result<ImportReport> {
        if !folder.is_dir() {
            return Err(anyhow!("폴더가 아닙니다: {}", folder.display()));
        }
        let files = walk(folder)?;
        let _guard = WRITE.lock().unwrap_or_else(|e| e.into_inner());
        let mut catalog = self.load()?;
        let papers_dir = self.root.join("papers");
        std::fs::create_dir_all(&papers_dir)?;
        let folder_name = display_name(folder);
        let mut report = ImportReport::default();
        for path in files {
            let rel = path.strip_prefix(folder).unwrap_or(&path);
            // "/" on every system, so Windows reports the same text as macOS.
            let rel_text = rel
                .components()
                .map(|c| c.as_os_str().to_string_lossy())
                .collect::<Vec<_>>()
                .join("/");
            if !is_pdf_name(&path) {
                report.skipped.push(rel_text);
                continue;
            }
            let collection = match rel.components().count() {
                0 | 1 => folder_name.clone(),
                _ => rel
                    .components()
                    .next()
                    .map(|c| c.as_os_str().to_string_lossy().into_owned())
                    .unwrap_or_else(|| folder_name.clone()),
            };
            let bytes = match std::fs::read(&path) {
                Ok(bytes) => bytes,
                Err(e) => {
                    report.failed.push(format!("{rel_text}: {e}"));
                    continue;
                }
            };
            if !bytes.starts_with(b"%PDF") {
                report
                    .failed
                    .push(format!("{rel_text}: PDF 형식이 아닙니다"));
                continue;
            }
            let id = paper_id(&bytes);
            if let Some(paper) = catalog.papers.iter_mut().find(|p| p.id == id) {
                if !paper.collections.contains(&collection) {
                    paper.collections.push(collection);
                }
                report.already += 1;
                continue;
            }
            let dest = papers_dir.join(format!("{id}.pdf"));
            if let Err(e) = write_atomic(&dest, &bytes) {
                report.failed.push(format!("{rel_text}: {e}"));
                continue;
            }
            catalog.papers.push(Paper {
                id,
                file_name: path
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_default(),
                collections: vec![collection],
                size: bytes.len() as u64,
                added_ms: crate::store::now_ms(),
                indexed: false,
                meta: PaperMeta::default(),
                details: None,
            });
            report.added += 1;
        }
        self.save(&catalog)?;
        bump_generation();
        Ok(report)
    }

    /// A paper's stored page texts, or `None` when it has none yet. The
    /// dashboard re-classifies from these, so text added outside pdf.js (OCR
    /// of scanned papers) survives a rules change.
    pub fn pages(&self, id: &str) -> Result<Option<Vec<String>>> {
        if !is_paper_id(id) {
            return Err(anyhow!("not a paper id"));
        }
        match std::fs::read(self.text_path(id)) {
            Ok(bytes) => {
                let text: PageText = serde_json::from_slice(&bytes)
                    .map_err(|e| anyhow!("stored text is unreadable: {e}"))?;
                Ok(Some(text.pages))
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(anyhow!("cannot read stored text: {e}")),
        }
    }

    /// Record that a person has (or has not) checked a paper's study details
    /// against the PDF. Only `checked_by_person` and `checked_at` change; the
    /// values themselves are never touched here.
    pub fn set_checked(&self, id: &str, checked: bool, date: &str) -> Result<serde_json::Value> {
        if !is_paper_id(id) {
            return Err(anyhow!("not a paper id"));
        }
        let is_date = date.len() == 10
            && date.char_indices().all(|(i, c)| {
                if i == 4 || i == 7 {
                    c == '-'
                } else {
                    c.is_ascii_digit()
                }
            });
        if !is_date {
            return Err(anyhow!("date must look like 2026-12-08"));
        }
        let _guard = WRITE.lock().unwrap_or_else(|e| e.into_inner());
        let path = self.root.join("details").join(format!("{id}.json"));
        let bytes = std::fs::read(&path).map_err(|_| anyhow!("paper has no study details"))?;
        let mut details: serde_json::Value = serde_json::from_slice(&bytes)
            .map_err(|e| anyhow!("study details are unreadable: {e}"))?;
        let object = details
            .as_object_mut()
            .ok_or_else(|| anyhow!("study details are unreadable"))?;
        object.insert("checked_by_person".into(), checked.into());
        if checked {
            object.insert("checked_at".into(), date.into());
        } else {
            object.remove("checked_at");
        }
        let mut out = serde_json::to_vec_pretty(&details)?;
        out.push(b'\n');
        write_atomic(&path, &out)?;
        Ok(details)
    }

    /// Store the page texts and metadata the dashboard worked out for a paper.
    pub fn set_index(&self, id: &str, pages: Vec<String>, mut meta: PaperMeta) -> Result<Paper> {
        if !is_paper_id(id) {
            return Err(anyhow!("not a paper id"));
        }
        let _guard = WRITE.lock().unwrap_or_else(|e| e.into_inner());
        let mut catalog = self.load()?;
        let paper = catalog
            .papers
            .iter_mut()
            .find(|p| p.id == id)
            .ok_or_else(|| anyhow!("paper not found"))?;
        std::fs::create_dir_all(self.root.join("text"))?;
        meta.pages = pages.len();
        write_atomic(
            &self.text_path(id),
            &serde_json::to_vec(&PageText { pages })?,
        )?;
        paper.meta = meta;
        paper.indexed = true;
        let mut updated = paper.clone();
        self.save(&catalog)?;
        bump_generation();
        updated.details = self.details(id);
        Ok(updated)
    }

    /// Papers where every group has at least one term in the title, file name
    /// or text (AND across groups, OR within a group), best first.
    pub fn search(&self, groups: &[Vec<String>], limit: usize) -> Result<Vec<Hit>> {
        let groups: Vec<Vec<Term>> = groups
            .iter()
            .map(|g| g.iter().filter_map(|t| Term::new(t)).collect::<Vec<_>>())
            .filter(|g| !g.is_empty())
            .collect();
        if groups.is_empty() {
            return Ok(Vec::new());
        }
        let docs = self.docs()?;
        let mut hits: Vec<Hit> = docs.iter().filter_map(|d| score(d, &groups)).collect();
        hits.sort_by(|a, b| b.score.cmp(&a.score).then_with(|| a.id.cmp(&b.id)));
        hits.truncate(limit);
        Ok(hits)
    }

    /// Searchable documents, cached until the library changes.
    fn docs(&self) -> Result<std::sync::Arc<Vec<Doc>>> {
        let stamp = Stamp {
            root: self.root.clone(),
            modified: std::fs::metadata(self.catalog_path())
                .and_then(|m| m.modified())
                .ok(),
            generation: generation(),
        };
        let mut cache = DOCS.lock().unwrap_or_else(|e| e.into_inner());
        if let Some((cached, docs)) = cache.as_ref() {
            if *cached == stamp {
                return Ok(docs.clone());
            }
        }
        let catalog = self.load()?;
        let docs: Vec<Doc> = catalog
            .papers
            .into_iter()
            .map(|p| {
                let pages = if p.indexed {
                    std::fs::read(self.text_path(&p.id))
                        .ok()
                        .and_then(|b| serde_json::from_slice::<PageText>(&b).ok())
                        .map(|t| t.pages)
                        .unwrap_or_default()
                } else {
                    Vec::new()
                };
                let title = format!(
                    "{} {}",
                    p.meta.title.as_deref().unwrap_or_default(),
                    p.file_name
                );
                Doc {
                    id: p.id,
                    title: fold(&title),
                    folded: pages.iter().map(|t| fold(t)).collect(),
                    pages,
                }
            })
            .collect();
        let docs = std::sync::Arc::new(docs);
        *cache = Some((stamp, docs.clone()));
        Ok(docs)
    }
}

struct Doc {
    id: String,
    /// Folded title plus file name.
    title: String,
    pages: Vec<String>,
    folded: Vec<String>,
}

#[derive(PartialEq)]
struct Stamp {
    root: PathBuf,
    modified: Option<SystemTime>,
    generation: u64,
}

static DOCS: Mutex<Option<(Stamp, std::sync::Arc<Vec<Doc>>)>> = Mutex::new(None);
static GENERATION: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

fn generation() -> u64 {
    GENERATION.load(std::sync::atomic::Ordering::SeqCst)
}

fn bump_generation() {
    GENERATION.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
}

struct Term {
    original: String,
    folded: String,
    /// Short Latin words ("EMS", "pain") match whole words only, so "pain"
    /// does not hit "Spain".
    whole_word: bool,
}

impl Term {
    fn new(raw: &str) -> Option<Self> {
        let original = raw.split_whitespace().collect::<Vec<_>>().join(" ");
        if original.is_empty() {
            return None;
        }
        let folded = fold(&original);
        let whole_word = folded.chars().count() <= 4
            && folded
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-');
        Some(Self {
            original,
            folded,
            whole_word,
        })
    }

    /// Byte offsets of matches in folded text.
    fn find(&self, text: &str) -> Vec<usize> {
        text.match_indices(&self.folded)
            .map(|(i, _)| i)
            .filter(|&i| !self.whole_word || at_word_boundary(text, i, self.folded.len()))
            .collect()
    }
}

fn at_word_boundary(text: &str, start: usize, len: usize) -> bool {
    let bytes = text.as_bytes();
    let before = start == 0 || !bytes[start - 1].is_ascii_alphanumeric();
    let after = start + len >= bytes.len() || !bytes[start + len].is_ascii_alphanumeric();
    before && after
}

/// Lowercase without changing byte offsets, so a match position in the folded
/// text is also its position in the original (for snippets). ASCII whitespace
/// becomes a plain space.
fn fold(text: &str) -> String {
    text.chars()
        .map(|c| {
            if c.is_ascii() {
                if c.is_ascii_whitespace() {
                    ' '
                } else {
                    c.to_ascii_lowercase()
                }
            } else {
                let mut lower = c.to_lowercase();
                match (lower.next(), lower.next()) {
                    (Some(l), None) if l.len_utf8() == c.len_utf8() => l,
                    _ => c,
                }
            }
        })
        .collect()
}

fn score(doc: &Doc, groups: &[Vec<Term>]) -> Option<Hit> {
    let mut total = 0u32;
    let mut in_title = false;
    let mut matched: Vec<String> = Vec::new();
    // page index → (groups present, hits, first match offset)
    let mut pages: HashMap<usize, (usize, usize, usize)> = HashMap::new();
    for group in groups {
        let mut title_hit = false;
        let mut text_hits = 0usize;
        let mut group_pages: HashMap<usize, (usize, usize)> = HashMap::new();
        for term in group {
            let in_this_title = !term.find(&doc.title).is_empty();
            let mut found = in_this_title;
            title_hit |= in_this_title;
            for (page, text) in doc.folded.iter().enumerate() {
                let at = term.find(text);
                if let Some(&first) = at.first() {
                    found = true;
                    text_hits += at.len();
                    let entry = group_pages.entry(page).or_insert((0, first));
                    entry.0 += at.len();
                    entry.1 = entry.1.min(first);
                }
            }
            if found && !matched.contains(&term.original) {
                matched.push(term.original.clone());
            }
        }
        if !title_hit && text_hits == 0 {
            return None;
        }
        in_title |= title_hit;
        total += if title_hit { 30 } else { 0 } + text_hits.min(40) as u32;
        for (page, (hits, first)) in group_pages {
            let entry = pages.entry(page).or_insert((0, 0, first));
            entry.0 += 1;
            entry.1 += hits;
            entry.2 = entry.2.min(first);
        }
    }
    let mut ranked: Vec<(usize, (usize, usize, usize))> = pages.into_iter().collect();
    ranked.sort_by(|a, b| {
        (b.1 .0, b.1 .1)
            .cmp(&(a.1 .0, a.1 .1))
            .then_with(|| a.0.cmp(&b.0))
    });
    let snippets = ranked
        .into_iter()
        .take(SNIPPETS_PER_PAPER)
        .map(|(page, (_, _, first))| Snippet {
            page: page + 1,
            text: snippet(&doc.pages[page], first),
        })
        .collect();
    Some(Hit {
        id: doc.id.clone(),
        score: total,
        in_title,
        matched,
        snippets,
    })
}

fn snippet(text: &str, at: usize) -> String {
    let mut start = at.saturating_sub(80);
    while !text.is_char_boundary(start) {
        start -= 1;
    }
    let mut end = (at + 180).min(text.len());
    while !text.is_char_boundary(end) {
        end += 1;
    }
    let body = text[start..end]
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    format!(
        "{}{}{}",
        if start > 0 { "…" } else { "" },
        body,
        if end < text.len() { "…" } else { "" }
    )
}

fn paper_id(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    digest[..8].iter().map(|b| format!("{b:02x}")).collect()
}

pub(crate) fn is_paper_id(id: &str) -> bool {
    id.len() == 16
        && id
            .bytes()
            .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
}

fn is_pdf_name(path: &Path) -> bool {
    path.extension()
        .is_some_and(|e| e.to_string_lossy().eq_ignore_ascii_case("pdf"))
}

fn display_name(folder: &Path) -> String {
    folder
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| folder.to_string_lossy().into_owned())
}

/// Regular files under `folder`, skipping hidden entries and symlinks.
fn walk(folder: &Path) -> Result<Vec<PathBuf>> {
    let mut out = Vec::new();
    let mut stack = vec![(folder.to_path_buf(), 0usize)];
    while let Some((dir, depth)) = stack.pop() {
        let mut entries: Vec<_> = std::fs::read_dir(&dir)?.filter_map(|e| e.ok()).collect();
        entries.sort_by_key(|e| e.file_name());
        for entry in entries {
            let name = entry.file_name();
            if name.to_string_lossy().starts_with('.') {
                continue;
            }
            let Ok(kind) = entry.file_type() else {
                continue;
            };
            if kind.is_dir() {
                if depth < MAX_DEPTH {
                    stack.push((entry.path(), depth + 1));
                }
            } else if kind.is_file() {
                out.push(entry.path());
                if out.len() > MAX_FILES {
                    return Err(anyhow!(
                        "파일이 너무 많습니다({MAX_FILES}개 넘음). 논문 폴더를 골라 주세요."
                    ));
                }
            }
        }
    }
    out.sort();
    Ok(out)
}

pub(crate) fn write_atomic(path: &Path, bytes: &[u8]) -> Result<()> {
    let tmp = path.with_extension(format!("tmp-{}", std::process::id()));
    std::fs::write(&tmp, bytes)?;
    std::fs::rename(&tmp, path).map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        anyhow!("cannot write {}: {e}", path.display())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("orx-library-{name}-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn pdf(body: &str) -> Vec<u8> {
        format!("%PDF-1.4\n{body}\n%%EOF").into_bytes()
    }

    fn folder_with_papers() -> PathBuf {
        let src = temp("src").join("EMS논문");
        std::fs::create_dir_all(src.join("홍길동 논문")).unwrap();
        std::fs::write(src.join("2013_wb-ems.pdf"), pdf("a")).unwrap();
        std::fs::write(src.join("홍길동 논문").join("2018_빈도.pdf"), pdf("b")).unwrap();
        // the same paper again, in the subfolder
        std::fs::write(src.join("홍길동 논문").join("2013 copy.PDF"), pdf("a")).unwrap();
        std::fs::write(src.join("홍길동 논문").join("sensors.docx"), b"PK").unwrap();
        std::fs::write(src.join("broken.pdf"), b"not a pdf").unwrap();
        std::fs::write(src.join(".hidden.pdf"), pdf("c")).unwrap();
        src
    }

    #[test]
    fn import_copies_pdfs_once_and_names_collections_by_folder() {
        let lib = Library::open(temp("lib"));
        let src = folder_with_papers();
        let report = lib.import(&src).unwrap();
        assert_eq!(report.added, 2);
        assert_eq!(report.already, 1);
        assert_eq!(report.skipped, vec!["홍길동 논문/sensors.docx".to_string()]);
        assert_eq!(report.failed.len(), 1);
        assert!(report.failed[0].starts_with("broken.pdf"));

        let papers = lib.list().unwrap();
        assert_eq!(papers.len(), 2);
        let first = papers
            .iter()
            .find(|p| p.file_name == "2013_wb-ems.pdf")
            .unwrap();
        assert_eq!(first.collections, vec!["EMS논문", "홍길동 논문"]);
        let phd = papers
            .iter()
            .find(|p| p.file_name == "2018_빈도.pdf")
            .unwrap();
        assert_eq!(phd.collections, vec!["홍길동 논문"]);
        assert!(lib.paper_path(&phd.id).unwrap().is_file());

        // importing again adds nothing
        let again = lib.import(&src).unwrap();
        assert_eq!(again.added, 0);
        assert_eq!(again.already, 3);
        assert_eq!(lib.list().unwrap().len(), 2);
    }

    #[test]
    fn paper_paths_only_accept_ids() {
        let lib = Library::open(temp("ids"));
        assert!(lib.paper_path("../library").is_err());
        assert!(lib.paper_path("0123456789abcdef").is_err()); // not stored
    }

    fn indexed_library() -> (Library, String, String) {
        let lib = Library::open(temp("search"));
        let src = temp("papers");
        std::fs::write(src.join("2013_older.pdf"), pdf("1")).unwrap();
        std::fs::write(src.join("2018_빈도.pdf"), pdf("2")).unwrap();
        lib.import(&src).unwrap();
        let papers = lib.list().unwrap();
        let older = papers
            .iter()
            .find(|p| p.file_name.contains("older"))
            .unwrap()
            .id
            .clone();
        let korean = papers
            .iter()
            .find(|p| p.file_name.contains("빈도"))
            .unwrap()
            .id
            .clone();
        lib.set_index(
            &older,
            vec![
                "Whole-body electromyostimulation in older women. Background on Spain.".into(),
                "Muscle strength increased by 12% after WB-EMS in elderly women.".into(),
            ],
            PaperMeta {
                title: Some("WB-EMS in older women".into()),
                year: Some(2013),
                ..PaperMeta::default()
            },
        )
        .unwrap();
        lib.set_index(
            &korean,
            vec![
                "전신 전기근육자극 트레이닝 빈도에 따른 중년여성의 근력 변화. 근력은 증가하였다."
                    .into(),
            ],
            PaperMeta {
                title: Some("WB-EMS 트레이닝 빈도에 따른 근력 변화".into()),
                ..PaperMeta::default()
            },
        )
        .unwrap();
        (lib, older, korean)
    }

    #[test]
    fn search_needs_every_group_and_any_synonym_within_one() {
        let (lib, older, korean) = indexed_library();
        let groups = vec![
            vec!["근력".to_string(), "muscle strength".to_string()],
            vec![
                "노인".to_string(),
                "elderly".to_string(),
                "older".to_string(),
            ],
        ];
        let hits = lib.search(&groups, 20).unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].id, older);
        assert!(hits[0].in_title);
        assert_eq!(hits[0].snippets[0].page, 2);
        assert!(hits[0].snippets[0].text.contains("Muscle strength"));
        assert!(hits[0].matched.contains(&"muscle strength".to_string()));

        let korean_hits = lib.search(&[vec!["근력".to_string()]], 20).unwrap();
        assert_eq!(korean_hits.len(), 1);
        assert_eq!(korean_hits[0].id, korean);
        assert_eq!(korean_hits[0].snippets[0].page, 1);
    }

    #[test]
    fn short_latin_terms_match_whole_words() {
        let (lib, _, _) = indexed_library();
        assert!(lib
            .search(&[vec!["pain".to_string()]], 20)
            .unwrap()
            .is_empty());
        assert_eq!(lib.search(&[vec!["ems".to_string()]], 20).unwrap().len(), 2);
    }

    #[test]
    fn unindexed_papers_are_found_by_file_name() {
        let lib = Library::open(temp("names"));
        let src = temp("names-src");
        std::fs::write(src.join("2016_EMS 마이크로트레이닝.pdf"), pdf("x")).unwrap();
        lib.import(&src).unwrap();
        let hits = lib
            .search(&[vec!["마이크로트레이닝".to_string()]], 20)
            .unwrap();
        assert_eq!(hits.len(), 1);
        assert!(hits[0].snippets.is_empty());
    }

    #[test]
    fn stored_page_text_is_read_back_and_missing_text_is_none() {
        let (lib, older, _) = indexed_library();
        let pages = lib.pages(&older).unwrap().unwrap();
        assert_eq!(pages.len(), 2);
        assert!(pages[1].contains("12%"));
        let src = temp("unread");
        std::fs::write(src.join("2020_unread.pdf"), pdf("3")).unwrap();
        lib.import(&src).unwrap();
        let unread = lib
            .list()
            .unwrap()
            .into_iter()
            .find(|p| p.file_name.contains("unread"))
            .unwrap();
        assert_eq!(lib.pages(&unread.id).unwrap(), None);
        assert!(lib.pages("../library").is_err());
    }

    #[test]
    fn index_updates_metadata_and_page_count() {
        let (lib, older, _) = indexed_library();
        let paper = lib
            .list()
            .unwrap()
            .into_iter()
            .find(|p| p.id == older)
            .unwrap();
        assert!(paper.indexed);
        assert_eq!(paper.meta.pages, 2);
        assert_eq!(paper.meta.year, Some(2013));
        assert!(lib.set_index("nope", vec![], PaperMeta::default()).is_err());
    }

    #[test]
    fn saved_study_details_come_with_the_paper_but_stay_out_of_the_catalog() {
        let (lib, older, korean) = indexed_library();
        std::fs::create_dir_all(lib.root().join("details")).unwrap();
        std::fs::write(
            lib.root().join("details").join(format!("{older}.json")),
            r#"{"fields":{"sample_size":{"value":30,"page":1,"quote":"30 women"}}}"#,
        )
        .unwrap();
        let papers = lib.list().unwrap();
        let with = papers.iter().find(|p| p.id == older).unwrap();
        assert_eq!(
            with.details.as_ref().unwrap()["fields"]["sample_size"]["value"],
            30
        );
        assert!(papers
            .iter()
            .find(|p| p.id == korean)
            .unwrap()
            .details
            .is_none());
        // re-indexing keeps them and doesn't copy them into library.json
        let updated = lib
            .set_index(&older, vec!["x".into()], PaperMeta::default())
            .unwrap();
        assert!(updated.details.is_some());
        let catalog = std::fs::read_to_string(lib.root().join("library.json")).unwrap();
        assert!(!catalog.contains("sample_size"));
    }

    #[test]
    fn marking_details_checked_changes_only_the_check() {
        let (lib, older, korean) = indexed_library();
        let details = lib.root().join("details").join(format!("{older}.json"));
        std::fs::create_dir_all(details.parent().unwrap()).unwrap();
        std::fs::write(
            &details,
            r#"{"made_by":"AI","checked_by_person":false,"fields":{"sample_size":{"value":30,"page":1,"quote":"30 women"}}}"#,
        )
        .unwrap();

        let saved = lib.set_checked(&older, true, "2026-12-08").unwrap();
        assert_eq!(saved["checked_by_person"], true);
        assert_eq!(saved["checked_at"], "2026-12-08");
        let on_disk: serde_json::Value =
            serde_json::from_slice(&std::fs::read(&details).unwrap()).unwrap();
        assert_eq!(on_disk, saved);
        assert_eq!(on_disk["fields"]["sample_size"]["value"], 30);
        assert_eq!(on_disk["made_by"], "AI");

        let undone = lib.set_checked(&older, false, "2026-12-09").unwrap();
        assert_eq!(undone["checked_by_person"], false);
        assert!(undone.get("checked_at").is_none());

        // a paper without details, a bad id or a bad date is refused
        assert!(lib.set_checked(&korean, true, "2026-12-08").is_err());
        assert!(lib.set_checked("../x", true, "2026-12-08").is_err());
        assert!(lib.set_checked(&older, true, "tomorrow").is_err());
    }

    #[test]
    fn fold_keeps_byte_offsets() {
        for s in ["WB-EMS İstanbul Straße 근력\nÅ", "ΣΑΡΚΟΠΕΝΙΑ"] {
            assert_eq!(fold(s).len(), s.len());
        }
        assert_eq!(fold("Muscle\tStrength"), "muscle strength");
    }

    #[test]
    fn snippets_cut_on_character_boundaries() {
        let text = "가".repeat(200) + "근력" + &"나".repeat(200);
        let at = text.find("근력").unwrap();
        let s = snippet(&text, at);
        assert!(s.starts_with('…') && s.ends_with('…'));
        assert!(s.contains("근력"));
    }

    #[test]
    fn the_operators_catalog_replaces_their_papers_and_keeps_the_members_own() {
        let lib = Library::open(temp("merge"));
        let paper = |id: &str, name: &str| Paper {
            id: id.into(),
            file_name: name.into(),
            collections: vec![],
            size: 1,
            added_ms: 0,
            indexed: false,
            meta: PaperMeta::default(),
            details: None,
        };
        lib.save(&Catalog {
            papers: vec![
                paper("aaaaaaaaaaaaaaaa", "old name.pdf"),
                paper("bbbbbbbbbbbbbbbb", "mine.pdf"),
            ],
        })
        .unwrap();
        let operator = serde_json::to_vec(&Catalog {
            papers: vec![
                paper("cccccccccccccccc", "new.pdf"),
                paper("aaaaaaaaaaaaaaaa", "operator name.pdf"),
            ],
        })
        .unwrap();

        assert_eq!(lib.merge_catalog(&operator).unwrap(), 2);
        let names: Vec<(String, String)> = lib
            .list()
            .unwrap()
            .into_iter()
            .map(|p| (p.id, p.file_name))
            .collect();
        assert_eq!(
            names,
            [
                ("cccccccccccccccc".to_string(), "new.pdf".to_string()),
                (
                    "aaaaaaaaaaaaaaaa".to_string(),
                    "operator name.pdf".to_string()
                ),
                ("bbbbbbbbbbbbbbbb".to_string(), "mine.pdf".to_string()),
            ]
        );
        assert!(lib.merge_catalog(b"not json").is_err());
    }
}
