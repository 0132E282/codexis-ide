//! Tauri commands the front end reaches through `invoke()`, grouped by domain. Thin wrappers over the backend modules; errors are the fixed messages only.

pub mod activity;
pub mod agent;
pub mod app_update;
pub mod attachments;
pub mod auth;
pub mod background;
pub mod chat;
pub mod connections;
pub mod custom_themes;
pub mod files;
pub mod git;
pub mod inline_ask;
pub mod language_server;
pub mod plan;
pub mod projects;
pub mod remote;
pub mod session_cleanup;
pub mod session_rail;
pub mod speech;
mod state;
pub mod storage;
pub mod system;
pub mod terminal;
pub mod watch;

pub use state::{AppState, WORKSPACE_ENV};

/// Runs blocking work (subprocesses, disk walks) on the blocking pool so the UI thread stays free; `failure` is the message when the task itself dies.
async fn blocking<T, F>(failure: &'static str, work: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, String> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|_| failure.to_string())?
}
