use crate::workspace::{self, Workspace, WorkspaceError};
use ignore::WalkBuilder;
use std::fs;
use std::path::Path;

pub fn scope_of(
    workspace: &Workspace,
    path: Option<&str>,
) -> Result<Option<String>, WorkspaceError> {
    let Some(path) = path
        .map(|path| path.trim_end_matches('/'))
        .filter(|path| !matches!(*path, "" | "."))
    else {
        return Ok(None);
    };
    let relative = workspace.allowed_relative(path)?;

    fs::symlink_metadata(workspace.root().join(&relative)).map_err(|_| WorkspaceError::NotFound)?;

    Ok(Some(relative))
}

pub fn files(workspace: &Workspace, scope: Option<String>) -> impl Iterator<Item = String> {
    let root = workspace.root().to_path_buf();
    let filter_root = root.clone();

    WalkBuilder::new(&root)
        .hidden(false)
        .require_git(false)
        .follow_links(false)
        .sort_by_file_name(Ord::cmp)
        .filter_entry(move |entry| {
            let relative = relative_path(&filter_root, entry.path());

            if relative.is_empty() {
                return true;
            }

            let is_folder = entry.file_type().is_some_and(|kind| kind.is_dir());

            if is_folder && workspace::denied(&format!("{relative}/x")) {
                return false;
            }

            scope
                .as_deref()
                .is_none_or(|scope| is_within(&relative, scope) || is_within(scope, &relative))
        })
        .build()
        .filter_map(move |entry| {
            let entry = entry
                .map_err(|error| tracing::warn!(%error, "IDE MCP skipped an entry"))
                .ok()?;

            entry
                .file_type()
                .is_some_and(|kind| kind.is_file())
                .then(|| relative_path(&root, entry.path()))
        })
}

fn is_within(path: &str, folder: &str) -> bool {
    path.strip_prefix(folder)
        .is_some_and(|rest| rest.is_empty() || rest.starts_with('/'))
}

fn relative_path(root: &Path, path: &Path) -> String {
    path.strip_prefix(root)
        .map(|relative| relative.to_string_lossy().replace('\\', "/"))
        .unwrap_or_default()
}
