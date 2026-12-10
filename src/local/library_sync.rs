//! 운영자 논문 서재 for members: the operator sends their paper library to the
//! members gate (`gate/src/library.mjs`), and a member's PreLab receives it.
//! See docs/superpowers/specs/2026-12-09-prelab-library-sync-design.md.

use std::collections::HashSet;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest as _, Sha256};

use super::library::{self, Library};
use super::member::{self, GateError, MemberFile, OperatorFile};

/// Must match `PART_BYTES` in gate/src/library.mjs.
pub const PART_BYTES: u64 = 3 * 1024 * 1024;
/// In the member's library folder: the version last received.
const RECEIVED: &str = ".operator-library.json";

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct LibraryFile {
    pub path: String,
    pub sha: String,
    pub size: u64,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Manifest {
    pub version: String,
    /// ISO 8601, as the gate writes it.
    #[serde(default)]
    pub published_at: String,
    pub files: Vec<LibraryFile>,
}

/// The four kinds of file that travel: the catalog, papers, study details and
/// page text. Anything else (backups, notes) stays where it is.
pub fn is_library_path(path: &str) -> bool {
    if path == "library.json" {
        return true;
    }
    let Some((dir, name)) = path.split_once('/') else {
        return false;
    };
    let extension = match dir {
        "papers" => ".pdf",
        "details" | "text" => ".json",
        _ => return false,
    };
    name.strip_suffix(extension)
        .is_some_and(library::is_paper_id)
}

/// The files under `root` that go to members, sorted by path. Links are not
/// followed.
pub fn publishable(root: &Path) -> Vec<(String, PathBuf)> {
    let mut found = Vec::new();
    let catalog = root.join("library.json");
    if std::fs::symlink_metadata(&catalog).is_ok_and(|m| m.is_file()) {
        found.push(("library.json".to_string(), catalog));
    }
    for dir in ["details", "papers", "text"] {
        let Ok(entries) = std::fs::read_dir(root.join(dir)) else {
            continue;
        };
        for entry in entries.flatten() {
            let Some(name) = entry.file_name().to_str().map(str::to_string) else {
                continue;
            };
            let rel = format!("{dir}/{name}");
            let is_file = std::fs::symlink_metadata(entry.path()).is_ok_and(|m| m.is_file());
            if is_file && is_library_path(&rel) {
                found.push((rel, entry.path()));
            }
        }
    }
    found.sort();
    found
}

pub fn part_count(size: u64) -> u64 {
    size.div_ceil(PART_BYTES).max(1)
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn hash_file(path: &Path) -> std::io::Result<(String, u64)> {
    let mut file = std::fs::File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; 1 << 20];
    let mut size = 0u64;
    loop {
        let read = file.read(&mut buffer)?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
        size += read as u64;
    }
    Ok((hex(&hasher.finalize()), size))
}

/// The files of `manifest` this library does not already have as listed.
/// Refuses a manifest naming anything but the four kinds of file.
pub fn missing(root: &Path, manifest: &Manifest) -> Result<Vec<LibraryFile>, GateError> {
    let mut wanted = Vec::new();
    for file in &manifest.files {
        if !is_library_path(&file.path) {
            return Err(refuse(
                502,
                "bad_manifest",
                "운영자 서재 목록에 알 수 없는 파일이 있어 받지 않았습니다.",
            ));
        }
        let target = root.join(&file.path);
        let same = file.path != "library.json"
            && std::fs::metadata(&target).is_ok_and(|m| m.len() == file.size)
            && hash_file(&target).is_ok_and(|(sha, _)| sha == file.sha);
        if !same {
            wanted.push(file.clone());
        }
    }
    Ok(wanted)
}

// --- progress -----------------------------------------------------------------

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Job {
    /// `send` (operator) or `receive` (member).
    pub kind: String,
    pub running: bool,
    pub done_bytes: u64,
    pub total_bytes: u64,
    /// Papers in the library sent or received, once finished.
    pub papers: Option<usize>,
    pub error: Option<String>,
}

static JOB: Mutex<Option<Job>> = Mutex::new(None);

pub fn job() -> Option<Job> {
    JOB.lock().unwrap_or_else(|e| e.into_inner()).clone()
}

fn update(change: impl FnOnce(&mut Job)) {
    if let Some(job) = JOB.lock().unwrap_or_else(|e| e.into_inner()).as_mut() {
        change(job);
    }
}

/// Starts a job unless one is running; false if one already is.
fn begin(kind: &str) -> bool {
    let mut slot = JOB.lock().unwrap_or_else(|e| e.into_inner());
    if slot.as_ref().is_some_and(|job| job.running) {
        return false;
    }
    *slot = Some(Job {
        kind: kind.into(),
        running: true,
        ..Job::default()
    });
    true
}

fn finish(result: Result<usize, GateError>) {
    update(|job| {
        job.running = false;
        match result {
            Ok(papers) => job.papers = Some(papers),
            Err(error) => job.error = Some(error.message),
        }
    });
}

// --- talking to the gate ------------------------------------------------------

fn refuse(status: u16, code: &str, message: &str) -> GateError {
    GateError {
        status,
        code: code.into(),
        message: message.into(),
    }
}

fn client() -> Result<reqwest::Client, GateError> {
    crate::net::remote_client()
        .timeout(std::time::Duration::from_secs(120))
        .build()
        .map_err(|_| member::unreachable_error())
}

async fn checked(response: reqwest::Response) -> Result<reqwest::Response, GateError> {
    let status = response.status().as_u16();
    if (200..300).contains(&status) {
        Ok(response)
    } else {
        let value: Value = response.json().await.unwrap_or(Value::Null);
        Err(member::gate_error(status, &value))
    }
}

fn summary(manifest: &Manifest) -> Value {
    json!({
        "version": manifest.version,
        "publishedAt": manifest.published_at,
        "files": manifest.files.len(),
        "papers": manifest.files.iter().filter(|f| f.path.starts_with("papers/")).count(),
        "bytes": manifest.files.iter().map(|f| f.size).sum::<u64>(),
    })
}

async fn fetch_manifest(member: &MemberFile) -> Result<Option<Manifest>, GateError> {
    let reply = member::call(
        reqwest::Method::GET,
        format!("{}/library", member::trim_url(&member.gate_url)),
        Some(&member.token),
        None,
    )
    .await?;
    if reply["library"].is_null() {
        return Ok(None);
    }
    serde_json::from_value(reply["library"].clone())
        .map(Some)
        .map_err(|_| refuse(502, "bad_manifest", "운영자 서재 목록을 읽지 못했습니다."))
}

fn received_version(root: &Path) -> Option<String> {
    let bytes = std::fs::read(root.join(RECEIVED)).ok()?;
    let value: Value = serde_json::from_slice(&bytes).ok()?;
    value["version"].as_str().map(str::to_string)
}

/// What the 논문 서재 page shows about the operator's library.
pub async fn status() -> Value {
    let dir = member::dir();
    if let Some(operator) = member::operator_in(&dir) {
        let reply = member::call(
            reqwest::Method::GET,
            format!("{}/admin/library", member::trim_url(&operator.gate_url)),
            Some(&operator.operator_key),
            None,
        )
        .await;
        let (sent, error) = match reply {
            Ok(value) => (value["library"].clone(), Value::Null),
            Err(error) => (Value::Null, Value::String(error.message)),
        };
        return json!({ "role": "operator", "sent": sent, "error": error, "job": job() });
    }
    if let Some(member) = member::member_in(&dir) {
        let (remote, error) = match fetch_manifest(&member).await {
            Ok(manifest) => (
                manifest.as_ref().map(summary).unwrap_or(Value::Null),
                Value::Null,
            ),
            Err(error) => (Value::Null, Value::String(error.message)),
        };
        return json!({
            "role": "member",
            "remote": remote,
            "received": received_version(&library::library_dir()),
            "error": error,
            "job": job(),
        });
    }
    json!({ "role": "none", "job": job() })
}

/// Sends (operator) or receives (member) in the background; the page follows
/// progress through `status`.
pub fn start() -> Result<(), GateError> {
    let dir = member::dir();
    let root = library::library_dir();
    if let Some(operator) = member::operator_in(&dir) {
        if begin("send") {
            tokio::spawn(async move { finish(send(operator, root).await) });
        }
        return Ok(());
    }
    if let Some(member) = member::member_in(&dir) {
        if begin("receive") {
            tokio::spawn(async move { finish(receive(member, root).await) });
        }
        return Ok(());
    }
    Err(refuse(
        401,
        "not_signed_in",
        "설정 → PreLab 계정에서 먼저 로그인해 주세요.",
    ))
}

fn read_part(path: &Path, n: u64, len: u64) -> std::io::Result<Vec<u8>> {
    let mut file = std::fs::File::open(path)?;
    file.seek(SeekFrom::Start(n * PART_BYTES))?;
    let mut bytes = vec![0u8; len as usize];
    file.read_exact(&mut bytes)?;
    Ok(bytes)
}

fn unreadable(path: &str) -> GateError {
    refuse(
        409,
        "file_changed",
        &format!("{path} 파일을 읽지 못했습니다. 잠시 뒤 다시 보내 주세요."),
    )
}

async fn send(operator: OperatorFile, root: PathBuf) -> Result<usize, GateError> {
    let files = tokio::task::spawn_blocking(move || {
        publishable(&root)
            .into_iter()
            .map(|(path, abs)| {
                let (sha, size) = hash_file(&abs).map_err(|_| unreadable(&path))?;
                Ok((LibraryFile { path, sha, size }, abs))
            })
            .collect::<Result<Vec<_>, GateError>>()
    })
    .await
    .map_err(|_| refuse(500, "failed", "서재를 읽다가 멈췄습니다."))??;
    if !files.iter().any(|(file, _)| file.path == "library.json") {
        return Err(refuse(
            400,
            "empty_library",
            "보낼 논문이 없습니다. 먼저 논문 서재에 논문을 넣어 주세요.",
        ));
    }

    let base = format!("{}/admin/library", member::trim_url(&operator.gate_url));
    let stored = member::call(
        reqwest::Method::GET,
        format!("{base}/parts"),
        Some(&operator.operator_key),
        None,
    )
    .await?;
    let stored: HashSet<String> = stored["parts"]
        .as_array()
        .map(|parts| {
            parts
                .iter()
                .filter_map(|p| p.as_str().map(str::to_string))
                .collect()
        })
        .unwrap_or_default();

    let mut uploads = Vec::new();
    for (file, abs) in &files {
        for n in 0..part_count(file.size) {
            if !stored.contains(&format!("{}/{n}", file.sha)) {
                let len = PART_BYTES.min(file.size - n * PART_BYTES);
                uploads.push((file, abs.clone(), n, len));
            }
        }
    }
    let total: u64 = uploads.iter().map(|(_, _, _, len)| len).sum();
    update(|job| job.total_bytes = total);

    let http = client()?;
    for (file, abs, n, len) in uploads {
        let path = file.path.clone();
        let bytes = tokio::task::spawn_blocking(move || read_part(&abs, n, len))
            .await
            .ok()
            .and_then(|read| read.ok())
            .ok_or_else(|| unreadable(&path))?;
        let response = http
            .put(format!("{base}/parts/{}/{n}", file.sha))
            .bearer_auth(&operator.operator_key)
            .header("content-type", "application/octet-stream")
            .body(bytes)
            .send()
            .await
            .map_err(|_| member::unreachable_error())?;
        checked(response).await?;
        update(|job| job.done_bytes += len);
    }

    let list: Vec<&LibraryFile> = files.iter().map(|(file, _)| file).collect();
    let reply = member::call(
        reqwest::Method::POST,
        base,
        Some(&operator.operator_key),
        Some(json!({ "files": list })),
    )
    .await?;
    Ok(reply["library"]["papers"].as_u64().unwrap_or_default() as usize)
}

async fn download(
    http: &reqwest::Client,
    member: &MemberFile,
    file: &LibraryFile,
) -> Result<Vec<u8>, GateError> {
    let base = member::trim_url(&member.gate_url);
    let mut bytes = Vec::with_capacity(file.size as usize);
    for n in 0..part_count(file.size) {
        let response = http
            .get(format!("{base}/library/parts/{}/{n}", file.sha))
            .bearer_auth(&member.token)
            .send()
            .await
            .map_err(|_| member::unreachable_error())?;
        let part = checked(response)
            .await?
            .bytes()
            .await
            .map_err(|_| member::unreachable_error())?;
        update(|job| job.done_bytes += part.len() as u64);
        bytes.extend_from_slice(&part);
    }
    if bytes.len() as u64 != file.size || hex(&Sha256::digest(&bytes)) != file.sha {
        return Err(refuse(
            502,
            "corrupt",
            &format!(
                "{} 파일이 온전히 오지 않았습니다. 운영자에게 서재를 다시 보내 달라고 해 주세요.",
                file.path
            ),
        ));
    }
    Ok(bytes)
}

fn save_failed(path: &str) -> GateError {
    refuse(
        500,
        "save_failed",
        &format!("{path} 파일을 이 컴퓨터에 저장하지 못했습니다. 저장 공간을 확인해 주세요."),
    )
}

async fn receive(member: MemberFile, root: PathBuf) -> Result<usize, GateError> {
    let manifest = fetch_manifest(&member)
        .await?
        .ok_or_else(|| refuse(404, "no_library", "운영자가 아직 서재를 보내지 않았습니다."))?;
    let plan_root = root.clone();
    let plan_manifest = manifest.clone();
    let wanted = tokio::task::spawn_blocking(move || missing(&plan_root, &plan_manifest))
        .await
        .map_err(|_| refuse(500, "failed", "서재를 확인하다가 멈췄습니다."))??;
    let total: u64 = wanted.iter().map(|f| f.size).sum();
    update(|job| job.total_bytes = total);

    let http = client()?;
    let mut catalog = None;
    for file in &wanted {
        let bytes = download(&http, &member, file).await?;
        if file.path == "library.json" {
            catalog = Some(bytes);
            continue;
        }
        let target = root.join(&file.path);
        let path = file.path.clone();
        tokio::task::spawn_blocking(move || {
            std::fs::create_dir_all(target.parent().unwrap_or(&target))?;
            library::write_atomic(&target, &bytes)
        })
        .await
        .ok()
        .and_then(|saved| saved.ok())
        .ok_or_else(|| save_failed(&path))?;
    }

    // The catalog last, so the list never names papers not yet on disk.
    let catalog = catalog.ok_or_else(|| save_failed("library.json"))?;
    let version = manifest.version.clone();
    tokio::task::spawn_blocking(move || {
        let papers = Library::open(&root).merge_catalog(&catalog)?;
        library::write_atomic(
            &root.join(RECEIVED),
            &serde_json::to_vec(&json!({ "version": version }))?,
        )?;
        Ok::<usize, crate::error::Error>(papers)
    })
    .await
    .ok()
    .and_then(|merged| merged.ok())
    .ok_or_else(|| save_failed("library.json"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::local::git::TemporaryDirectory;

    const ID: &str = "00700a5d90a96188";

    fn write(root: &Path, rel: &str, bytes: &[u8]) {
        let path = root.join(rel);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, bytes).unwrap();
    }

    #[test]
    fn only_the_catalog_papers_details_and_page_text_travel() {
        let temp = TemporaryDirectory::new("prelab-library-sync").unwrap();
        let root = temp.path();
        write(root, "library.json", b"{}");
        write(root, &format!("papers/{ID}.pdf"), b"%PDF");
        write(root, &format!("details/{ID}.json"), b"{}");
        write(root, &format!("text/{ID}.json"), b"{}");
        write(root, &format!("text_before_ocr/{ID}.json"), b"{}");
        write(root, &format!("details_before_cautions/{ID}.json"), b"{}");
        write(root, "확인_순서.md", b"note");
        write(root, ".operator-library.json", b"{}");
        write(root, "papers/notes.txt", b"x");
        write(root, &format!("papers/{}.pdf", ID.to_uppercase()), b"x");
        #[cfg(unix)]
        std::os::unix::fs::symlink("/etc/hosts", root.join("text/1111111111111111.json")).unwrap();

        let paths: Vec<String> = publishable(root).into_iter().map(|(p, _)| p).collect();
        assert_eq!(
            paths,
            [
                format!("details/{ID}.json"),
                "library.json".to_string(),
                format!("papers/{ID}.pdf"),
                format!("text/{ID}.json"),
            ]
        );
        for bad in [
            "../library.json",
            "papers/../../x.pdf",
            "papers/a/b.pdf",
            "text_before_ocr/x.json",
            "",
        ] {
            assert!(!is_library_path(bad), "{bad}");
        }
    }

    #[test]
    fn only_files_that_differ_are_fetched_and_the_catalog_always_is() {
        let temp = TemporaryDirectory::new("prelab-library-sync").unwrap();
        let root = temp.path();
        write(root, &format!("papers/{ID}.pdf"), b"same");
        write(root, &format!("text/{ID}.json"), b"old");
        write(root, "library.json", b"{}");
        let entry = |path: &str, bytes: &[u8]| LibraryFile {
            path: path.into(),
            sha: hex(&Sha256::digest(bytes)),
            size: bytes.len() as u64,
        };
        let manifest = Manifest {
            version: "v1".into(),
            published_at: "2026-12-09T00:00:00.000Z".into(),
            files: vec![
                entry("library.json", b"{}"),
                entry(&format!("papers/{ID}.pdf"), b"same"),
                entry(&format!("text/{ID}.json"), b"new"),
                entry(&format!("details/{ID}.json"), b"{}"),
            ],
        };
        let wanted: Vec<String> = missing(root, &manifest)
            .unwrap()
            .into_iter()
            .map(|f| f.path)
            .collect();
        assert_eq!(
            wanted,
            [
                "library.json".to_string(),
                format!("text/{ID}.json"),
                format!("details/{ID}.json"),
            ]
        );

        let hostile = Manifest {
            files: vec![entry("../../.ssh/authorized_keys", b"x")],
            ..manifest
        };
        assert_eq!(missing(root, &hostile).unwrap_err().code, "bad_manifest");
    }

    #[test]
    fn the_gates_manifest_is_read_as_the_gate_writes_it() {
        let manifest: Manifest = serde_json::from_str(
            r#"{"version":"v","publishedAt":"2026-12-09T00:00:00.000Z","files":[{"path":"library.json","sha":"ab","size":2}]}"#,
        )
        .unwrap();
        assert_eq!(manifest.published_at, "2026-12-09T00:00:00.000Z");
        assert_eq!(manifest.files[0].size, 2);
    }

    #[test]
    fn parts_match_the_gate() {
        assert_eq!(part_count(0), 1);
        assert_eq!(part_count(PART_BYTES), 1);
        assert_eq!(part_count(PART_BYTES + 1), 2);
    }
}
