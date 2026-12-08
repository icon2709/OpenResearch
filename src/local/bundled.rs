//! The Python and Git that PreLab's Windows installer ships beside `orx.exe`
//! (`<app>\runtime\python`, `<app>\runtime\git`), so a new PC needs neither
//! installed. Absent in development builds and on macOS, where every lookup
//! here finds nothing and the user's own tools are used.

use std::path::{Path, PathBuf};

/// The bundled tool directories found under one install folder.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Runtime {
    /// Holds `python.exe` and `python3.exe`; goes ahead of PATH so neither
    /// name reaches the Microsoft Store alias.
    pub python: Option<PathBuf>,
    /// Git for Windows' `cmd` directory, the one its installer puts on PATH.
    pub git_cmd: Option<PathBuf>,
}

impl Runtime {
    /// The bundled Git's `bash.exe`, which Claude Code needs on Windows and
    /// would not find on the user's PATH (`CLAUDE_CODE_GIT_BASH_PATH`).
    #[cfg_attr(not(windows), allow(dead_code))]
    pub fn git_bash(&self) -> Option<PathBuf> {
        let bash = self
            .git_cmd
            .as_ref()?
            .parent()?
            .join("bin")
            .join("bash.exe");
        bash.is_file().then_some(bash)
    }
}

/// What `app_dir\runtime` holds. Each tool counts only when its program is there,
/// so a half-removed folder is never put on PATH.
pub fn runtime_in(app_dir: &Path) -> Runtime {
    let root = app_dir.join("runtime");
    let python = root.join("python");
    let git_cmd = root.join("git").join("cmd");
    Runtime {
        python: python.join("python.exe").is_file().then_some(python),
        git_cmd: git_cmd.join("git.exe").is_file().then_some(git_cmd),
    }
}

/// The runtime beside the running `orx.exe`.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn runtime() -> Runtime {
    std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(runtime_in))
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn touch(path: &Path) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, b"").unwrap();
    }

    #[test]
    fn finds_python_and_git_shipped_beside_the_app() {
        let app = crate::local::git::TemporaryDirectory::new("orx-bundled").unwrap();
        touch(&app.path().join("runtime").join("python").join("python.exe"));
        touch(
            &app.path()
                .join("runtime")
                .join("git")
                .join("cmd")
                .join("git.exe"),
        );
        let found = runtime_in(app.path());
        assert_eq!(
            found.python,
            Some(app.path().join("runtime").join("python"))
        );
        assert_eq!(
            found.git_cmd,
            Some(app.path().join("runtime").join("git").join("cmd"))
        );
    }

    #[test]
    fn claude_code_is_pointed_at_the_bundled_git_bash() {
        let app = crate::local::git::TemporaryDirectory::new("orx-bundled").unwrap();
        let git = app.path().join("runtime").join("git");
        touch(&git.join("cmd").join("git.exe"));
        assert_eq!(runtime_in(app.path()).git_bash(), None);
        touch(&git.join("bin").join("bash.exe"));
        assert_eq!(
            runtime_in(app.path()).git_bash(),
            Some(git.join("bin").join("bash.exe"))
        );
        assert_eq!(Runtime::default().git_bash(), None);
    }

    #[test]
    fn a_folder_without_its_program_is_not_used() {
        let app = crate::local::git::TemporaryDirectory::new("orx-bundled").unwrap();
        std::fs::create_dir_all(app.path().join("runtime").join("python")).unwrap();
        std::fs::create_dir_all(app.path().join("runtime").join("git").join("cmd")).unwrap();
        assert_eq!(runtime_in(app.path()), Runtime::default());
        assert_eq!(runtime_in(&app.path().join("missing")), Runtime::default());
    }
}
