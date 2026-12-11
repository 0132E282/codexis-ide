//! Observer.

use super::super::background::ProjectTasks;
use super::{kill, TurnRegistry};
use crate::activity;
use crate::agent::{self, EnvGuard, TurnObserver};
use crate::background::{BackgroundChange, TaskKind};
use crate::plans::store::PlanStore;
use crate::plans::types::Plan;
use crate::run_log::{LogEntry, RunLog};
use serde::Serialize;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager};

/// Tells the chat about a turn as `agent-event` events and keeps the turn's process id in the registry; also keeps the plan the AI writes and a log of the turn in the project's folder in the app's data (a failure there never breaks the turn).
pub(super) struct TauriTurnObserver {
    pub(super) app: AppHandle,
    pub(super) run_id: String,
    pub(super) plans: Option<PlanStore>,
    pub(super) log: Option<RunLog>,
    /// The CLI session the turn runs in: the one it continues, replaced by the one the CLI reports.
    pub(super) session: Mutex<Option<String>>,
    /// The project's background tasks, saved whenever they change.
    pub(super) background: Arc<ProjectTasks>,
    /// The project and where the CLI works (a worktree copy of it, maybe): to turn the path of an edit into a path of the project, and to keep the plan in the project when the person allows it.
    pub(super) project: ObservedProject,
    /// Edit tool calls waiting for their result: tool id and the path they change. The event is stored only when the call succeeded.
    pub(super) pending_edits: Mutex<HashMap<String, String>>,
    /// Hides what a tool read from a `.env*` file, before the event is stored or sent to the chat.
    pub(super) env_guard: EnvGuard,
}

pub(super) struct ObservedProject {
    pub(super) root: PathBuf,
    pub(super) work_root: PathBuf,
    pub(super) name: String,
    pub(super) id: String,
}

/// Most edit calls waiting for a result at once; more are not tracked.
pub(super) const MAX_PENDING_EDITS: usize = 256;

impl TauriTurnObserver {
    pub(super) fn log(&self, entry: &LogEntry<'_>) {
        if let Some(log) = &self.log {
            log.record(entry);
        }
    }

    pub(super) fn keep_plan(&self, json: &str) {
        let (Some(plans), Ok(session)) = (&self.plans, self.session.lock()) else {
            return;
        };
        let (Some(session), Ok(plan)) = (session.as_deref(), serde_json::from_str::<Plan>(json))
        else {
            return;
        };

        let is_text = matches!(plan, Plan::Text { .. });
        let session = session.to_string();

        if plans.record(&session, plan).is_ok() && is_text {
            crate::commands::activity::auto_save_plan(
                &self.app,
                &self.project.root,
                &self.project.name,
                &self.project.id,
                &session,
            );
        }
    }

    /// Remembers an edit tool call (path only, never what it writes) until its result says it worked.
    pub(super) fn track_edit(&self, value: &serde_json::Value) {
        let (Some(name), Some(id)) = (value["name"].as_str(), value["id"].as_str()) else {
            return;
        };
        let roots = [
            self.project.work_root.as_path(),
            self.project.root.as_path(),
        ];
        let Some(path) = activity::ai_edit_path(name, &value["input"], &roots) else {
            return;
        };

        if let Ok(mut pending) = self.pending_edits.lock() {
            if pending.len() < MAX_PENDING_EDITS {
                pending.insert(id.to_string(), path);
            }
        }
    }

    pub(super) fn has_pending_edits(&self) -> bool {
        self.pending_edits
            .lock()
            .is_ok_and(|pending| !pending.is_empty())
    }

    /// Stores the `ai_edit` event of a tracked edit whose result was not an error.
    pub(super) fn finish_edit(&self, value: &serde_json::Value) {
        let Some(id) = value["id"].as_str() else {
            return;
        };
        let path = self
            .pending_edits
            .lock()
            .ok()
            .and_then(|mut pending| pending.remove(id));

        if let (Some(path), false) = (path, value["error"] == true) {
            crate::commands::activity::log_file_event(
                &self.app,
                &activity::NewFileEvent::ai_edit(&self.project.root.display().to_string(), &path),
            );
        }
    }

    /// Keeps the pictures a tool returned (screenshots the AI took, for one) with the project's documents. A failure is reported as the `chat-image-store-failed` event and never breaks the turn.
    pub(super) fn keep_images(&self, value: &serde_json::Value) {
        let Some(store) = self.app.try_state::<activity::ActivityStore>() else {
            return;
        };
        let root = self.project.root.display().to_string();

        for url in value["images"].as_array().into_iter().flatten() {
            let Some(bytes) = url.as_str().and_then(activity::base64_data_url_bytes) else {
                continue;
            };

            if let Err(error) = store.save_image(&root, None, "ai-image", &bytes) {
                let _ = self.app.emit(
                    crate::commands::activity::CHAT_IMAGE_STORE_FAILED,
                    serde_json::json!({ "error": error.to_string() }),
                );
            }
        }
    }

    /// Keeps what the persisted data needs from `event`: the session id, plans and log lines.
    pub(super) fn persist(&self, event: &agent::Event) {
        match event {
            agent::Event::Session(id) => {
                if let Ok(mut session) = self.session.lock() {
                    *session = Some(id.clone());
                }
            }
            agent::Event::Plan(json) => self.keep_plan(json),
            agent::Event::Tool(json) => {
                let value = serde_json::from_str::<serde_json::Value>(json).unwrap_or_default();

                if let Some(name) = value["name"].as_str() {
                    self.log(&LogEntry::Tool(name));
                }

                self.track_edit(&value);
            }
            // * Parsed only while an edit call waits for its result or when it carries pictures: most results are neither, and their output can be 2000 characters.
            agent::Event::ToolResult(json) => {
                let has_images = json.contains("\"images\":[");

                if has_images || self.has_pending_edits() {
                    let value = serde_json::from_str(json).unwrap_or_default();

                    self.finish_edit(&value);

                    if has_images {
                        self.keep_images(&value);
                    }
                }
            }
            agent::Event::Error(message) | agent::Event::Quota(message) => {
                self.log(&LogEntry::Error(message))
            }
            agent::Event::Done(_) => self.log(&LogEntry::End),
            _ => {}
        }
    }
}

impl TauriTurnObserver {
    /// Saves the background tasks and tells the chat the table changed.
    pub(super) fn announce_background(&self) {
        if let Err(message) = self.background.save() {
            eprintln!("background tasks not saved: {message}");
        }

        self.event(agent::Event::Background(
            self.background.table.snapshot_json(),
        ));
    }
}

impl TurnObserver for TauriTurnObserver {
    fn spawned(&self, pid: u32) {
        // * A stop that came before the process existed ends it now.
        if self.app.state::<TurnRegistry>().set_pid(&self.run_id, pid) {
            let _ = kill(pid);
        }
    }

    fn background(&self, change: &BackgroundChange) {
        if self.background.table.apply(change) {
            // * A task that ended is dropped at once: nothing finished is kept in the table.
            self.background.table.clear_finished();
            self.announce_background();
        }
    }

    fn event(&self, event: agent::Event) {
        // * First, so neither the stored chat nor the emitted event ever holds the content of an env file.
        let event = self.env_guard.filter(event);

        self.persist(&event);

        // * A sub-agent is a background task too: its start adds a row and its result closes it.
        let changed = match &event {
            agent::Event::Subagent(started) => {
                let value: serde_json::Value = serde_json::from_str(started).unwrap_or_default();

                value["id"].as_str().is_some_and(|id| {
                    self.background.table.start(
                        id,
                        TaskKind::Subagent,
                        value["label"].as_str().unwrap_or_default(),
                    )
                })
            }
            // * A finished sub-agent leaves the table: only its final result stays, in the chat.
            agent::Event::SubagentDone(id) => self.background.table.remove(id),
            _ => false,
        };

        if changed {
            self.announce_background();
        }

        // * Borrowed, so the hot path allocates no copy of the run id per event.
        let _ = self.app.emit(
            "agent-event",
            AgentPayload {
                run_id: &self.run_id,
                event: &event,
            },
        );
    }
}

/// One event of a chat turn, tagged with the turn it belongs to.
#[derive(Serialize, Clone, Copy)]
#[serde(rename_all = "camelCase")]
pub(super) struct AgentPayload<'a> {
    run_id: &'a str,
    #[serde(flatten)]
    event: &'a agent::Event,
}
