//! A member sharing a project's `study/` folder with the operator through the
//! members gate (`gate/src/shares.mjs`), and the operator reading it back.
//! See docs/superpowers/specs/2026-12-09-prelab-share-design.md.

use std::path::{Path, PathBuf};

use serde::Serialize;
use serde_json::{json, Value};

use super::member::{self, GateError, MemberFile};

/// Must match `MAX_FILE_BYTES` and friends in gate/src/shares.mjs.
pub const MAX_FILE_BYTES: u64 = 4 * 1024 * 1024;
pub const MAX_FILES: usize = 300;
pub const MAX_SHARE_BYTES: u64 = 50 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ShareFile {
    /// Relative to `study/`, with `/` separators.
    pub path: String,
    pub size: u64,
    #[serde(skip)]
    pub abs: PathBuf,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Skipped {
    pub path: String,
    /// `data`, `refs_raw`, `hidden`, `link`, `too_big` or `name`.
    pub reason: &'static str,
}

#[derive(Debug, Default, Clone, PartialEq, Serialize)]
pub struct Collected {
    pub files: Vec<ShareFile>,
    pub skipped: Vec<Skipped>,
}

/// What pressing 운영자와 공유 would send from `study`, and what it leaves out.
/// Paths are sorted; links are never followed.
pub fn collect(study: &Path) -> Collected {
    let mut collected = Collected::default();
    walk(study, "", 0, &mut collected);
    collected.files.sort_by(|a, b| a.path.cmp(&b.path));
    collected
}

fn walk(dir: &Path, prefix: &str, depth: usize, out: &mut Collected) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    let mut entries: Vec<_> = entries.flatten().collect();
    entries.sort_by_key(|entry| entry.file_name());
    for entry in entries {
        let Some(name) = entry.file_name().to_str().map(str::to_string) else {
            out.skipped.push(Skipped {
                path: format!("{prefix}{}", entry.file_name().to_string_lossy()),
                reason: "name",
            });
            continue;
        };
        let rel = format!("{prefix}{name}");
        let Ok(meta) = std::fs::symlink_metadata(entry.path()) else {
            continue;
        };
        let skip = |reason| Skipped {
            path: if meta.is_dir() {
                format!("{rel}/")
            } else {
                rel.clone()
            },
            reason,
        };
        if name.starts_with('.') {
            out.skipped.push(skip("hidden"));
        } else if meta.file_type().is_symlink() {
            out.skipped.push(skip("link"));
        } else if meta.is_dir() {
            match rel.as_str() {
                "data" => out.skipped.push(skip("data")),
                "refs/raw" => out.skipped.push(skip("refs_raw")),
                _ if depth < 20 => walk(&entry.path(), &format!("{rel}/"), depth + 1, out),
                _ => {}
            }
        } else if meta.is_file() {
            if meta.len() > MAX_FILE_BYTES {
                out.skipped.push(skip("too_big"));
            } else {
                out.files.push(ShareFile {
                    path: rel,
                    size: meta.len(),
                    abs: entry.path(),
                });
            }
        }
    }
}

// --- the member's side ------------------------------------------------------

fn refuse(status: u16, code: &str, message: &str) -> GateError {
    GateError {
        status,
        code: code.into(),
        message: message.into(),
    }
}

fn signed_in() -> Result<MemberFile, GateError> {
    member::member_in(&member::dir()).ok_or_else(|| {
        refuse(
            401,
            "not_signed_in",
            "설정 → PreLab 계정에서 먼저 로그인해 주세요.",
        )
    })
}

/// Project ids and member ids as the gate accepts them in an address.
fn safe_key(key: &str) -> String {
    key.chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .take(80)
        .collect()
}

fn client(seconds: u64) -> Result<reqwest::Client, GateError> {
    crate::net::remote_client()
        .timeout(std::time::Duration::from_secs(seconds))
        .build()
        .map_err(|_| member::unreachable_error())
}

async fn reply_json(response: reqwest::Response) -> Result<Value, GateError> {
    let status = response.status().as_u16();
    let value: Value = response.json().await.unwrap_or(Value::Null);
    if (200..300).contains(&status) {
        Ok(value)
    } else {
        Err(member::gate_error(status, &value))
    }
}

/// The local preview: how many files would go and what stays here.
pub async fn preview(study: PathBuf) -> Collected {
    tokio::task::spawn_blocking(move || collect(&study))
        .await
        .unwrap_or_default()
}

/// This project's share as the gate has it, or null.
pub async fn current(project_id: &str) -> Result<Value, GateError> {
    let member = signed_in()?;
    let reply = member::call(
        reqwest::Method::GET,
        format!("{}/shares", member::trim_url(&member.gate_url)),
        Some(&member.token),
        None,
    )
    .await?;
    Ok(reply["shares"]
        .as_array()
        .and_then(|shares| {
            shares
                .iter()
                .find(|share| share["projectKey"] == project_id)
                .cloned()
        })
        .unwrap_or(Value::Null))
}

/// Sends a fresh snapshot of `study`: the list, each file, then "done".
pub async fn share(project_id: &str, title: &str, study: PathBuf) -> Result<Value, GateError> {
    let member = signed_in()?;
    let collected = preview(study).await;
    if collected.files.is_empty() {
        return Err(refuse(
            400,
            "nothing_to_share",
            "아직 공유할 연구 기록이 없습니다. 연구를 시작하면 study 폴더에 기록이 생깁니다.",
        ));
    }
    let total: u64 = collected.files.iter().map(|f| f.size).sum();
    if collected.files.len() > MAX_FILES || total > MAX_SHARE_BYTES {
        return Err(refuse(
            400,
            "share_too_big",
            "공유할 파일이 너무 많거나 큽니다(300개, 50MB까지). 필요 없는 파일을 study 폴더 밖으로 옮겨 주세요.",
        ));
    }
    let base = format!(
        "{}/shares/{}",
        member::trim_url(&member.gate_url),
        safe_key(project_id)
    );
    let list: Vec<Value> = collected
        .files
        .iter()
        .map(|f| json!({ "path": f.path, "size": f.size }))
        .collect();
    let started = member::call(
        reqwest::Method::POST,
        base.clone(),
        Some(&member.token),
        Some(json!({ "title": title, "files": list, "skipped": collected.skipped })),
    )
    .await?;
    let version = safe_key(started["version"].as_str().unwrap_or_default());
    let uploads = client(120)?;
    for file in &collected.files {
        let bytes = tokio::fs::read(&file.abs).await.map_err(|_| {
            refuse(
                409,
                "file_changed",
                &format!(
                    "{} 파일을 읽지 못했습니다. 잠시 뒤 다시 공유해 주세요.",
                    file.path
                ),
            )
        })?;
        let response = uploads
            .put(format!("{base}/{version}/file"))
            .query(&[("path", file.path.as_str())])
            .bearer_auth(&member.token)
            .header("content-type", "application/octet-stream")
            .body(bytes)
            .send()
            .await
            .map_err(|_| member::unreachable_error())?;
        reply_json(response).await?;
    }
    let done = member::call(
        reqwest::Method::POST,
        format!("{base}/{version}/done"),
        Some(&member.token),
        None,
    )
    .await?;
    Ok(json!({ "share": done["share"], "skipped": collected.skipped }))
}

pub async fn stop(project_id: &str) -> Result<Value, GateError> {
    let member = signed_in()?;
    member::call(
        reqwest::Method::DELETE,
        format!(
            "{}/shares/{}",
            member::trim_url(&member.gate_url),
            safe_key(project_id)
        ),
        Some(&member.token),
        None,
    )
    .await
}

// --- the operator's side ----------------------------------------------------

pub async fn operator_list() -> Result<Value, GateError> {
    let operator = member::operator_or_refuse()?;
    member::call(
        reqwest::Method::GET,
        format!("{}/admin/shares", member::trim_url(&operator.gate_url)),
        Some(&operator.operator_key),
        None,
    )
    .await
}

pub async fn operator_detail(member_id: &str, project: &str) -> Result<Value, GateError> {
    let operator = member::operator_or_refuse()?;
    member::call(
        reqwest::Method::GET,
        format!(
            "{}/admin/shares/{}/{}",
            member::trim_url(&operator.gate_url),
            safe_key(member_id),
            safe_key(project)
        ),
        Some(&operator.operator_key),
        None,
    )
    .await
}

/// One shared file: its bytes and the gate's content type and disposition.
pub struct SharedFile {
    pub bytes: Vec<u8>,
    pub content_type: String,
    pub disposition: String,
}

pub async fn operator_file(
    member_id: &str,
    project: &str,
    path: &str,
) -> Result<SharedFile, GateError> {
    let operator = member::operator_or_refuse()?;
    let response = client(60)?
        .get(format!(
            "{}/admin/shares/{}/{}/file",
            member::trim_url(&operator.gate_url),
            safe_key(member_id),
            safe_key(project)
        ))
        .query(&[("path", path)])
        .bearer_auth(&operator.operator_key)
        .send()
        .await
        .map_err(|_| member::unreachable_error())?;
    let status = response.status().as_u16();
    if !(200..300).contains(&status) {
        let value: Value = response.json().await.unwrap_or(Value::Null);
        return Err(member::gate_error(status, &value));
    }
    let header = |name: &str| {
        response
            .headers()
            .get(name)
            .and_then(|v| v.to_str().ok())
            .unwrap_or_default()
            .to_string()
    };
    let content_type = header("content-type");
    let disposition = header("content-disposition");
    let bytes = response
        .bytes()
        .await
        .map_err(|_| member::unreachable_error())?
        .to_vec();
    Ok(SharedFile {
        bytes,
        content_type,
        disposition,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::local::git::TemporaryDirectory;

    fn write(root: &Path, rel: &str, text: &str) {
        let path = root.join(rel);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }

    #[test]
    fn shares_the_study_record_but_not_raw_data_papers_hidden_or_big_files() {
        let temp = TemporaryDirectory::new("prelab-share").unwrap();
        let study = temp.path();
        write(study, "STATE.md", "state");
        write(study, "40-plan.md", "plan");
        write(study, "sim/n45/summary.json", "{}");
        write(study, "results/table.csv", "a,b");
        write(study, "data/participants.csv", "name,phone");
        write(study, "refs/raw/kci.json", "{}");
        write(study, "refs/notes.md", "notes");
        write(study, ".DS_Store", "x");
        write(study, "sim/.cache/x", "x");
        let big = std::fs::File::create(study.join("paper.pdf")).unwrap();
        big.set_len(MAX_FILE_BYTES + 1).unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink("/etc/hosts", study.join("hosts")).unwrap();

        let collected = collect(study);
        let paths: Vec<&str> = collected.files.iter().map(|f| f.path.as_str()).collect();
        assert_eq!(
            paths,
            [
                "40-plan.md",
                "STATE.md",
                "refs/notes.md",
                "results/table.csv",
                "sim/n45/summary.json"
            ]
        );
        assert_eq!(collected.files[0].size, 4);
        assert_eq!(collected.files[0].abs, study.join("40-plan.md"));

        let mut skipped: Vec<(&str, &str)> = collected
            .skipped
            .iter()
            .map(|s| (s.path.as_str(), s.reason))
            .collect();
        skipped.sort();
        let mut expected = vec![
            (".DS_Store", "hidden"),
            ("data/", "data"),
            ("paper.pdf", "too_big"),
            ("refs/raw/", "refs_raw"),
            ("sim/.cache/", "hidden"),
        ];
        #[cfg(unix)]
        expected.push(("hosts", "link"));
        expected.sort();
        assert_eq!(skipped, expected);
    }

    #[test]
    fn a_missing_study_folder_shares_nothing() {
        let temp = TemporaryDirectory::new("prelab-share").unwrap();
        assert_eq!(collect(&temp.path().join("study")), Collected::default());
    }
}
