//! The Antigravity CLI (`agy`) as a chat agent: `agy --print=<prompt> --output-format stream-json`, one JSON object per line with an `event` field (`init`, `step_update`, `result`).
//! Mapped so far: the conversation id, the answer text (deltas), subagent starts and a failed result. `stream-json` emits no per-subagent completion event, so subagents finish when the turn ends. Tool steps, usage and context are not mapped yet.

use super::{text, AgentCli, Event, TurnOptions};
use crate::cli::CliKind;

const ANTIGRAVITY_AGENT_TEAM_INSTRUCTIONS: &str = concat!(
    "Subagents are available through your subagent tools (`invoke_subagent`). Use them the way the project's and the user's instructions describe, including agent roles for implementation; ",
    "never give two of them the same files, and integrate and check what they return. ",
    "Start subagents only with those tools, never by running `agy` as a shell command. ",
    "Skip delegation for small tasks."
);

const ANTIGRAVITY_NO_SUBAGENT_INSTRUCTIONS: &str =
    "Do not invoke subagents or run `run_workflow` in this turn; handle the task directly without delegating.";

pub struct AntigravityAgent;

impl AgentCli for AntigravityAgent {
    fn kind(&self) -> CliKind {
        CliKind::Antigravity
    }

    fn turn_args(&self, options: &TurnOptions<'_>) -> Vec<String> {
        let mut args = vec!["--output-format".to_string(), "stream-json".to_string()];

        for dir in options.add_dirs {
            args.push("--add-dir".to_string());
            args.push(dir.clone());
        }

        if let Some(model) = options.model {
            args.push("--model".to_string());
            args.push(model.to_string());
        }

        match options.mode {
            Some("auto") => {
                args.push("--sandbox".to_string());
                args.push("--mode".to_string());
                args.push("auto".to_string());
            }
            Some(mode @ ("accept-edits" | "plan")) => {
                args.push("--mode".to_string());
                args.push(mode.to_string());
            }
            Some("bypassPermissions") => {
                args.push("--dangerously-skip-permissions".to_string());
            }
            _ => {}
        }

        if let Some(id) = options.session {
            args.push("--conversation".to_string());
            args.push(id.to_string());
        }

        args
    }

    fn prompt_prefix_for_turn(&self, agent_team: bool) -> String {
        if agent_team {
            ANTIGRAVITY_AGENT_TEAM_INSTRUCTIONS
        } else {
            ANTIGRAVITY_NO_SUBAGENT_INSTRUCTIONS
        }
        .to_string()
    }

    /// Attached with `=`: the CLI refuses a prompt that could be read as a flag, and the prompt is not read from stdin in print mode.
    fn prompt_args(&self, prompt: &str) -> Vec<String> {
        vec![format!("--print={prompt}")]
    }

    fn parse_line(&self, line: &str) -> Vec<Event> {
        let Ok(value) = serde_json::from_str::<serde_json::Value>(line) else {
            return Vec::new();
        };

        match value["event"].as_str() {
            Some("init") => text(value.get("conversation_id"))
                .map(Event::Session)
                .into_iter()
                .collect(),
            Some("step_update") => {
                let step = &value["step_update"];

                if step["step_type"] == "agent_response" {
                    text(step.get("text_delta"))
                        .map(Event::Delta)
                        .into_iter()
                        .collect()
                } else if step["step_type"] == "subagent" && step["state"] == "DONE" {
                    started_subagents(step)
                } else {
                    Vec::new()
                }
            }
            Some("result") if value["result"]["status"] != "SUCCESS" => {
                let result = &value["result"];

                vec![Event::Error(
                    text(result.get("response"))
                        .or_else(|| text(result.get("status")))
                        .unwrap_or_default(),
                )]
            }
            _ => Vec::new(),
        }
    }
}

fn started_subagents(step: &serde_json::Value) -> Vec<Event> {
    let Some(subagents) = step["subagent_info"]["subagents"].as_array() else {
        return Vec::new();
    };

    subagents
        .iter()
        .filter_map(|item| {
            let id = text(item.get("conversation_id"))?;
            let label = [item.get("type_name"), item.get("role")]
                .into_iter()
                .filter_map(text)
                .map(|part| part.trim().to_string())
                .filter(|part| !part.is_empty())
                .collect::<Vec<_>>()
                .join(": ");
            let label = if label.is_empty() {
                "Antigravity subagent".to_string()
            } else {
                label
            };

            Some(Event::Subagent(
                serde_json::json!({ "id": id, "label": label }).to_string(),
            ))
        })
        .collect()
}
