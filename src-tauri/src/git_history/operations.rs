//! Operations.

use super::cache::CacheKey;
use super::cache::CacheValue;
use super::parsers::log_format;
use super::parsers::parse_commits;
use super::{
    checked_local_branch, checked_ref, ensure_repository, run, run_status, text, BranchCompare,
    BranchesInfo, CommitInfo, GitHistory, GitHistoryError, Result, MAX_LOG_LIMIT,
    PULL_TIMEOUT_SECONDS, WRITE_TIMEOUT_SECONDS,
};
use crate::validation;

impl GitHistory<'_> {
    /// Current branch, local branches and remote branches in one `for-each-ref`; `git` is false outside a repository.
    pub fn branches_info(&self) -> BranchesInfo {
        let root = self.root();
        let key = self
            .state_if_cached()
            .ok()
            .flatten()
            .map(|state| CacheKey::Branches {
                root: root.to_path_buf(),
                state,
            });

        if let Some(CacheValue::Branches(info)) = key.as_ref().and_then(|key| self.lookup(key)) {
            return info;
        }

        let Ok(output) = run(
            root,
            &[
                "for-each-ref",
                "--format=%(HEAD)%09%(refname)",
                "refs/heads",
                "refs/remotes",
            ],
        ) else {
            return BranchesInfo {
                git: false,
                current: None,
                local: Vec::new(),
                remotes: Vec::new(),
            };
        };
        let mut info = BranchesInfo {
            git: true,
            current: None,
            local: Vec::new(),
            remotes: Vec::new(),
        };

        for row in text(&output).lines() {
            let (marker, name) = row.split_once('\t').unwrap_or(("", row));

            if let Some(branch) = name.strip_prefix("refs/heads/") {
                if marker == "*" {
                    info.current = Some(branch.to_string());
                }

                info.local.push(branch.to_string());
            } else if let Some(remote) = name.strip_prefix("refs/remotes/") {
                if !remote.ends_with("/HEAD") {
                    info.remotes.push(remote.to_string());
                }
            }
        }

        if let Some(key) = key {
            self.store(key, CacheValue::Branches(info.clone()));
        }

        info
    }

    /// The checked-out local branch.
    pub(super) fn current_branch(&self) -> Result<String> {
        let output = run(self.root(), &["symbolic-ref", "--short", "-q", "HEAD"])?;

        Ok(text(&output).trim().to_string())
    }

    /// Switches to an existing local branch; git refuses when local changes would be lost. Nothing is cached about the old state: the next read sees the new repository state.
    pub fn checkout(&self, branch: &str) -> Result<String> {
        let root = self.root();

        ensure_repository(root)?;
        checked_local_branch(root, branch)?;

        let status = run_status(
            root,
            &["switch", "--quiet", "--end-of-options", branch],
            WRITE_TIMEOUT_SECONDS,
        )?;

        if !status.success() {
            return Err(GitHistoryError::CheckoutFailed);
        }

        self.current_branch()
    }

    /// Merges an existing local branch into the current one; a merge that conflicts is aborted at once so the folder stays clean.
    pub fn merge(&self, branch: &str) -> Result<String> {
        let root = self.root();

        ensure_repository(root)?;
        checked_local_branch(root, branch)?;

        let status = run_status(
            root,
            &["merge", "--no-edit", "--quiet", "--end-of-options", branch],
            WRITE_TIMEOUT_SECONDS,
        )?;

        if !status.success() {
            let conflicted = run(root, &["rev-parse", "-q", "--verify", "MERGE_HEAD"]).is_ok();

            if conflicted {
                run_status(root, &["merge", "--abort"], WRITE_TIMEOUT_SECONDS)?;

                return Err(GitHistoryError::MergeConflict);
            }

            return Err(GitHistoryError::MergeFailed);
        }

        self.current_branch()
    }

    /// Fast-forwards the current branch from its upstream; never creates a merge commit.
    pub fn pull(&self) -> Result<String> {
        let root = self.root();

        ensure_repository(root)?;

        if run(
            root,
            &["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"],
        )
        .is_err()
        {
            return Err(GitHistoryError::NoUpstream);
        }

        let status = run_status(
            root,
            &["pull", "--ff-only", "--quiet"],
            PULL_TIMEOUT_SECONDS,
        )?;

        if !status.success() {
            return Err(GitHistoryError::PullFailed);
        }

        self.current_branch()
    }

    /// Commits of `HEAD` that no remote branch has yet (what a push would send), newest first; empty without commits.
    pub fn outgoing(&self) -> Result<Vec<CommitInfo>> {
        let root = self.root();

        ensure_repository(root)?;

        if run(root, &["rev-parse", "--verify", "--quiet", "HEAD"]).is_err() {
            return Ok(Vec::new());
        }

        let format = log_format();
        let output = run(
            root,
            &[
                "log",
                "--decorate=full",
                "--max-count",
                &MAX_LOG_LIMIT.to_string(),
                &format,
                "HEAD",
                "--not",
                "--remotes",
            ],
        )?;

        Ok(parse_commits(&output))
    }

    /// Pushes the current branch; a branch without an upstream is published to `origin` and tracked from then on.
    pub fn push(&self) -> Result<String> {
        let root = self.root();

        ensure_repository(root)?;

        let branch = self.current_branch()?;
        let has_upstream = run(
            root,
            &["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"],
        )
        .is_ok();
        let args: Vec<&str> = if has_upstream {
            vec!["push", "--quiet"]
        } else {
            validation::branch_name(&branch).map_err(|_| GitHistoryError::BadRef)?;
            vec!["push", "--quiet", "--set-upstream", "origin", &branch]
        };

        if !run_status(root, &args, PULL_TIMEOUT_SECONDS)?.success() {
            return Err(GitHistoryError::PushFailed);
        }

        Ok(branch)
    }

    /// Commits `head` is ahead of and behind `base`: one `rev-list --left-right --count`.
    pub fn branch_compare(&self, base: &str, head: &str) -> Result<BranchCompare> {
        let root = self.root();

        validation::branch_name(base).map_err(|_| GitHistoryError::BadRef)?;
        validation::branch_name(head).map_err(|_| GitHistoryError::BadRef)?;

        let range = format!("{base}...{head}");
        let output = match run(
            root,
            // * The `--` after the range keeps git from taking a name for a file.
            &[
                "rev-list",
                "--left-right",
                "--count",
                "--end-of-options",
                &range,
                "--",
            ],
        ) {
            Ok(output) => output,
            Err(GitHistoryError::Failed) => {
                ensure_repository(root)?;
                checked_ref(root, base)?;
                checked_ref(root, head)?;

                return Err(GitHistoryError::Failed);
            }
            Err(error) => return Err(error),
        };
        let output = text(&output);
        let mut counts = output.split_whitespace().map(str::parse::<u32>);

        match (counts.next(), counts.next()) {
            (Some(Ok(behind)), Some(Ok(ahead))) => Ok(BranchCompare { ahead, behind }),
            _ => Err(GitHistoryError::Failed),
        }
    }
}
