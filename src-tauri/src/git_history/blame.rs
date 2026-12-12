//! Blame.

use super::{BlameLine, SHORT_HASH_LENGTH};
use std::collections::HashMap;

/// Parses `git blame --porcelain`: a header per line (`<hash> <original> <final> [<group size>]`), the commit's details the first time it shows, then the line itself behind a tab.
pub(super) fn parse_blame(output: &str) -> Vec<BlameLine> {
    struct Details {
        author_name: String,
        timestamp: i64,
        subject: String,
    }

    let mut details: HashMap<&str, Details> = HashMap::new();
    let mut lines = Vec::new();
    let mut current: Option<(&str, u32)> = None;

    for row in output.lines() {
        if row.starts_with('\t') {
            if let Some((hash, line)) = current.take() {
                let committed = hash.bytes().any(|byte| byte != b'0');
                let known = details.get(hash);

                lines.push(BlameLine {
                    line,
                    hash: hash.to_string(),
                    short_hash: hash.chars().take(SHORT_HASH_LENGTH).collect(),
                    author_name: known
                        .filter(|_| committed)
                        .map(|known| known.author_name.clone())
                        .unwrap_or_default(),
                    timestamp: known
                        .filter(|_| committed)
                        .map_or(0, |known| known.timestamp),
                    subject: known
                        .filter(|_| committed)
                        .map(|known| known.subject.clone())
                        .unwrap_or_default(),
                    committed,
                });
            }

            continue;
        }

        let mut words = row.split(' ');
        let first = words.next().unwrap_or("");

        if is_full_hash(first) {
            let final_line = words.nth(1).and_then(|word| word.parse::<u32>().ok());

            if let Some(final_line) = final_line {
                current = Some((first, final_line));
                details.entry(first).or_insert(Details {
                    author_name: String::new(),
                    timestamp: 0,
                    subject: String::new(),
                });
            }

            continue;
        }

        let Some((hash, _)) = current else {
            continue;
        };
        let Some(entry) = details.get_mut(hash) else {
            continue;
        };

        if let Some(name) = row.strip_prefix("author ") {
            entry.author_name = name.to_string();
        } else if let Some(time) = row.strip_prefix("author-time ") {
            entry.timestamp = time.parse().unwrap_or(0);
        } else if let Some(summary) = row.strip_prefix("summary ") {
            entry.subject = summary.to_string();
        }
    }

    lines
}

pub(super) fn is_full_hash(value: &str) -> bool {
    matches!(value.len(), 40 | 64) && value.bytes().all(|byte| byte.is_ascii_hexdigit())
}
