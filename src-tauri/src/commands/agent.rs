#[path = "agent/relay.rs"]
mod relay_runner;
#[cfg(test)]
use relay_runner::mode_for_hop;
use relay_runner::HopObserver;
use relay_runner::TauriHopRunner;

mod observer;
use observer::ObservedProject;
use observer::TauriTurnObserver;

use super::background::BackgroundStore;
use super::plan::project_data_dir;
use super::state::AppState;
use crate::agent::{
    self, AgentCli, Decision, EnvGuard, Responder, TurnObserver, TurnOptions, TurnRequest,
};
use crate::cli::CliKind;
use crate::credentials::CredentialStore;
use crate::git;
use crate::plans::store::PlanStore;
use crate::profiles::ProfileStore;
use crate::relay;
use crate::run_log::{LogEntry, RunLog};
use crate::settings::SettingsStore;
use crate::validation;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};

/// What the app keeps of a running turn.
struct RunHandle {
    /// Set while the CLI waits for answers to its permission questions.
    responder: Option<Responder>,
    /// Process id of the turn's CLI, so the turn can be stopped; known once it started.
    pid: Option<u32>,
    /// The person asked to stop: a relayed turn starts no further hop.
    stopped: bool,
}

/// The running turns by run id: where their permission questions are answered and which process stops them.
#[derive(Default)]
pub struct TurnRegistry(Mutex<HashMap<String, RunHandle>>);

impl TurnRegistry {
    /// # Errors
    /// `validation.run_exists` when a turn with this id is still running (it would lose its process id), `agent.reply_failed` when the registry is poisoned.
    fn start(&self, run_id: &str, responder: Option<Responder>) -> Result<(), String> {
        let mut runs = self
            .0
            .lock()
            .map_err(|_| "agent.reply_failed".to_string())?;

        if runs.contains_key(run_id) {
            return Err(validation::KEY_RUN_EXISTS.to_string());
        }

        runs.insert(
            run_id.to_string(),
            RunHandle {
                responder,
                pid: None,
                stopped: false,
            },
        );

        Ok(())
    }

    /// Remembers the process of the turn; returns whether the person already asked to stop (the process must then end at once).
    fn set_pid(&self, run_id: &str, pid: u32) -> bool {
        let Ok(mut runs) = self.0.lock() else {
            return false;
        };

        runs.get_mut(run_id).is_some_and(|run| {
            run.pid = Some(pid);
            run.stopped
        })
    }

    /// The CLI process of a hop ended: its id must not be used to stop anything later.
    fn clear_pid(&self, run_id: &str) {
        if let Ok(mut runs) = self.0.lock() {
            if let Some(run) = runs.get_mut(run_id) {
                run.pid = None;
            }
        }
    }

    /// Whether the person asked to stop this turn.
    fn is_stopped(&self, run_id: &str) -> bool {
        self.0
            .lock()
            .is_ok_and(|runs| runs.get(run_id).is_some_and(|run| run.stopped))
    }

    /// Marks the turn as stopped (no more relay hops) and gives the process to end, if one runs now.
    ///
    /// # Errors
    /// `agent.stop_failed` when the registry is poisoned, `agent.turn_ended` when the turn is gone.
    fn request_stop(&self, run_id: &str) -> Result<Option<u32>, String> {
        let mut runs = self.0.lock().map_err(|_| "agent.stop_failed".to_string())?;
        let run = runs
            .get_mut(run_id)
            .ok_or_else(|| "agent.turn_ended".to_string())?;

        run.stopped = true;

        Ok(run.pid)
    }

    fn finish(&self, run_id: &str) {
        if let Ok(mut runs) = self.0.lock() {
            runs.remove(run_id);
        }
    }

    /// Ends the process of every running turn (the app is closing).
    pub fn stop_all(&self) {
        let pids: Vec<u32> = self
            .0
            .lock()
            .map(|runs| runs.values().filter_map(|run| run.pid).collect())
            .unwrap_or_default();

        for pid in pids {
            let _ = kill(pid);
        }
    }

    /// # Errors
    /// `agent.reply_failed` when the registry is poisoned, `agent.turn_ended` when the turn is gone or asks nothing.
    pub(super) fn responder(&self, run_id: &str) -> Result<Responder, String> {
        self.0
            .lock()
            .map_err(|_| "agent.reply_failed".to_string())?
            .get(run_id)
            .and_then(|run| run.responder.clone())
            .ok_or_else(|| "agent.turn_ended".to_string())
    }

    /// # Errors
    /// `agent.stop_failed` when the registry is poisoned, `agent.turn_ended` when the turn is gone or has no process yet.
    pub(super) fn pid(&self, run_id: &str) -> Result<u32, String> {
        self.0
            .lock()
            .map_err(|_| "agent.stop_failed".to_string())?
            .get(run_id)
            .and_then(|run| run.pid)
            .ok_or_else(|| "agent.turn_ended".to_string())
    }
}

/// Ends the process `pid` (and, on Windows, its children).
pub(super) fn kill(pid: u32) -> Result<(), String> {
    let pid = pid.to_string();
    let status = if cfg!(windows) {
        std::process::Command::new("taskkill")
            .args(["/PID", &pid, "/T", "/F"])
            .status()
    } else {
        std::process::Command::new("kill").arg(&pid).status()
    };

    match status {
        Ok(status) if status.success() => Ok(()),
        _ => Err("agent.stop_failed".to_string()),
    }
}

/// The folder a turn works in for `project`: the project itself, or in worktree mode its own branch and copy kept in the app's data folder, so the project stays untouched.
fn working_folder(
    app: &AppHandle,
    project: &Path,
    worktree: Option<&str>,
) -> Result<PathBuf, String> {
    let Some(name) = worktree else {
        return Ok(project.to_path_buf());
    };
    let base = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?
        .join("worktrees")
        .join(&format!("{:x}", Sha256::digest(project.to_string_lossy().as_bytes()))[..12]);

    git::ensure_worktree(project, &base, name).map_err(|error| error.to_string())
}

/// The folders closed to the CLI, each once: the saved projects the chat has not selected (neither the main project nor an added one). In worktree mode the CLI works in copies, so the original main project and added folders are closed too.
fn blocked_for_selection(
    saved: &[String],
    project_root: &str,
    extras: &[String],
    worktree: bool,
) -> Vec<String> {
    let mut blocked: Vec<String> = Vec::new();

    for folder in saved {
        let is_selected = folder == project_root || extras.contains(folder);

        if (worktree || !is_selected) && !blocked.contains(folder) {
            blocked.push(folder.clone());
        }
    }

    if worktree {
        for folder in std::iter::once(&project_root.to_string()).chain(extras) {
            if !blocked.contains(folder) {
                blocked.push(folder.clone());
            }
        }
    }

    blocked
}

/// The environment of a turn of `cli`: the saved API keys and the agent-team switch go only to the CLIs that read them, and the turn runs under the account chosen for this CLI.
fn turn_environment(
    app: &AppHandle,
    cli: &dyn AgentCli,
    agent_team: bool,
    profile: Option<i64>,
) -> Result<Vec<(&'static str, String)>, String> {
    let mut environment =
        cli.turn_environment(app.state::<CredentialStore>().environment(), agent_team);
    let profiles = app.state::<ProfileStore>();
    let cli_name = cli.kind().name();
    let account_environment = match profile {
        Some(id) => profiles
            .environment(cli_name, id)
            .map_err(|error| error.to_string())?,
        None => profiles.active_environment(cli_name),
    };
    environment.extend(account_environment);

    Ok(environment)
}

/// Starts one chat turn with `cli` in the open workspace and returns at once; the answer arrives as `agent-event` events tagged with `run_id`.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn agent_send(
    app: AppHandle,
    state: State<'_, AppState>,
    run_id: String,
    cli: String,
    prompt: String,
    session: Option<String>,
    model: Option<String>,
    mode: Option<String>,
    agent_team: bool,
    root: Option<String>,
    extra_roots: Option<Vec<String>>,
    worktree: Option<String>,
    fork: bool,
    profile: Option<i64>,
) -> Result<(), String> {
    let cli = CliKind::parse_agent(&cli)
        .and_then(CliKind::agent)
        .ok_or("agent.cli_unsupported")?;

    if cli.kind() == CliKind::Ollama && model.is_none() {
        return Err("agent.model_invalid".to_string());
    }

    // * Chat turns are `run-…`, side-chat turns `side-…`; the prompt and the session (which may come from the saved history) are checked before anything starts.
    let prefix = if run_id.starts_with(agent::SIDE_RUN_PREFIX) {
        agent::SIDE_RUN_PREFIX
    } else {
        "run-"
    };

    validation::run_id(&run_id, prefix)?;
    validation::prompt(&prompt)?;

    TurnOptions {
        session: session.as_deref(),
        model: model.as_deref(),
        mode: mode.as_deref(),
        add_dirs: &[],
        blocked_dirs: &[],
        fork,
    }
    .validate(cli.kind())?;

    let root = state.workspace_for(root.as_deref())?.root().to_path_buf();
    let project_root = root.clone();
    // * The plan and log of the turn belong to the project, not to the worktree copy the CLI may work in.
    let (project_name, project_id) = state.project_identity(&root);
    // * The background tasks of this project, and the turn that can stop them.
    let project_key = root.display().to_string();
    let background =
        app.state::<BackgroundStore>()
            .project(&project_key, &project_name, &project_id)?;
    // * More projects of the same chat: only saved projects are accepted, and the CLI may then also work in their folders.
    let extra_folders = extra_roots
        .unwrap_or_default()
        .iter()
        .map(|extra| Ok(state.workspace_for(Some(extra))?.root().to_path_buf()))
        .collect::<Result<Vec<_>, String>>()?;
    // * Only the selected projects are open to the CLI: every other saved project is closed to it. In worktree mode the originals are closed too, so the CLI cannot leave its copies.
    let extras = extra_folders
        .iter()
        .map(|folder| folder.display().to_string())
        .collect::<Vec<_>>();
    let blocked_dirs = blocked_for_selection(
        &state.saved_roots(),
        &project_root.display().to_string(),
        &extras,
        worktree.is_some(),
    );
    // * Creating a worktree runs git, so it happens on the blocking pool.
    let (root, add_dirs) = super::blocking("agent.workdir_failed", {
        let app = app.clone();

        move || {
            let add_dirs = extra_folders
                .iter()
                .map(|folder| {
                    working_folder(&app, folder, worktree.as_deref())
                        .map(|folder| folder.display().to_string())
                })
                .collect::<Result<Vec<_>, _>>()?;
            let root = working_folder(&app, &root, worktree.as_deref())?;

            Ok((root, add_dirs))
        }
    })
    .await?;
    let environment = turn_environment(&app, cli, agent_team, profile)?;

    // * Only "Hỏi từng việc" and plan mode of the Claude CLI ask the person: its input stays open for the answers. The side chat has nobody to answer, so its plan mode stays read-only and never asks.
    let mode = if cli.kind() == CliKind::Claude {
        agent::mode_for_run(&run_id, mode.as_deref())
    } else {
        mode.as_deref()
    }
    .map(str::to_string);
    let responder =
        (cli.supports_ask_mode() && agent::asks_person(mode.as_deref())).then(Responder::new);

    app.state::<TurnRegistry>()
        .start(&run_id, responder.clone())?;
    app.state::<BackgroundStore>()
        .set_live_run(&project_key, Some(&run_id));

    // * The answer follows the language setting of the interface, whatever language the person types in.
    let language = app
        .state::<SettingsStore>()
        .get()
        .map(|settings| settings.language)
        .unwrap_or_default();

    std::thread::spawn(move || {
        let data_dir = project_data_dir(&app, &project_name, &project_id);
        let observer = TauriTurnObserver {
            app: app.clone(),
            run_id: run_id.clone(),
            plans: data_dir.clone().map(PlanStore::new),
            log: data_dir.map(|dir| RunLog::new(dir, &run_id, cli.kind().name())),
            session: Mutex::new(session.clone()),
            background: background.clone(),
            project: ObservedProject {
                root: project_root,
                work_root: root.clone(),
                name: project_name.clone(),
                id: project_id.clone(),
            },
            pending_edits: Mutex::new(HashMap::new()),
            env_guard: EnvGuard::default(),
        };

        observer.log(&LogEntry::Start);

        let request = TurnRequest {
            cli,
            root: &root,
            prompt: &prompt,
            options: TurnOptions {
                session: session.as_deref(),
                model: model.as_deref(),
                mode: mode.as_deref(),
                add_dirs: &add_dirs,
                blocked_dirs: &blocked_dirs,
                fork,
            },
            language: &language,
            environment: &environment,
            responder: responder.as_ref(),
        };

        // * The side chat talks to one AI; a chat turn may pass the word to the other AIs (`relay`) before it ends.
        if run_id.starts_with(agent::SIDE_RUN_PREFIX) {
            request.run(&observer);
        } else {
            let first = HopObserver::new(&observer, true);

            request.run(&first);

            if !first.failed() && !app.state::<TurnRegistry>().is_stopped(&run_id) {
                let mut sessions = HashMap::new();

                if let Some(session) = first.session().or(session.clone()) {
                    sessions.insert(cli.kind(), session);
                }

                relay::drive(
                    &mut TauriHopRunner {
                        app: &app,
                        chat: &observer,
                        run_id: &run_id,
                        root: &root,
                        add_dirs: &add_dirs,
                        blocked_dirs: &blocked_dirs,
                        language: &language,
                        agent_team,
                        chat_cli: cli.kind(),
                        profile,
                        model: model.as_deref(),
                        mode: mode.as_deref(),
                        sessions,
                    },
                    cli.kind(),
                    &prompt,
                    first.answer(),
                );
            }

            observer.event(agent::Event::Done(String::new()));
        }

        // * A sub-agent lives inside the CLI process, so none is still running when the turn ends.
        if background.table.stop_running_subagents() {
            background.table.clear_finished();
            observer.announce_background();
        }

        app.state::<BackgroundStore>()
            .set_live_run(&project_key, None);

        app.state::<TurnRegistry>().finish(&run_id);
    });

    Ok(())
}

/// Answers a permission question of a running turn: `allow` lets the tool run with `input`, otherwise it is denied.
#[tauri::command]
pub fn agent_permission(
    registry: State<'_, TurnRegistry>,
    run_id: String,
    request_id: String,
    allow: bool,
    input: serde_json::Value,
) -> Result<(), String> {
    validation::run_id(
        &run_id,
        if run_id.starts_with(agent::SIDE_RUN_PREFIX) {
            agent::SIDE_RUN_PREFIX
        } else {
            "run-"
        },
    )?;
    validation::request_id(&request_id)?;
    validation::permission_input(&input)?;

    let decision = if allow {
        Decision::Allow { input }
    } else {
        Decision::Deny
    };

    registry.responder(&run_id)?.answer(&request_id, &decision)
}

/// Stops a running turn (Ctrl+C in the chat): its CLI process is ended, which finishes the turn with what it had so far; a relay of several AIs stops as a whole.
#[tauri::command]
pub fn agent_stop(registry: State<'_, TurnRegistry>, run_id: String) -> Result<(), String> {
    // * Also ends a relayed turn: no further hop starts, even between two CLIs' processes.
    registry.request_stop(&run_id)?.map_or(Ok(()), kill)
}

#[cfg(test)]
#[path = "../../tests/unit/commands_agent.rs"]
mod tests;

/// The models an AI CLI lists for the account, from its own `/model` (`codex`: its model cache; `claude`: its answer to `/model`); empty when the CLI cannot say, so the front end shows its fixed list.
#[tauri::command]
pub async fn agent_models(
    app: AppHandle,
    cli: String,
) -> Result<Vec<crate::models::ModelOption>, String> {
    super::blocking("agent.models_failed", move || {
        Ok(match cli.as_str() {
            "codex" => crate::models::codex_home()
                .map(|home| crate::models::codex_models(&home))
                .unwrap_or_default(),
            "claude" => {
                let environment = app.state::<ProfileStore>().active_environment("claude");

                crate::cli::locate("claude")
                    .map(|program| crate::models::claude_models(&program, &environment))
                    .unwrap_or_default()
            }
            "ollama" => crate::cli::locate(crate::cli::CliKind::Ollama.program())
                .map(|program| crate::models::ollama_models(&program))
                .unwrap_or_default(),
            "antigravity" => {
                let environment = app
                    .state::<ProfileStore>()
                    .active_environment("antigravity");

                crate::cli::locate(crate::cli::CliKind::Antigravity.program())
                    .map(|program| crate::models::antigravity_models(&program, &environment))
                    .unwrap_or_default()
            }
            _ => Vec::new(),
        })
    })
    .await
}
