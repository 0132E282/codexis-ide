use super::attachments::attachments_dir;
use super::blocking;
use super::state::AppState;
use crate::profiles::ProfileStore;
use crate::session_cleanup::{
    self, SessionCleanupResult, SessionInventory, SessionSuggestions, TempFileInventory,
};
use std::collections::HashSet;
use std::path::PathBuf;
use tauri::{AppHandle, State};

/// The attachments folder and the names of its files that saved chats still show.
fn attachments_in_chat(
    app: &AppHandle,
    state: &AppState,
) -> Result<(PathBuf, HashSet<String>), String> {
    let dir = attachments_dir(app)?;
    // * Prompts carry the path exactly as `attachment_save` returned it, so the same un-canonicalized folder is searched for.
    let prefix = dir.display().to_string();
    let prompts = state
        .lock_chats()
        .prompts_containing(&prefix)
        .map_err(|error| error.to_string())?;
    let referenced = session_cleanup::attachment_names(&prompts, &prefix);

    Ok((dir, referenced))
}

/// Lists old Codex or Claude session files for one profile without reading their contents.
#[tauri::command]
pub async fn session_cleanup_list(
    profiles: State<'_, ProfileStore>,
    cli: String,
    profile: i64,
) -> Result<SessionInventory, String> {
    let environment = profiles
        .environment(&cli, profile)
        .map_err(|error| error.to_string())?;

    blocking("session_cleanup.scan_failed", move || {
        session_cleanup::list(&cli, &environment).map_err(|error| error.to_string())
    })
    .await
}

/// Suggests old sessions and old pasted attachments to delete from file metadata only; sessions a saved chat can still resume and attachments a saved chat still shows are left out. Deletes nothing.
#[tauri::command]
pub async fn session_cleanup_suggest(
    app: AppHandle,
    state: State<'_, AppState>,
    profiles: State<'_, ProfileStore>,
    cli: String,
    profile: i64,
) -> Result<SessionSuggestions, String> {
    let environment = profiles
        .environment(&cli, profile)
        .map_err(|error| error.to_string())?;
    let protected_sessions = state
        .lock_chats()
        .session_ids()
        .map_err(|error| error.to_string())?;
    let (dir, referenced) = attachments_in_chat(&app, &state)?;

    blocking("session_cleanup.scan_failed", move || {
        let mut suggestions = session_cleanup::suggest(&cli, &environment, &protected_sessions)
            .map_err(|error| error.to_string())?;
        suggestions.temp_files = session_cleanup::suggest_temp_files(&dir, &referenced)
            .map_err(|error| error.to_string())?;
        Ok(suggestions)
    })
    .await
}

/// Deletes only selected old session files after explicit confirmation.
#[tauri::command]
pub async fn session_cleanup_delete(
    profiles: State<'_, ProfileStore>,
    cli: String,
    profile: i64,
    ids: Vec<String>,
    confirm: bool,
) -> Result<SessionCleanupResult, String> {
    let environment = profiles
        .environment(&cli, profile)
        .map_err(|error| error.to_string())?;

    blocking("session_cleanup.delete_failed", move || {
        session_cleanup::delete(&cli, &environment, &ids, confirm)
            .map_err(|error| error.to_string())
    })
    .await
}

/// Lists pasted attachments in the app cache untouched for an hour, from metadata only, marking the ones a saved chat still shows.
#[tauri::command]
pub async fn session_cleanup_temp_list(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<TempFileInventory, String> {
    let (dir, referenced) = attachments_in_chat(&app, &state)?;

    blocking("session_cleanup.scan_failed", move || {
        session_cleanup::list_temp_files(&dir, &referenced).map_err(|error| error.to_string())
    })
    .await
}

/// Deletes the named pasted attachments after explicit confirmation; each name is resolved again inside the attachments folder.
#[tauri::command]
pub async fn session_cleanup_temp_delete(
    app: AppHandle,
    names: Vec<String>,
    confirm: bool,
) -> Result<SessionCleanupResult, String> {
    let dir = attachments_dir(&app)?;

    blocking("session_cleanup.delete_failed", move || {
        session_cleanup::delete_temp_files(&dir, &names, confirm).map_err(|error| error.to_string())
    })
    .await
}
