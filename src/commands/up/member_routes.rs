//! Settings → PreLab 계정 and 운영자: sign-up, sign-in and the operator's
//! approval list, passed through to the members gate.

use super::*;
use crate::local::member::{self, GateError};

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
