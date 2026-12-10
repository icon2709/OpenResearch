//! PreLab branding. This fork's app name, local folder name and update policy
//! live here so the rest of the code does not repeat them.
//!
//! PreLab is based on OpenResearch by alphaXiv (MIT). See NOTICE.

/// Name shown on the window, the menu bar and dialogs.
pub const APP_NAME: &str = "PreLab";

/// Folder name under `~/.config`, `~/.local/share` and `~/.cache`. Different
/// from upstream's `openresearch`, so PreLab and an installed OpenResearch
/// never share settings, projects or caches.
pub const DIR_NAME: &str = "prelab";

/// PreLab never replaces itself with an upstream OpenResearch release.
pub const SELF_UPDATE: bool = false;

/// PreLab never downloads a coding agent on its own. Upstream's first-run
/// screen installs OpenCode when nothing is found; here an agent is only
/// installed after the user clicks its setup button. Mirrored by
/// `AUTO_INSTALL_AGENT` in ui/src/components/onboardingGate.ts.
pub const AUTO_INSTALL_AGENT: bool = false;

/// The PreLab members gate (`gate/`): sign-up, the operator's approval, and
/// Claude for approved members on the operator's API key. Deployed to AWS
/// Seoul by gate/deploy.sh; `PRELAB_GATE_URL` overrides it.
pub const GATE_URL: Option<&str> =
    Some("https://k5okkonlwcx7nr2ayq6t2w6k6q0rohjx.lambda-url.ap-northeast-2.on.aws");

/// Windows single-instance mutex; also the installer's AppMutex
/// (windows/PreLab.iss). Distinct from upstream's, so PreLab and an installed
/// OpenResearch can run side by side.
#[cfg_attr(not(windows), allow(dead_code))]
pub const WINDOWS_MUTEX: &str = r"Local\PreLabApp";

/// Signalled by a second launch to bring the running window forward.
#[cfg_attr(not(windows), allow(dead_code))]
pub const WINDOWS_FOCUS_EVENT: &str = r"Local\PreLabAppFocus";

/// Taskbar identity; matches the Start menu shortcut's AppUserModelID in
/// windows/PreLab.iss so the taskbar groups the window with the shortcut.
#[cfg_attr(not(windows), allow(dead_code))]
pub const WINDOWS_APP_ID: &str = "PreLab.App";

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn folder_name_differs_from_upstream() {
        assert_eq!(DIR_NAME, "prelab");
        assert_ne!(DIR_NAME, "openresearch");
    }

    #[test]
    fn config_and_data_dirs_use_prelab_folder() {
        assert!(crate::config::config_dir().ends_with(DIR_NAME));
        assert!(crate::store::default_data_dir().ends_with(DIR_NAME));
    }

    #[test]
    fn nothing_is_reported_to_openresearch() {
        // Usage events and `orx feedback` share this gate; a PreLab build is
        // never an official alphaXiv release, so it stays closed.
        assert!(crate::telemetry::effective_disabled_reason().is_some());
    }

    #[test]
    fn agent_is_not_given_the_feedback_skill() {
        use crate::local::agent_skills::{skills, SkillSet, RETIRED_SKILL_NAMES};
        for set in [SkillSet::Local, SkillSet::Full] {
            assert!(skills(set).iter().all(|s| s.name != "orx-feedback"));
        }
        assert!(RETIRED_SKILL_NAMES.contains(&"orx-feedback"));
    }

    #[test]
    fn windows_installer_launcher_and_ci_use_prelab_names() {
        let iss = include_str!("../windows/PreLab.iss");
        assert!(iss.contains("AppName=PreLab"));
        assert!(iss.contains(r"DefaultDirName={localappdata}\Programs\PreLab"));
        assert!(iss.contains("OutputBaseFilename=PreLab-Setup"));
        assert!(iss.contains(&format!("AppMutex={WINDOWS_MUTEX}")));
        assert!(iss.contains(&format!("#define AppUserModelID \"{WINDOWS_APP_ID}\"")));
        assert!(iss.contains(r"{app}\PreLab.exe"));
        // Upstream OpenResearch's AppId: sharing it would make the two
        // installers replace each other.
        assert!(!iss.contains("E9099BE3-5087-4A2A-9296-4DC836929049"));
        // Both crates embed the icon at build time; a stale name fails only on Windows.
        let build = include_str!("../build.rs");
        assert!(build.contains("join(\"PreLab.ico\")"));
        assert!(!build.contains("OpenResearch.ico"));
        let launcher_build = include_str!("../windows/launcher/build.rs");
        assert!(!launcher_build.contains("OpenResearch.ico"));
        let launcher = include_str!("../windows/launcher/Cargo.toml");
        assert!(launcher.contains("name = \"PreLab\""));
        let ci = include_str!("../.github/workflows/ci.yml");
        assert!(ci.contains("windows/launcher/target/release/PreLab.exe"));
        assert!(ci.contains(r"windows\PreLab.iss"));
        assert!(ci.contains("app-installer/PreLab-Setup.exe"));
        assert_ne!(WINDOWS_MUTEX, r"Local\OpenResearchApp");
    }

    #[test]
    fn windows_installer_ships_python_and_git_and_ci_installs_it() {
        // Laid out where crate::local::bundled looks: <app>\runtime\{python,git}.
        let iss = include_str!("../windows/PreLab.iss");
        assert!(iss.contains(r#"Source: "{#SourceDir}\runtime\*"; DestDir: "{app}\runtime""#));
        let ci = include_str!("../.github/workflows/ci.yml");
        assert!(ci.contains(r"app-staging\runtime\python"));
        assert!(ci.contains(r"app-staging\runtime\git"));
        // A bare `python3` must reach the bundled one, not the Store alias.
        assert!(ci.contains("python3.exe"));
        // The installer is installed and started on the CI machine, not only built.
        assert!(ci.contains("/VERYSILENT"));
        assert!(ci.contains("/api/simulator/run"));
    }

    #[test]
    fn self_update_is_off() {
        const { assert!(!SELF_UPDATE) };
        assert!(!crate::updates::auto_update_eligible());
    }
}
