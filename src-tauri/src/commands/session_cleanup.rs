use super::blocking;
use crate::profiles::ProfileStore;
use crate::session_cleanup::{self, SessionCleanupResult, SessionInventory};
use tauri::State;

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
