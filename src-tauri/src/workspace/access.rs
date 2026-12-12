//! Access.

use super::{
    hash, in_denied_directory, is_invisible_format, normalise, portable_segment, Access, Result,
    WorkspaceError, Written, DENIED_DIRECTORIES, MAX_MEDIA_BYTES, MAX_PATH_BYTES, MAX_READ_BYTES,
    MAX_WRITE_BYTES,
};
use crate::permission::{Guarded, PathPolicy, Sandbox, Unguarded};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

impl Access<'_> {
    pub(super) fn sandbox(&self) -> &Sandbox {
        &self.workspace.sandbox
    }

    pub fn read(&self, path: &str) -> Result<String> {
        let full = self.existing_file(path)?;
        let size = fs::metadata(&full)
            .map_err(|_| WorkspaceError::NotFound)?
            .len();

        if size > MAX_READ_BYTES {
            return Err(WorkspaceError::TooLarge);
        }

        let bytes = fs::read(&full).map_err(|_| WorkspaceError::NotText)?;

        if bytes.contains(&0) {
            return Err(WorkspaceError::NotText);
        }

        String::from_utf8(bytes).map_err(|_| WorkspaceError::NotText)
    }

    pub fn read_bytes(&self, path: &str) -> Result<Vec<u8>> {
        let full = self.existing_file(path)?;
        let size = fs::metadata(&full)
            .map_err(|_| WorkspaceError::NotFound)?
            .len();

        if size > MAX_MEDIA_BYTES {
            return Err(WorkspaceError::TooLarge);
        }

        fs::read(&full).map_err(|_| WorkspaceError::NotFound)
    }

    pub fn current_hash(&self, path: &str) -> Result<Option<String>> {
        let relative = normalise(path).ok_or(WorkspaceError::BadPath)?;

        if self.policy.refuses(&relative) {
            return Err(WorkspaceError::Denied);
        }

        // * The parent folder is always checked with `Guarded`, whatever the policy: the viewer can read but never save into `.git/`, `node_modules/`...
        let parent = self.parent_directory_with(&relative, &Guarded)?;
        let full = parent.join(file_name(&relative));

        if fs::symlink_metadata(&full).is_err() {
            return Ok(None);
        }

        self.read(path).map(|content| Some(hash(&content)))
    }

    pub fn write(&self, path: &str, content: &str, expected: Option<&str>) -> Result<Written> {
        if content.len() > MAX_WRITE_BYTES {
            return Err(WorkspaceError::TooLarge);
        }

        let relative = normalise(path).ok_or(WorkspaceError::BadPath)?;

        if self.policy.refuses(&relative) {
            return Err(WorkspaceError::Denied);
        }

        let parent = self.parent_directory(&relative)?;
        let full = parent.join(file_name(&relative));

        // * A link as the target could point anywhere, even when its folder is inside the root.
        if fs::symlink_metadata(&full).is_ok_and(|meta| meta.file_type().is_symlink()) {
            return Err(WorkspaceError::BadPath);
        }

        let current = self.current_hash(path)?;

        if current.as_deref() != expected {
            return Err(WorkspaceError::Conflict);
        }

        let permissions = fs::metadata(&full).ok().map(|meta| meta.permissions());
        let temporary = parent.join(format!(
            ".ai-write-{}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map_or(0, |elapsed| elapsed.as_nanos())
        ));

        let written = fs::write(&temporary, content)
            .and_then(|()| match permissions {
                Some(p) => fs::set_permissions(&temporary, p),
                None => Ok(()),
            })
            .and_then(|()| fs::rename(&temporary, &full));

        if written.is_err() {
            // * Best-effort cleanup; the failed write is what gets reported.
            let _ = fs::remove_file(&temporary);

            return Err(WorkspaceError::WriteFailed);
        }

        Ok(Written {
            before: current,
            after: hash(content),
        })
    }

    pub fn rename(&self, path: &str, new_name: &str) -> Result<String> {
        let relative = normalise(path).ok_or(WorkspaceError::BadPath)?;
        let name = new_name.trim();

        if !plain_name(name) {
            return Err(WorkspaceError::BadPath);
        }

        // * Same policy as write: nothing moves into, out of, or onto a closed folder.
        let target = match relative.rsplit_once('/') {
            Some((folder, _)) => format!("{folder}/{name}"),
            None => name.to_string(),
        };

        if in_denied_directory(&relative) || in_denied_directory(&target) {
            return Err(WorkspaceError::Denied);
        }

        // * The parent folder is checked with `Unguarded`: only leaving the project is refused.
        let parent = self.parent_directory_with(&relative, &Unguarded)?;
        let from = parent.join(file_name(&relative));
        let to = parent.join(name);
        let meta = fs::symlink_metadata(&from).map_err(|_| WorkspaceError::NotFound)?;

        if meta.file_type().is_symlink() {
            return Err(WorkspaceError::BadPath);
        }

        if fs::symlink_metadata(&to).is_ok() {
            return Err(WorkspaceError::Conflict);
        }

        fs::rename(&from, &to).map_err(|_| WorkspaceError::WriteFailed)?;

        Ok(match relative.rsplit_once('/') {
            Some((folder, _)) => format!("{folder}/{name}"),
            None => name.to_string(),
        })
    }

    /// The real folder behind a folder path from the viewer (empty: the project root) and its normalised relative path ("" for the root). Only leaving the project and the closed folders are refused.
    pub(super) fn folder_for_entries(&self, folder: &str) -> Result<(PathBuf, String)> {
        if folder.is_empty() {
            let root = self.parent_directory_with("x", &Unguarded)?;

            return Ok((root, String::new()));
        }

        let relative = normalise(folder).ok_or(WorkspaceError::BadPath)?;

        if in_denied_directory(&relative) {
            return Err(WorkspaceError::Denied);
        }

        let real = self.parent_directory_with(&format!("{relative}/x"), &Unguarded)?;

        Ok((real, relative))
    }

    /// Creates an empty file or folder named `name` inside `folder` and returns its relative path. An existing entry is never touched.
    pub fn create(&self, folder: &str, name: &str, is_folder: bool) -> Result<String> {
        let name = name.trim();

        if !plain_name(name) {
            return Err(WorkspaceError::BadPath);
        }

        let (directory, relative_folder) = self.folder_for_entries(folder)?;
        let target = directory.join(name);

        if fs::symlink_metadata(&target).is_ok() {
            return Err(WorkspaceError::Conflict);
        }

        let made = if is_folder {
            fs::create_dir(&target)
        } else {
            fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&target)
                .map(|_| ())
        };

        made.map_err(|_| WorkspaceError::WriteFailed)?;

        Ok(join_relative(&relative_folder, name))
    }

    /// Copies a file or folder into `folder` (empty: the project root) under a free name (`a copy.txt`, `a copy 2.txt`) and returns the new relative path. Links inside a copied folder are left out.
    pub fn copy(&self, path: &str, folder: &str) -> Result<String> {
        let relative = normalise(path).ok_or(WorkspaceError::BadPath)?;
        let source = self.entry_for_change(&relative)?;
        let (directory, relative_folder) = self.folder_for_entries(folder)?;

        if in_denied_directory(&relative) {
            return Err(WorkspaceError::Denied);
        }

        // * A folder copied into itself would never end.
        if source.is_dir() && directory.starts_with(&source) {
            return Err(WorkspaceError::BadPath);
        }

        let name = free_name(&directory, file_name(&relative));
        let target = directory.join(&name);
        let mut budget = MAX_COPY_ENTRIES;

        copy_entry(&source, &target, &mut budget).inspect_err(|_| {
            // * A half-made copy is removed again.
            let _ = if target.is_dir() {
                fs::remove_dir_all(&target)
            } else {
                fs::remove_file(&target)
            };
        })?;

        Ok(join_relative(&relative_folder, &name))
    }

    /// Copies a file or folder from outside the project (dropped on the file tree) into `folder` (empty: the project root) under a free name and returns the new relative path. Links are refused, and a folder holding the project is too big a source to take.
    pub fn import(&self, source: &Path, folder: &str) -> Result<String> {
        if !source.is_absolute() {
            return Err(WorkspaceError::BadPath);
        }

        let meta = fs::symlink_metadata(source).map_err(|_| WorkspaceError::NotFound)?;

        if meta.file_type().is_symlink() {
            return Err(WorkspaceError::BadPath);
        }

        let source_name = source
            .file_name()
            .and_then(|name| name.to_str())
            .ok_or(WorkspaceError::BadPath)?;
        let (directory, relative_folder) = self.folder_for_entries(folder)?;

        if in_denied_directory(&join_relative(&relative_folder, source_name)) {
            return Err(WorkspaceError::Denied);
        }

        // * A folder dropped onto itself or onto what it holds would never end.
        // * Compared by real path: the folders are canonical, a path the person dropped may not be.
        if meta.is_dir() {
            let real = fs::canonicalize(source).map_err(|_| WorkspaceError::NotFound)?;

            if directory.starts_with(&real) {
                return Err(WorkspaceError::BadPath);
            }
        }

        let name = free_name(&directory, source_name);
        let target = directory.join(&name);
        let mut budget = MAX_COPY_ENTRIES;

        copy_entry(source, &target, &mut budget).inspect_err(|_| {
            // * A half-made copy is removed again.
            let _ = if target.is_dir() {
                fs::remove_dir_all(&target)
            } else {
                fs::remove_file(&target)
            };
        })?;

        Ok(join_relative(&relative_folder, &name))
    }

    /// Moves a file or folder into `folder` (empty: the project root) and returns the new relative path. Nothing is overwritten, a folder never goes into itself.
    pub fn move_into(&self, path: &str, folder: &str) -> Result<String> {
        let relative = normalise(path).ok_or(WorkspaceError::BadPath)?;
        let source = self.entry_for_change(&relative)?;
        let (directory, relative_folder) = self.folder_for_entries(folder)?;
        let name = file_name(&relative);
        let target_relative = join_relative(&relative_folder, name);

        if in_denied_directory(&relative) || in_denied_directory(&target_relative) {
            return Err(WorkspaceError::Denied);
        }

        if source.is_dir() && directory.starts_with(&source) {
            return Err(WorkspaceError::BadPath);
        }

        let target = directory.join(name);

        if target == source {
            return Ok(relative);
        }

        if fs::symlink_metadata(&target).is_ok() {
            return Err(WorkspaceError::Conflict);
        }

        fs::rename(&source, &target).map_err(|_| WorkspaceError::WriteFailed)?;

        Ok(target_relative)
    }

    /// The real path of an existing file or folder that is about to be copied or moved; never a link.
    pub(super) fn entry_for_change(&self, relative: &str) -> Result<PathBuf> {
        let parent = self.parent_directory_with(relative, &Unguarded)?;
        let full = parent.join(file_name(relative));
        let meta = fs::symlink_metadata(&full).map_err(|_| WorkspaceError::NotFound)?;

        if meta.file_type().is_symlink() {
            return Err(WorkspaceError::BadPath);
        }

        Ok(full)
    }

    /// Removes an existing file or folder (with all it holds) for good. A link is unlinked and its target is left alone; the person may delete inside any folder of the project (`storage`, `vendor`, `.git`...), never the project root and never outside it.
    pub fn delete_entry(&self, path: &str) -> Result<()> {
        let relative = normalise(path).ok_or(WorkspaceError::BadPath)?;
        let parent = self.parent_directory_with(&relative, &Unguarded)?;

        let full = parent.join(file_name(&relative));
        let meta = fs::symlink_metadata(&full).map_err(|_| WorkspaceError::NotFound)?;
        // * `symlink_metadata` does not follow: a link is neither a folder nor a file here, so only the link goes.
        let removed = if meta.file_type().is_dir() {
            fs::remove_dir_all(&full)
        } else {
            fs::remove_file(&full)
        };

        removed.map_err(|_| WorkspaceError::WriteFailed)
    }

    pub fn delete(&self, path: &str) -> Result<()> {
        let relative = self.allowed_relative(path)?;
        let full = self.parent_directory(&relative)?.join(file_name(&relative));
        let meta = fs::symlink_metadata(&full).map_err(|_| WorkspaceError::WriteFailed)?;

        if meta.file_type().is_symlink() || !meta.is_file() || fs::remove_file(&full).is_err() {
            return Err(WorkspaceError::WriteFailed);
        }

        Ok(())
    }

    pub fn allowed_relative(&self, path: &str) -> Result<String> {
        let relative = normalise(path).ok_or(WorkspaceError::BadPath)?;

        if self.policy.refuses(&relative) {
            return Err(WorkspaceError::Denied);
        }

        Ok(relative)
    }

    /// Real path of an existing regular file inside the root (re-checked against the policy after links are resolved).
    pub(super) fn existing_file(&self, path: &str) -> Result<PathBuf> {
        let relative = normalise(path).ok_or(WorkspaceError::BadPath)?;

        if self.policy.refuses(&relative) {
            return Err(WorkspaceError::Denied);
        }

        let full = fs::canonicalize(self.sandbox().root().join(&relative))
            .map_err(|_| WorkspaceError::NotFound)?;

        if !full.is_file() {
            return Err(WorkspaceError::NotFound);
        }

        if !self.sandbox().contains(&full) {
            return Err(WorkspaceError::BadPath);
        }

        if self.policy.refuses(&self.sandbox().relative(&full)) {
            return Err(WorkspaceError::Denied);
        }

        Ok(full)
    }

    /// Real path of the folder that holds (or will hold) the file; it must exist and sit inside the root.
    pub(super) fn parent_directory(&self, relative: &str) -> Result<PathBuf> {
        self.parent_directory_with(relative, self.policy)
    }

    pub(super) fn parent_directory_with(
        &self,
        relative: &str,
        policy: &dyn PathPolicy,
    ) -> Result<PathBuf> {
        let dir = Path::new(relative)
            .parent()
            .unwrap_or_else(|| Path::new(""));
        let parent = fs::canonicalize(self.sandbox().root().join(dir))
            .map_err(|_| WorkspaceError::NotFound)?;

        if !parent.is_dir() {
            return Err(WorkspaceError::NotFound);
        }

        if !self.sandbox().contains(&parent) {
            return Err(WorkspaceError::BadPath);
        }

        // * A folder reached through a link may resolve into a denied one (e.g. `docs` -> `.git`).
        if policy.refuses(&format!("{}/x", self.sandbox().relative(&parent))) {
            return Err(WorkspaceError::Denied);
        }

        Ok(parent)
    }
}

/// A single plain name for an entry: no separator or control character, not `.` / `..`, portable on every platform.
pub(super) fn plain_name(name: &str) -> bool {
    !(name.is_empty()
        || name.len() > MAX_PATH_BYTES
        || matches!(name, "." | "..")
        || name
            .chars()
            .any(|c| c.is_control() || c == '/' || c == '\\')
        || !portable_segment(name)
        || name.chars().any(is_invisible_format))
}

pub(super) fn join_relative(folder: &str, name: &str) -> String {
    if folder.is_empty() {
        name.to_string()
    } else {
        format!("{folder}/{name}")
    }
}

/// Most entries one copy may make: a folder with node_modules-sized content is not copied by accident.
pub(super) const MAX_COPY_ENTRIES: usize = 5000;

/// `name` when free in `directory`, else `stem copy.ext`, `stem copy 2.ext`...
pub(super) fn free_name(directory: &Path, name: &str) -> String {
    if fs::symlink_metadata(directory.join(name)).is_err() {
        return name.to_string();
    }

    let (stem, extension) = match name.rfind('.') {
        Some(dot) if dot > 0 => (&name[..dot], &name[dot..]),
        _ => (name, ""),
    };

    (1..)
        .map(|number| {
            if number == 1 {
                format!("{stem} copy{extension}")
            } else {
                format!("{stem} copy {number}{extension}")
            }
        })
        .find(|candidate| fs::symlink_metadata(directory.join(candidate)).is_err())
        .unwrap_or_else(|| name.to_string())
}

/// Copies a file, or a folder with what is inside it (links are skipped), counting every entry against `budget`.
pub(super) fn copy_entry(source: &Path, target: &Path, budget: &mut usize) -> Result<()> {
    *budget = budget.checked_sub(1).ok_or(WorkspaceError::TooLarge)?;

    let meta = fs::symlink_metadata(source).map_err(|_| WorkspaceError::NotFound)?;

    if meta.file_type().is_symlink() {
        return Ok(());
    }

    if meta.is_dir() {
        fs::create_dir(target).map_err(|_| WorkspaceError::WriteFailed)?;

        for entry in fs::read_dir(source).map_err(|_| WorkspaceError::NotFound)? {
            let entry = entry.map_err(|_| WorkspaceError::NotFound)?;

            // * Closed folders (repo internals, dependencies) inside a copied folder stay behind.
            if DENIED_DIRECTORIES
                .contains(&entry.file_name().to_string_lossy().to_lowercase().as_str())
            {
                continue;
            }

            copy_entry(&entry.path(), &target.join(entry.file_name()), budget)?;
        }

        return Ok(());
    }

    fs::copy(source, target)
        .map(|_| ())
        .map_err(|_| WorkspaceError::WriteFailed)
}

pub(super) fn file_name(relative: &str) -> &str {
    relative.rsplit('/').next().unwrap_or(relative)
}
