//! Projects.

use super::{
    ProjectState, ScannedSession, MAX_ENCODED_PROJECT_LENGTH, MAX_PROJECT_LOOKUPS,
    TEMP_PROJECT_PREFIXES,
};
use crate::cli::CliKind;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

/// Claude's folder name for a path: every UTF-16 unit other than an ASCII letter or digit becomes `-`.
pub(super) fn encode_project_name(name: &str) -> String {
    name.encode_utf16()
        .map(|unit| match u8::try_from(unit) {
            Ok(byte) if byte.is_ascii_alphanumeric() => char::from(byte),
            _ => '-',
        })
        .collect()
}

pub(super) fn is_temp_project(encoded: &str) -> bool {
    TEMP_PROJECT_PREFIXES.iter().any(|prefix| {
        encoded
            .strip_prefix(prefix)
            .is_some_and(|rest| rest.is_empty() || rest.starts_with('-'))
    })
}

/// Outcome of walking an encoded project name down the filesystem.
pub(super) enum Resolution {
    Found(PathBuf),
    Missing,
    Unknown,
}

/// Walks down from `directory` matching child folder names against the encoded `remaining` path. Case is ignored (macOS folders are case-insensitive), so a mismatch only ever leans towards "exists".
pub(super) fn resolve_project(
    directory: &Path,
    remaining: &str,
    lookups: &mut usize,
) -> Resolution {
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
pub(super) fn resolve_encoded_project(filesystem_root: &Path, encoded: &str) -> Resolution {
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
pub(super) fn project_state(filesystem_root: &Path, encoded: &str) -> ProjectState {
    match resolve_encoded_project(filesystem_root, encoded) {
        Resolution::Found(_) => ProjectState::Exists,
        Resolution::Missing => ProjectState::Missing,
        Resolution::Unknown => ProjectState::Unknown,
    }
}

/// Short name of a Claude project folder: the real folder's name when it still exists under `filesystem_root`, else the encoded name without the encoded home folder (`encoded_home`, like `-Users-me`).
pub(super) fn project_label(
    filesystem_root: &Path,
    encoded_home: Option<&str>,
    encoded: &str,
) -> String {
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
pub(super) fn assign_projects(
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
