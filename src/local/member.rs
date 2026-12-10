//! PreLab members: signing up and in at the operator's gate, and the
//! operator's approval list.
//!
//! A member's Claude Code talks to the gate (`gate/` in this repository)
//! instead of Anthropic; the gate checks the member and pays with the
//! operator's API key. The member's sign-in lives in `member.json` and the
//! operator's key in `operator.json`, both in PreLab's config folder and
//! readable by the owner only.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

const MEMBER_FILE: &str = "member.json";
const OPERATOR_FILE: &str = "operator.json";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemberFile {
    pub gate_url: String,
    pub token: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub email: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OperatorFile {
    pub gate_url: String,
    pub operator_key: String,
}

/// A refusal or failure, already worded for the person using PreLab.
#[derive(Debug, Clone, PartialEq)]
pub struct GateError {
    pub status: u16,
    pub code: String,
    pub message: String,
}

impl std::fmt::Display for GateError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}

pub(crate) fn dir() -> PathBuf {
    crate::config::config_dir()
}

fn read_json<T: for<'de> Deserialize<'de>>(path: &Path) -> Option<T> {
    serde_json::from_str(&std::fs::read_to_string(path).ok()?).ok()
}

fn write_private(path: &Path, value: &impl Serialize) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let body = format!("{}\n", serde_json::to_string_pretty(value)?);
    #[cfg(unix)]
    {
        use std::io::Write;
        use std::os::unix::fs::OpenOptionsExt;
        let mut file = std::fs::OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .mode(0o600)
            .open(path)?;
        file.write_all(body.as_bytes())?;
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600))
    }
    #[cfg(not(unix))]
    {
        std::fs::write(path, body)
    }
}

pub fn member_in(dir: &Path) -> Option<MemberFile> {
    read_json::<MemberFile>(&dir.join(MEMBER_FILE))
        .filter(|m| !m.gate_url.trim().is_empty() && !m.token.trim().is_empty())
}

pub fn save_member_in(dir: &Path, member: &MemberFile) -> std::io::Result<()> {
    write_private(&dir.join(MEMBER_FILE), member)
}

pub fn clear_member_in(dir: &Path) -> std::io::Result<()> {
    match std::fs::remove_file(dir.join(MEMBER_FILE)) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e),
        _ => Ok(()),
    }
}

pub fn operator_in(dir: &Path) -> Option<OperatorFile> {
    read_json::<OperatorFile>(&dir.join(OPERATOR_FILE))
        .filter(|o| !o.gate_url.trim().is_empty() && !o.operator_key.trim().is_empty())
}

pub(crate) fn trim_url(url: &str) -> String {
    url.trim().trim_end_matches('/').to_string()
}

/// Where sign-up and sign-in go: `PRELAB_GATE_URL`, else the gate this
/// computer already uses, else the one built into PreLab.
pub fn resolve_gate_url(
    env: Option<String>,
    member: Option<&MemberFile>,
    operator: Option<&OperatorFile>,
    built_in: Option<&str>,
) -> Option<String> {
    env.filter(|v| !v.trim().is_empty())
        .or_else(|| member.map(|m| m.gate_url.clone()))
        .or_else(|| operator.map(|o| o.gate_url.clone()))
        .or_else(|| built_in.map(str::to_string))
        .map(|url| trim_url(&url))
}

pub fn gate_url() -> Option<String> {
    let dir = dir();
    resolve_gate_url(
        std::env::var("PRELAB_GATE_URL").ok(),
        member_in(&dir).as_ref(),
        operator_in(&dir).as_ref(),
        crate::brand::GATE_URL,
    )
}

/// The one model the gate lets members use (`ALLOWED_MODEL` in
/// gate/src/policy.mjs): the only one whose cost the gate has checked.
pub const MEMBER_MODEL: &str = "claude-opus-5-5";

/// Claude Code settings that pick a model: the default, each alias, the
/// background model and subagents. All point at `MEMBER_MODEL`, so nothing
/// Claude Code does on its own asks the gate for a model it refuses.
const PINNED_MODEL_ENV: [&str; 7] = [
    "ANTHROPIC_MODEL",
    "ANTHROPIC_DEFAULT_OPUS_MODEL",
    "ANTHROPIC_DEFAULT_SONNET_MODEL",
    "ANTHROPIC_DEFAULT_HAIKU_MODEL",
    "ANTHROPIC_DEFAULT_FABLE_MODEL",
    "ANTHROPIC_SMALL_FAST_MODEL",
    "CLAUDE_CODE_SUBAGENT_MODEL",
];

/// What Claude Code needs to go through the gate, once a member is signed
/// in. The gate itself refuses members who are not approved, so a pending
/// member sees the operator's reason in the chat instead of a sign-in error.
pub fn gateway_env_in(dir: &Path) -> Option<Vec<(&'static str, String)>> {
    let member = member_in(dir)?;
    let mut env = vec![
        ("ANTHROPIC_BASE_URL", trim_url(&member.gate_url)),
        ("ANTHROPIC_AUTH_TOKEN", member.token.trim().to_string()),
    ];
    env.extend(PINNED_MODEL_ENV.map(|name| (name, MEMBER_MODEL.to_string())));
    Some(env)
}

pub fn gateway_env() -> Option<Vec<(&'static str, String)>> {
    gateway_env_in(&dir())
}

/// Names of Claude Code settings the gateway replaces, so a key set
/// elsewhere cannot be sent to the gate in place of the member token.
pub const REPLACED_ENV: [&str; 1] = ["ANTHROPIC_API_KEY"];

// --- calls to the gate ----------------------------------------------------

pub(crate) fn gate_error(status: u16, body: &Value) -> GateError {
    let message = body
        .get("message")
        .and_then(Value::as_str)
        .map(str::to_string)
        .unwrap_or_else(|| format!("PreLab 서버가 요청을 받지 않았습니다 ({status})."));
    let code = body
        .get("code")
        .and_then(Value::as_str)
        .unwrap_or("gate_error")
        .to_string();
    GateError {
        status,
        code,
        message,
    }
}

pub(crate) fn unreachable_error() -> GateError {
    GateError {
        status: 502,
        code: "unreachable".into(),
        message: "PreLab 서버에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.".into(),
    }
}

fn not_configured() -> GateError {
    GateError {
        status: 503,
        code: "no_gate".into(),
        message: "PreLab 서버 주소가 아직 정해지지 않았습니다. 운영자에게 문의해 주세요.".into(),
    }
}

pub(crate) async fn call(
    method: reqwest::Method,
    url: String,
    bearer: Option<&str>,
    body: Option<Value>,
) -> Result<Value, GateError> {
    let client = crate::net::remote_client()
        .timeout(std::time::Duration::from_secs(20))
        .build()
        .map_err(|_| unreachable_error())?;
    let mut request = client.request(method, url);
    if let Some(token) = bearer {
        request = request.bearer_auth(token);
    }
    if let Some(body) = body {
        request = request.json(&body);
    }
    let response = request.send().await.map_err(|_| unreachable_error())?;
    let status = response.status().as_u16();
    let value: Value = response.json().await.unwrap_or(Value::Null);
    if (200..300).contains(&status) {
        Ok(value)
    } else {
        Err(gate_error(status, &value))
    }
}

pub async fn signup(name: &str, email: &str, password: &str) -> Result<Value, GateError> {
    let url = gate_url().ok_or_else(not_configured)?;
    call(
        reqwest::Method::POST,
        format!("{url}/signup"),
        None,
        Some(json!({ "name": name, "email": email, "password": password })),
    )
    .await
}

/// Signs in and keeps the token, so Claude Code goes through the gate from
/// the next message on.
pub async fn login(email: &str, password: &str) -> Result<Value, GateError> {
    let url = gate_url().ok_or_else(not_configured)?;
    let reply = call(
        reqwest::Method::POST,
        format!("{url}/login"),
        None,
        Some(json!({ "email": email, "password": password })),
    )
    .await?;
    let token = reply
        .get("token")
        .and_then(Value::as_str)
        .ok_or_else(|| gate_error(502, &Value::Null))?;
    let member = reply.get("member").cloned().unwrap_or(Value::Null);
    let file = MemberFile {
        gate_url: url,
        token: token.to_string(),
        name: member["name"].as_str().unwrap_or_default().to_string(),
        email: member["email"].as_str().unwrap_or_default().to_string(),
    };
    let dir = dir();
    tokio::task::spawn_blocking(move || save_member_in(&dir, &file))
        .await
        .ok()
        .and_then(Result::ok)
        .ok_or_else(|| GateError {
            status: 500,
            code: "save_failed".into(),
            message: "로그인 정보를 이 컴퓨터에 저장하지 못했습니다.".into(),
        })?;
    Ok(json!({ "member": member }))
}

pub async fn logout() -> Result<Value, GateError> {
    let dir = dir();
    if let Some(member) = member_in(&dir) {
        // Best effort: the token is forgotten here even if the gate is away.
        let _ = call(
            reqwest::Method::POST,
            format!("{}/logout", trim_url(&member.gate_url)),
            Some(&member.token),
            None,
        )
        .await;
    }
    let _ = tokio::task::spawn_blocking(move || clear_member_in(&dir)).await;
    Ok(json!({ "signedIn": false }))
}

/// What the Settings screen shows: whether a gate exists, who is signed in
/// and their approval and this month's use, and whether this computer is the
/// operator's.
pub async fn status() -> Value {
    let dir = dir();
    let operator = operator_in(&dir).is_some();
    let gate = gate_url();
    let Some(member) = member_in(&dir) else {
        return json!({ "gateConfigured": gate.is_some(), "signedIn": false, "operator": operator });
    };
    match call(
        reqwest::Method::GET,
        format!("{}/me", trim_url(&member.gate_url)),
        Some(&member.token),
        None,
    )
    .await
    {
        Ok(reply) => json!({
            "gateConfigured": true,
            "signedIn": true,
            "operator": operator,
            "member": reply.get("member").cloned().unwrap_or(Value::Null),
        }),
        Err(error) if error.status == 401 => {
            // The gate no longer knows this token; sign out here too.
            let _ = tokio::task::spawn_blocking(move || clear_member_in(&dir)).await;
            json!({ "gateConfigured": gate.is_some(), "signedIn": false, "operator": operator, "notice": error.message })
        }
        Err(error) => json!({
            "gateConfigured": true,
            "signedIn": true,
            "operator": operator,
            "member": { "name": member.name, "email": member.email },
            "notice": error.message,
        }),
    }
}

pub(crate) fn operator_or_refuse() -> Result<OperatorFile, GateError> {
    operator_in(&dir()).ok_or_else(|| GateError {
        status: 403,
        code: "not_operator".into(),
        message: "이 컴퓨터에는 운영자 설정이 없습니다.".into(),
    })
}

pub async fn operator_members() -> Result<Value, GateError> {
    let operator = operator_or_refuse()?;
    call(
        reqwest::Method::GET,
        format!("{}/admin/members", trim_url(&operator.gate_url)),
        Some(&operator.operator_key),
        None,
    )
    .await
}

pub async fn operator_act(
    id: &str,
    action: &str,
    cap_usd: Option<f64>,
) -> Result<Value, GateError> {
    let operator = operator_or_refuse()?;
    let safe_id: String = id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-')
        .collect();
    call(
        reqwest::Method::POST,
        format!("{}/admin/members/{safe_id}", trim_url(&operator.gate_url)),
        Some(&operator.operator_key),
        Some(json!({ "action": action, "capUsd": cap_usd })),
    )
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::local::git::TemporaryDirectory;

    fn member(url: &str) -> MemberFile {
        MemberFile {
            gate_url: url.into(),
            token: "plm_abc".into(),
            name: "송박사".into(),
            email: "song@example.org".into(),
        }
    }

    #[test]
    fn claude_goes_through_the_gate_only_once_a_member_is_signed_in() {
        let dir = TemporaryDirectory::new("prelab-member").unwrap();
        assert!(gateway_env_in(dir.path()).is_none());

        save_member_in(dir.path(), &member("https://gate.example/")).unwrap();
        let env = gateway_env_in(dir.path()).unwrap();
        assert_eq!(
            env[0],
            ("ANTHROPIC_BASE_URL", "https://gate.example".to_string())
        );
        assert_eq!(env[1], ("ANTHROPIC_AUTH_TOKEN", "plm_abc".to_string()));

        // Every model Claude Code might pick, aliases and subagents included,
        // is the one the gate allows (gate/src/policy.mjs ALLOWED_MODEL).
        for name in [
            "ANTHROPIC_MODEL",
            "ANTHROPIC_DEFAULT_OPUS_MODEL",
            "ANTHROPIC_DEFAULT_SONNET_MODEL",
            "ANTHROPIC_DEFAULT_HAIKU_MODEL",
            "ANTHROPIC_DEFAULT_FABLE_MODEL",
            "ANTHROPIC_SMALL_FAST_MODEL",
            "CLAUDE_CODE_SUBAGENT_MODEL",
        ] {
            assert!(
                env.contains(&(name, MEMBER_MODEL.to_string())),
                "{name} is not pinned"
            );
        }
        let gate_policy = include_str!("../../gate/src/policy.mjs");
        assert!(gate_policy.contains(&format!("ALLOWED_MODEL = \"{MEMBER_MODEL}\"")));

        clear_member_in(dir.path()).unwrap();
        clear_member_in(dir.path()).unwrap(); // a second sign-out is fine
        assert!(gateway_env_in(dir.path()).is_none());
    }

    #[test]
    fn a_damaged_or_empty_member_file_counts_as_signed_out() {
        let dir = TemporaryDirectory::new("prelab-member").unwrap();
        std::fs::write(dir.path().join(MEMBER_FILE), "{not json").unwrap();
        assert!(member_in(dir.path()).is_none());
        std::fs::write(
            dir.path().join(MEMBER_FILE),
            r#"{"gateUrl":"https://g","token":"  "}"#,
        )
        .unwrap();
        assert!(gateway_env_in(dir.path()).is_none());
    }

    #[cfg(unix)]
    #[test]
    fn the_member_file_is_readable_by_its_owner_only() {
        use std::os::unix::fs::PermissionsExt;
        let dir = TemporaryDirectory::new("prelab-member").unwrap();
        save_member_in(dir.path(), &member("https://g")).unwrap();
        let mode = std::fs::metadata(dir.path().join(MEMBER_FILE))
            .unwrap()
            .permissions()
            .mode();
        assert_eq!(mode & 0o777, 0o600);
        assert_eq!(member_in(dir.path()), Some(member("https://g")));
    }

    #[test]
    fn the_operator_file_turns_on_the_operator_section() {
        let dir = TemporaryDirectory::new("prelab-member").unwrap();
        assert!(operator_in(dir.path()).is_none());
        std::fs::write(
            dir.path().join(OPERATOR_FILE),
            r#"{"gateUrl":"https://g","operatorKey":"op_x"}"#,
        )
        .unwrap();
        assert_eq!(operator_in(dir.path()).unwrap().operator_key, "op_x");
    }

    #[test]
    fn the_gate_address_prefers_the_override_then_this_computer_then_the_built_in_one() {
        let m = member("https://from-member/");
        let o = OperatorFile {
            gate_url: "https://from-operator".into(),
            operator_key: "op".into(),
        };
        let built_in = Some("https://built-in/");
        assert_eq!(
            resolve_gate_url(
                Some("http://127.0.0.1:4793/".into()),
                Some(&m),
                Some(&o),
                built_in
            ),
            Some("http://127.0.0.1:4793".into())
        );
        assert_eq!(
            resolve_gate_url(Some(" ".into()), Some(&m), Some(&o), built_in),
            Some("https://from-member".into())
        );
        assert_eq!(
            resolve_gate_url(None, None, Some(&o), built_in),
            Some("https://from-operator".into())
        );
        assert_eq!(
            resolve_gate_url(None, None, None, built_in),
            Some("https://built-in".into())
        );
        assert_eq!(resolve_gate_url(None, None, None, None), None);
    }

    #[test]
    fn gate_refusals_keep_the_gates_own_words() {
        let error = gate_error(
            403,
            &json!({ "code": "pending", "message": "운영자가 가입을 아직 승인하지 않았습니다." }),
        );
        assert_eq!(error.code, "pending");
        assert!(error.message.contains("승인"));
        let fallback = gate_error(500, &Value::Null);
        assert!(fallback.message.contains("500"));
    }
}
