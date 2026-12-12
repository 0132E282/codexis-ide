//! Permissions.

use super::{Decision, Event};
use crate::background::BackgroundChange;
use crate::validation;
use std::collections::HashSet;
use std::io::Write;
use std::process::ChildStdin;
use std::sync::{Arc, Mutex};

/// The input of a running CLI that waits for answers to its permission questions; closed when the turn's result arrives, which lets the CLI exit. It only writes while the turn is open.
#[derive(Clone, Default)]
pub struct Responder(
    pub(super) Arc<Mutex<Option<ChildStdin>>>,
    pub(super) Arc<Mutex<HashSet<String>>>,
);

impl Responder {
    pub fn new() -> Self {
        Self::default()
    }

    /// Hands the CLI's input over, so answers can be written to it.
    pub(super) fn attach(&self, stdin: ChildStdin) {
        if let Ok(mut guard) = self.0.lock() {
            *guard = Some(stdin);
        }
    }

    /// Remembers a permission question the CLI asked, so only a real one can be answered (once).
    pub(super) fn expect(&self, request_id: &str) {
        if let Ok(mut pending) = self.1.lock() {
            pending.insert(request_id.to_string());
        }
    }

    /// Ends the answering; dropping the input is what lets the CLI exit.
    pub(super) fn close(&self) {
        if let Ok(mut guard) = self.0.lock() {
            guard.take();
        }
    }

    /// Asks the CLI to stop one background task (`stop_task` control request); no model call is made.
    ///
    /// # Errors
    /// Fails when the turn has already ended (the input is closed) or the CLI no longer reads its input.
    pub fn stop_task(&self, task_id: &str) -> Result<(), String> {
        let line = serde_json::json!({
            "type": "control_request",
            "request_id": format!("stop-{task_id}"),
            "request": {"subtype": "stop_task", "task_id": task_id},
        });
        let mut guard = self
            .0
            .lock()
            .map_err(|_| "agent.reply_failed".to_string())?;
        let stdin = guard
            .as_mut()
            .ok_or_else(|| "agent.turn_ended".to_string())?;

        writeln!(stdin, "{line}")
            .and_then(|()| stdin.flush())
            .map_err(|_| "agent.reply_failed".to_string())
    }

    /// Answers one permission question of the CLI.
    ///
    /// # Errors
    /// Fails when the turn has already ended or the CLI no longer reads its input.
    pub fn answer(&self, request_id: &str, decision: &Decision) -> Result<(), String> {
        let decision = match decision {
            Decision::Allow { input } => {
                serde_json::json!({"behavior": "allow", "updatedInput": input})
            }
            Decision::Deny => {
                serde_json::json!({"behavior": "deny", "message": "The user denied this."})
            }
        };
        let line = serde_json::json!({
            "type": "control_response",
            "response": {"subtype": "success", "request_id": request_id, "response": decision},
        });
        let mut guard = self
            .0
            .lock()
            .map_err(|_| "agent.reply_failed".to_string())?;
        let stdin = guard
            .as_mut()
            .ok_or_else(|| "agent.turn_ended".to_string())?;

        // * Only a question the CLI asked, and only once: the id leaves the set as it is answered.
        let known = self
            .1
            .lock()
            .map_err(|_| "agent.reply_failed".to_string())?
            .remove(request_id);

        if !known {
            return Err(validation::KEY_REQUEST_UNKNOWN.to_string());
        }

        writeln!(stdin, "{line}")
            .and_then(|()| stdin.flush())
            .map_err(|_| "agent.reply_failed".to_string())
    }
}

/// Whether a line of the CLI's output is the final result of the turn.
pub(super) fn is_result_line(line: &str) -> bool {
    line.contains("\"result\"")
        && serde_json::from_str::<serde_json::Value>(line)
            .is_ok_and(|value| value["type"] == "result")
}

/// The `id` of a `Permission` event's JSON.
pub(super) fn permission_id(json: &str) -> Option<String> {
    serde_json::from_str::<serde_json::Value>(json)
        .ok()?
        .get("id")?
        .as_str()
        .map(str::to_string)
}

/// The receiver of what happens during a turn.
pub trait TurnObserver {
    /// The CLI process started.
    fn spawned(&self, pid: u32);

    fn event(&self, event: Event);

    /// What the CLI reported about a background shell command; nothing by default.
    fn background(&self, _change: &BackgroundChange) {}
}
