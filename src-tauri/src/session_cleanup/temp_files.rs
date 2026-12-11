//! Temp files.

use super::{
    modified_seconds, SessionCleanupError, SessionCleanupResult, SessionSuggestion,
    SuggestionReason, TempFile, TempFileInventory, MAX_SCANNED_FILES, RECENT_SESSION_AGE,
};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

/// Names of attachments-folder files that saved prompts point at: every `<dir_prefix>/<name>` in them, `<name>` being the safe characters `attachments::save` keeps (letters, digits, `.`, `_`, `-`).
pub fn attachment_names(prompts: &[String], dir_prefix: &str) -> HashSet<String> {
    let mut names = HashSet::new();

    if dir_prefix.is_empty() {
        return names;
    }

    for prompt in prompts {
        for (start, _) in prompt.match_indices(dir_prefix) {
            let rest = &prompt[start + dir_prefix.len()..];
            let Some(rest) = rest.strip_prefix(['/', '\\']) else {
                continue;
            };
            let name: String = rest
                .chars()
                .take_while(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
                .collect();

            if !name.is_empty() {
                names.insert(name);
            }
        }
    }

    names
}

/// Regular files directly inside `dir` untouched for `RECENT_SESSION_AGE`, newest first; folders, symlinks and names that are not UTF-8 are skipped and nothing is read.
pub(super) fn list_temp_under(
    dir: &Path,
    referenced: &HashSet<String>,
    now: SystemTime,
) -> Result<Vec<TempFile>, SessionCleanupError> {
    let Ok(dir) = fs::canonicalize(dir) else {
        return Ok(Vec::new());
    };
    if !dir.is_dir() {
        return Ok(Vec::new());
    }
    let entries = fs::read_dir(&dir).map_err(|_| SessionCleanupError::ScanFailed)?;
    let mut files = Vec::new();
    let mut scanned = 0;

    for entry in entries {
        let entry = entry.map_err(|_| SessionCleanupError::ScanFailed)?;
        // * `DirEntry::file_type` does not follow symlinks, so a link is never a file here.
        let file_type = entry
            .file_type()
            .map_err(|_| SessionCleanupError::ScanFailed)?;
        if !file_type.is_file() || file_type.is_symlink() {
            continue;
        }
        scanned += 1;
        if scanned > MAX_SCANNED_FILES {
            return Err(SessionCleanupError::ScanFailed);
        }
        let Some(name) = entry.file_name().to_str().map(str::to_string) else {
            continue;
        };
        let Ok(metadata) = fs::symlink_metadata(entry.path()) else {
            continue;
        };
        let Some(modified) = metadata.modified().ok() else {
            continue;
        };
        if now.duration_since(modified).unwrap_or_default() < RECENT_SESSION_AGE {
            continue;
        }
        let Some(modified_at) = modified_seconds(&metadata) else {
            continue;
        };

        files.push(TempFile {
            in_chat: referenced.contains(&name),
            name,
            modified_at,
            size_bytes: metadata.len(),
        });
    }

    files.sort_by(|left, right| {
        right
            .modified_at
            .cmp(&left.modified_at)
            .then_with(|| left.name.cmp(&right.name))
    });
    Ok(files)
}

/// Lists old pasted attachments in `dir` (the app cache attachments folder) from metadata only; `referenced` are the names saved chats still show.
pub fn list_temp_files(
    dir: &Path,
    referenced: &HashSet<String>,
) -> Result<TempFileInventory, SessionCleanupError> {
    Ok(TempFileInventory {
        files: list_temp_under(dir, referenced, SystemTime::now())?,
    })
}

pub(super) fn suggest_temp_under(
    dir: &Path,
    referenced: &HashSet<String>,
    now: SystemTime,
) -> Result<Vec<SessionSuggestion>, SessionCleanupError> {
    Ok(list_temp_under(dir, referenced, now)?
        .into_iter()
        .filter(|file| !file.in_chat)
        .map(|file| SessionSuggestion {
            id: file.name,
            reasons: vec![SuggestionReason::TempFile],
        })
        .collect())
}

/// Suggests old pasted attachments to delete: every listed file a saved chat does not show. Deletes nothing.
pub fn suggest_temp_files(
    dir: &Path,
    referenced: &HashSet<String>,
) -> Result<Vec<SessionSuggestion>, SessionCleanupError> {
    suggest_temp_under(dir, referenced, SystemTime::now())
}

/// Whether `name` is one plain file name (no separator, no `.` or `..`, no drive or root), so joining it to a folder stays in that folder.
pub(super) fn is_plain_file_name(name: &str) -> bool {
    let mut components = Path::new(name).components();

    !name.contains(['/', '\\', '\0'])
        && matches!(
            (components.next(), components.next()),
            (Some(std::path::Component::Normal(part)), None) if part == name
        )
}

/// The real path of the regular file `name` directly inside the canonical folder `dir`; `None` for anything else (bad name, symlink, folder, missing, or resolving elsewhere).
pub(super) fn temp_file_path(dir: &Path, name: &str) -> Option<(PathBuf, fs::Metadata)> {
    if !is_plain_file_name(name) {
        return None;
    }
    let path = dir.join(name);
    let metadata = fs::symlink_metadata(&path).ok()?;
    if !metadata.file_type().is_file() {
        return None;
    }
    let canonical = fs::canonicalize(&path).ok()?;

    (canonical.parent() == Some(dir)).then_some((canonical, metadata))
}

pub(super) fn delete_temp_under(
    dir: &Path,
    names: &[String],
    confirmed: bool,
    now: SystemTime,
) -> Result<SessionCleanupResult, SessionCleanupError> {
    if !confirmed {
        return Err(SessionCleanupError::ConfirmRequired);
    }
    let mut result = SessionCleanupResult {
        deleted: 0,
        bytes: 0,
    };
    let Ok(dir) = fs::canonicalize(dir) else {
        return Ok(result);
    };
    let mut seen_names = HashSet::new();

    for name in names {
        if !seen_names.insert(name) {
            continue;
        }
        let Some((path, metadata)) = temp_file_path(&dir, name) else {
            continue;
        };
        let modified = metadata.modified().unwrap_or(now);
        if now.duration_since(modified).unwrap_or_default() < RECENT_SESSION_AGE {
            continue;
        }
        fs::remove_file(&path).map_err(|_| SessionCleanupError::DeleteFailed)?;
        result.deleted += 1;
        result.bytes = result.bytes.saturating_add(metadata.len());
    }

    Ok(result)
}

/// Deletes the named pasted attachments after explicit confirmation. Each name is resolved again inside `dir`: only regular files directly in it and untouched for `RECENT_SESSION_AGE` go; anything else is skipped.
pub fn delete_temp_files(
    dir: &Path,
    names: &[String],
    confirmed: bool,
) -> Result<SessionCleanupResult, SessionCleanupError> {
    delete_temp_under(dir, names, confirmed, SystemTime::now())
}
