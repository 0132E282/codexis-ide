//! Sandboxed access to one project folder. Port of `LocalWorkspace.php` (path guards, tree, read, write with hash check).
//!
//! The caller names files by relative path only. Every path is cleaned, checked against the deny list and resolved to a real path that must stay inside the root (links cannot escape; for a new file its parent folder is checked).
//! Errors carry fixed messages and never a path of this machine.

mod access;

use crate::permission::{Guarded, PathPolicy, Sandbox, Unguarded};
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};

pub const MAX_READ_BYTES: u64 = 1_000_000;

/// Largest picture or PDF the viewer may load.
pub const MAX_MEDIA_BYTES: u64 = 20_000_000;
pub const MAX_WRITE_BYTES: usize = 100_000;
pub const MAX_TREE_ENTRIES: usize = 2000;
pub const MAX_DEPTH: usize = 12;

/// Longest relative path (in bytes) a caller may name.
const MAX_PATH_BYTES: usize = 300;

const MAX_SEGMENT_BYTES: usize = 255;

/// Folder names (any level) nobody may read or write: repo internals and dependencies.
const DENIED_DIRECTORIES: [&str; 4] = [".git", "storage", "vendor", "node_modules"];

/// Never listed in the tree (VS Code's default `files.exclude`).
const HIDDEN_FROM_TREE: [&str; 6] = [".git", ".svn", ".hg", "CVS", ".DS_Store", "Thumbs.db"];

/// Shell-style patterns (`*` only) matched against the lower-cased file name: secrets, keys and macOS's `.DS_Store`.
const DENIED_NAMES: [&str; 19] = [
    ".env",
    ".env.*",
    "*.pem",
    "*.key",
    "*.p12",
    "*.pfx",
    "*.keystore",
    "id_rsa*",
    "id_dsa*",
    "id_ecdsa*",
    "id_ed25519*",
    "credentials*",
    "secret*",
    "*.secret",
    ".npmrc",
    ".htpasswd",
    ".netrc",
    ".ds_store",
    "auth.json",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WorkspaceError {
    UnknownRoot,
    BadPath,
    Denied,
    NotFound,
    NotText,
    TooLarge,
    Conflict,
    WriteFailed,
}

impl WorkspaceError {
    /// Fixed user-facing text (same wording as the web app).
    pub fn message(self) -> &'static str {
        match self {
            Self::UnknownRoot => "workspace.unknown_root",
            Self::BadPath => "workspace.bad_path",
            Self::Denied => "workspace.denied",
            Self::NotFound => "workspace.not_found",
            Self::NotText => "workspace.not_text",
            Self::TooLarge => "workspace.too_large",
            Self::Conflict => "workspace.conflict",
            Self::WriteFailed => "workspace.write_failed",
        }
    }

    /// HTTP-like status the web app answered with, kept so the front end reacts the same way.
    pub fn status(self) -> u16 {
        match self {
            Self::UnknownRoot | Self::NotFound => 404,
            Self::Denied => 403,
            Self::Conflict => 409,
            Self::WriteFailed => 500,
            _ => 422,
        }
    }
}

impl std::fmt::Display for WorkspaceError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.message())
    }
}

impl std::error::Error for WorkspaceError {}

pub type Result<T> = std::result::Result<T, WorkspaceError>;

#[derive(Debug, PartialEq, Eq)]
pub struct Tree {
    pub paths: Vec<String>,
    pub truncated: bool,
}

#[derive(Debug, PartialEq, Eq)]
pub struct Written {
    pub before: Option<String>,
    pub after: String,
}

/// A clean relative path ("a/b.txt"), or None for anything that could climb out or hide something.
pub fn normalise(path: &str) -> Option<String> {
    let drive = matches!(path.as_bytes(), [letter, b':', ..] if letter.is_ascii_alphabetic());

    if path.is_empty()
        || path.len() > MAX_PATH_BYTES
        || path.chars().any(|c| c.is_control() || c == '\\')
        || path.starts_with('/')
        || path.chars().any(is_invisible_format)
        || drive
    {
        return None;
    }

    let segments: Vec<&str> = path.split('/').collect();

    if segments
        .iter()
        .any(|s| matches!(*s, "" | "." | "..") || !portable_segment(s))
    {
        return None;
    }

    Some(segments.join("/"))
}

/// Unicode format characters (zero-width, bidi overrides, BOM, soft hyphen) that make a name look like another one.
fn is_invisible_format(character: char) -> bool {
    matches!(
        character,
        '\u{00AD}'
            | '\u{061C}'
            | '\u{180E}'
            | '\u{200B}'..='\u{200F}'
            | '\u{202A}'..='\u{202E}'
            | '\u{2060}'..='\u{2064}'
            | '\u{2066}'..='\u{206F}'
            | '\u{FEFF}'
    )
}

/// One path segment that is safe on every platform: short, no Windows stream (`:`), no trailing dot/space, no device name.
fn portable_segment(segment: &str) -> bool {
    if segment.len() > MAX_SEGMENT_BYTES
        || segment.contains(':')
        || segment.ends_with('.')
        || segment.ends_with(' ')
    {
        return false;
    }

    let stem = segment.split('.').next().unwrap_or("").to_ascii_lowercase();
    let numbered = |prefix: &str| {
        stem.strip_prefix(prefix)
            .is_some_and(|rest| matches!(rest.as_bytes(), [b'1'..=b'9']))
    };

    !(matches!(stem.as_str(), "con" | "prn" | "aux" | "nul") || numbered("com") || numbered("lpt"))
}

/// Whether the path is, or lies inside, a folder nobody may open (repo internals, dependencies).
fn in_denied_directory(relative: &str) -> bool {
    relative
        .to_lowercase()
        .split('/')
        .any(|segment| DENIED_DIRECTORIES.contains(&segment))
}

/// Paths the AI and the person may never read or write: secrets, keys, repo internals, dependencies.
pub fn denied(relative: &str) -> bool {
    let lower = relative.to_lowercase();
    let mut segments: Vec<&str> = lower.split('/').collect();
    let name = segments.pop().unwrap_or("");

    segments.iter().any(|s| DENIED_DIRECTORIES.contains(s))
        || DENIED_DIRECTORIES.contains(&name)
        || DENIED_NAMES.iter().any(|pattern| glob(pattern, name))
}

/// `*`-only wildcard match of a whole name.
fn glob(pattern: &str, name: &str) -> bool {
    let parts: Vec<&str> = pattern.split('*').collect();

    if parts.len() == 1 {
        return pattern == name;
    }

    let (first, last) = (parts[0], parts[parts.len() - 1]);

    if !name.starts_with(first) || name.len() < first.len() + last.len() || !name.ends_with(last) {
        return false;
    }

    let mut rest = &name[first.len()..name.len() - last.len()];

    for middle in &parts[1..parts.len() - 1] {
        match rest.find(middle) {
            Some(at) => rest = &rest[at + middle.len()..],
            None => return false,
        }
    }

    true
}

pub fn hash(content: &str) -> String {
    format!("{:x}", Sha256::digest(content.as_bytes()))
}

#[derive(Debug, Clone)]
pub struct Workspace {
    sandbox: Sandbox,
}

impl Workspace {
    /// Opens a project folder; the root is stored as its real path.
    pub fn open(path: &Path) -> Result<Self> {
        Sandbox::open(path)
            .map(|sandbox| Self { sandbox })
            .ok_or(WorkspaceError::UnknownRoot)
    }

    pub fn root(&self) -> &Path {
        self.sandbox.root()
    }

    /// A session that reaches files under `policy` (Proxy over the file system).
    pub fn access<'a>(&'a self, policy: &'a dyn PathPolicy) -> Access<'a> {
        Access {
            workspace: self,
            policy,
        }
    }

    /// What lies directly in the project root, for the tree's first paint: files as `name`, folders as `name/`. Folders are read when the person opens them (`list_directory`), so a huge project costs nothing up front.
    pub fn tree(&self) -> Tree {
        let (paths, truncated) = self.list_in(self.root(), "");

        Tree { paths, truncated }
    }

    /// What lies directly in one folder: files as `dir/name`, sub-folders as `dir/name/`. Links are skipped; secret files are listed by name only. `.git` and OS junk are hidden; `node_modules` can be listed (never read).
    pub fn list_directory(&self, path: &str) -> Result<Tree> {
        let relative = normalise(path).ok_or(WorkspaceError::BadPath)?;
        let full =
            fs::canonicalize(self.root().join(&relative)).map_err(|_| WorkspaceError::NotFound)?;

        if !full.is_dir() {
            return Err(WorkspaceError::NotFound);
        }

        if !self.sandbox.contains(&full) {
            return Err(WorkspaceError::BadPath);
        }

        let (paths, truncated) = self.list_in(&full, &relative);

        Ok(Tree { paths, truncated })
    }

    fn list_in(&self, dir: &Path, prefix: &str) -> (Vec<String>, bool) {
        let Ok(entries) = fs::read_dir(dir) else {
            return (Vec::new(), false);
        };
        let mut paths: Vec<String> = entries
            .flatten()
            .filter_map(|entry| {
                let kind = entry.file_type().ok()?;
                let name = entry.file_name().to_string_lossy().into_owned();

                if HIDDEN_FROM_TREE.contains(&name.as_str()) {
                    return None;
                }

                let relative = if prefix.is_empty() {
                    name
                } else {
                    format!("{prefix}/{name}")
                };

                if kind.is_dir() {
                    Some(format!("{relative}/"))
                } else if kind.is_file() {
                    Some(relative)
                } else {
                    None
                }
            })
            .collect();
        let truncated = paths.len() > MAX_TREE_ENTRIES;

        paths.sort();
        paths.truncate(MAX_TREE_ENTRIES);

        (paths, truncated)
    }

    /// Text of a file for the viewer only: like `read`, but secret files (`.env`, keys) can be opened to look at; folders such as `.git` stay closed. The AI's tools keep using `read`.
    pub fn read_for_viewer(&self, path: &str) -> Result<String> {
        self.access(&Unguarded).read(path)
    }

    /// Text of one allowed file. Refuses denied names, links leaving the root, binary data and files over the size limit.
    pub fn read(&self, path: &str) -> Result<String> {
        self.access(&Guarded).read(path)
    }

    /// Raw bytes of one allowed file for the viewer (a picture or a PDF). Same guards as `read`, with the larger media limit.
    pub fn read_bytes(&self, path: &str) -> Result<Vec<u8>> {
        self.access(&Guarded).read_bytes(path)
    }

    /// Hash of the file's current content, or None when it does not exist (a new file).
    pub fn current_hash(&self, path: &str) -> Result<Option<String>> {
        self.access(&Guarded).current_hash(path)
    }

    /// Atomic write: temp file in the same folder, then rename, keeping the file's permissions.
    /// `expected` is the hash seen when the edit was proposed (None = the file did not exist); any other current state is a conflict.
    pub fn write(&self, path: &str, content: &str, expected: Option<&str>) -> Result<Written> {
        self.access(&Guarded).write(path, content, expected)
    }

    /// Save made by the person in the viewer: like `write`, but secret files (`.env`, keys) can be edited; folders such as `.git` stay closed. The AI's tools keep using `write`.
    pub fn write_for_viewer(
        &self,
        path: &str,
        content: &str,
        expected: Option<&str>,
    ) -> Result<Written> {
        self.access(&Unguarded).write(path, content, expected)
    }

    /// Hash of the file's current content for the viewer's save (secret files included), or None when it does not exist.
    pub fn current_hash_for_viewer(&self, path: &str) -> Result<Option<String>> {
        self.access(&Unguarded).current_hash(path)
    }

    /// Renames a file or folder in place (same folder, new name) and returns its new relative path. The person's action from the viewer: nothing is refused but leaving the project, the name must be a single plain name, and an existing file is never overwritten.
    pub fn rename_for_viewer(&self, path: &str, new_name: &str) -> Result<String> {
        self.access(&Unguarded).rename(path, new_name)
    }

    /// Creates an empty file or folder inside `folder` (empty: the project root): the person's action in the file tree.
    pub fn create_for_viewer(&self, folder: &str, name: &str, is_folder: bool) -> Result<String> {
        self.access(&Unguarded).create(folder, name, is_folder)
    }

    /// Copies a file or folder into `folder` under a free name: the person's action in the file tree.
    pub fn copy_for_viewer(&self, path: &str, folder: &str) -> Result<String> {
        self.access(&Unguarded).copy(path, folder)
    }

    /// Copies a file or folder from outside the project into `folder`: the person's drop on the file tree.
    pub fn import_for_viewer(&self, source: &Path, folder: &str) -> Result<String> {
        self.access(&Unguarded).import(source, folder)
    }

    /// Moves a file or folder into `folder`: the person's drag and drop in the file tree.
    pub fn move_for_viewer(&self, path: &str, folder: &str) -> Result<String> {
        self.access(&Unguarded).move_into(path, folder)
    }

    /// Removes a file, a folder with everything in it, or a link (only the link itself): the person's action in the file tree.
    pub fn delete_for_viewer(&self, path: &str) -> Result<()> {
        self.access(&Unguarded).delete_entry(path)
    }

    /// Removes a regular file (a new file being discarded); never a link, never a folder.
    pub fn delete(&self, path: &str) -> Result<()> {
        self.access(&Guarded).delete(path)
    }

    /// Real path of an existing allowed file, for handing to another program (the editor) that opens it itself.
    pub fn existing_path(&self, path: &str) -> Result<PathBuf> {
        self.access(&Guarded).existing_file(path)
    }

    pub fn allowed_relative(&self, path: &str) -> Result<String> {
        self.access(&Guarded).allowed_relative(path)
    }
}

/// One session of reaching files in a workspace under a path policy: the policy decides which names are refused, the sandbox keeps every real path inside the root.
pub struct Access<'a> {
    workspace: &'a Workspace,
    policy: &'a dyn PathPolicy,
}

#[cfg(test)]
#[path = "../tests/unit/workspace.rs"]
mod tests;
