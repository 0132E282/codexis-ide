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

/// Claude's folder name for a path: every UTF-16 unit other than an ASCII letter or digit becomes `-`.
fn encode_project_name(name: &str) -> String {
    name.encode_utf16()
        .map(|unit| match u8::try_from(unit) {
            Ok(byte) if byte.is_ascii_alphanumeric() => char::from(byte),
            _ => '-',
        })
        .collect()
}

fn is_temp_project(encoded: &str) -> bool {
    TEMP_PROJECT_PREFIXES.iter().any(|prefix| {
        encoded
            .strip_prefix(prefix)
            .is_some_and(|rest| rest.is_empty() || rest.starts_with('-'))
    })
}

/// Outcome of walking an encoded project name down the filesystem.
enum Resolution {
    Found(PathBuf),
    Missing,
    Unknown,
}

/// Walks down from `directory` matching child folder names against the encoded `remaining` path. Case is ignored (macOS folders are case-insensitive), so a mismatch only ever leans towards "exists".
fn resolve_project(directory: &Path, remaining: &str, lookups: &mut usize) -> Resolution {
    if remaining.is_empty() {
        return Resolution::Found(directory.to_path_buf());
    }
    if *lookups == 0 {
        return Resolution::Unknown;
    }
    *lookups -= 1;

    let Ok(entries) = fs::read_dir(directory) else {
        return Resolution::Unknown;
    };
    let mut is_unknown = false;

    for entry in entries {
        let Ok(entry) = entry else {
            is_unknown = true;
            continue;
        };
        let encoded = encode_project_name(&entry.file_name().to_string_lossy());
        let Some(head) = remaining.get(..encoded.len()) else {
            continue;
        };
        if encoded.is_empty() || !head.eq_ignore_ascii_case(&encoded) {
            continue;
        }
        let rest = &remaining[encoded.len()..];
        let rest = if rest.is_empty() {
            rest
        } else if let Some(rest) = rest.strip_prefix('-') {
            rest
        } else {
            continue;
        };
        if !entry.path().is_dir() {
            continue;
        }
        match resolve_project(&entry.path(), rest, lookups) {
            Resolution::Found(path) => return Resolution::Found(path),
            Resolution::Unknown => is_unknown = true,
            Resolution::Missing => {}
        }
    }

    if is_unknown {
        Resolution::Unknown
    } else {
        Resolution::Missing
    }
}

/// Walks a Claude project name (`-Users-me-app`) down from `filesystem_root`.
fn resolve_encoded_project(filesystem_root: &Path, encoded: &str) -> Resolution {
    if encoded.len() > MAX_ENCODED_PROJECT_LENGTH {
        return Resolution::Unknown;
    }
    let Some(remaining) = encoded.strip_prefix('-') else {
        return Resolution::Unknown;
    };
    let mut lookups = MAX_PROJECT_LOOKUPS;

    resolve_project(filesystem_root, remaining, &mut lookups)
}

/// Whether the folder a Claude project name (`-Users-me-app`) stands for is still under `filesystem_root`.
fn project_state(filesystem_root: &Path, encoded: &str) -> ProjectState {
    match resolve_encoded_project(filesystem_root, encoded) {
        Resolution::Found(_) => ProjectState::Exists,
        Resolution::Missing => ProjectState::Missing,
        Resolution::Unknown => ProjectState::Unknown,
    }
}

/// Short name of a Claude project folder: the real folder's name when it still exists under `filesystem_root`, else the encoded name without the encoded home folder (`encoded_home`, like `-Users-me`).
fn project_label(filesystem_root: &Path, encoded_home: Option<&str>, encoded: &str) -> String {
    if let Resolution::Found(path) = resolve_encoded_project(filesystem_root, encoded) {
        if let Some(name) = path.file_name().and_then(|name| name.to_str()) {
            return name.to_string();
        }
    }

    encoded_home
        .filter(|home| !home.is_empty())
        .and_then(|home| encoded.strip_prefix(home))
        .and_then(|rest| rest.strip_prefix('-'))
        .filter(|rest| !rest.is_empty())
        .unwrap_or(encoded)
        .to_string()
}

/// Fills the grouping fields of `sessions` listed under `root`: Claude by project folder (temp folders flagged), Codex by `<year>/<month>`. Each project folder is resolved once.
fn assign_projects(
    kind: CliKind,
    root: &Path,
    sessions: &mut [ScannedSession],
    filesystem_root: &Path,
    encoded_home: Option<&str>,
) {
    let mut labels: HashMap<String, String> = HashMap::new();

    for session in sessions {
        let Ok(relative_path) = session.path.strip_prefix(root) else {
            continue;
        };
        let folders: Vec<&str> = relative_path
            .parent()
            .into_iter()
            .flat_map(Path::components)
            .filter_map(|component| component.as_os_str().to_str())
            .collect();

        match kind {
            CliKind::Claude => {
                let Some(project) = folders.first() else {
                    continue;
                };
                let is_temp = is_temp_project(project);
                let label = if is_temp {
                    (*project).to_string()
                } else {
                    labels
                        .entry((*project).to_string())
                        .or_insert_with(|| project_label(filesystem_root, encoded_home, project))
                        .clone()
                };
                session.file.project = (*project).to_string();
                session.file.project_label = label;
                session.file.is_temp_project = is_temp;
            }
            _ => {
                let project = folders
                    .iter()
                    .take(2)
                    .copied()
                    .collect::<Vec<_>>()
                    .join("/");
                session.file.project_label.clone_from(&project);
                session.file.project = project;
            }
        }
    }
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
fn list_temp_under(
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

fn suggest_temp_under(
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
fn is_plain_file_name(name: &str) -> bool {
    let mut components = Path::new(name).components();

    !name.contains(['/', '\\', '\0'])
        && matches!(
            (components.next(), components.next()),
            (Some(std::path::Component::Normal(part)), None) if part == name
        )
}

/// The real path of the regular file `name` directly inside the canonical folder `dir`; `None` for anything else (bad name, symlink, folder, missing, or resolving elsewhere).
fn temp_file_path(dir: &Path, name: &str) -> Option<(PathBuf, fs::Metadata)> {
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

fn delete_temp_under(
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

#[cfg(test)]
#[path = "../tests/unit/session_cleanup.rs"]
mod tests;
