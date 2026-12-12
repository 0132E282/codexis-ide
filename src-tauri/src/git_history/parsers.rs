//! Parsers.

use super::{text, CommitFile, CommitInfo, RefKind, RefLabel, FIELD_SEPARATOR, RECORD_SEPARATOR};
use std::collections::HashMap;

pub(super) fn log_format() -> String {
    let fields = ["%H", "%h", "%an", "%ae", "%at", "%P", "%s", "%D"].join("%x1f");

    format!("--format=%x1e{fields}")
}

/// Labels of one `%D` value (`HEAD -> refs/heads/main, refs/remotes/origin/main, tag: refs/tags/v1`).
pub(super) fn parse_refs(decoration: &str) -> Vec<RefLabel> {
    let mut labels = Vec::new();

    for part in decoration.split(", ").map(str::trim) {
        if part.is_empty() {
            continue;
        }

        if let Some(target) = part.strip_prefix("HEAD -> ") {
            labels.push(RefLabel {
                name: "HEAD".to_string(),
                kind: RefKind::Head,
            });

            if let Some(name) = target.strip_prefix("refs/heads/") {
                labels.push(RefLabel {
                    name: name.to_string(),
                    kind: RefKind::Local,
                });
            }
        } else if part == "HEAD" {
            labels.push(RefLabel {
                name: "HEAD".to_string(),
                kind: RefKind::Head,
            });
        } else if let Some(name) = part
            .strip_prefix("tag: ")
            .map(|tag| tag.strip_prefix("refs/tags/").unwrap_or(tag))
        {
            labels.push(RefLabel {
                name: name.to_string(),
                kind: RefKind::Tag,
            });
        } else if let Some(name) = part.strip_prefix("refs/heads/") {
            labels.push(RefLabel {
                name: name.to_string(),
                kind: RefKind::Local,
            });
        } else if let Some(name) = part.strip_prefix("refs/remotes/") {
            labels.push(RefLabel {
                name: name.to_string(),
                kind: RefKind::Remote,
            });
        }
    }

    labels
}

pub(super) fn parse_commits(output: &[u8]) -> Vec<CommitInfo> {
    text(output)
        .split(RECORD_SEPARATOR)
        .filter_map(|record| {
            let mut fields = record.trim_end_matches('\n').split(FIELD_SEPARATOR);
            let hash = fields.next().filter(|hash| !hash.is_empty())?;
            let short_hash = fields.next()?;
            let author_name = fields.next()?;
            let author_email = fields.next()?;
            let timestamp = fields.next()?.parse().ok()?;
            let parents = fields.next()?;
            let subject = fields.next()?;
            let decoration = fields.next().unwrap_or("");

            Some(CommitInfo {
                hash: hash.to_string(),
                short_hash: short_hash.to_string(),
                subject: subject.to_string(),
                author_name: author_name.to_string(),
                author_email: author_email.to_string(),
                timestamp,
                parents: parents.split_whitespace().map(str::to_string).collect(),
                refs: parse_refs(decoration),
            })
        })
        .collect()
}

/// What `git show --raw --numstat -z` prints: one raw record per file (`:<modes> <ids> <status>`, then the path, or the old and new path of a rename), then one numstat record per file.
pub(super) fn parse_commit_files(output: &str) -> Vec<CommitFile> {
    let mut entries = output.split('\0').filter(|entry| !entry.is_empty());
    let mut files: Vec<CommitFile> = Vec::new();
    let mut counts: HashMap<String, (Option<u32>, Option<u32>)> = HashMap::new();

    while let Some(entry) = entries.next() {
        if entry.starts_with(':') {
            let status = entry.rsplit(' ').next().unwrap_or("");
            let letter = status.chars().next().map(String::from).unwrap_or_default();

            if matches!(letter.as_str(), "R" | "C") {
                if let (Some(old), Some(new)) = (entries.next(), entries.next()) {
                    files.push(commit_file(letter, new, Some(old)));
                }
            } else if let Some(path) = entries.next() {
                files.push(commit_file(letter, path, None));
            }

            continue;
        }

        let mut parts = entry.splitn(3, '\t');
        let (Some(added), Some(removed), Some(path)) = (parts.next(), parts.next(), parts.next())
        else {
            continue;
        };
        let key = if path.is_empty() {
            // * A rename lists the old and new path as separate entries after an empty one.
            let _old = entries.next();

            match entries.next() {
                Some(new) => new,
                None => continue,
            }
        } else {
            path
        };

        counts.insert(
            key.to_string(),
            (added.parse::<u32>().ok(), removed.parse::<u32>().ok()),
        );
    }

    for file in &mut files {
        let (additions, deletions) = counts.get(&file.path).copied().unwrap_or((None, None));

        file.additions = additions;
        file.deletions = deletions;
    }

    files
}

pub(super) fn commit_file(status: String, path: &str, old_path: Option<&str>) -> CommitFile {
    CommitFile {
        path: path.to_string(),
        status,
        old_path: old_path.map(str::to_string),
        additions: None,
        deletions: None,
    }
}
