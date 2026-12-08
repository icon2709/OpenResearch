//! Settings → PreLab 계정 and 운영자: sign-up, sign-in and the operator's
//! approval list, passed through to the members gate.

use super::*;
use crate::local::library_sync;
use crate::local::member::{self, GateError};
use crate::local::share;

fn gate_failure(error: GateError) -> ApiError {
    let status = StatusCode::from_u16(error.status).unwrap_or(StatusCode::BAD_GATEWAY);
    ApiError(status, error.message)
}

pub(super) async fn member_status() -> ApiResult {
    Ok(Json(member::status().await))
}

#[derive(Deserialize)]
pub(super) struct SignupReq {
    name: String,
    email: String,
    password: String,
}

pub(super) async fn member_signup(Json(req): Json<SignupReq>) -> ApiResult {
    member::signup(&req.name, &req.email, &req.password)
        .await
        .map(Json)
        .map_err(gate_failure)
}

#[derive(Deserialize)]
pub(super) struct LoginReq {
    email: String,
    password: String,
}

pub(super) async fn member_login(Json(req): Json<LoginReq>) -> ApiResult {
    member::login(&req.email, &req.password)
        .await
        .map_err(gate_failure)?;
    Ok(Json(member::status().await))
}

pub(super) async fn member_logout() -> ApiResult {
    member::logout().await.map_err(gate_failure)?;
    Ok(Json(member::status().await))
}

pub(super) async fn operator_members() -> ApiResult {
    member::operator_members()
        .await
        .map(Json)
        .map_err(gate_failure)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct OperatorActReq {
    action: String,
    #[serde(default)]
    cap_usd: Option<f64>,
}

pub(super) async fn operator_act(
    Path(id): Path<String>,
    Json(req): Json<OperatorActReq>,
) -> ApiResult {
    member::operator_act(&id, &req.action, req.cap_usd)
        .await
        .map(Json)
        .map_err(gate_failure)
}

// --- 운영자와 공유 (local::share) -------------------------------------------

fn project_study(id: &str) -> std::result::Result<(String, std::path::PathBuf), ApiError> {
    let project = Store::open()?
        .get_local_project(id)?
        .ok_or_else(|| not_found("project"))?;
    let study = local::files::files_dir(&project).join("study");
    Ok((project.name, study))
}

/// What this project's share looks like: what would go, what stays here,
/// and the share the gate already has (null when not shared or signed out).
pub(super) async fn project_share_status(Path(id): Path<String>) -> ApiResult {
    let (_, study) = project_study(&id)?;
    let preview = share::preview(study).await;
    let bytes: u64 = preview.files.iter().map(|f| f.size).sum();
    let (current, notice) = match share::current(&id).await {
        Ok(current) => (current, Value::Null),
        Err(error) => (Value::Null, Value::String(error.message)),
    };
    Ok(Json(json!({
        "fileCount": preview.files.len(),
        "bytes": bytes,
        "skipped": preview.skipped,
        "share": current,
        "notice": notice,
    })))
}

pub(super) async fn project_share(Path(id): Path<String>) -> ApiResult {
    let (title, study) = project_study(&id)?;
    share::share(&id, &title, study)
        .await
        .map(Json)
        .map_err(gate_failure)
}

pub(super) async fn project_share_stop(Path(id): Path<String>) -> ApiResult {
    share::stop(&id).await.map(Json).map_err(gate_failure)
}

pub(super) async fn operator_shares() -> ApiResult {
    share::operator_list().await.map(Json).map_err(gate_failure)
}

pub(super) async fn operator_share(
    Path((member_id, project)): Path<(String, String)>,
) -> ApiResult {
    share::operator_detail(&member_id, &project)
        .await
        .map(Json)
        .map_err(gate_failure)
}

#[derive(Deserialize)]
pub(super) struct SharedFileQ {
    path: String,
}

/// One shared file, passed through with the gate's own content type and
/// disposition (only plain text, data and images are shown in place).
pub(super) async fn operator_share_file(
    Path((member_id, project)): Path<(String, String)>,
    Query(q): Query<SharedFileQ>,
) -> std::result::Result<Response, ApiError> {
    let file = share::operator_file(&member_id, &project, &q.path)
        .await
        .map_err(gate_failure)?;
    let mut response = Response::new(axum::body::Body::from(file.bytes));
    let headers = response.headers_mut();
    let value = |text: &str| {
        header::HeaderValue::from_str(text)
            .unwrap_or_else(|_| header::HeaderValue::from_static("application/octet-stream"))
    };
    headers.insert(header::CONTENT_TYPE, value(&file.content_type));
    if let Ok(disposition) = header::HeaderValue::from_str(&file.disposition) {
        headers.insert(header::CONTENT_DISPOSITION, disposition);
    }
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        header::HeaderValue::from_static("nosniff"),
    );
    headers.insert(
        header::CACHE_CONTROL,
        header::HeaderValue::from_static("private, no-store"),
    );
    Ok(response)
}

// --- 운영자 논문 서재 (local::library_sync) -----------------------------------

/// The operator's library as the 논문 서재 page sees it: sent (operator) or
/// published and received (member), and the running send/receive.
pub(super) async fn library_shared_status() -> ApiResult {
    Ok(Json(library_sync::status().await))
}

/// Starts sending (operator) or receiving (member) in the background.
pub(super) async fn library_shared_start() -> ApiResult {
    library_sync::start().map_err(gate_failure)?;
    Ok(Json(library_sync::status().await))
}
