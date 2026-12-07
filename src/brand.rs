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
    fn self_update_is_off() {
        const { assert!(!SELF_UPDATE) };
        assert!(!crate::updates::auto_update_eligible());
    }
}
