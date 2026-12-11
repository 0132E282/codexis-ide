mod github_actions;
pub(crate) use github_actions::__cmd__session_rail_github_pull_request_ai_conflict_suggestion;
pub(crate) use github_actions::__cmd__session_rail_github_pull_request_ai_review;
pub(crate) use github_actions::__cmd__session_rail_github_pull_request_comment;
pub(crate) use github_actions::__cmd__session_rail_github_pull_request_files;
pub(crate) use github_actions::__cmd__session_rail_github_pull_request_inline_comment;
pub(crate) use github_actions::__cmd__session_rail_github_pull_request_merge;
pub(crate) use github_actions::__cmd__session_rail_github_pull_request_revert;
pub(crate) use github_actions::__cmd__session_rail_github_pull_request_review;
pub use github_actions::session_rail_github_pull_request_ai_conflict_suggestion;
pub use github_actions::session_rail_github_pull_request_ai_review;
pub use github_actions::session_rail_github_pull_request_comment;
pub use github_actions::session_rail_github_pull_request_files;
pub use github_actions::session_rail_github_pull_request_inline_comment;
pub use github_actions::session_rail_github_pull_request_merge;
pub use github_actions::session_rail_github_pull_request_revert;
pub use github_actions::session_rail_github_pull_request_review;

use super::state::AppState;
use crate::auth::{AuthTool, GithubAuth};
use crate::cli::{self, CliKind};
use crate::git::GitRepo;
use crate::profiles::ProfileStore;
use crate::remote::Remote;
use crate::session_rail::{
    self, GithubPullRequestDiscussionItem, GithubPullRequestFile, GithubPullRequests, GithubStatus,
    OutputFile, PullRequest, RepoRef,
};
use crate::usage::UsageStore;
use crate::validation;
use serde::{Deserialize, Serialize};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Output, Stdio};
use std::sync::Mutex;
use tauri::State;

/// The "Environment" block: the folder (home written as `~`), the current branch and whether the phone server runs.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EnvironmentReply {
    folder: String,
    branch: Option<String>,
    remote_running: bool,
}

/// The "Outputs" block: files the AI wrote in the conversation.
#[derive(Debug, Serialize)]
pub struct OutputsReply {
    files: Vec<OutputFile>,
}

/// The "GitHub" block; every field but `status` is empty when it could not be read.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GithubReply {
    status: GithubStatus,
    account: Option<String>,
    repo: Option<RepoRef>,
    branch: Option<String>,
    pull_request: Option<PullRequest>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GithubPullRequestFilesReply {
    status: GithubStatus,
    files: Vec<GithubPullRequestFile>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GithubPullRequestBodyReply {
    status: GithubStatus,
    body: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GithubPullRequestDiscussionReply {
    status: GithubStatus,
    items: Vec<GithubPullRequestDiscussionItem>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GithubPullRequestActionReply {
    status: GithubStatus,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GithubPullRequestAiRequest {
    number: u64,
    cli_name: String,
    model: Option<String>,
    patch: String,
}

/// The "Usage" block: sizes of the open conversation and the last 24 hours over every project. Tokens are estimated from text length; the CLI reports no cost or duration, so none is shown.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UsageReply {
    conversation: Option<ConversationUsageReply>,
    today: TodayUsageReply,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConversationUsageReply {
    turns: i64,
    failed_turns: i64,
    prompt_tokens: i64,
    answer_tokens: i64,
    /// CLI of the newest turn; the model itself is not saved, the rail takes it from the context the chat reports.
    cli: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct TodayUsageReply {
    turns: i64,
    tokens: i64,
}

fn home_folder() -> Option<PathBuf> {
    std::env::var_os("HOME").map(PathBuf::from)
}

fn github_repo(workspace: &crate::workspace::Workspace) -> Option<RepoRef> {
    GitRepo::new(workspace)
        .origin_url()
        .and_then(|url| session_rail::parse_github_remote(&url))
}

fn github_read_failure_status(environment: &[(&'static str, String)]) -> GithubStatus {
    if GithubAuth.status(environment).logged_in {
        GithubStatus::Failed
    } else {
        GithubStatus::SignedOut
    }
}

fn pull_request_has_merge_conflicts(
    program: &Path,
    environment: &[(&'static str, String)],
    root: &Path,
    repo: &RepoRef,
    number: u64,
) -> bool {
    let output = cli::command(program, environment)
        .args(["pr", "view"])
        .arg(number.to_string())
        .args(["--repo"])
        .arg(format!("{}/{}", repo.owner, repo.name))
        .args(["--json", "mergeable,mergeStateStatus"])
        .current_dir(root)
        .output();
    let Ok(output) = output else {
        return false;
    };
    if !output.status.success() {
        return false;
    }
    let Ok(details) = serde_json::from_slice::<serde_json::Value>(&output.stdout) else {
        return false;
    };

    details.get("mergeable").and_then(serde_json::Value::as_str) == Some("CONFLICTING")
        || details
            .get("mergeStateStatus")
            .and_then(serde_json::Value::as_str)
            == Some("DIRTY")
}

fn run_github_api_json(
    program: &Path,
    environment: &[(&'static str, String)],
    root: &Path,
    endpoint: String,
    method: &str,
    payload: &serde_json::Value,
) -> Result<Output, String> {
    let input = serde_json::to_vec(payload).map_err(|_| "session_rail.github_failed")?;
    let mut child = cli::command(program, environment)
        .args(["api", "--method", method])
        .arg(endpoint)
        .args(["--input", "-"])
        .current_dir(root)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|_| "session_rail.github_failed")?;
    let Some(mut stdin) = child.stdin.take() else {
        return Err("session_rail.github_failed".to_string());
    };
    stdin
        .write_all(&input)
        .map_err(|_| "session_rail.github_failed")?;
    drop(stdin);

    child
        .wait_with_output()
        .map_err(|_| "session_rail.github_failed".to_string())
}

#[tauri::command]
pub async fn session_rail_environment(
    state: State<'_, AppState>,
    remote: State<'_, Remote>,
    root: Option<String>,
) -> Result<EnvironmentReply, String> {
    let workspace = state.workspace_for(root.as_deref())?;
    let remote_running = remote.is_running();

    super::blocking("session_rail.environment_failed", move || {
        Ok(EnvironmentReply {
            folder: session_rail::shorten_home(workspace.root(), home_folder().as_deref()),
            branch: GitRepo::new(&workspace).branches().current,
            remote_running,
        })
    })
    .await
}

/// Files the AI created or changed in `conversation` (read from its saved steps), each once and still on disk.
#[tauri::command]
pub async fn session_rail_outputs(
    state: State<'_, AppState>,
    root: Option<String>,
    conversation: i64,
) -> Result<OutputsReply, String> {
    let workspace = state.workspace_for(root.as_deref())?;
    let key = state.workspace_key(root.as_deref())?;
    let turns = state
        .lock_chats()
        .steps_of(&key, conversation)
        .map_err(|error| error.to_string())?;

    super::blocking("session_rail.outputs_failed", move || {
        let base = workspace.root().to_path_buf();
        let files = session_rail::output_files(&turns, &base, |path| base.join(path).is_file());

        Ok(OutputsReply { files })
    })
    .await
}

/// Reads GitHub for the project: the account `gh` is signed in with, the `origin` repository, the branch and its open pull request. Read-only; any failure is a status, never an error.
#[tauri::command]
pub async fn session_rail_github(
    state: State<'_, AppState>,
    profiles: State<'_, ProfileStore>,
    root: Option<String>,
) -> Result<GithubReply, String> {
    let workspace = state.workspace_for(root.as_deref())?;
    let environment = profiles.active_environment(CliKind::Github.name());

    super::blocking("session_rail.github_failed", move || {
        let mut reply = GithubReply {
            status: GithubStatus::NoCli,
            account: None,
            repo: None,
            branch: None,
            pull_request: None,
        };
        let Some(program) = cli::locate(CliKind::Github.program()) else {
            return Ok(reply);
        };
        let sign_in = GithubAuth.status(&environment);

        if !sign_in.logged_in {
            reply.status = GithubStatus::SignedOut;
            return Ok(reply);
        }

        reply.account = sign_in.account;
        reply.status = GithubStatus::NoRemote;

        let git = GitRepo::new(&workspace);
        let Some(repo) = git
            .origin_url()
            .and_then(|url| session_rail::parse_github_remote(&url))
        else {
            return Ok(reply);
        };

        reply.status = GithubStatus::Ok;
        reply.branch = git
            .branches()
            .current
            .filter(|branch| validation::branch_name(branch).is_ok());
        reply.pull_request = reply.branch.as_deref().and_then(|branch| {
            let output = cli::command(&program, &environment)
                .args(["pr", "list", "--repo"])
                .arg(format!("{}/{}", repo.owner, repo.name))
                .args(["--head", branch, "--state", "open", "--limit", "1"])
                .args(["--json", "number,title,url"])
                .current_dir(workspace.root())
                .output()
                .ok()?;

            output
                .status
                .success()
                .then(|| session_rail::parse_pull_request(&String::from_utf8_lossy(&output.stdout)))
                .flatten()
        });
        reply.repo = Some(repo);

        Ok(reply)
    })
    .await
}

/// Reads the repository's pull requests from GitHub. The command is read-only and uses only the validated GitHub origin.
#[tauri::command]
pub async fn session_rail_github_pull_requests(
    state: State<'_, AppState>,
    profiles: State<'_, ProfileStore>,
    root: Option<String>,
) -> Result<GithubPullRequests, String> {
    let workspace = state.workspace_for(root.as_deref())?;
    let environment = profiles.active_environment(CliKind::Github.name());

    super::blocking("session_rail.github_failed", move || {
        let mut reply = GithubPullRequests {
            status: GithubStatus::NoCli,
            repo: None,
            all_count: 0,
            open_count: 0,
            merged_count: 0,
            pull_requests: Vec::new(),
        };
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

        reply.status = GithubStatus::Ok;
        reply.repo = Some(repo.clone());
        let output = cli::command(&program, &environment)
            .args(["pr", "list", "--repo"])
            .arg(format!("{}/{}", repo.owner, repo.name))
            .args(["--state", "all", "--limit", "1000", "--json"])
            .arg("number,title,url,state,author,baseRefName,headRefName,isDraft,updatedAt")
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
        let Some(pull_requests) =
            session_rail::parse_github_pull_requests(&String::from_utf8_lossy(&output.stdout))
        else {
            reply.status = GithubStatus::Failed;
            return Ok(reply);
        };
        reply.all_count = pull_requests.len();
        reply.open_count = pull_requests
            .iter()
            .filter(|pull| pull.state.eq_ignore_ascii_case("open"))
            .count();
        reply.merged_count = pull_requests
            .iter()
            .filter(|pull| pull.state.eq_ignore_ascii_case("merged"))
            .count();
        reply.pull_requests = pull_requests;
        Ok(reply)
    })
    .await
}

/// Reads one pull request's body from the validated GitHub origin.
#[tauri::command]
pub async fn session_rail_github_pull_request_body(
    state: State<'_, AppState>,
    profiles: State<'_, ProfileStore>,
    root: Option<String>,
    number: u64,
) -> Result<GithubPullRequestBodyReply, String> {
    let workspace = state.workspace_for(root.as_deref())?;
    let environment = profiles.active_environment(CliKind::Github.name());

    super::blocking("session_rail.github_failed", move || {
        let mut reply = GithubPullRequestBodyReply {
            status: GithubStatus::NoCli,
            body: None,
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
            .args(["pr", "view"])
            .arg(number.to_string())
            .args(["--repo"])
            .arg(format!("{}/{}", repo.owner, repo.name))
            .args(["--json", "body"])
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
        let Some(body) =
            session_rail::parse_github_pull_request_body(&String::from_utf8_lossy(&output.stdout))
        else {
            return Ok(reply);
        };

        reply.status = GithubStatus::Ok;
        reply.body = Some(body);
        Ok(reply)
    })
    .await
}

/// Reads comments and submitted reviews for one pull request.
#[tauri::command]
pub async fn session_rail_github_pull_request_discussion(
    state: State<'_, AppState>,
    profiles: State<'_, ProfileStore>,
    root: Option<String>,
    number: u64,
) -> Result<GithubPullRequestDiscussionReply, String> {
    let workspace = state.workspace_for(root.as_deref())?;
    let environment = profiles.active_environment(CliKind::Github.name());

    super::blocking("session_rail.github_failed", move || {
        let mut reply = GithubPullRequestDiscussionReply {
            status: GithubStatus::NoCli,
            items: Vec::new(),
        };
        if number == 0 {
            reply.status = GithubStatus::Failed;
            return Ok(reply);
        }
        let Some(program) = cli::locate(CliKind::Github.program()) else {
            return Ok(reply);
        };
        reply.status = GithubStatus::NoRemote;
        let Some(repo) = github_repo(&workspace) else {
            return Ok(reply);
        };

        reply.status = GithubStatus::Failed;
        let output = cli::command(&program, &environment)
            .args(["pr", "view"])
            .arg(number.to_string())
            .args(["--repo"])
            .arg(format!("{}/{}", repo.owner, repo.name))
            .args(["--json", "comments,reviews"])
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
        let Some(mut items) = session_rail::parse_github_pull_request_discussion(
            &String::from_utf8_lossy(&output.stdout),
        ) else {
            return Ok(reply);
        };

        let inline_comments = cli::command(&program, &environment)
            .args(["api", "--paginate", "--slurp"])
            .arg(format!(
                "repos/{}/{}/pulls/{number}/comments?per_page=100",
                repo.owner, repo.name
            ))
            .current_dir(workspace.root())
            .output();
        let Ok(inline_comments) = inline_comments else {
            reply.status = github_read_failure_status(&environment);
            return Ok(reply);
        };
        if !inline_comments.status.success() {
            reply.status = github_read_failure_status(&environment);
            return Ok(reply);
        }
        let Some(inline_items) = session_rail::parse_github_pull_request_review_comments(
            &String::from_utf8_lossy(&inline_comments.stdout),
        ) else {
            return Ok(reply);
        };
        items.extend(inline_items);
        items.sort_by(|left, right| left.created_at.cmp(&right.created_at));

        reply.status = GithubStatus::Ok;
        reply.items = items;
        Ok(reply)
    })
    .await
}

/// Sizes of `conversation` (from its saved turns) and of the last 24 hours (from `usage_events`, all projects, the account in use for each CLI). Read-only.
#[tauri::command]
pub async fn session_rail_usage(
    state: State<'_, AppState>,
    usage: State<'_, Mutex<UsageStore>>,
    profiles: State<'_, ProfileStore>,
    root: Option<String>,
    conversation: Option<i64>,
) -> Result<UsageReply, String> {
    let key = state.workspace_key(root.as_deref())?;
    let size = match conversation {
        Some(id) => Some(
            state
                .lock_chats()
                .size_of(&key, id)
                .map_err(|error| error.to_string())?,
        ),
        None => None,
    };
    let stats = usage
        .lock()
        .map_err(|_| "usage.unavailable".to_string())?
        .stats(
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map_or(0, |elapsed| i64::try_from(elapsed.as_secs()).unwrap_or(0)),
            |cli| profiles.active_id(cli),
        )
        .map_err(str::to_string)?;

    Ok(UsageReply {
        conversation: size.map(|size| ConversationUsageReply {
            turns: size.turns,
            failed_turns: size.failed_turns,
            prompt_tokens: session_rail::estimate_tokens(size.prompt_characters),
            answer_tokens: session_rail::estimate_tokens(size.answer_characters),
            cli: size.last_cli,
        }),
        today: TodayUsageReply {
            turns: stats.clis.iter().map(|cli| cli.turns_24h).sum(),
            tokens: stats.clis.iter().map(|cli| cli.tokens_24h).sum(),
        },
    })
}
pub(crate) use github_actions::__tauri_command_name_session_rail_github_pull_request_ai_conflict_suggestion;
pub(crate) use github_actions::__tauri_command_name_session_rail_github_pull_request_ai_review;
pub(crate) use github_actions::__tauri_command_name_session_rail_github_pull_request_comment;
pub(crate) use github_actions::__tauri_command_name_session_rail_github_pull_request_files;
pub(crate) use github_actions::__tauri_command_name_session_rail_github_pull_request_inline_comment;
pub(crate) use github_actions::__tauri_command_name_session_rail_github_pull_request_merge;
pub(crate) use github_actions::__tauri_command_name_session_rail_github_pull_request_revert;
pub(crate) use github_actions::__tauri_command_name_session_rail_github_pull_request_review;
