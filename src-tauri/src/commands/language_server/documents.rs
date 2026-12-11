//! Documents.

use super::super::state::AppState;
use super::{
    plan_for, BAD_REQUEST, MAX_CHANGE_BYTES, MAX_EDITS_PER_FILE, MAX_EDIT_FILES, NOT_OPEN,
    START_WAIT, TOO_LARGE, UNAVAILABLE, UNKNOWN_SERVER,
};
use crate::commands::blocking;
use crate::language_server::{
    apply_file_edits, ApplyReport, ContentChange, FileEdit, LanguageServers, RequestKind,
    RequestOptions, ServerFeatures, ServerState, TextEditInput,
};
use crate::language_server_catalog::{self as catalog, ServerSpec};
use crate::language_server_config::LanguageServerConfigStore;
use crate::language_server_convert::{DocumentChange, EditorPosition, TextEdit};
use crate::validation;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, State};

/// Answer of `document_open`.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentOpened {
    /// The project folder events carry as `root`.
    pub root: String,
    pub server_id: &'static str,
    pub state: ServerState,
    /// `None` until the server is running.
    pub features: Option<ServerFeatures>,
}

/// The server for a file of the project, when one is switched on: the project, the server and the language id.
pub(super) fn target_for(
    state: &AppState,
    config: &LanguageServerConfigStore,
    root: Option<&str>,
    path: &str,
) -> Result<
    Option<(
        crate::workspace::Workspace,
        &'static ServerSpec,
        &'static str,
    )>,
    String,
> {
    validation::relative_path(path)?;

    let Some((spec, language_id)) = catalog::spec_for_path(path) else {
        return Ok(None);
    };

    if !config
        .setting(spec.id)
        .is_some_and(|setting| setting.enabled)
    {
        return Ok(None);
    }

    Ok(Some((state.workspace_for(root)?, spec, language_id)))
}

/// Tells the server of the file's language about an open file, starting the server on the first one, and waits until it runs (60 s at most). `None` when no server handles the file (none for its language, switched off, or no usable source): the editor then works as before. After a manual stop the file is only remembered and the state is `stopped`.
#[tauri::command]
pub async fn language_server_document_open(
    app: AppHandle,
    state: State<'_, AppState>,
    servers: State<'_, LanguageServers>,
    config: State<'_, LanguageServerConfigStore>,
    root: Option<String>,
    path: String,
    text: String,
) -> Result<Option<DocumentOpened>, String> {
    let Some((workspace, spec, language_id)) = target_for(&state, &config, root.as_deref(), &path)?
    else {
        return Ok(None);
    };
    let setting = config.setting(spec.id).ok_or(UNKNOWN_SERVER)?;
    let servers = servers.inner().clone();

    blocking(UNAVAILABLE, move || {
        let root = workspace.root();
        let mut spawned = false;

        if !servers.has_session(root, spec.id) {
            let Ok(plan) = plan_for(&app, spec, &setting, root) else {
                return Ok(None);
            };

            servers
                .start(root, spec.id, plan)
                .map_err(|error| error.key().to_string())?;
            spawned = true;
        }

        servers
            .open_document(root, spec.id, &path, language_id, text)
            .map_err(|error| error.key().to_string())?;

        let (state, last_error) = if servers.is_stopped(root, spec.id) {
            (ServerState::Stopped, None)
        } else {
            servers.wait_started(root, spec.id, START_WAIT)
        };

        // * Only the call that started the server reports why it did not come up; later opens see the state.
        if let (true, ServerState::Error, Some(key)) = (spawned, state, last_error) {
            if matches!(
                key,
                "language_server.start_failed" | "language_server.timeout"
            ) {
                return Err(key.to_string());
            }
        }

        Ok(Some(DocumentOpened {
            root: root.display().to_string(),
            server_id: spec.id,
            state,
            features: servers.features(root, spec.id),
        }))
    })
    .await
}

/// Forwards the editor's changes (Monaco ranges, or the whole text when a change has no range).
#[tauri::command]
pub async fn language_server_document_change(
    state: State<'_, AppState>,
    servers: State<'_, LanguageServers>,
    config: State<'_, LanguageServerConfigStore>,
    root: Option<String>,
    path: String,
    changes: Vec<DocumentChange>,
) -> Result<(), String> {
    if changes.is_empty() {
        return Ok(());
    }

    if changes
        .iter()
        .map(|change| change.text.len())
        .sum::<usize>()
        > MAX_CHANGE_BYTES
    {
        return Err(TOO_LARGE.to_string());
    }

    let (workspace, spec, _) =
        target_for(&state, &config, root.as_deref(), &path)?.ok_or_else(|| NOT_OPEN.to_string())?;
    let changes = changes
        .into_iter()
        .map(|change| {
            Ok(ContentChange {
                range: match change.range {
                    Some(range) => Some(range.to_lsp().ok_or(BAD_REQUEST)?),
                    None => None,
                },
                text: change.text,
            })
        })
        .collect::<Result<Vec<_>, &str>>()
        .map_err(str::to_string)?;
    let servers = servers.inner().clone();

    blocking(UNAVAILABLE, move || {
        servers
            .change_document(workspace.root(), spec.id, &path, &changes)
            .map(|_| ())
            .map_err(|error| error.key().to_string())
    })
    .await
}

/// Tells the server the file was saved; `text` is what is on disk, sent first when it differs from what the server has.
#[tauri::command]
pub async fn language_server_document_save(
    state: State<'_, AppState>,
    servers: State<'_, LanguageServers>,
    config: State<'_, LanguageServerConfigStore>,
    root: Option<String>,
    path: String,
    text: String,
) -> Result<(), String> {
    let Some((workspace, spec, _)) = target_for(&state, &config, root.as_deref(), &path)? else {
        return Ok(());
    };
    let servers = servers.inner().clone();

    blocking(UNAVAILABLE, move || {
        if !servers.has_session(workspace.root(), spec.id) {
            return Ok(());
        }

        servers
            .save_document(workspace.root(), spec.id, &path, Some(text))
            .map(|_| ())
            .map_err(|error| error.key().to_string())
    })
    .await
}

#[tauri::command]
pub async fn language_server_document_close(
    state: State<'_, AppState>,
    servers: State<'_, LanguageServers>,
    root: Option<String>,
    path: String,
) -> Result<(), String> {
    validation::relative_path(&path)?;

    let Some((spec, _)) = catalog::spec_for_path(&path) else {
        return Ok(());
    };
    let workspace = state.workspace_for(root.as_deref())?;
    let servers = servers.inner().clone();

    blocking(UNAVAILABLE, move || {
        servers.close_document(workspace.root(), spec.id, &path);

        Ok(())
    })
    .await
}

/// Asks the server about a position of an open file. `kind` and `options` are checked here; the answer is the normalised one the editor takes (see `docs/system/language-servers.md` section 8.2).
#[tauri::command]
#[allow(clippy::too_many_arguments)] // * One flat argument per field: the names are the command's contract with the front end.
pub async fn language_server_request(
    state: State<'_, AppState>,
    servers: State<'_, LanguageServers>,
    config: State<'_, LanguageServerConfigStore>,
    root: Option<String>,
    path: String,
    kind: String,
    position: Option<EditorPosition>,
    options: Option<Value>,
) -> Result<Value, String> {
    let kind: RequestKind =
        serde_json::from_value(Value::String(kind)).map_err(|_| BAD_REQUEST.to_string())?;
    let position = match position {
        Some(position) => Some(position.to_lsp().ok_or(BAD_REQUEST)?),
        None => None,
    };
    let options: RequestOptions = match options {
        None | Some(Value::Null) => RequestOptions::default(),
        Some(value) => serde_json::from_value(value).map_err(|_| BAD_REQUEST.to_string())?,
    };
    let (workspace, spec, _) =
        target_for(&state, &config, root.as_deref(), &path)?.ok_or_else(|| NOT_OPEN.to_string())?;
    let servers = servers.inner().clone();

    blocking(UNAVAILABLE, move || {
        servers
            .request(workspace.root(), spec.id, &path, kind, position, &options)
            .map_err(|error| error.key().to_string())
    })
    .await
}

/// The edits of one file, as the rename confirmation listed them.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileEdits {
    pub path: String,
    pub edits: Vec<TextEdit>,
    pub expected_hash: Option<String>,
}

/// Writes the rename edits of files that are not open in the editor, after the person confirmed. Each file is written only if it passes the project's rules and still has the hash it had when the edits were computed; one that does not is reported in `failed` and the others are still written.
#[tauri::command]
pub async fn language_server_apply_edit(
    state: State<'_, AppState>,
    root: Option<String>,
    files: Vec<FileEdits>,
) -> Result<ApplyReport, String> {
    if files.len() > MAX_EDIT_FILES
        || files
            .iter()
            .any(|file| file.edits.len() > MAX_EDITS_PER_FILE)
    {
        return Err(TOO_LARGE.to_string());
    }

    let workspace = state.workspace_for(root.as_deref())?;
    let files = files
        .into_iter()
        .map(|file| {
            Ok(FileEdit {
                path: file.path,
                expected_hash: file.expected_hash,
                edits: file
                    .edits
                    .into_iter()
                    .map(|edit| {
                        Ok(TextEditInput {
                            range: edit.range.to_lsp().ok_or(BAD_REQUEST)?,
                            text: edit.text,
                        })
                    })
                    .collect::<Result<Vec<_>, &str>>()?,
            })
        })
        .collect::<Result<Vec<_>, &str>>()
        .map_err(str::to_string)?;

    blocking(UNAVAILABLE, move || {
        Ok(apply_file_edits(&workspace, &files))
    })
    .await
}
