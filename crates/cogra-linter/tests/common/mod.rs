//! ´mod:module:common´
//!
//! Shared test-support helpers for cogra-linter's integration tests.
//!
//! Every fixture builds a throwaway repository under a temp or target
//! directory; the git process that builds it must be immune to whatever
//! `GIT_DIR`/`GIT_WORK_TREE` the invoking shell happens to carry — those
//! variables override `-C` entirely, so an inherited one silently redirects
//! `init`/`add`/`commit` onto the repository it names instead of the
//! fixture. Clearing them here is the one place that needs to happen.
//!
//! The corpus itself is the other thing the suites share: where its root
//! is, and the adoption data that stands there, read once per binary.
//!
//! Each test binary that pulls in this module uses only some of it, so
//! each binary's own dead-code pass sees the rest as unreachable;
//! `#[allow(dead_code)]` on every helper is that, not slack.

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::OnceLock;

use cogra_linter::Adoption;

/// Runs `git` against the fixture repository at `at`, scrubbed of any
/// git environment inherited from the caller.
#[allow(dead_code)]
pub fn git(at: &Path, args: &[&str]) {
    let done = Command::new("git")
        .env_remove("GIT_DIR")
        .env_remove("GIT_WORK_TREE")
        .env_remove("GIT_INDEX_FILE")
        .env_remove("GIT_COMMON_DIR")
        .arg("-C")
        .arg(at)
        .args(args)
        .output()
        .expect("git runs");
    assert!(
        done.status.success(),
        "git {args:?}: {}",
        String::from_utf8_lossy(&done.stderr)
    );
}

/// Makes `root` a repository and tracks everything now standing in it: the
/// carrier is what git lists (´dec:lint:tracked-carrier´).
#[allow(dead_code)]
pub fn track(root: &Path) {
    for args in [&["init", "-q"][..], &["add", "-A"][..]] {
        git(root, args);
    }
}

/// The repository root, whose corpus the suites read.
#[allow(dead_code)]
pub fn root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

/// The corpus's own adoption file, as text.
#[allow(dead_code)]
pub fn adoption_text() -> &'static str {
    static LOADED: OnceLock<String> = OnceLock::new();
    LOADED.get_or_init(|| {
        std::fs::read_to_string(root().join("corpus-adoption.toml"))
            .expect("the adoption data is readable")
    })
}

/// The corpus's own adoption data, loaded once.
#[allow(dead_code)]
pub fn adoption() -> &'static Adoption {
    static LOADED: OnceLock<Adoption> = OnceLock::new();
    LOADED.get_or_init(|| {
        Adoption::from_str(adoption_text(), Path::new("corpus-adoption.toml"))
            .expect("the adoption loads")
    })
}
