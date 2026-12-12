//! Read-only inventory and confirmed cleanup of old Codex and Claude sessions.

mod projects;
use projects::assign_projects;
use projects::encode_project_name;
use projects::is_temp_project;
use projects::project_state;

mod temp_files;
pub use temp_files::attachment_names;
pub use temp_files::delete_temp_files;
#[cfg(test)]
use temp_files::delete_temp_under;
#[cfg(test)]
use temp_files::is_plain_file_name;
pub use temp_files::list_temp_files;
#[cfg(test)]
use temp_files::list_temp_under;
pub use temp_files::suggest_temp_files;
#[cfg(test)]
use temp_files::suggest_temp_under;

use crate::cli::CliKind;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const RECENT_SESSION_AGE: Duration = Duration::from_secs(60 * 60);
const MAX_SCANNED_FILES: usize = 50_000;
/// Sessions smaller than this are suggested as empty or nearly empty (a few lines of setup, no real conversation).
pub const SUGGEST_TINY_BYTES: u64 = 5 * 1024;
/// Sessions not touched for this long are suggested as old.
pub const SUGGEST_OLD_AGE: Duration = Duration::from_secs(30 * 24 * 60 * 60);
/// Directory listings allowed when checking whether one Claude project folder still exists; past it the answer is "unknown" and nothing is suggested for that reason.
const MAX_PROJECT_LOOKUPS: usize = 64;
/// Claude names a project folder after its path with every character other than an ASCII letter or digit turned into `-`; claude truncates longer names, so they are never checked.
const MAX_ENCODED_PROJECT_LENGTH: usize = 200;
/// Encoded prefixes of system temp folders (`/tmp`, `/var/tmp`, macOS `/var/folders/…/T`, each also under `/private`).
const TEMP_PROJECT_PREFIXES: [&str; 6] = [
    "-tmp",
    "-private-tmp",
    "-var-tmp",
    "-private-var-tmp",
    "-var-folders",
    "-private-var-folders",
];

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SessionFile {
    pub id: String,
    pub name: String,
    pub group: String,
    pub modified_at: i64,
    pub size_bytes: u64,
    /// Folder the list groups this session under: the Claude project folder name, or Codex `<year>/<month>`; empty for a file at the top.
    pub project: String,
    /// Short readable name of `project` (the real folder name when it still exists).
    pub project_label: String,
    /// The Claude project is a system temp folder; the list puts all of these in one group.
    pub is_temp_project: bool,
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

/// Why a session is suggested for deletion; the front end shows a label per reason.
#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum SuggestionReason {
    /// The Claude project folder is a system temp folder.
    TempProject,
    /// The Claude project folder no longer exists on disk.
    MissingProject,
    /// Smaller than `SUGGEST_TINY_BYTES`.
    Tiny,
    /// Not touched for `SUGGEST_OLD_AGE`.
    Old,
    /// A pasted attachment in the app cache, untouched for `RECENT_SESSION_AGE` and not shown by any saved chat.
    TempFile,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SessionSuggestion {
    pub id: String,
    pub reasons: Vec<SuggestionReason>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SessionSuggestions {
    pub suggestions: Vec<SessionSuggestion>,
    /// Suggested temp files of the attachments folder; `id` is the file name.
    pub temp_files: Vec<SessionSuggestion>,
}

/// A pasted attachment in the app cache attachments folder.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TempFile {
    /// File name inside the attachments folder; the only handle the front end sends back.
    pub name: String,
    pub modified_at: i64,
    pub size_bytes: u64,
    /// A saved chat message shows this file as a thumbnail; deleting it leaves a placeholder there.
    pub in_chat: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TempFileInventory {
    pub files: Vec<TempFile>,
}

struct ScannedSession {
    file: SessionFile,
    path: PathBuf,
}

/// Whether a Claude project folder is still on disk; `Unknown` never leads to a suggestion.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ProjectState {
    Exists,
    Missing,
    Unknown,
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

fn session_kind(cli: &str) -> Result<CliKind, SessionCleanupError> {
    CliKind::parse(cli)
        .filter(|kind| matches!(kind, CliKind::Codex | CliKind::Claude))
        .ok_or(SessionCleanupError::InvalidProvider)
}

fn provider_root(
    cli: &str,
    profile_environment: &[(&'static str, String)],
) -> Result<PathBuf, SessionCleanupError> {
    let kind = session_kind(cli)?;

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
                project: String::new(),
                project_label: String::new(),
                is_temp_project: false,
            },
            path,
        });
    }

    Ok(())
}

fn list_under(root: &Path, now: SystemTime) -> Result<Vec<ScannedSession>, SessionCleanupError> {
    let Ok(root) = fs::canonicalize(root) else {
        return Ok(Vec::new());
    };
    if !root.is_dir() {
        return Ok(Vec::new());
    }
    let mut files = Vec::new();
    let mut scanned = 0;
    collect_sessions(&root, &root, now, &mut files, &mut scanned)?;
    files.sort_by_key(|session| std::cmp::Reverse(session.file.modified_at));
    Ok(files)
}

/// Lists old session files without reading their contents.
pub fn list(
    cli: &str,
    profile_environment: &[(&'static str, String)],
) -> Result<SessionInventory, SessionCleanupError> {
    let kind = session_kind(cli)?;
    let root = provider_root(cli, profile_environment)?;
    let mut sessions = list_under(&root, SystemTime::now())?;
    let encoded_home =
        std::env::var_os("HOME").map(|home| encode_project_name(&home.to_string_lossy()));

    if let Ok(canonical_root) = fs::canonicalize(&root) {
        assign_projects(
            kind,
            &canonical_root,
            &mut sessions,
            Path::new("/"),
            encoded_home.as_deref(),
        );
    }

    Ok(SessionInventory {
        sessions: sessions.into_iter().map(|session| session.file).collect(),
    })
}

/// Whether the file at `relative_path` belongs to a session a saved chat can resume: Claude names it `<session>.jsonl` (sub-agents under `<session>/`), Codex `rollout-<time>-<session>.jsonl`.
fn is_protected(relative_path: &Path, protected_sessions: &HashSet<String>) -> bool {
    let stem = relative_path
        .file_stem()
        .and_then(|stem| stem.to_str())
        .unwrap_or_default();
    let directories = relative_path
        .parent()
        .into_iter()
        .flat_map(Path::components)
        .filter_map(|component| component.as_os_str().to_str());

    protected_sessions.iter().any(|session| {
        stem == session
            || stem
                .strip_suffix(session.as_str())
                .is_some_and(|head| head.ends_with('-'))
    }) || directories
        .into_iter()
        .any(|directory| protected_sessions.contains(directory))
}

/// What the suggestion scoring needs besides the session folder.
struct SuggestContext<'a> {
    kind: CliKind,
    /// `/` in the app; a temp folder in tests.
    filesystem_root: &'a Path,
    protected_sessions: &'a HashSet<String>,
    now: SystemTime,
}

fn suggest_under(
    root: &Path,
    context: &SuggestContext<'_>,
) -> Result<Vec<SessionSuggestion>, SessionCleanupError> {
    let Ok(canonical_root) = fs::canonicalize(root) else {
        return Ok(Vec::new());
    };
    let now_seconds = context
        .now
        .duration_since(UNIX_EPOCH)
        .ok()
        .and_then(|duration| i64::try_from(duration.as_secs()).ok())
        .unwrap_or_default();
    let recent_seconds = i64::try_from(RECENT_SESSION_AGE.as_secs()).unwrap_or(i64::MAX);
    let old_seconds = i64::try_from(SUGGEST_OLD_AGE.as_secs()).unwrap_or(i64::MAX);
    let mut projects: HashMap<String, ProjectState> = HashMap::new();
    let mut suggestions = Vec::new();

    for session in list_under(&canonical_root, context.now)? {
        let age = now_seconds.saturating_sub(session.file.modified_at);
        if age < recent_seconds {
            continue;
        }
        let Ok(relative_path) = session.path.strip_prefix(&canonical_root) else {
            continue;
        };
        if is_protected(relative_path, context.protected_sessions) {
            continue;
        }

        let mut reasons = Vec::new();
        let project = (context.kind == CliKind::Claude)
            .then(|| relative_path.components().next())
            .flatten()
            .filter(|_| relative_path.components().count() > 1)
            .and_then(|component| component.as_os_str().to_str());
        if let Some(project) = project {
            if is_temp_project(project) {
                reasons.push(SuggestionReason::TempProject);
            }
            let state = *projects
                .entry(project.to_string())
                .or_insert_with(|| project_state(context.filesystem_root, project));
            if state == ProjectState::Missing {
                reasons.push(SuggestionReason::MissingProject);
            }
        }
        if session.file.size_bytes < SUGGEST_TINY_BYTES {
            reasons.push(SuggestionReason::Tiny);
        }
        if age >= old_seconds {
            reasons.push(SuggestionReason::Old);
        }
        if !reasons.is_empty() {
            suggestions.push(SessionSuggestion {
                id: session.file.id,
                reasons,
            });
        }
    }

    Ok(suggestions)
}

/// Suggests old sessions to delete from file metadata only (folder name, size, time); contents are never read and nothing is deleted. Sessions changed within the last hour or still resumable from a saved chat (`protected_sessions`) are never suggested.
pub fn suggest(
    cli: &str,
    profile_environment: &[(&'static str, String)],
    protected_sessions: &HashSet<String>,
) -> Result<SessionSuggestions, SessionCleanupError> {
    let kind = session_kind(cli)?;
    let root = provider_root(cli, profile_environment)?;
    let context = SuggestContext {
        kind,
        filesystem_root: Path::new("/"),
        protected_sessions,
        now: SystemTime::now(),
    };

    Ok(SessionSuggestions {
        suggestions: suggest_under(&root, &context)?,
        temp_files: Vec::new(),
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
    let candidates: HashMap<String, ScannedSession> = list_under(&root, SystemTime::now())?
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

#[cfg(test)]
#[path = "../tests/unit/session_cleanup.rs"]
mod tests;
