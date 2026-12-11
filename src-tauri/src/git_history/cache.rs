//! Cache.

use super::{
    command, spawn_error, BlameLine, BranchesInfo, CommitFile, CommitInfo, FileDiff,
    GitHistoryError, Result,
};
use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::SystemTime;

/// Most bytes (estimated) the history cache keeps.
pub(super) const MAX_CACHE_BYTES: usize = 8 * 1024 * 1024;
/// Most entries the history cache keeps.
pub(super) const MAX_CACHE_ENTRIES: usize = 256;

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub(super) enum CacheKey {
    /// `state` is the repository state (see `repo_state`): a new commit, checkout, merge or pull gives a new key, so an old entry is simply never found again and ages out.
    Log {
        root: PathBuf,
        branch: Option<String>,
        limit: u32,
        skip: u32,
        state: u64,
    },
    /// A commit never changes, so these keys carry no repository state.
    CommitFiles {
        root: PathBuf,
        hash: String,
    },
    CommitFileDiff {
        root: PathBuf,
        hash: String,
        path: String,
    },
    Branches {
        root: PathBuf,
        state: u64,
    },
    Blame {
        root: PathBuf,
        path: String,
        state: u64,
        modified: Option<SystemTime>,
        size: u64,
    },
}

#[derive(Debug, Clone)]
pub(super) enum CacheValue {
    Log(Vec<CommitInfo>),
    CommitFiles(Vec<CommitFile>),
    CommitFileDiff(FileDiff),
    Branches(BranchesInfo),
    Blame(Arc<Vec<BlameLine>>),
}

impl CacheValue {
    /// Rough size in bytes, enough to keep the cache bounded.
    pub(super) fn weight(&self) -> usize {
        match self {
            Self::Log(commits) => commits
                .iter()
                .map(|commit| {
                    256 + commit.subject.len()
                        + commit.author_name.len()
                        + commit.author_email.len()
                        + commit.parents.len() * 48
                        + commit
                            .refs
                            .iter()
                            .map(|label| 32 + label.name.len())
                            .sum::<usize>()
                })
                .sum(),
            Self::CommitFiles(files) => files.iter().map(|file| 96 + file.path.len() * 2).sum(),
            Self::CommitFileDiff(diff) => 64 + diff.diff.len(),
            Self::Branches(info) => info
                .local
                .iter()
                .chain(&info.remotes)
                .map(|name| 32 + name.len())
                .sum(),
            Self::Blame(lines) => lines
                .iter()
                .map(|line| 160 + line.author_name.len() + line.subject.len())
                .sum(),
        }
    }
}

#[derive(Default)]
pub(super) struct CacheInner {
    /// Most recently used first.
    entries: Vec<(CacheKey, CacheValue, usize)>,
    bytes: usize,
}

/// Small least-recently-used cache of history answers, shared by every call (cheap to clone). Bounded by `MAX_CACHE_BYTES` and `MAX_CACHE_ENTRIES`.
#[derive(Clone, Default)]
pub struct HistoryCache(Arc<Mutex<CacheInner>>);

impl HistoryCache {
    pub(super) fn lock(&self) -> std::sync::MutexGuard<'_, CacheInner> {
        // * The cache holds only copies, so data left by a panicked thread is still safe to use.
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub(super) fn get(&self, key: &CacheKey) -> Option<CacheValue> {
        let mut inner = self.lock();
        let index = inner
            .entries
            .iter()
            .position(|(known, _, _)| known == key)?;
        let entry = inner.entries.remove(index);
        let value = entry.1.clone();

        inner.entries.insert(0, entry);

        Some(value)
    }

    pub(super) fn put(&self, key: CacheKey, value: CacheValue) {
        let weight = value.weight();

        // * One answer larger than half the cache would push everything else out.
        if weight > MAX_CACHE_BYTES / 2 {
            return;
        }

        let mut inner = self.lock();

        if let Some(index) = inner.entries.iter().position(|(known, _, _)| *known == key) {
            let (_, _, old) = inner.entries.remove(index);

            inner.bytes -= old;
        }

        inner.entries.insert(0, (key, value, weight));
        inner.bytes += weight;

        while inner.bytes > MAX_CACHE_BYTES || inner.entries.len() > MAX_CACHE_ENTRIES {
            let Some((_, _, evicted)) = inner.entries.pop() else {
                break;
            };

            inner.bytes -= evicted;
        }
    }

    /// Entries held now (for tests).
    pub fn len(&self) -> usize {
        self.lock().entries.len()
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
}

/// Stdout of a command that exits 0 or 1 (`show-ref` and `symbolic-ref` use 1 for "nothing to show"); any other exit is not a repository.
pub(super) fn run_tolerant(dir: &Path, args: &[&str]) -> Result<Vec<u8>> {
    let output = command(dir, args)
        .output()
        .map_err(|error| spawn_error(&error))?;

    match output.status.code() {
        Some(0 | 1) => Ok(output.stdout),
        _ => Err(GitHistoryError::NotRepository),
    }
}

/// A fingerprint of everything history answers depend on: `HEAD`, every branch, remote branch and tag with its commit, and which branch is checked out.
/// Two processes, far cheaper than the answers they guard; any commit, checkout, merge, fetch or pull changes it. Also tells "git is missing" and "not a repository".
pub(super) fn repo_state(dir: &Path) -> Result<u64> {
    let refs = run_tolerant(dir, &["show-ref", "--head"])?;
    let branch = run_tolerant(dir, &["symbolic-ref", "-q", "HEAD"])?;
    let mut hasher = DefaultHasher::new();

    refs.hash(&mut hasher);
    branch.hash(&mut hasher);

    Ok(hasher.finish())
}
