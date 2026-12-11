//! Github actions.

mod ai;
pub(crate) use ai::__cmd__session_rail_github_pull_request_ai_conflict_suggestion;
pub(crate) use ai::__cmd__session_rail_github_pull_request_ai_review;
pub use ai::session_rail_github_pull_request_ai_conflict_suggestion;
pub use ai::session_rail_github_pull_request_ai_review;

use super::super::state::AppState;
use super::{
    github_read_failure_status, github_repo, pull_request_has_merge_conflicts, run_github_api_json,
    GithubPullRequestActionReply, GithubPullRequestFilesReply,
};
use crate::auth::{AuthTool, GithubAuth};
use crate::cli::{self, CliKind};
use crate::git::GitRepo;
use crate::profiles::ProfileStore;
use crate::session_rail::{self, GithubStatus};
use crate::validation;
use tauri::State;

/// Submits one explicit GitHub pull request review event.
#[tauri::command]
pub async fn session_rail_github_pull_request_review(
    state: State<'_, AppState>,
    profiles: State<'_, ProfileStore>,
    root: Option<String>,
    number: u64,
    mode: String,
    body: String,
) -> Result<GithubPullRequestActionReply, String> {
    let event = match mode.as_str() {
        "comment" => "COMMENT",
        "approve" => "APPROVE",
        "request_changes" => "REQUEST_CHANGES",
        _ => return Err("github_pr.review_mode_invalid".to_string()),
    };
    if number == 0 {
        return Err("github_pr.number_invalid".to_string());
    }
    if event != "APPROVE" || !body.trim().is_empty() {
        validation::commit_message(&body)?;
    }

    let workspace = state.workspace_for(root.as_deref())?;
    let environment = profiles.active_environment(CliKind::Github.name());

    crate::commands::blocking("session_rail.github_failed", move || {
        let mut reply = GithubPullRequestActionReply {
            status: GithubStatus::NoCli,
        };
        let Some(program) = cli::locate(CliKind::Github.program()) else {
            return Ok(reply);
        };
        if !GithubAuth.status(&environment).logged_in {
            reply.status = GithubStatus::SignedOut;
            return Ok(reply);
        }

        reply.status = GithubStatus::NoRemote;
        let Some(repo) = github_repo(&workspace) else {
            return Ok(reply);
        };

        reply.status = GithubStatus::Failed;
        let endpoint = format!("repos/{}/{}/pulls/{number}/reviews", repo.owner, repo.name);
        let output = run_github_api_json(
            &program,
            &environment,
            workspace.root(),
            endpoint,
            "POST",
            &serde_json::json!({ "event": event, "body": body }),
        );
        if let Ok(output) = output {
            if output.status.success() {
                reply.status = GithubStatus::Ok;
            }
        }
        Ok(reply)
    })
    .await
}

/// Posts a general conversation comment on one GitHub pull request.
#[tauri::command]
pub async fn session_rail_github_pull_request_comment(
    state: State<'_, AppState>,
    profiles: State<'_, ProfileStore>,
    root: Option<String>,
    number: u64,
    body: String,
) -> Result<GithubPullRequestActionReply, String> {
    if number == 0 {
        return Err("github_pr.number_invalid".to_string());
    }
    validation::commit_message(&body)?;

    let workspace = state.workspace_for(root.as_deref())?;
    let environment = profiles.active_environment(CliKind::Github.name());

    crate::commands::blocking("session_rail.github_failed", move || {
        let mut reply = GithubPullRequestActionReply {
            status: GithubStatus::NoCli,
        };
        let Some(program) = cli::locate(CliKind::Github.program()) else {
            return Ok(reply);
        };
        if !GithubAuth.status(&environment).logged_in {
            reply.status = GithubStatus::SignedOut;
            return Ok(reply);
        }

        reply.status = GithubStatus::NoRemote;
        let Some(repo) = github_repo(&workspace) else {
            return Ok(reply);
        };

        reply.status = GithubStatus::Failed;
        let endpoint = format!(
            "repos/{}/{}/issues/{number}/comments",
            repo.owner, repo.name
        );
        if let Ok(output) = run_github_api_json(
            &program,
            &environment,
            workspace.root(),
            endpoint,
            "POST",
            &serde_json::json!({ "body": body }),
        ) {
            if output.status.success() {
                reply.status = GithubStatus::Ok;
            }
        }
        Ok(reply)
    })
    .await
}

/// Posts a review comment on a changed pull request line.
#[tauri::command]
#[expect(
    clippy::too_many_arguments,
    reason = "Tauri command parameters are part of the frontend command contract"
)]
pub async fn session_rail_github_pull_request_inline_comment(
    state: State<'_, AppState>,
    profiles: State<'_, ProfileStore>,
    root: Option<String>,
    number: u64,
    path: String,
    line: u64,
    side: String,
    body: String,
    start_line: Option<u64>,
) -> Result<GithubPullRequestActionReply, String> {
    if number == 0 || line == 0 {
        return Err("github_pr.number_invalid".to_string());
    }
    if start_line.is_some_and(|start_line| start_line == 0 || start_line > line) {
        return Err("github_pr.inline_comment_invalid".to_string());
    }
    if !matches!(side.as_str(), "LEFT" | "RIGHT") || crate::workspace::normalise(&path).is_none() {
        return Err("github_pr.inline_comment_invalid".to_string());
    }
    validation::commit_message(&body)?;

    let workspace = state.workspace_for(root.as_deref())?;
    let environment = profiles.active_environment(CliKind::Github.name());

    crate::commands::blocking("session_rail.github_failed", move || {
        let mut reply = GithubPullRequestActionReply {
            status: GithubStatus::NoCli,
        };
        let Some(program) = cli::locate(CliKind::Github.program()) else {
            return Ok(reply);
        };
        if !GithubAuth.status(&environment).logged_in {
            reply.status = GithubStatus::SignedOut;
            return Ok(reply);
        }

        reply.status = GithubStatus::NoRemote;
        let Some(repo) = github_repo(&workspace) else {
            return Ok(reply);
        };

        reply.status = GithubStatus::Failed;
        let head_output = cli::command(&program, &environment)
            .args(["pr", "view"])
            .arg(number.to_string())
            .args(["--repo"])
            .arg(format!("{}/{}", repo.owner, repo.name))
            .args(["--json", "headRefOid"])
            .current_dir(workspace.root())
            .output();
        let Ok(head_output) = head_output else {
            return Ok(reply);
        };
        if !head_output.status.success() {
            return Ok(reply);
        }
        let Some(commit_id) = session_rail::parse_github_pull_request_head_oid(
            &String::from_utf8_lossy(&head_output.stdout),
        ) else {
            return Ok(reply);
        };

        let endpoint = format!("repos/{}/{}/pulls/{number}/comments", repo.owner, repo.name);
        let mut payload = serde_json::json!({
            "body": body,
            "commit_id": commit_id,
            "path": path,
            "line": line,
            "side": &side,
        });
        if let Some(start_line) = start_line.filter(|start_line| *start_line < line) {
            payload["start_line"] = serde_json::json!(start_line);
            payload["start_side"] = serde_json::json!(&side);
        }
        if let Ok(output) = run_github_api_json(
            &program,
            &environment,
            workspace.root(),
            endpoint,
            "POST",
            &payload,
        ) {
            if output.status.success() {
                reply.status = GithubStatus::Ok;
            }
        }
        Ok(reply)
    })
    .await
}

/// Merges one GitHub pull request with the explicitly selected method.
#[tauri::command]
pub async fn session_rail_github_pull_request_merge(
    state: State<'_, AppState>,
    profiles: State<'_, ProfileStore>,
    root: Option<String>,
    number: u64,
    method: String,
) -> Result<GithubPullRequestActionReply, String> {
    if number == 0 {
        return Err("github_pr.number_invalid".to_string());
    }
    if !matches!(method.as_str(), "merge" | "squash" | "rebase") {
        return Err("github_pr.merge_method_invalid".to_string());
    }

    let workspace = state.workspace_for(root.as_deref())?;
    let environment = profiles.active_environment(CliKind::Github.name());

    crate::commands::blocking("session_rail.github_failed", move || {
        let mut reply = GithubPullRequestActionReply {
            status: GithubStatus::NoCli,
        };
        let Some(program) = cli::locate(CliKind::Github.program()) else {
            return Ok(reply);
        };
        if !GithubAuth.status(&environment).logged_in {
            reply.status = GithubStatus::SignedOut;
            return Ok(reply);
        }

        reply.status = GithubStatus::NoRemote;
        let Some(repo) = github_repo(&workspace) else {
            return Ok(reply);
        };

        reply.status = GithubStatus::Failed;
        let endpoint = format!("repos/{}/{}/pulls/{number}/merge", repo.owner, repo.name);
        let output = run_github_api_json(
            &program,
            &environment,
            workspace.root(),
            endpoint,
            "PUT",
            &serde_json::json!({ "merge_method": method }),
        );
        if let Ok(output) = output {
            if output.status.success() {
                reply.status = GithubStatus::Ok;
            } else if pull_request_has_merge_conflicts(
                &program,
                &environment,
                workspace.root(),
                &repo,
                number,
            ) {
                reply.status = GithubStatus::Conflict;
            }
        }
        Ok(reply)
    })
    .await
}

/// Creates a GitHub pull request that reverts one merged pull request.
#[tauri::command]
pub async fn session_rail_github_pull_request_revert(
    state: State<'_, AppState>,
    profiles: State<'_, ProfileStore>,
    root: Option<String>,
    number: u64,
) -> Result<GithubPullRequestActionReply, String> {
    if number == 0 {
        return Err("github_pr.number_invalid".to_string());
    }

    let workspace = state.workspace_for(root.as_deref())?;
    let environment = profiles.active_environment(CliKind::Github.name());

    crate::commands::blocking("session_rail.github_failed", move || {
        let mut reply = GithubPullRequestActionReply {
            status: GithubStatus::NoCli,
        };
        let Some(program) = cli::locate(CliKind::Github.program()) else {
            return Ok(reply);
        };
        if !GithubAuth.status(&environment).logged_in {
            reply.status = GithubStatus::SignedOut;
            return Ok(reply);
        }

        reply.status = GithubStatus::NoRemote;
        let Some(repo) = github_repo(&workspace) else {
            return Ok(reply);
        };

        reply.status = GithubStatus::Failed;
        let output = cli::command(&program, &environment)
            .args(["pr", "revert"])
            .arg(number.to_string())
            .args(["--repo"])
            .arg(format!("{}/{}", repo.owner, repo.name))
            .args(["--title"])
            .arg(format!("Revert pull request #{number}"))
            .args(["--body"])
            .arg(format!("Revert changes from pull request #{number}."))
            .current_dir(workspace.root())
            .output();
        if let Ok(output) = output {
            if output.status.success() {
                reply.status = GithubStatus::Ok;
            }
        }
        Ok(reply)
    })
    .await
}

/// Reads the changed files for one pull request from the validated GitHub origin.
#[tauri::command]
pub async fn session_rail_github_pull_request_files(
    state: State<'_, AppState>,
    profiles: State<'_, ProfileStore>,
    root: Option<String>,
    number: u64,
) -> Result<GithubPullRequestFilesReply, String> {
    let workspace = state.workspace_for(root.as_deref())?;
    let environment = profiles.active_environment(CliKind::Github.name());

    crate::commands::blocking("session_rail.github_failed", move || {
        let mut reply = GithubPullRequestFilesReply {
            status: GithubStatus::NoCli,
            files: Vec::new(),
        };
        if number == 0 {
            reply.status = GithubStatus::Failed;
            return Ok(reply);
        }
        let Some(program) = cli::locate(CliKind::Github.program()) else {
            return Ok(reply);
        };
        reply.status = GithubStatus::NoRemote;
        let Some(repo) = GitRepo::new(&workspace)
            .origin_url()
            .and_then(|url| session_rail::parse_github_remote(&url))
        else {
            return Ok(reply);
        };

        reply.status = GithubStatus::Failed;
        let output = cli::command(&program, &environment)
            .args(["api", "--paginate", "--slurp"])
            .arg(format!(
                "repos/{}/{}/pulls/{}/files?per_page=100",
                repo.owner, repo.name, number
            ))
            .current_dir(workspace.root())
            .output();
        let Ok(output) = output else {
            reply.status = github_read_failure_status(&environment);
            return Ok(reply);
        };
        if !output.status.success() {
            reply.status = github_read_failure_status(&environment);
            return Ok(reply);
        }
        let Some(files) =
            session_rail::parse_github_pull_request_files(&String::from_utf8_lossy(&output.stdout))
        else {
            return Ok(reply);
        };

        reply.status = GithubStatus::Ok;
        reply.files = files;
        Ok(reply)
    })
    .await
}
pub(crate) use ai::__tauri_command_name_session_rail_github_pull_request_ai_conflict_suggestion;
pub(crate) use ai::__tauri_command_name_session_rail_github_pull_request_ai_review;
