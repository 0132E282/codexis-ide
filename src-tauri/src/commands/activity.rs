//! Commands of the stored activity: file events, pictures of the chat, the index of plan files, and saving a plan into the project. Everything deleted here is a row of the app's database; no file of the project is ever removed.

use super::plan::project_data_dir;
use super::state::AppState;
use crate::activity::{self, ActivityStore, FileAction, NewFileEvent};
use crate::plans::project::{self as plan_project, SavedPlan};
use crate::plans::store::PlanStore;
use crate::plans::types::StoredPlan;
use crate::settings::SettingsStore;
use crate::workspace::Workspace;
use serde::Serialize;
use std::path::Path;
use std::process::Command;
use tauri::{AppHandle, Emitter, Manager, State};

/// Event sent when a file event could not be stored: `{path, action, error}` (`error` is an `errors.*` key). The edit itself was done.
pub const FILE_EVENT_LOG_FAILED: &str = "file-event-log-failed";
/// Event sent when a plan was saved to the project on its own: `{root, path}`.
pub const PLAN_SAVED_TO_PROJECT: &str = "plan-saved-to-project";
/// Event sent when saving a plan to the project on its own failed: `{error}`.
pub const PLAN_SAVE_FAILED: &str = "plan-save-failed";

/// Stores a file event after the operation it describes succeeded. A failure is reported to the front end as [`FILE_EVENT_LOG_FAILED`], never swallowed and never turned into a failure of the operation.
pub(super) fn log_file_event(app: &AppHandle, event: &NewFileEvent) {
    let report = |event: &NewFileEvent, key: &str| {
        let _ = app.emit(
            FILE_EVENT_LOG_FAILED,
            serde_json::json!({
                "path": event.path,
                "action": event.action.as_str(),
                "error": key,
            }),
        );
    };

    match app.try_state::<ActivityStore>() {
        Some(store) => activity::record_or_report(&store, event, report),
        None => report(event, "activity.save_failed"),
    }
}

/// Logs a save (or the first save of a new file) with the lines it added and removed, counted against `before`.
pub(super) fn log_save(
    app: &AppHandle,
    workspace: &Workspace,
    path: &str,
    before: Option<&str>,
    content: &str,
) {
    let (added, removed) = activity::line_change(before.unwrap_or(""), content);
    let action = if before.is_some() {
        FileAction::Save
    } else {
        FileAction::Create
    };

    log_file_event(
        app,
        &NewFileEvent {
            bytes_after: i64::try_from(content.len()).ok(),
            lines_added: Some(added),
            lines_removed: Some(removed),
            ..NewFileEvent::user(&workspace.root().display().to_string(), path, action)
        },
    );
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedPlanReply {
    /// Path relative to the project root.
    pub path: String,
    /// `md` or `json`.
    pub format: String,
    pub title: String,
    pub record_id: Option<i64>,
}

/// Writes the plan of `session` into the project and indexes it. Shared by the command and the automatic save.
fn save_session_plan(
    app: &AppHandle,
    workspace: &Workspace,
    name: &str,
    id: &str,
    session: &str,
    plans_dir: &str,
) -> Result<SavedPlanReply, String> {
    let stored = project_data_dir(app, name, id)
        .map(PlanStore::new)
        .and_then(|store| store.load(session))
        .and_then(|json| StoredPlan::from_json(&json))
        .ok_or_else(|| crate::plans::project::PlanSaveError::Empty.to_string())?;
    let saved: SavedPlan =
        plan_project::save(workspace, plans_dir, &stored, activity::now_seconds())
            .map_err(|error| error.to_string())?;
    let record_id = app.try_state::<ActivityStore>().and_then(|store| {
        store
            .upsert_plan_record(&workspace.root().display().to_string(), &saved.record())
            .ok()
    });

    Ok(SavedPlanReply {
        path: saved.path,
        format: saved.format.to_string(),
        title: saved.title,
        record_id,
    })
}

#[tauri::command]
pub async fn open_plans_folder(
    state: State<'_, AppState>,
    root: String,
    path: String,
) -> Result<(), String> {
    const FAILED: &str = "settings.open_plans_folder_failed";
    let workspace = state.workspace_for(Some(&root))?;
    let relative = plan_project::checked_plans_dir(&path).ok_or("settings.bad_plans_dir")?;
    super::blocking(FAILED, move || {
        let folder = workspace
            .existing_directory(&relative)
            .map_err(|error| match error {
                crate::workspace::WorkspaceError::NotFound => FAILED,
                _ => error.message(),
            })?;
        #[cfg(target_os = "macos")]
        let result = Command::new("open")
            .args(["-a", "Finder"])
            .arg(folder)
            .status();
        #[cfg(not(any(target_os = "macos", target_os = "windows")))]
        let result = Command::new("xdg-open").arg(folder).status();
        #[cfg(not(target_os = "windows"))]
        if !result.is_ok_and(|status| status.success()) {
            return Err(FAILED.to_string());
        }
        #[cfg(target_os = "windows")]
        Command::new("explorer.exe")
            .arg(folder)
            .spawn()
            .map_err(|_| FAILED)?;
        Ok(())
    })
    .await
}

/// Saves the plan the AI wrote in `session` as a file of the project, on the person's request (even when the setting `savePlansToProject` is off). The folder is the setting `plansDir`; a file that exists is never overwritten (the name gets `-2`, `-3`...).
#[tauri::command]
pub fn plan_save_to_project(
    app: AppHandle,
    state: State<AppState>,
    settings: State<SettingsStore>,
    root: Option<String>,
    session: String,
) -> Result<SavedPlanReply, String> {
    let workspace = state.workspace_for(root.as_deref())?;
    let (name, id) = state.project_identity(workspace.root());
    let plans_dir = settings
        .get()
        .map_err(|error| error.to_string())?
        .effective_plans_dir();

    save_session_plan(&app, &workspace, &name, &id, &session, &plans_dir)
}

/// The automatic save of a plan the AI just wrote: only when the setting `savePlansToProject` is on. The front end learns the result through [`PLAN_SAVED_TO_PROJECT`] or [`PLAN_SAVE_FAILED`]; a failure never breaks the chat turn.
pub(super) fn auto_save_plan(app: &AppHandle, root: &Path, name: &str, id: &str, session: &str) {
    let Some(settings) = app
        .try_state::<SettingsStore>()
        .and_then(|store| store.get().ok())
        .filter(|settings| settings.save_plans_to_project)
    else {
        return;
    };
    let result = Workspace::open(root)
        .map_err(|error| error.to_string())
        .and_then(|workspace| {
            save_session_plan(
                app,
                &workspace,
                name,
                id,
                session,
                &settings.effective_plans_dir(),
            )
        });

    match result {
        Ok(saved) => {
            let _ = app.emit(
                PLAN_SAVED_TO_PROJECT,
                serde_json::json!({ "root": root.display().to_string(), "path": saved.path }),
            );
        }
        Err(error) => {
            let _ = app.emit(PLAN_SAVE_FAILED, serde_json::json!({ "error": error }));
        }
    }
}
