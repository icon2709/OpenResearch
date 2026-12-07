fn main() {
    println!("cargo:rerun-if-env-changed=ORX_OFFICIAL_RELEASE_BUILD");
    println!("cargo:rerun-if-env-changed=GITHUB_ACTIONS");
    println!("cargo:rerun-if-env-changed=GITHUB_REPOSITORY");

    let channel = match std::env::var("ORX_OFFICIAL_RELEASE_BUILD") {
        Ok(value)
            if value == "1"
                && std::env::var("GITHUB_ACTIONS").as_deref() == Ok("true")
                && std::env::var("GITHUB_REPOSITORY").as_deref() == Ok("alphaXiv/OpenResearch") =>
        {
            "production"
        }
        Ok(value) if value == "1" => panic!(
            "ORX_OFFICIAL_RELEASE_BUILD=1 is only valid in alphaXiv/OpenResearch GitHub Actions"
        ),
        Ok(value) => {
            panic!("ORX_OFFICIAL_RELEASE_BUILD must be unset or exactly `1`, got `{value}`")
        }
        Err(std::env::VarError::NotPresent) => "development",
        Err(std::env::VarError::NotUnicode(_)) => {
            panic!("ORX_OFFICIAL_RELEASE_BUILD must be valid UTF-8")
        }
    };

    println!("cargo:rustc-env=ORX_BUILD_CHANNEL={channel}");

    // `desktop_app`: this build includes the windowed app (src/commands/app.rs).
    println!("cargo:rustc-check-cfg=cfg(desktop_app)");
    let os = std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();
    let linux_desktop = os == "linux" && std::env::var_os("CARGO_FEATURE_DESKTOP").is_some();
    if os == "macos" || os == "windows" || linux_desktop {
        println!("cargo:rustc-cfg=desktop_app");
    }

    embed_windows_icon();
    embed_research_pack();
}

/// PreLab: embed `research-pack/skills/*` and `research-pack/templates/*` as
/// `SKILLS` / `TEMPLATES` for `src/local/research_pack.rs`. Every file is
/// `include_bytes!`, so binary assets (the journal's Word template) survive.
fn embed_research_pack() {
    use std::fmt::Write as _;
    use std::path::{Path, PathBuf};

    fn skip(name: &str) -> bool {
        name == "__pycache__" || name == ".DS_Store" || name.ends_with(".pyc")
    }

    fn collect(dir: &Path, prefix: &str, out: &mut Vec<(String, PathBuf)>) {
        let mut entries: Vec<_> = std::fs::read_dir(dir)
            .unwrap_or_else(|e| panic!("read {}: {e}", dir.display()))
            .map(|e| e.unwrap())
            .collect();
        entries.sort_by_key(|e| e.file_name());
        for entry in entries {
            let name = entry.file_name().to_string_lossy().into_owned();
            if skip(&name) {
                continue;
            }
            let rel = if prefix.is_empty() {
                name.clone()
            } else {
                format!("{prefix}/{name}")
            };
            let path = entry.path();
            if path.is_dir() {
                collect(&path, &rel, out);
            } else {
                out.push((rel, path));
            }
        }
    }

    fn bundles(root: &Path, const_name: &str, code: &mut String) {
        let mut dirs: Vec<_> = std::fs::read_dir(root)
            .unwrap_or_else(|e| panic!("read {}: {e}", root.display()))
            .map(|e| e.unwrap().path())
            .filter(|p| p.is_dir())
            .collect();
        dirs.sort();
        writeln!(code, "#[cfg_attr(not(test), allow(dead_code))]").unwrap();
        writeln!(code, "pub(crate) const {const_name}: &[Bundle] = &[").unwrap();
        for dir in dirs {
            let name = dir.file_name().unwrap().to_string_lossy().into_owned();
            let mut files = Vec::new();
            collect(&dir, "", &mut files);
            writeln!(code, "    Bundle {{ name: {name:?}, files: &[").unwrap();
            for (rel, path) in files {
                let abs = path.canonicalize().unwrap();
                writeln!(
                    code,
                    "        ({rel:?}, include_bytes!({:?})),",
                    abs.display().to_string()
                )
                .unwrap();
            }
            writeln!(code, "    ] }},").unwrap();
        }
        writeln!(code, "];").unwrap();
    }

    let manifest = PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").unwrap());
    let pack = manifest.join("research-pack");
    // A directory path makes cargo rescan everything under it.
    println!("cargo:rerun-if-changed={}", pack.join("skills").display());
    println!(
        "cargo:rerun-if-changed={}",
        pack.join("templates").display()
    );
    let mut code = String::new();
    bundles(&pack.join("skills"), "SKILLS", &mut code);
    bundles(&pack.join("templates"), "TEMPLATES", &mut code);
    let out = PathBuf::from(std::env::var("OUT_DIR").unwrap()).join("research_pack_files.rs");
    std::fs::write(out, code).unwrap();
}

/// Resource 1 is the icon Explorer shows for orx.exe and the app window loads.
fn embed_windows_icon() {
    println!("cargo:rerun-if-changed=windows/OpenResearch.ico");
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("windows") {
        return;
    }
    let manifest_dir = std::path::PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").unwrap());
    let icon = manifest_dir.join("windows").join("OpenResearch.ico");
    // An absolute path, so it doesn't matter which directory rc.exe resolves against.
    let rc = std::path::PathBuf::from(std::env::var("OUT_DIR").unwrap()).join("icon.rc");
    let escaped = icon.display().to_string().replace('\\', "\\\\");
    std::fs::write(&rc, format!("1 ICON \"{escaped}\"\n")).unwrap();
    embed_resource::compile(&rc, embed_resource::NONE)
        .manifest_required()
        .unwrap();
}
