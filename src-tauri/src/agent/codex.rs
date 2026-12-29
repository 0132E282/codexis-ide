//! The Codex CLI as a chat agent: its arguments and its `--json` lines.

use super::{text, AgentCli, Event, TurnOptions};
use crate::cli::CliKind;
use crate::connections::McpEndpoint;
use crate::context::ContextUsage;

const CODEX_CHAT_PROMPT: &str = concat!(
    include_str!("../../../prompts/chat/role.md"),
    "\n\n",
    include_str!("../../../prompts/chat/choices.md")
);

const CODEX_AGENT_TEAM_INSTRUCTIONS: &str = concat!(
    "Subagents are available through your agent tools. Use them the way the project's and the user's instructions describe, including agent roles for implementation; ",
    "never give two of them the same files, and integrate and check what they return. ",
    "Start subagents only with those tools, never by running `codex` as a shell command. ",
    "Skip delegation for small tasks."
);

pub(crate) fn codex_mcp_flags(endpoint: &McpEndpoint) -> Vec<String> {
    let name = &endpoint.name;
    let quoted = |value: &str| serde_json::Value::from(value).to_string();
    let mut flags = vec![
        "--config".to_string(),
        format!("mcp_servers.{name}.url={}", quoted(endpoint.url)),
    ];

    if let Some(variable) = endpoint.secret_variable {
        flags.push("--config".to_string());
        flags.push(format!(
            "mcp_servers.{name}.bearer_token_env_var={}",
            quoted(variable)
        ));
    }

    flags
}

pub struct CodexAgent;

impl AgentCli for CodexAgent {
    fn kind(&self) -> CliKind {
        CliKind::Codex
    }

    /// Flags that belong to `exec` (`--add-dir`, `-m`) go right after it, before `resume`; the prompt comes through stdin (`-`).
    fn turn_args(&self, options: &TurnOptions<'_>) -> Vec<String> {
        let mut args = vec!["exec".to_string()];

        for dir in options.add_dirs {
            args.push("--add-dir".to_string());
            args.push(dir.clone());
        }

        if let Some(model) = options.model {
            args.push("-m".to_string());
            args.push(model.to_string());
        }

        if let Some(effort) = options.reasoning_effort {
            args.push("--config".to_string());
            args.push(format!("model_reasoning_effort={effort}"));
        }

        args.extend(options.connections.iter().flat_map(codex_mcp_flags));

        match options.mode {
            Some(mode @ ("read-only" | "workspace-write")) => {
                args.push("--sandbox".to_string());
                args.push(mode.to_string());

                // * The person's own config may let approvals through; read-only must not be escalated.
                if mode == "read-only" {
                    args.push("--config".to_string());
                    args.push("approval_policy=never".to_string());
                }
            }
            Some("approve-for-me") => args.push("--approve-for-me".to_string()),
            Some("bypassPermissions") => {
                args.push("--dangerously-bypass-approvals-and-sandbox".to_string());
            }
            _ => {}
        }

        if let Some(id) = options.session {
            args.push("resume".to_string());
            args.push(id.to_string());
        }

        args.extend(["--json", "--skip-git-repo-check", "-"].map(String::from));

        args
    }

    fn turn_args_for_turn(&self, options: &TurnOptions<'_>, agent_team: bool) -> Vec<String> {
        let mut args = self.turn_args(options);
        args.splice(
            1..1,
            [
                "--config".to_string(),
                format!("agents.enabled={agent_team}"),
            ],
        );

        // * A resumed thread keeps the sub-agent choice it was started with; only this feature overrides it.
        // * A project's `.codex/config.toml` may switch the feature on, so off is said explicitly.
        let feature_flag = if agent_team { "--enable" } else { "--disable" };
        args.splice(1..1, [feature_flag, "multi_agent_v2"].map(String::from));

        args
    }

    fn prompt_prefix(&self) -> &'static str {
        CODEX_CHAT_PROMPT
    }

    fn prompt_prefix_for_turn(&self, agent_team: bool) -> String {
        if agent_team {
            format!("{CODEX_CHAT_PROMPT}\n\n{CODEX_AGENT_TEAM_INSTRUCTIONS}")
        } else {
            CODEX_CHAT_PROMPT.to_string()
        }
    }

    fn parse_line(&self, line: &str) -> Vec<Event> {
        let Ok(value) = serde_json::from_str::<serde_json::Value>(line) else {
            return Vec::new();
        };

        match value["type"].as_str() {
            Some("thread.started") => text(value.get("thread_id"))
                .map(Event::Session)
                .into_iter()
                .collect(),
            Some("item.started") if value["item"]["type"] == "collab_tool_call" => {
                started_subagents(&value["item"])
            }
            Some("item.completed") if value["item"]["type"] == "collab_tool_call" => {
                started_subagents(&value["item"])
                    .into_iter()
                    .chain(completed_subagents(&value["item"]))
                    .collect()
            }
            Some("item.started" | "item.completed")
                if value["item"]["type"] == "sub_agent_activity" =>
            {
                subagent_activity(&value["item"])
            }
            Some("item.completed") if value["item"]["type"] == "agent_message" => {
                text(value["item"].get("text"))
                    .map(Event::Text)
                    .into_iter()
                    .collect()
            }
            // * [chưa kiểm] Codex could not be run to capture `turn.completed` (account limit), so the field names and `usage` being the last call are assumed. The model is not in the line, so the window is unknown until it is known some other way.
            Some("turn.completed") => {
                ContextUsage::from_usage(CliKind::Codex, "", &value["usage"], None)
                    .and_then(|context| serde_json::to_string(&context).ok())
                    .map(Event::Context)
                    .into_iter()
                    .collect()
            }
            Some("turn.failed") => text(value["error"].get("message"))
                .map(Event::Error)
                .into_iter()
                .collect(),
            _ => Vec::new(),
        }
    }
}

fn started_subagents(item: &serde_json::Value) -> Vec<Event> {
    if item["tool"] != "spawn_agent" {
        return Vec::new();
    }

    item["receiver_thread_ids"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|thread_id| thread_id.as_str())
        .map(|id| {
            Event::Subagent(serde_json::json!({"id": id, "label": "Codex subagent"}).to_string())
        })
        .collect()
}

fn completed_subagents(item: &serde_json::Value) -> Vec<Event> {
    item["agents_states"]
        .as_object()
        .into_iter()
        .flat_map(|states| states.iter())
        .filter_map(|(id, state)| {
            let status = state.as_str().or_else(|| state["status"].as_str())?;

            matches!(
                status,
                "completed" | "interrupted" | "errored" | "shutdown" | "not_found"
            )
            .then(|| Event::SubagentDone(id.clone()))
        })
        .collect()
}

fn subagent_activity(item: &serde_json::Value) -> Vec<Event> {
    let Some(id) = text(item.get("agent_thread_id")) else {
        return Vec::new();
    };

    match item["kind"].as_str() {
        Some("started") => vec![Event::Subagent(
            serde_json::json!({"id": id, "label": "Codex subagent"}).to_string(),
        )],
        Some("completed" | "interrupted") => vec![Event::SubagentDone(id)],
        _ => Vec::new(),
    }
}
