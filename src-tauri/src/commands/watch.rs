use super::state::AppState;
use crate::file_watch::FileWatchers;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};

#[derive(Debug, Clone, Serialize)]
struct Changed {
    root: String,
}

/// Watches a project folder for the calling window; changes arrive as `workspace-changed` events. Starting a watcher may walk the folder, so it runs on the blocking pool.
#[tauri::command]
pub async fn workspace_watch(
    app: AppHandle,
    window: WebviewWindow,
    state: State<'_, AppState>,
    root: String,
) -> Result<(), String> {
    let workspace = state.workspace_for(Some(&root))?;
    let label = window.label().to_string();

    super::blocking("files.watch_failed", move || {
        let events = app.clone();
        let changed = Changed { root: root.clone() };

        app.state::<FileWatchers>()
            .watch(&root, workspace.root(), &label, move || {
                // * A window that is gone has nothing to refresh.
                let _ = events.emit("workspace-changed", changed.clone());
            })
    })
    .await
}

#[tauri::command]
pub fn workspace_unwatch(window: WebviewWindow, watchers: State<FileWatchers>, root: String) {
    watchers.unwatch(&root, window.label());
}
