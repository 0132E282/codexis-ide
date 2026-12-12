//! Git history of the open project (commit log, files of a commit, history of a file, per-line blame, branch compare) through the `git` command.
//! Every name from the front end is checked before it reaches git (a ref cannot be read as an option, a path stays inside the workspace).
//! Reading never changes the repository; only `checkout`, `merge` and `pull` do, and a merge that conflicts is aborted at once.

mod commits;

mod operations;

mod blame;
use blame::parse_blame;

mod parsers;
use parsers::log_format;
use parsers::parse_commits;

mod cache;
use cache::repo_state;
use cache::CacheKey;
use cache::CacheValue;
pub use cache::HistoryCache;
#[cfg(test)]
use cache::MAX_CACHE_BYTES;
#[cfg(test)]
use cache::MAX_CACHE_ENTRIES;

use crate::validation;
use crate::workspace::{Workspace, WorkspaceError};
use serde::Serialize;
use std::fs;
use std::io::{ErrorKind, Read};
use std::path::Path;
use std::process::{Command, ExitStatus, Stdio};
use std::sync::Arc;
use std::time::{Duration, Instant};

/// Most commits one call returns.
pub const MAX_LOG_LIMIT: u32 = 200;
/// Longest unified diff of one file, in bytes; the rest is cut and `truncated` is set.
pub const MAX_DIFF_BYTES: usize = 512 * 1024;
/// Longest `git` output read for a log or a blame, in bytes.
const MAX_OUTPUT_BYTES: usize = 32 * 1024 * 1024;
const FIELD_SEPARATOR: char = '\x1f';
const RECORD_SEPARATOR: char = '\x1e';
const MIN_HASH_LENGTH: usize = 7;
const MAX_HASH_LENGTH: usize = 40;
const SHORT_HASH_LENGTH: usize = 7;
/// Longest a pull may run, in seconds; the network can hang.
const PULL_TIMEOUT_SECONDS: u64 = 120;
/// Longest a checkout or a merge may run, in seconds.
const WRITE_TIMEOUT_SECONDS: u64 = 60;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum RefKind {
    Local,
    Remote,
    Tag,
    Head,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RefLabel {
    pub name: String,
    pub kind: RefKind,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitInfo {
    pub hash: String,
    pub short_hash: String,
    pub subject: String,
    pub author_name: String,
    pub author_email: String,
    /// Unix seconds.
    pub timestamp: i64,
    pub parents: Vec<String>,
    pub refs: Vec<RefLabel>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitFile {
    pub path: String,
    /// One letter of git: A, M, D, R, C or T.
    pub status: String,
    /// Path before a rename or copy.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub old_path: Option<String>,
    /// None for a binary file.
    pub additions: Option<u32>,
    pub deletions: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileDiff {
    pub diff: String,
    pub truncated: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BlameLine {
    /// 1-based line of the file.
    pub line: u32,
    /// All zeros while the line is not committed.
    pub hash: String,
    pub short_hash: String,
    pub author_name: String,
    /// Unix seconds; 0 while the line is not committed.
    pub timestamp: i64,
    pub subject: String,
    pub committed: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BranchesInfo {
    pub git: bool,
    pub current: Option<String>,
    pub local: Vec<String>,
    pub remotes: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BranchCompare {
    /// Commits `head` has that `base` does not.
    pub ahead: u32,
    /// Commits `base` has that `head` does not.
    pub behind: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GitHistoryError {
    Workspace(WorkspaceError),
    GitMissing,
    NotRepository,
    BadRef,
    BadHash,
    NotFound,
    NotTracked,
    TooLarge,
    NotText,
    Failed,
    CheckoutFailed,
    MergeConflict,
    MergeFailed,
    PullFailed,
    PushFailed,
    NoUpstream,
}

impl GitHistoryError {
    pub fn message(self) -> &'static str {
        match self {
            Self::Workspace(error) => error.message(),
            Self::GitMissing => "git.not_installed",
            Self::NotRepository => "git.not_repository",
            Self::BadRef => "git.bad_ref",
            Self::BadHash => "git.bad_hash",
            Self::NotFound => "git.not_found",
            Self::NotTracked => "git.not_tracked",
            Self::TooLarge => "git.too_large",
            Self::NotText => "git.not_text",
            Self::Failed => "git.history_failed",
            Self::CheckoutFailed => "git.checkout_failed",
            Self::MergeConflict => "git.merge_conflict",
            Self::MergeFailed => "git.merge_failed",
            Self::PullFailed => "git.pull_failed",
            Self::PushFailed => "git.push_failed",
            Self::NoUpstream => "git.no_upstream",
        }
    }
}

impl std::fmt::Display for GitHistoryError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.message())
    }
}

impl std::error::Error for GitHistoryError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            Self::Workspace(error) => Some(error),
            _ => None,
        }
    }
}

impl From<WorkspaceError> for GitHistoryError {
    fn from(error: WorkspaceError) -> Self {
        Self::Workspace(error)
    }
}

type Result<T> = std::result::Result<T, GitHistoryError>;

fn command(dir: &Path, args: &[&str]) -> Command {
    let mut command = Command::new("git");

    command
        .arg("--no-optional-locks")
        .args(args)
        .current_dir(dir)
        .env("GIT_TERMINAL_PROMPT", "0")
        // * File names are data: `*`, `[a]` or `:(top)x` must never act as pathspec magic.
        .env("GIT_LITERAL_PATHSPECS", "1");

    command
}

fn spawn_error(error: &std::io::Error) -> GitHistoryError {
    if error.kind() == ErrorKind::NotFound {
        GitHistoryError::GitMissing
    } else {
        GitHistoryError::Failed
    }
}

/// Stdout of `git <args>`; any failure of git itself is `Failed`.
fn run(dir: &Path, args: &[&str]) -> Result<Vec<u8>> {
    let output = command(dir, args)
        .output()
        .map_err(|error| spawn_error(&error))?;

    if output.status.success() {
        Ok(output.stdout)
    } else {
        Err(GitHistoryError::Failed)
    }
}

/// Stdout of `git <args>` read up to `limit` bytes (the process is stopped after that); the flag says the output was cut.
fn run_limited(dir: &Path, args: &[&str], limit: usize) -> Result<(Vec<u8>, bool)> {
    let mut child = command(dir, args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|error| spawn_error(&error))?;
    let mut bytes = Vec::new();
    let read = match child.stdout.take() {
        Some(stdout) => stdout
            // * One byte more than the limit tells "exactly at the limit" from "cut".
            .take(u64::try_from(limit).unwrap_or(u64::MAX).saturating_add(1))
            .read_to_end(&mut bytes),
        None => Ok(0),
    };
    let truncated = bytes.len() > limit;

    if truncated {
        bytes.truncate(limit);
        // * Stopping a process that already exited is not an error worth reporting.
        let _ = child.kill();
    }

    let status = child.wait().map_err(|_| GitHistoryError::Failed)?;

    read.map_err(|_| GitHistoryError::Failed)?;

    if truncated || status.success() {
        Ok((bytes, truncated))
    } else {
        Err(GitHistoryError::Failed)
    }
}

/// Exit status of `git <args>` with its output dropped; the process is killed after `timeout_seconds`.
fn run_status(dir: &Path, args: &[&str], timeout_seconds: u64) -> Result<ExitStatus> {
    let mut child = command(dir, args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|error| spawn_error(&error))?;
    let deadline = Instant::now() + Duration::from_secs(timeout_seconds);

    loop {
        match child.try_wait() {
            Ok(Some(status)) => return Ok(status),
            Ok(None) if Instant::now() < deadline => {
                std::thread::sleep(Duration::from_millis(25));
            }
            _ => {
                // * Stopping a process that already exited is not an error worth reporting.
                let _ = child.kill();
                let _ = child.wait();

                return Err(GitHistoryError::Failed);
            }
        }
    }
}

/// A name that is an existing local branch.
fn checked_local_branch(dir: &Path, name: &str) -> Result<()> {
    validation::branch_name(name).map_err(|_| GitHistoryError::BadRef)?;

    let reference = format!("refs/heads/{name}");

    run(
        dir,
        &[
            "show-ref",
            "--verify",
            "--quiet",
            "--end-of-options",
            &reference,
        ],
    )
    .map(|_| ())
    .map_err(|_| GitHistoryError::NotFound)
}

/// The folder is inside a git work tree; tells "git is missing" and "not a repository" apart from other failures.
fn ensure_repository(dir: &Path) -> Result<()> {
    let output = command(dir, &["rev-parse", "--is-inside-work-tree"])
        .output()
        .map_err(|error| spawn_error(&error))?;

    if output.status.success() && output.stdout.trim_ascii() == b"true" {
        Ok(())
    } else {
        Err(GitHistoryError::NotRepository)
    }
}

fn text(bytes: &[u8]) -> std::borrow::Cow<'_, str> {
    String::from_utf8_lossy(bytes)
}

/// A branch, tag or remote branch name that exists and names a commit; it can never be read as an option.
fn checked_ref(dir: &Path, name: &str) -> Result<()> {
    validation::branch_name(name).map_err(|_| GitHistoryError::BadRef)?;

    let target = format!("{name}^{{commit}}");

    run(
        dir,
        &[
            "rev-parse",
            "--verify",
            "--quiet",
            "--end-of-options",
            &target,
        ],
    )
    .map(|_| ())
    .map_err(|_| GitHistoryError::NotFound)
}

fn is_hash(value: &str) -> bool {
    (MIN_HASH_LENGTH..=MAX_HASH_LENGTH).contains(&value.len())
        && value.bytes().all(|byte| byte.is_ascii_hexdigit())
}

/// A commit hash (7 to 40 hex digits) that exists.
fn checked_hash(dir: &Path, hash: &str) -> Result<()> {
    if !is_hash(hash) {
        return Err(GitHistoryError::BadHash);
    }

    let target = format!("{hash}^{{commit}}");

    run(
        dir,
        &[
            "rev-parse",
            "--verify",
            "--quiet",
            "--end-of-options",
            &target,
        ],
    )
    .map(|_| ())
    .map_err(|_| GitHistoryError::NotFound)
}

fn clamp_limit(limit: u32) -> String {
    limit.clamp(1, MAX_LOG_LIMIT).to_string()
}

/// The `git` folder is the project root; a folder inside a larger repository works too (paths are relative to it).
/// With a cache, repeated questions about the same repository state are answered without running the real command.
pub struct GitHistory<'a> {
    workspace: &'a Workspace,
    cache: Option<&'a HistoryCache>,
}

impl<'a> GitHistory<'a> {
    pub fn new(workspace: &'a Workspace) -> Self {
        Self {
            workspace,
            cache: None,
        }
    }

    pub fn with_cache(workspace: &'a Workspace, cache: &'a HistoryCache) -> Self {
        Self {
            workspace,
            cache: Some(cache),
        }
    }

    fn root(&self) -> &Path {
        self.workspace.root()
    }

    /// An allowed path of the workspace as git gets it: relative to the project root, never an option.
    fn pathspec(&self, path: &str) -> Result<String> {
        let relative = self.workspace.allowed_relative(path)?;

        Ok(format!("./{relative}"))
    }

    /// The repository state when a cache is in use (None without one, so no extra process runs).
    fn state_if_cached(&self) -> Result<Option<u64>> {
        self.cache.map(|_| repo_state(self.root())).transpose()
    }

    fn lookup(&self, key: &CacheKey) -> Option<CacheValue> {
        self.cache.and_then(|cache| cache.get(key))
    }

    fn store(&self, key: CacheKey, value: CacheValue) {
        if let Some(cache) = self.cache {
            cache.put(key, value);
        }
    }

    /// Commits that touched a file, following renames, newest first.
    pub fn file_history(&self, path: &str, limit: u32, skip: u32) -> Result<Vec<CommitInfo>> {
        let root = self.root();
        let pathspec = self.pathspec(path)?;
        let format = log_format();
        let result = run(
            root,
            &[
                "log",
                "--follow",
                "--decorate=full",
                "--max-count",
                &clamp_limit(limit),
                "--skip",
                &skip.to_string(),
                &format,
                "--end-of-options",
                "HEAD",
                "--",
                &pathspec,
            ],
        );

        match result {
            Ok(output) => Ok(parse_commits(&output)),
            Err(GitHistoryError::Failed) => {
                ensure_repository(root)?;

                // * A repository without commits has no history.
                if run(root, &["rev-parse", "--verify", "--quiet", "HEAD"]).is_err() {
                    Ok(Vec::new())
                } else {
                    Err(GitHistoryError::Failed)
                }
            }
            Err(error) => Err(error),
        }
    }

    /// Who last changed each line of the file as it is on disk; lines not committed yet have `committed: false`.
    /// The answer is cached under the repository state plus the file's modification time and size, so editing the file, committing or switching branch asks git again.
    pub fn blame(&self, path: &str) -> Result<Arc<Vec<BlameLine>>> {
        let root = self.root();
        let pathspec = self.pathspec(path)?;
        // * Also the "is this a repository" check, before anything touches the file.
        let state = repo_state(root)?;
        let stat = fs::metadata(root.join(&pathspec)).ok();
        let key = stat.as_ref().map(|stat| CacheKey::Blame {
            root: root.to_path_buf(),
            path: pathspec.clone(),
            state,
            modified: stat.modified().ok(),
            size: stat.len(),
        });

        if let Some(CacheValue::Blame(lines)) = key.as_ref().and_then(|key| self.lookup(key)) {
            return Ok(lines);
        }

        // * The guarded read refuses denied names, links out of the root, binary files and files over the read limit.
        self.workspace.read(path)?;

        let (bytes, truncated) = run_limited(
            root,
            &["blame", "--porcelain", "--", &pathspec],
            MAX_OUTPUT_BYTES,
        )
        .map_err(|error| {
            // * A file git does not know (new, ignored) has no blame.
            if error == GitHistoryError::Failed
                && run(root, &["ls-files", "--error-unmatch", "--", &pathspec]).is_err()
            {
                GitHistoryError::NotTracked
            } else {
                error
            }
        })?;

        if truncated {
            return Err(GitHistoryError::TooLarge);
        }

        let lines = Arc::new(parse_blame(&text(&bytes)));

        if let Some(key) = key {
            self.store(key, CacheValue::Blame(Arc::clone(&lines)));
        }

        Ok(lines)
    }
}

#[cfg(test)]
#[path = "../tests/unit/git_history.rs"]
mod tests;
