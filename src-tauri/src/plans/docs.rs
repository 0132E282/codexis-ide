//! The plan documents of a project: the `docs/plans/` folder read as a list of cards (title, status, progress). It only reads, except `set_status`, which rewrites the status word of one plan on the person's request.
//!
//! Not to be mixed with `plan.rs` / `plan_store.rs`, which hold the plan an AI wrote inside a chat session.
//! JSON is preferred over Markdown: when `x.json` and `x.md` both exist only the JSON is listed (and marked `has_markdown`).
//! Every file is reached through the workspace sandbox: links leaving the project and secret names are refused.

mod parsing;
use parsing::checklist_mark;
use parsing::parse_json;
use parsing::parse_markdown;
use parsing::split_front_matter;
use parsing::string_list;
use parsing::text_field;

mod editing;
pub use editing::delete;
pub use editing::set_status;
#[cfg(test)]
use editing::with_json_status;
#[cfg(test)]
use editing::with_markdown_status;

mod details;
pub use details::read;
pub use details::MarkdownBlock;
pub use details::PlanDocDetail;
pub use details::PlanItem;
pub use details::PlanTask;

use crate::permission::{Guarded, PathPolicy, Sandbox};
use crate::workspace::Workspace;
use serde::Serialize;
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};

/// Folder of the plans, relative to the project root.
const PLANS_FOLDER: &str = "docs/plans";

/// The list file: a source of title, description and tags when a plan lacks them, never a card of its own.
const INDEX_FILE: &str = "index.json";
/// The plan file inside a plan folder `docs/plans/<name>/`; the folder also holds the plan's evidence and tests.
const PLAN_FILES: [&str; 2] = ["plan.json", "plan.md"];

/// At most this many files are read; the rest are left out and `truncated` says so.
pub const MAX_FILES: usize = 200;

/// Largest plan file (bytes) that is read; a bigger one is skipped.
pub const MAX_FILE_BYTES: u64 = 2 * 1024 * 1024;

const MAX_DESCRIPTION_CHARS: usize = 400;

/// Where a plan stands, one vocabulary for the JSON `status` words and the Markdown ones.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum PlanStatus {
    Done,
    InProgress,
    Partial,
    Todo,
    Draft,
    /// Built, waiting to be checked (`CHO_KIEM_TRA`).
    Review,
    Unknown,
}

impl PlanStatus {
    /// Maps a status word as written in a plan (`DONE`, `in-progress`, `DRAFT_CHO_DUYET`...).
    pub fn from_word(word: &str) -> Self {
        let word = word.trim().to_uppercase().replace(['-', ' '], "_");

        match word.as_str() {
            "DONE" | "COMPLETED" | "COMPLETE" | "DA_XONG" | "HOAN_THANH" => Self::Done,
            "IN_PROGRESS" | "DOING" | "DANG_LAM" => Self::InProgress,
            "PARTIAL" => Self::Partial,
            "CHO_KIEM_TRA" | "REVIEW" | "IN_REVIEW" => Self::Review,
            "TODO" | "PENDING" | "OPEN" => Self::Todo,
            _ if word.starts_with("DRAFT") || word.contains("CHO_DUYET") => Self::Draft,
            // * "Implemented, UI not checked yet": built, but not signed off.
            _ if word.starts_with("DA_TRIEN_KHAI") => Self::Partial,
            _ => Self::Unknown,
        }
    }

    /// The status a plan without a written one has, from its tasks.
    fn from_progress(total: usize, done: usize, started: bool) -> Self {
        match (total, done) {
            (0, _) => Self::Unknown,
            (total, done) if done == total => Self::Done,
            (_, 0) if !started => Self::Todo,
            _ => Self::InProgress,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum PlanFormat {
    Json,
    Md,
}

/// One card of the list.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanDoc {
    /// Path relative to the project root (the key of the card).
    pub id: String,
    pub title: String,
    pub description: String,
    pub tags: Vec<String>,
    pub status: PlanStatus,
    /// The status word as written in the file, when there is one.
    pub raw_status: Option<String>,
    pub created_at: Option<String>,
    pub format: PlanFormat,
    /// A `.md` twin sits beside this JSON plan.
    pub has_markdown: bool,
    pub tasks_total: usize,
    pub tasks_done: usize,
    /// Path relative to the project root, to open the file in the editor.
    pub path: String,
    /// Last change, seconds since the Unix epoch (0 when unknown).
    pub modified_at: u64,
}

#[derive(Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanDocsList {
    /// The project folder that was read, so an empty list can say where it looked.
    pub root: String,
    pub plans: Vec<PlanDoc>,
    /// Files that could not be read or understood (too big, broken, outside the project).
    pub skipped: usize,
    /// More than `MAX_FILES` candidates were found.
    pub truncated: bool,
}

/// What the file alone says; the rest (path, times) comes from the folder.
struct Parsed {
    title: Option<String>,
    description: Option<String>,
    tags: Vec<String>,
    raw_status: Option<String>,
    created_at: Option<String>,
    tasks_total: usize,
    tasks_done: usize,
    tasks_started: bool,
}

/// Title, description and tags of the `index.json` entries, by file name: the fallback for plans without their own.
struct IndexEntry {
    title: Option<String>,
    description: Option<String>,
    tags: Vec<String>,
}

/// Lists the plans of `docs/plans/` of the project; an absent folder is an empty list, not an error.
pub fn list(workspace: &Workspace) -> PlanDocsList {
    PlanDocsList {
        root: workspace.root().display().to_string(),
        ..read_folder(workspace)
    }
}

fn read_folder(workspace: &Workspace) -> PlanDocsList {
    let Some((sandbox, folder)) = plans_folder(workspace) else {
        return PlanDocsList::default();
    };
    let Ok(entries) = fs::read_dir(&folder) else {
        return PlanDocsList::default();
    };

    let mut names: Vec<String> = Vec::new();

    for entry in entries.flatten() {
        let Ok(name) = entry.file_name().into_string() else {
            continue;
        };

        if entry.metadata().is_ok_and(|metadata| metadata.is_dir()) {
            // * A plan folder `<name>/` holds `plan.json` or `plan.md` next to its evidence and tests.
            names.extend(
                PLAN_FILES
                    .iter()
                    .map(|file| format!("{name}/{file}"))
                    .filter(|path| folder.join(path).is_file()),
            );
        } else if name != INDEX_FILE && format_of(&name).is_some() {
            names.push(name);
        }
    }

    names.sort();

    let truncated = names.len() > MAX_FILES;

    names.truncate(MAX_FILES);

    let index = read_index(&sandbox, &folder);
    let name_set: HashSet<&str> = names.iter().map(String::as_str).collect();
    let json_stems: HashSet<String> = names
        .iter()
        .filter(|name| format_of(name) == Some(PlanFormat::Json))
        .map(|name| key_of(name))
        .collect();
    let mut skipped = 0;
    let mut plans = Vec::new();

    for name in &names {
        let Some(format) = format_of(name) else {
            continue;
        };
        let key = key_of(name);

        // * JSON wins: its Markdown twin is only a flag on the card.
        if format == PlanFormat::Md && json_stems.contains(&key) {
            continue;
        }

        let has_markdown =
            format == PlanFormat::Json && name_set.contains(format!("{key}.md").as_str());

        match read_plan(&sandbox, &folder, name, format, has_markdown, &index) {
            Some(plan) => plans.push(plan),
            None => skipped += 1,
        }
    }

    // * Newest first: by creation date, then by last change.
    plans.sort_by(|a, b| {
        b.created_at
            .cmp(&a.created_at)
            .then(b.modified_at.cmp(&a.modified_at))
            .then(a.id.cmp(&b.id))
    });

    PlanDocsList {
        root: String::new(),
        plans,
        skipped,
        truncated,
    }
}

/// The sandbox of the project and the real path of its `docs/plans/` folder; none when the folder is absent or is a link leaving the project.
fn plans_folder(workspace: &Workspace) -> Option<(Sandbox, PathBuf)> {
    let sandbox = Sandbox::open(workspace.root())?;
    let folder = sandbox.resolve(&workspace.root().join(PLANS_FOLDER))?;

    Some((sandbox, folder))
}

fn format_of(name: &str) -> Option<PlanFormat> {
    match Path::new(name)
        .extension()?
        .to_str()?
        .to_lowercase()
        .as_str()
    {
        "json" => Some(PlanFormat::Json),
        "md" => Some(PlanFormat::Md),
        _ => None,
    }
}

/// The title a plan gets when it has none: its file stem, or the name of its folder for `<folder>/plan.json`.
fn stem_of(name: &str) -> String {
    let path = Path::new(name);
    let stem = path
        .file_stem()
        .map(|stem| stem.to_string_lossy().into_owned())
        .unwrap_or_default();

    match path.parent().and_then(Path::file_name) {
        Some(folder) if PLAN_FILES.contains(&format!("{stem}.{}", extension_of(name)).as_str()) => {
            folder.to_string_lossy().into_owned()
        }
        _ => stem,
    }
}

fn extension_of(name: &str) -> String {
    Path::new(name)
        .extension()
        .map(|extension| extension.to_string_lossy().to_lowercase())
        .unwrap_or_default()
}

/// The name without its extension: what a JSON plan and its Markdown twin share.
fn key_of(name: &str) -> String {
    Path::new(name)
        .with_extension("")
        .to_string_lossy()
        .into_owned()
}

/// Whether `name` (relative to `docs/plans/`) is a plan file: `<name>.json`/`.md` in the folder itself, or `<folder>/plan.json`/`plan.md`.
fn is_plan_name(name: &str) -> bool {
    if name == INDEX_FILE || format_of(name).is_none() {
        return false;
    }

    match name.split_once('/') {
        None => true,
        Some((folder, file)) => !folder.is_empty() && PLAN_FILES.contains(&file),
    }
}

/// Text of one file of the folder, or none when it is refused (secret name, link out of the project), too big, not text or unreadable. Also gives the last change time.
fn read_text(sandbox: &Sandbox, folder: &Path, name: &str) -> Option<(String, u64)> {
    let relative = format!("{PLANS_FOLDER}/{name}");

    if Guarded.refuses(&relative) {
        return None;
    }

    // * `resolve` follows links and refuses any that leave the project.
    let full = sandbox.resolve(&folder.join(name))?;
    let metadata = fs::metadata(&full).ok()?;

    if !metadata.is_file() || metadata.len() > MAX_FILE_BYTES {
        return None;
    }

    let modified_at = metadata
        .modified()
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |elapsed| elapsed.as_secs());
    let text = String::from_utf8(fs::read(&full).ok()?).ok()?;

    Some((text, modified_at))
}

fn read_index(sandbox: &Sandbox, folder: &Path) -> HashMap<String, IndexEntry> {
    let Some((text, _)) = read_text(sandbox, folder, INDEX_FILE) else {
        return HashMap::new();
    };
    let Ok(Value::Array(entries)) = serde_json::from_str::<Value>(&text) else {
        return HashMap::new();
    };

    entries
        .iter()
        .filter_map(|entry| {
            let path = entry.get("path")?.as_str()?;
            let file = path
                .strip_prefix(&format!("{PLANS_FOLDER}/"))
                .unwrap_or(path)
                .to_string();

            Some((
                file,
                IndexEntry {
                    title: text_field(entry, "title"),
                    description: text_field(entry, "description"),
                    tags: string_list(entry.get("tags")),
                },
            ))
        })
        .collect()
}

fn read_plan(
    sandbox: &Sandbox,
    folder: &Path,
    name: &str,
    format: PlanFormat,
    has_markdown: bool,
    index: &HashMap<String, IndexEntry>,
) -> Option<PlanDoc> {
    let (text, modified_at) = read_text(sandbox, folder, name)?;
    let parsed = match format {
        PlanFormat::Json => parse_json(&text)?,
        PlanFormat::Md => parse_markdown(&text),
    };
    let fallback = index.get(name);
    let relative = format!("{PLANS_FOLDER}/{name}");
    let status = match &parsed.raw_status {
        Some(word) => PlanStatus::from_word(word),
        None => {
            PlanStatus::from_progress(parsed.tasks_total, parsed.tasks_done, parsed.tasks_started)
        }
    };
    let tags = if parsed.tags.is_empty() {
        fallback.map(|entry| entry.tags.clone()).unwrap_or_default()
    } else {
        parsed.tags
    };

    Some(PlanDoc {
        id: relative.clone(),
        title: parsed
            .title
            .or_else(|| fallback.and_then(|entry| entry.title.clone()))
            .unwrap_or_else(|| stem_of(name)),
        description: parsed
            .description
            .or_else(|| fallback.and_then(|entry| entry.description.clone()))
            .unwrap_or_default(),
        tags,
        status,
        raw_status: parsed.raw_status,
        created_at: parsed.created_at,
        format,
        has_markdown,
        tasks_total: parsed.tasks_total,
        tasks_done: parsed.tasks_done,
        path: relative,
        modified_at,
    })
}

/// Event sent when the files of `docs/plans/` of a project changed; its payload is a [`PlansChanged`].
pub const PLANS_CHANGED_EVENT: &str = "plans-changed";

/// How often the plans folder is looked at.
const WATCH_INTERVAL: Duration = Duration::from_secs(1);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlansChanged {
    /// Project folder, as in `PlanDocsList::root`.
    pub root: String,
}

/// One plan file as the watcher sees it: name, modified time (milliseconds) and size.
pub type FileStamp = (String, u128, u64);

/// Name, modified time and size of every `*.json` / `*.md` file in `folder`, sorted by name; an absent folder gives an empty list.
pub fn fingerprint(folder: &Path) -> Vec<FileStamp> {
    let Ok(entries) = fs::read_dir(folder) else {
        return Vec::new();
    };
    let stamp_of = |name: String, path: &Path| -> Option<FileStamp> {
        format_of(&name)?;
        let metadata = fs::metadata(path)
            .ok()
            .filter(|metadata| metadata.is_file())?;
        let modified = metadata
            .modified()
            .ok()
            .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
            .map_or(0, |elapsed| elapsed.as_millis());

        Some((name, modified, metadata.len()))
    };
    let mut stamps: Vec<FileStamp> = Vec::new();

    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();

        if entry.metadata().is_ok_and(|metadata| metadata.is_dir()) {
            stamps.extend(
                PLAN_FILES.iter().filter_map(|file| {
                    stamp_of(format!("{name}/{file}"), &entry.path().join(file))
                }),
            );
        } else if let Some(stamp) = stamp_of(name, &entry.path()) {
            stamps.push(stamp);
        }
    }

    stamps.sort();
    stamps
}

/// Roots that already have a watcher thread: one per project.
fn watched_roots() -> &'static Mutex<HashSet<PathBuf>> {
    static ROOTS: OnceLock<Mutex<HashSet<PathBuf>>> = OnceLock::new();

    ROOTS.get_or_init(Mutex::default)
}

/// Starts (once per project) a background thread that emits `plans-changed` when the plan files change.
/// The thread is detached: it ends with the app.
pub fn watch(app: AppHandle, workspace: &Workspace) {
    let root = workspace.root().to_path_buf();
    let is_new = watched_roots()
        .lock()
        .map(|mut roots| roots.insert(root.clone()))
        .unwrap_or(false);

    if !is_new {
        return;
    }

    let folder = root.join(PLANS_FOLDER);
    let payload = PlansChanged {
        root: root.display().to_string(),
    };
    let spawned = std::thread::Builder::new()
        .name("plans-watcher".into())
        .spawn(move || {
            let mut last = fingerprint(&folder);

            loop {
                std::thread::sleep(WATCH_INTERVAL);

                let current = fingerprint(&folder);

                if current != last {
                    last = current;
                    // * A closed window is no reason to stop looking.
                    let _ = app.emit(PLANS_CHANGED_EVENT, payload.clone());
                }
            }
        });

    if spawned.is_err() {
        if let Ok(mut roots) = watched_roots().lock() {
            roots.remove(&root);
        }
    }
}

#[cfg(test)]
#[path = "../../tests/unit/plans/docs.rs"]
mod tests;
