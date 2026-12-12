//! What the IDE remembers about the work in a project, in the app's SQLite file (never in the user's project folder): file edit events, pictures of the chat and the index of the plan files.
//!
//! Privacy: a file event holds the path, the kind of change and sizes, never the code, the diff, a prompt or an answer (the same rule as [`crate::run_log`]). Deleting rows here never touches a file on disk.

mod store;

mod images;
pub use images::base64_data_url_bytes;
pub use images::base64_encode;
pub use images::image_mime;

use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::fmt;
use std::path::Path;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

/// Largest picture kept.
pub const MAX_IMAGE_BYTES: usize = 8 * 1024 * 1024;
/// Total size of the pictures of one project; older ones are dropped to make room for a new one.
pub const MAX_PROJECT_IMAGE_BYTES: i64 = 256 * 1024 * 1024;
/// Pictures up to this size come back inline (as a thumbnail) in the list.
pub const THUMBNAIL_MAX_BYTES: i64 = 32 * 1024;
/// Most rows one list call returns.
pub const MAX_PAGE: u32 = 500;
/// Most ids one delete call takes.
pub const MAX_IDS: usize = 1000;
const MAX_NAME_CHARS: usize = 80;
const MAX_PATH_CHARS: usize = 1024;

/// Tools of the AI CLI that change a file, and the input field that names it.
const EDIT_TOOLS: [(&str, &str); 4] = [
    ("Edit", "file_path"),
    ("Write", "file_path"),
    ("MultiEdit", "file_path"),
    ("NotebookEdit", "notebook_path"),
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ActivityError {
    LoadFailed,
    SaveFailed,
    DeleteFailed,
    TooManyIds,
    ImageNotImage,
    ImageTooLarge,
    ImageNotFound,
}

impl ActivityError {
    /// Fixed user-facing text (an `errors.*` key of the interface).
    pub fn message(self) -> &'static str {
        match self {
            Self::LoadFailed => "activity.load_failed",
            Self::SaveFailed => "activity.save_failed",
            Self::DeleteFailed => "activity.delete_failed",
            Self::TooManyIds => "activity.too_many_ids",
            Self::ImageNotImage => "chat_images.not_image",
            Self::ImageTooLarge => "chat_images.too_large",
            Self::ImageNotFound => "chat_images.not_found",
        }
    }
}

impl fmt::Display for ActivityError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.message())
    }
}

impl std::error::Error for ActivityError {}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FileAction {
    Create,
    Save,
    Delete,
    Rename,
    Copy,
    Move,
    Discard,
    AiEdit,
}

impl FileAction {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Create => "create",
            Self::Save => "save",
            Self::Delete => "delete",
            Self::Rename => "rename",
            Self::Copy => "copy",
            Self::Move => "move",
            Self::Discard => "discard",
            Self::AiEdit => "ai_edit",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FileSource {
    User,
    Ai,
}

impl FileSource {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::User => "user",
            Self::Ai => "ai",
        }
    }
}

/// A file event about to be stored.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NewFileEvent {
    pub project_root: String,
    pub path: String,
    pub action: FileAction,
    pub source: FileSource,
    pub bytes_after: Option<i64>,
    pub lines_added: Option<i64>,
    pub lines_removed: Option<i64>,
    pub old_path: Option<String>,
}

impl NewFileEvent {
    /// An event of the person with no sizes (rename, copy, move, discard...).
    pub fn user(project_root: &str, path: &str, action: FileAction) -> Self {
        Self {
            project_root: project_root.to_string(),
            path: path.to_string(),
            action,
            source: FileSource::User,
            bytes_after: None,
            lines_added: None,
            lines_removed: None,
            old_path: None,
        }
    }

    pub fn with_old_path(mut self, old_path: &str) -> Self {
        self.old_path = Some(old_path.to_string());
        self
    }

    /// A change the AI made to `path`; its content is never looked at, so no sizes.
    pub fn ai_edit(project_root: &str, path: &str) -> Self {
        Self {
            source: FileSource::Ai,
            ..Self::user(project_root, path, FileAction::AiEdit)
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileEvent {
    pub id: i64,
    pub project_root: String,
    pub path: String,
    pub action: String,
    pub source: String,
    pub bytes_after: Option<i64>,
    pub lines_added: Option<i64>,
    pub lines_removed: Option<i64>,
    pub old_path: Option<String>,
    pub created_at: i64,
}

/// What a list of file events is narrowed by; `path` matches anywhere in the path, `from` and `to` are Unix seconds (both ends included).
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct FileEventFilter {
    pub path: Option<String>,
    pub action: Option<String>,
    pub source: Option<String>,
    pub from: Option<i64>,
    pub to: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Page<T> {
    pub items: Vec<T>,
    /// Rows that match, whatever the page.
    pub total: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatImage {
    pub id: i64,
    pub conversation_id: Option<i64>,
    pub name: String,
    pub mime: String,
    pub size_bytes: i64,
    pub sha256: String,
    pub created_at: i64,
    /// Base64 of the picture itself when it is small (at most [`THUMBNAIL_MAX_BYTES`]); none for a bigger one: ask `chat_image_get`.
    pub thumbnail_base64: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageData {
    pub mime: String,
    pub data_base64: String,
}

/// A plan file about to be indexed.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NewPlanRecord {
    pub path: String,
    pub title: String,
    pub status: String,
    pub tasks_total: i64,
    pub tasks_done: i64,
    pub format: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanRecord {
    pub id: i64,
    pub project_root: String,
    pub path: String,
    pub title: String,
    pub status: String,
    pub tasks_total: i64,
    pub tasks_done: i64,
    pub format: String,
    pub created_at: i64,
    pub updated_at: i64,
}

pub struct ActivityStore {
    connection: Mutex<Connection>,
}

/// Stores `event`; when that fails the row is not kept and `report` is told the error key. The file operation that was logged is never undone or failed because of this.
pub fn record_or_report(
    store: &ActivityStore,
    event: &NewFileEvent,
    report: impl FnOnce(&NewFileEvent, &'static str),
) {
    if let Err(error) = store.record_file_event(event) {
        report(event, error.message());
    }
}

/// Lines added and removed going from `old` to `new`: lines are matched as a multiset, so moving a line around is no change and an edited line counts as one removed and one added.
pub fn line_change(old: &str, new: &str) -> (i64, i64) {
    let mut counts: HashMap<&str, i64> = HashMap::new();

    for line in old.lines() {
        *counts.entry(line).or_default() += 1;
    }

    let mut added = 0;

    for line in new.lines() {
        match counts.get_mut(line) {
            Some(count) if *count > 0 => *count -= 1,
            _ => added += 1,
        }
    }

    (added, counts.values().sum())
}

/// Whether `name` is a tool of the AI CLI that writes a file.
pub fn is_edit_tool(name: &str) -> bool {
    EDIT_TOOLS.iter().any(|(tool, _)| *tool == name)
}

/// The path (relative to the project) that an edit tool call changes, read from its `input`; none when it is not an edit tool, names no path, or the path is outside every one of `roots` (the project folder and the folder the AI works in). Nothing else of the input is looked at.
pub fn ai_edit_path(name: &str, input: &Value, roots: &[&Path]) -> Option<String> {
    let (_, field) = EDIT_TOOLS.iter().find(|(tool, _)| *tool == name)?;
    let raw = input.get(*field)?.as_str()?;

    if raw.is_empty() || raw.chars().count() > MAX_PATH_CHARS {
        return None;
    }

    let relative = if Path::new(raw).is_absolute() {
        roots
            .iter()
            .find_map(|root| Path::new(raw).strip_prefix(root).ok())?
            .to_string_lossy()
            .replace('\\', "/")
    } else {
        raw.to_string()
    };

    crate::workspace::normalise(&relative)
}

pub fn now_seconds() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |elapsed| i64::try_from(elapsed.as_secs()).unwrap_or(0))
}

/// Called once at start-up with the database path: opens the file and `app.manage(...)`s the store.
///
/// # Errors
/// Fails when the tables cannot be created.
pub fn setup(app: &tauri::App, database: &Path) -> Result<(), Box<dyn std::error::Error>> {
    use tauri::Manager;

    let connection = crate::db::open(database).unwrap_or_else(|_| crate::db::in_memory());

    app.manage(ActivityStore::new(connection)?);

    Ok(())
}

#[cfg(test)]
#[path = "../tests/unit/activity.rs"]
mod tests;
