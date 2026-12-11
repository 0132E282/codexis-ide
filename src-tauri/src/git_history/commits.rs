//! Commits.

use super::cache::CacheKey;
use super::cache::CacheValue;
use super::parsers::log_format;
use super::parsers::parse_commit_files;
use super::parsers::parse_commits;
use super::{
    checked_hash, checked_ref, ensure_repository, is_hash, run, run_limited, text, CommitFile,
    CommitInfo, FileDiff, GitHistory, GitHistoryError, Result, MAX_DIFF_BYTES, MAX_LOG_LIMIT,
};
use crate::validation;
use crate::workspace::{self};

impl GitHistory<'_> {
    /// Newest commits first. `branch` None is the current `HEAD`; a repository without commits gives an empty list.
    /// One `git log` process: the labels come from the same output (`%D`), nothing is asked per commit.
    pub fn log(&self, branch: Option<&str>, limit: u32, skip: u32) -> Result<Vec<CommitInfo>> {
        let root = self.root();

        if let Some(name) = branch {
            validation::branch_name(name).map_err(|_| GitHistoryError::BadRef)?;
        }

        let limit = limit.clamp(1, MAX_LOG_LIMIT);
        let key = match self.state_if_cached()? {
            Some(state) => {
                let key = CacheKey::Log {
                    root: root.to_path_buf(),
                    branch: branch.map(str::to_string),
                    limit,
                    skip,
                    state,
                };

                if let Some(CacheValue::Log(commits)) = self.lookup(&key) {
                    return Ok(commits);
                }

                Some(key)
            }
            None => None,
        };
        let format = log_format();
        let result = run(
            root,
            &[
                "log",
                "--decorate=full",
                "--max-count",
                &limit.to_string(),
                "--skip",
                &skip.to_string(),
                &format,
                "--end-of-options",
                branch.unwrap_or("HEAD"),
            ],
        );
        let commits = match result {
            Ok(output) => parse_commits(&output),
            Err(GitHistoryError::Failed) => {
                ensure_repository(root)?;

                match branch {
                    Some(name) => {
                        checked_ref(root, name)?;

                        return Err(GitHistoryError::Failed);
                    }
                    // * A repository without commits has no `HEAD` to log.
                    None if run(root, &["rev-parse", "--verify", "--quiet", "HEAD"]).is_err() => {
                        Vec::new()
                    }
                    None => return Err(GitHistoryError::Failed),
                }
            }
            Err(error) => return Err(error),
        };

        if let Some(key) = key {
            self.store(key, CacheValue::Log(commits.clone()));
        }

        Ok(commits)
    }

    /// Files a commit changed (against its first parent), with the lines added and removed. One `git show` process; a commit never changes, so the answer is cached for good.
    pub fn commit_files(&self, hash: &str) -> Result<Vec<CommitFile>> {
        let root = self.root();

        if !is_hash(hash) {
            return Err(GitHistoryError::BadHash);
        }

        let key = CacheKey::CommitFiles {
            root: root.to_path_buf(),
            hash: hash.to_ascii_lowercase(),
        };

        if let Some(CacheValue::CommitFiles(files)) = self.lookup(&key) {
            return Ok(files);
        }

        let target = format!("{hash}^{{commit}}");
        let output = run(
            root,
            &[
                "show",
                "--first-parent",
                "--format=",
                "--raw",
                "--numstat",
                "-z",
                "-M",
                "--relative",
                "--end-of-options",
                &target,
            ],
        )
        .map_err(|error| self.explain_hash_failure(error, hash))?;
        let files: Vec<CommitFile> = parse_commit_files(&text(&output))
            .into_iter()
            .filter(|file| !workspace::denied(&file.path))
            .collect();

        self.store(key, CacheValue::CommitFiles(files.clone()));

        Ok(files)
    }

    pub(super) fn explain_hash_failure(
        &self,
        error: GitHistoryError,
        hash: &str,
    ) -> GitHistoryError {
        if error != GitHistoryError::Failed {
            return error;
        }

        match ensure_repository(self.root()).and_then(|()| checked_hash(self.root(), hash)) {
            Err(error) => error,
            Ok(()) => GitHistoryError::Failed,
        }
    }

    /// Unified diff of one file in a commit (against its first parent), cut at `MAX_DIFF_BYTES`. Cached for good, like the file list.
    pub fn commit_file_diff(&self, hash: &str, path: &str) -> Result<FileDiff> {
        let root = self.root();
        let pathspec = self.pathspec(path)?;

        if !is_hash(hash) {
            return Err(GitHistoryError::BadHash);
        }

        let key = CacheKey::CommitFileDiff {
            root: root.to_path_buf(),
            hash: hash.to_ascii_lowercase(),
            path: pathspec.clone(),
        };

        if let Some(CacheValue::CommitFileDiff(diff)) = self.lookup(&key) {
            return Ok(diff);
        }

        let target = format!("{hash}^{{commit}}");
        let (bytes, truncated) = run_limited(
            root,
            &[
                "show",
                "--first-parent",
                "--format=",
                "--no-color",
                "--no-ext-diff",
                "-M",
                "--end-of-options",
                &target,
                "--",
                &pathspec,
            ],
            MAX_DIFF_BYTES,
        )
        .map_err(|error| self.explain_hash_failure(error, hash))?;
        let diff = FileDiff {
            diff: text(&bytes).into_owned(),
            truncated,
        };

        self.store(key, CacheValue::CommitFileDiff(diff.clone()));

        Ok(diff)
    }
}
