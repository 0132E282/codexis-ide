//! Read-only inventory and confirmed cleanup of old Codex and Claude sessions.

use crate::cli::CliKind;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const RECENT_SESSION_AGE: Duration = Duration::from_secs(60 * 60);
const MAX_SCANNED_FILES: usize = 50_000;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SessionFile {
    pub id: String,
    pub name: String,
    pub group: String,
    pub modified_at: i64,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SessionInventory {
    pub sessions: Vec<SessionFile>,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SessionCleanupResult {
    pub deleted: usize,
    pub bytes: u64,
}

struct ScannedSession {
    file: SessionFile,
    path: PathBuf,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SessionCleanupError {
    InvalidProvider,
    ConfirmRequired,
    ScanFailed,
    DeleteFailed,
}

impl SessionCleanupError {
    pub fn message(self) -> &'static str {
        match self {
            Self::InvalidProvider => "session_cleanup.invalid_provider",
            Self::ConfirmRequired => "session_cleanup.confirm_required",
            Self::ScanFailed => "session_cleanup.scan_failed",
            Self::DeleteFailed => "session_cleanup.delete_failed",
        }
    }
}

impl std::fmt::Display for SessionCleanupError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str(self.message())
    }
}

impl std::error::Error for SessionCleanupError {}

fn provider_root(
    cli: &str,
    profile_environment: &[(&'static str, String)],
) -> Result<PathBuf, SessionCleanupError> {
    let kind = CliKind::parse(cli)
        .filter(|kind| matches!(kind, CliKind::Codex | CliKind::Claude))
        .ok_or(SessionCleanupError::InvalidProvider)?;

    let configured_home = profile_environment
        .iter()
        .find(|(name, _)| *name == kind.config_variable())
        .map(|(_, value)| PathBuf::from(value));
    let default_home = match kind {
        CliKind::Codex => std::env::var_os("CODEX_HOME")
            .filter(|value| !value.is_empty())
            .map(PathBuf::from)
            .or_else(|| std::env::var_os("HOME").map(|home| PathBuf::from(home).join(".codex"))),
        CliKind::Claude => std::env::var_os("CLAUDE_CONFIG_DIR")
            .filter(|home| !home.is_empty())
            .map(PathBuf::from)
            .or_else(|| std::env::var_os("HOME").map(|home| PathBuf::from(home).join(".claude"))),
        _ => None,
    };
    let home = configured_home
        .or(default_home)
        .ok_or(SessionCleanupError::ScanFailed)?;

    Ok(match kind {
        CliKind::Codex => home.join("sessions"),
        CliKind::Claude => home.join("projects"),
        _ => return Err(SessionCleanupError::InvalidProvider),
    })
}

fn modified_seconds(metadata: &fs::Metadata) -> Option<i64> {
    metadata
        .modified()
        .ok()?
        .duration_since(UNIX_EPOCH)
        .ok()
        .and_then(|duration| i64::try_from(duration.as_secs()).ok())
}

fn session_id(relative_path: &Path, modified_at: i64, size_bytes: u64) -> String {
    let mut digest = Sha256::new();
    digest.update(relative_path.to_string_lossy().as_bytes());
    digest.update(modified_at.to_le_bytes());
    digest.update(size_bytes.to_le_bytes());
    format!("{:x}", digest.finalize())
}

fn collect_sessions(
    root: &Path,
    directory: &Path,
    now: SystemTime,
    files: &mut Vec<ScannedSession>,
    scanned: &mut usize,
) -> Result<(), SessionCleanupError> {
    let entries = fs::read_dir(directory).map_err(|_| SessionCleanupError::ScanFailed)?;

    for entry in entries {
        let entry = entry.map_err(|_| SessionCleanupError::ScanFailed)?;
        let file_type = entry
            .file_type()
            .map_err(|_| SessionCleanupError::ScanFailed)?;

        if file_type.is_symlink() {
            continue;
        }
        if file_type.is_dir() {
            collect_sessions(root, &entry.path(), now, files, scanned)?;
            continue;
        }
        if !file_type.is_file()
            || entry.path().extension().and_then(|value| value.to_str()) != Some("jsonl")
        {
            continue;
        }

        *scanned += 1;
        if *scanned > MAX_SCANNED_FILES {
            return Err(SessionCleanupError::ScanFailed);
        }

        let metadata = entry
            .metadata()
            .map_err(|_| SessionCleanupError::ScanFailed)?;
        let Some(modified) = metadata.modified().ok() else {
            continue;
        };
        if now.duration_since(modified).unwrap_or_default() < RECENT_SESSION_AGE {
            continue;
        }
        let Some(modified_at) = modified_seconds(&metadata) else {
            continue;
        };
        let path = entry.path();
        let relative_path = path
            .strip_prefix(root)
            .map_err(|_| SessionCleanupError::ScanFailed)?;
        let name = path
            .file_stem()
            .and_then(|name| name.to_str())
            .unwrap_or("session")
            .to_string();
        let group = path
            .parent()
            .and_then(Path::file_name)
            .and_then(|name| name.to_str())
            .unwrap_or_default()
            .to_string();
        let size_bytes = metadata.len();

        files.push(ScannedSession {
            file: SessionFile {
                id: session_id(relative_path, modified_at, size_bytes),
                name,
                group,
                modified_at,
                size_bytes,
            },
            path,
        });
    }

    Ok(())
}

fn list_under(root: &Path) -> Result<Vec<ScannedSession>, SessionCleanupError> {
    let Ok(root) = fs::canonicalize(root) else {
        return Ok(Vec::new());
    };
    if !root.is_dir() {
        return Ok(Vec::new());
    }
    let mut files = Vec::new();
    let mut scanned = 0;
    collect_sessions(&root, &root, SystemTime::now(), &mut files, &mut scanned)?;
    files.sort_by(|left, right| right.file.modified_at.cmp(&left.file.modified_at));
    Ok(files)
}

/// Lists old session files without reading their contents.
pub fn list(
    cli: &str,
    profile_environment: &[(&'static str, String)],
) -> Result<SessionInventory, SessionCleanupError> {
    let root = provider_root(cli, profile_environment)?;
    Ok(SessionInventory {
        sessions: list_under(&root)?
            .into_iter()
            .map(|session| session.file)
            .collect(),
    })
}

/// Deletes only selected, unchanged, old session files after explicit confirmation.
pub fn delete(
    cli: &str,
    profile_environment: &[(&'static str, String)],
    ids: &[String],
    confirmed: bool,
) -> Result<SessionCleanupResult, SessionCleanupError> {
    if !confirmed {
        return Err(SessionCleanupError::ConfirmRequired);
    }
    let root = provider_root(cli, profile_environment)?;
    let root = fs::canonicalize(root).map_err(|_| SessionCleanupError::ScanFailed)?;
    let candidates: HashMap<String, ScannedSession> = list_under(&root)?
        .into_iter()
        .map(|session| (session.file.id.clone(), session))
        .collect();
    let mut result = SessionCleanupResult {
        deleted: 0,
        bytes: 0,
    };

    let mut seen_ids = HashSet::new();
    for id in ids {
        if !seen_ids.insert(id) {
            continue;
        }
        let Some(session) = candidates.get(id) else {
            continue;
        };
        let path = &session.path;
        let metadata = fs::symlink_metadata(path).map_err(|_| SessionCleanupError::DeleteFailed)?;
        if !metadata.file_type().is_file() || metadata.file_type().is_symlink() {
            continue;
        }
        let canonical = fs::canonicalize(path).map_err(|_| SessionCleanupError::DeleteFailed)?;
        if !canonical.starts_with(&root) {
            continue;
        }
        let Some(modified_at) = modified_seconds(&metadata) else {
            continue;
        };
        if SystemTime::now()
            .duration_since(metadata.modified().unwrap_or(UNIX_EPOCH))
            .unwrap_or_default()
            < RECENT_SESSION_AGE
        {
            continue;
        }
        let relative_path = canonical
            .strip_prefix(&root)
            .map_err(|_| SessionCleanupError::DeleteFailed)?;
        if session_id(relative_path, modified_at, metadata.len()) != *id {
            continue;
        }
        fs::remove_file(&canonical).map_err(|_| SessionCleanupError::DeleteFailed)?;
        result.deleted += 1;
        result.bytes = result.bytes.saturating_add(session.file.size_bytes);
    }

    Ok(result)
}
