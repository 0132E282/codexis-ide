use super::state::AppState;
use crate::agent;
use crate::cli::CliKind;
use crate::credentials::CredentialStore;
use crate::git::{Branches, Change, Committed, GitRepo};
use crate::git_history::{
    BlameLine, BranchesInfo, CommitFile, CommitInfo, FileDiff, GitHistory, HistoryCache,
};
use crate::profiles::ProfileStore;
use crate::validation;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::State;

#[derive(Debug, Serialize)]
pub struct ChangesReply {
    git: bool,
    files: Vec<Change>,
}

#[derive(Debug, Serialize)]
pub struct HeadReply {
    path: String,
    content: String,
    tracked: bool,
}

/// Commit title and description.
#[derive(Serialize)]
pub struct CommitMessage {
    title: String,
    description: String,
}

// * The git commands start `git` processes, so each runs on the blocking pool, not the UI thread.
#[tauri::command]
pub async fn local_changes(
    state: State<'_, AppState>,
    root: Option<String>,
) -> Result<ChangesReply, String> {
    let workspace = state.workspace_for(root.as_deref())?;

    super::blocking("git.changes_failed", move || {
        let changes = GitRepo::new(&workspace).changes();

        Ok(ChangesReply {
            git: changes.is_some(),
            files: changes.unwrap_or_default(),
        })
    })
    .await
}

#[tauri::command]
pub async fn local_branches(
    state: State<'_, AppState>,
    root: Option<String>,
) -> Result<Branches, String> {
    let workspace = state.workspace_for(root.as_deref())?;

    super::blocking("git.branches_failed", move || {
        Ok(GitRepo::new(&workspace).branches())
    })
    .await
}

#[tauri::command]
pub async fn local_head(
    state: State<'_, AppState>,
    root: Option<String>,
    path: String,
) -> Result<HeadReply, String> {
    validation::relative_path(&path)?;

    let workspace = state.workspace_for(root.as_deref())?;

    super::blocking("git.head_failed", move || {
        let head = GitRepo::new(&workspace)
            .head_content(&path)
            .map_err(|error| error.to_string())?;

        Ok(HeadReply {
            path,
            tracked: head.is_some(),
            content: head.unwrap_or_default(),
        })
    })
    .await
}

#[tauri::command]
pub async fn local_discard(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    root: Option<String>,
    path: String,
) -> Result<(), String> {
    validation::relative_path(&path)?;

    let workspace = state.workspace_for(root.as_deref())?;
    let event = crate::activity::NewFileEvent::user(
        &workspace.root().display().to_string(),
        &path,
        crate::activity::FileAction::Discard,
    );

    super::blocking("git.restore_failed", move || {
        GitRepo::new(&workspace)
            .discard(&path)
            .map_err(|error| error.to_string())
    })
    .await?;

    super::activity::log_file_event(&app, &event);

    Ok(())
}

#[tauri::command]
pub async fn local_stage(
    state: State<'_, AppState>,
    root: Option<String>,
    path: String,
) -> Result<(), String> {
    validation::relative_path(&path)?;
    let workspace = state.workspace_for(root.as_deref())?;

    super::blocking("git.stage_failed", move || {
        GitRepo::new(&workspace).stage(&path)
    })
    .await
}

#[tauri::command]
pub async fn local_stash(
    state: State<'_, AppState>,
    root: Option<String>,
    path: String,
) -> Result<(), String> {
    validation::relative_path(&path)?;
    let workspace = state.workspace_for(root.as_deref())?;

    super::blocking("git.stash_failed", move || {
        GitRepo::new(&workspace).stash(&path)
    })
    .await
}

#[tauri::command]
pub async fn local_add_to_gitignore(
    state: State<'_, AppState>,
    root: Option<String>,
    path: String,
) -> Result<(), String> {
    validation::relative_path(&path)?;
    let workspace = state.workspace_for(root.as_deref())?;

    super::blocking("git.gitignore_failed", move || {
        GitRepo::new(&workspace).add_to_gitignore(&path)
    })
    .await
}

#[tauri::command]
pub async fn local_git_remotes(
    state: State<'_, AppState>,
    root: Option<String>,
) -> Result<Vec<String>, String> {
    let workspace = state.workspace_for(root.as_deref())?;

    super::blocking("git.remotes_failed", move || {
        Ok(GitRepo::new(&workspace).remote_names())
    })
    .await
}

#[tauri::command]
pub async fn local_remote_file_url(
    state: State<'_, AppState>,
    root: Option<String>,
    path: String,
    remote: Option<String>,
) -> Result<Option<String>, String> {
    validation::relative_path(&path)?;
    let workspace = state.workspace_for(root.as_deref())?;

    super::blocking("git.remote_url_failed", move || {
        GitRepo::new(&workspace).remote_file_url(&path, remote.as_deref())
    })
    .await
}

#[tauri::command]
pub async fn local_open_remote_file(
    state: State<'_, AppState>,
    root: Option<String>,
    path: String,
    remote: Option<String>,
) -> Result<(), String> {
    validation::relative_path(&path)?;
    let workspace = state.workspace_for(root.as_deref())?;
    let url = super::blocking("git.remote_url_failed", move || {
        GitRepo::new(&workspace).remote_file_url(&path, remote.as_deref())
    })
    .await?
    .ok_or_else(|| "git.remote_unsupported".to_string())?;

    open_external_url(&url)
}

#[tauri::command]
pub async fn local_file_patch(
    state: State<'_, AppState>,
    root: Option<String>,
    path: String,
) -> Result<String, String> {
    validation::relative_path(&path)?;
    let workspace = state.workspace_for(root.as_deref())?;

    super::blocking("git.diff_failed", move || {
        GitRepo::new(&workspace).file_patch(&path)
    })
    .await
}

#[tauri::command]
pub async fn local_reveal_file(
    state: State<'_, AppState>,
    root: Option<String>,
    path: String,
) -> Result<(), String> {
    validation::relative_path(&path)?;
    let workspace = state.workspace_for(root.as_deref())?;

    super::blocking("files.reveal_failed", move || {
        let relative = workspace
            .allowed_relative(&path)
            .map_err(|error| error.to_string())?;
        let target = safe_reveal_path(workspace.root(), &relative)?;
        reveal_in_file_manager(&target)
    })
    .await
}

fn safe_reveal_path(root: &Path, relative: &str) -> Result<PathBuf, String> {
    let canonical_root = root
        .canonicalize()
        .map_err(|_| "files.reveal_failed".to_string())?;
    let target = root.join(relative);

    if let Ok(canonical_target) = target.canonicalize() {
        return canonical_target
            .starts_with(&canonical_root)
            .then_some(canonical_target)
            .ok_or_else(|| "workspace.bad_path".to_string());
    }

    let parent = target
        .parent()
        .ok_or_else(|| "workspace.bad_path".to_string())?
        .canonicalize()
        .map_err(|_| "files.reveal_failed".to_string())?;
    let file_name = target
        .file_name()
        .ok_or_else(|| "workspace.bad_path".to_string())?;

    parent
        .starts_with(&canonical_root)
        .then(|| parent.join(file_name))
        .ok_or_else(|| "workspace.bad_path".to_string())
}

fn reveal_in_file_manager(path: &Path) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    let result = Command::new("open").arg("-R").arg(path).spawn();

    #[cfg(target_os = "windows")]
    let result = Command::new("explorer.exe")
        .arg(format!("/select,{}", path.display()))
        .spawn();

    #[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
    let result = Command::new("xdg-open")
        .arg(path.parent().unwrap_or(path))
        .spawn();

    result
        .map(|_| ())
        .map_err(|_| "files.reveal_failed".to_string())
}

pub(crate) fn open_external_url(url: &str) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    let result = Command::new("open").arg(url).spawn();

    #[cfg(target_os = "windows")]
    let result = Command::new("rundll32.exe")
        .args(["url.dll,FileProtocolHandler", url])
        .spawn();

    #[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
    let result = Command::new("xdg-open").arg(url).spawn();

    result
        .map(|_| ())
        .map_err(|_| "git.remote_open_failed".to_string())
}

#[tauri::command]
pub async fn local_commit(
    state: State<'_, AppState>,
    root: Option<String>,
    message: String,
) -> Result<Committed, String> {
    validation::commit_message(&message)?;

    let workspace = state.workspace_for(root.as_deref())?;

    super::blocking("git.commit_failed", move || {
        GitRepo::new(&workspace)
            .commit(&message)
            .map_err(|error| error.to_string())
    })
    .await
}

/// Fast-forward pull (`git pull --ff-only`); a failure carries what git printed on stderr.
#[tauri::command]
pub async fn local_pull(
    state: State<'_, AppState>,
    root: Option<String>,
) -> Result<String, String> {
    let workspace = state.workspace_for(root.as_deref())?;

    super::blocking("git.pull_failed", move || GitRepo::new(&workspace).pull()).await
}

/// Has the selected chat AI write a commit message from the diff of the listed files.
#[tauri::command]
pub async fn local_commit_message(
    state: State<'_, AppState>,
    profiles: State<'_, ProfileStore>,
    credentials: State<'_, CredentialStore>,
    root: Option<String>,
    cli: Option<String>,
    model: Option<String>,
) -> Result<CommitMessage, String> {
    let kind = match cli.as_deref() {
        Some(name) => CliKind::parse_agent(name).ok_or("agent.cli_unsupported")?,
        None if model.is_none() => CliKind::Claude,
        None => return Err("agent.cli_unsupported".to_string()),
    };
    let model = model.or_else(|| (cli.is_none()).then(|| "haiku".to_string()));

    if let Some(model) = model.as_deref() {
        validation::valid_model(model)?;
    }

    let workspace = state.workspace_for(root.as_deref())?;
    let agent_cli = kind.agent().ok_or("agent.cli_unsupported")?;
    let mut environment = agent_cli.turn_environment(credentials.environment(), false);
    environment.extend(profiles.active_environment(kind.name()));

    super::blocking("git.ai_message_failed", move || {
        let diff = GitRepo::new(&workspace).diff_text().map_err(|error| error.to_string())?;
        let prompt = format!(
            "Write a commit message for the change below. The first line is a short title (at most 72 characters, no trailing period), \
             then a blank line, then a brief description. Return only the message, no explanation, no markdown.\n\n{diff}"
        );
        let answer =
            agent::ask_once_read_only(kind, workspace.root(), &prompt, model.as_deref(), &environment)?;
        let (title, description) = agent::split_message(&answer);

        Ok(CommitMessage { title, description })
    })
    .await
}

#[tauri::command]
pub async fn git_commit_files(
    state: State<'_, AppState>,
    cache: State<'_, HistoryCache>,
    root: Option<String>,
    hash: String,
) -> Result<Vec<CommitFile>, String> {
    let workspace = state.workspace_for(root.as_deref())?;
    let cache = cache.inner().clone();

    super::blocking("git.history_failed", move || {
        GitHistory::with_cache(&workspace, &cache)
            .commit_files(&hash)
            .map_err(|error| error.to_string())
    })
    .await
}

#[tauri::command]
pub async fn git_commit_file_diff(
    state: State<'_, AppState>,
    cache: State<'_, HistoryCache>,
    root: Option<String>,
    hash: String,
    path: String,
) -> Result<FileDiff, String> {
    validation::relative_path(&path)?;

    let workspace = state.workspace_for(root.as_deref())?;
    let cache = cache.inner().clone();

    super::blocking("git.history_failed", move || {
        GitHistory::with_cache(&workspace, &cache)
            .commit_file_diff(&hash, &path)
            .map_err(|error| error.to_string())
    })
    .await
}

#[tauri::command]
pub async fn git_blame(
    state: State<'_, AppState>,
    cache: State<'_, HistoryCache>,
    root: Option<String>,
    path: String,
) -> Result<Vec<BlameLine>, String> {
    validation::relative_path(&path)?;

    let workspace = state.workspace_for(root.as_deref())?;
    let cache = cache.inner().clone();

    super::blocking("git.history_failed", move || {
        GitHistory::with_cache(&workspace, &cache)
            .blame(&path)
            .map(|lines| lines.as_ref().clone())
            .map_err(|error| error.to_string())
    })
    .await
}

#[tauri::command]
pub async fn git_branches_info(
    state: State<'_, AppState>,
    cache: State<'_, HistoryCache>,
    root: Option<String>,
) -> Result<BranchesInfo, String> {
    let workspace = state.workspace_for(root.as_deref())?;
    let cache = cache.inner().clone();

    super::blocking("git.history_failed", move || {
        Ok(GitHistory::with_cache(&workspace, &cache).branches_info())
    })
    .await
}

#[tauri::command]
pub async fn git_checkout(
    state: State<'_, AppState>,
    root: Option<String>,
    branch: String,
) -> Result<String, String> {
    let workspace = state.workspace_for(root.as_deref())?;

    super::blocking("git.checkout_failed", move || {
        GitHistory::new(&workspace)
            .checkout(&branch)
            .map_err(|error| error.to_string())
    })
    .await
}

#[tauri::command]
pub async fn git_merge(
    state: State<'_, AppState>,
    root: Option<String>,
    branch: String,
) -> Result<String, String> {
    let workspace = state.workspace_for(root.as_deref())?;

    super::blocking("git.merge_failed", move || {
        GitHistory::new(&workspace)
            .merge(&branch)
            .map_err(|error| error.to_string())
    })
    .await
}

#[tauri::command]
pub async fn git_pull(state: State<'_, AppState>, root: Option<String>) -> Result<String, String> {
    let workspace = state.workspace_for(root.as_deref())?;

    super::blocking("git.pull_failed", move || {
        GitHistory::new(&workspace)
            .pull()
            .map_err(|error| error.to_string())
    })
    .await
}

#[tauri::command]
pub async fn git_outgoing(
    state: State<'_, AppState>,
    root: Option<String>,
) -> Result<Vec<CommitInfo>, String> {
    let workspace = state.workspace_for(root.as_deref())?;

    super::blocking("git.history_failed", move || {
        GitHistory::new(&workspace)
            .outgoing()
            .map_err(|error| error.to_string())
    })
    .await
}

#[tauri::command]
pub async fn git_push(state: State<'_, AppState>, root: Option<String>) -> Result<String, String> {
    let workspace = state.workspace_for(root.as_deref())?;

    super::blocking("git.push_failed", move || {
        GitHistory::new(&workspace)
            .push()
            .map_err(|error| error.to_string())
    })
    .await
}
