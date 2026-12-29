//! The Claude CLI as a chat agent: its arguments, its `stream-json` lines and the one-question `claude -p` call.

use super::{
    asks_person, text, AgentCli, Event, TurnOptions, AUTO_MODE, PLAN_MODE, READ_ONLY_PLAN_MODE,
    UNASKED_AUTO_MODE,
};
use crate::cli::{self, CliKind};
use crate::connections::{McpEndpoint, CALLBACK_PORT};
use crate::context::ContextUsage;
use crate::ide_mcp;
use crate::plans::types::Plan;
use std::io::Write;
use std::path::Path;
use std::process::Stdio;

/// The system prompt of the chat (`prompts/chat/role.md` and `choices.md`).
const CHAT_ROLE: &str = concat!(
    include_str!("../../../prompts/chat/role.md"),
    "

",
    include_str!("../../../prompts/chat/choices.md")
);

/// What plan mode adds to the chat prompt (`prompts/chat/plan.md`): once the plan is approved, each task goes to a sub-agent and its status is kept up to date.
const PLAN_ROLE: &str = include_str!("../../../prompts/chat/plan.md");

/// What the chat prompt gets when some saved projects are closed (`prompts/chat/selected-projects.md`): the CLI stays in the selected projects.
const SELECTED_PROJECTS_ROLE: &str = include_str!("../../../prompts/chat/selected-projects.md");

/// The `--settings` JSON that always denies reading and editing secret files (`.env`, keys, credentials) in any folder, and `dirs`: each absolute folder gets a `Read` and an `Edit` rule, where `//` marks an absolute path.
fn deny_settings(dirs: &[String]) -> String {
    let secrets = crate::workspace::DENIED_NAMES
        .iter()
        .flat_map(|name| ["Read", "Edit"].map(|tool| format!("{tool}(**/{name})")));
    let folders = dirs.iter().flat_map(|dir| {
        let path = dir.trim_matches('/');

        ["Read", "Edit"].map(|tool| format!("{tool}(//{path}/**)"))
    });
    let rules: Vec<String> = secrets.chain(folders).collect();

    serde_json::json!({ "permissions": { "deny": rules } }).to_string()
}

pub(crate) fn claude_mcp_entry(endpoint: &McpEndpoint) -> serde_json::Value {
    let mut entry = serde_json::json!({"type": "http", "url": endpoint.url});

    if let Some(variable) = endpoint.secret_variable {
        entry["headers"] = serde_json::json!({"Authorization": format!("Bearer ${{{variable}}}")});
    }

    if let Some(client_id) = &endpoint.client_id {
        entry["oauth"] = serde_json::json!({"clientId": client_id, "callbackPort": CALLBACK_PORT});
    }

    entry
}

/// The `--mcp-config` of a turn: only the servers switched on in the settings; None when there is none.
fn mcp_config(options: &TurnOptions<'_>) -> Option<String> {
    let mut servers = serde_json::Map::new();

    if options.playwright_mcp {
        servers.insert(
            "playwright".to_string(),
            serde_json::json!({"command": "npx", "args": ["-y", "@playwright/mcp@latest"]}),
        );
    }

    if let Some(server) = options.ide_mcp_root.and_then(ide_mcp::server_entry) {
        servers.insert(ide_mcp::SERVER_NAME.to_string(), server);
    }

    for endpoint in options.connections {
        servers.insert(endpoint.name.clone(), claude_mcp_entry(endpoint));
    }

    (!servers.is_empty()).then(|| serde_json::json!({ "mcpServers": servers }).to_string())
}

pub struct ClaudeAgent;

impl AgentCli for ClaudeAgent {
    fn kind(&self) -> CliKind {
        CliKind::Claude
    }

    fn turn_args(&self, options: &TurnOptions<'_>) -> Vec<String> {
        let mut args = vec![
            "-p".to_string(),
            "--output-format".to_string(),
            "stream-json".to_string(),
            "--verbose".to_string(),
            // * Without this the CLI sends a text block only when it is complete, so the chat shows nothing while the model writes.
            "--include-partial-messages".to_string(),
            // * How the assistant works here (short answers, act without asking), added to the CLI's own prompt.
            "--append-system-prompt".to_string(),
            {
                let mut prompt = CHAT_ROLE.to_string();

                if options.mode == Some(PLAN_MODE) {
                    prompt.push_str("\n\n");
                    prompt.push_str(PLAN_ROLE);
                }

                if !options.blocked_dirs.is_empty() {
                    prompt.push_str("\n\n");
                    prompt.push_str(SELECTED_PROJECTS_ROLE);
                }

                prompt
            },
            // * Without this the CLI loads every MCP server of the user's settings on each turn (their tool lists are sent with every request).
            "--strict-mcp-config".to_string(),
        ];

        if let Some(config) = mcp_config(options) {
            args.push("--mcp-config".to_string());
            args.push(config);
        }

        if let Some(id) = options.session {
            args.push("--resume".to_string());
            args.push(id.to_string());
        }

        if options.open_input || asks_person(options.mode) {
            args.extend(["--input-format", "stream-json"].map(String::from));
        }

        if options.open_input {
            args.push("--replay-user-messages".to_string());
        }

        if let Some(mode) = options.mode {
            args.push("--permission-mode".to_string());
            // * The read-only plan mode is the CLI's `plan` mode without the questions below.
            args.push(
                match mode {
                    READ_ONLY_PLAN_MODE => PLAN_MODE,
                    UNASKED_AUTO_MODE => AUTO_MODE,
                    other => other,
                }
                .to_string(),
            );

            // * "Hỏi từng việc", auto and plan mode: the CLI sends each permission question to this app on its output and waits for the answer on its input (only then it offers `ExitPlanMode`).
            if asks_person(Some(mode)) {
                args.extend(["--permission-prompt-tool", "stdio"].map(String::from));
            }
        }

        if let Some(model) = options.model {
            args.push("--model".to_string());
            args.push(model.to_string());
        }

        if let Some(effort) = options.reasoning_effort {
            args.push("--effort".to_string());
            args.push(effort.to_string());
        }

        // * Access to more project folders, next to the one the CLI runs in.
        for dir in options.add_dirs {
            args.push("--add-dir".to_string());
            args.push(dir.clone());
        }

        // * Secret files are always closed to the CLI, and so are the saved projects the chat has not selected.
        args.push("--settings".to_string());
        args.push(deny_settings(options.blocked_dirs));

        args
    }

    fn parse_line(&self, line: &str) -> Vec<Event> {
        let Ok(value) = serde_json::from_str::<serde_json::Value>(line) else {
            return Vec::new();
        };

        match value["type"].as_str() {
            Some("system") if value["subtype"] == "init" => text(value.get("session_id"))
                .map(Event::Session)
                .into_iter()
                .collect(),
            // * An account out of allowance gets an empty answer and only this event: without turning it into an error the chat stays silent and no other account is tried.
            Some("rate_limit_event") if value["rate_limit_info"]["status"] == "rejected" => {
                let window = value["rate_limit_info"]["rateLimitType"]
                    .as_str()
                    .unwrap_or("unknown");

                vec![Event::Error(format!("agent.limit_reached|{window}"))]
            }
            Some("control_request") if value["request"]["subtype"] == "can_use_tool" => {
                let request = &value["request"];
                // * The plan the agent presents (`ExitPlanMode`, input `{plan, planFilePath}`) goes to the plan pane before its question, once: the `assistant` line of the same call is not a source.
                let plan = request["tool_name"]
                    .as_str()
                    .and_then(|tool| Plan::from_tool(tool, &request["input"]))
                    .map(|plan| Event::Plan(plan.to_json()));

                plan.into_iter()
                    .chain([Event::Permission(
                        serde_json::json!({
                            "id": value["request_id"],
                            "tool": request["tool_name"],
                            "description": request["description"],
                            "input": request["input"],
                        })
                        .to_string(),
                    )])
                    .collect()
            }
            Some("stream_event") => {
                let event = &value["event"];

                // * What a sub-agent writes is shown in its own view, not in the answer of the main agent.
                if value["parent_tool_use_id"].is_null()
                    && event["type"] == "content_block_delta"
                    && event["delta"]["type"] == "text_delta"
                {
                    text(event["delta"].get("text"))
                        .map(Event::Delta)
                        .into_iter()
                        .collect()
                // * The main agent's own message ended its turn: with background sub-agents the CLI prints the `result` only when they are done, so this is when the main agent is really free.
                } else if value["parent_tool_use_id"].is_null()
                    && event["type"] == "message_delta"
                    && event["delta"]["stop_reason"] == "end_turn"
                {
                    vec![Event::Idle(String::new())]
                } else {
                    Vec::new()
                }
            }
            Some("assistant") => {
                // * Set for what happens inside a sub-agent: the id of the call that started it.
                let parent = value["parent_tool_use_id"].as_str();

                value["message"]["content"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .flat_map(|part| match (part["type"].as_str(), parent) {
                        (Some("text"), None) => text(part.get("text"))
                            .map(Event::Text)
                            .into_iter()
                            .collect(),
                        (Some("text"), Some(parent)) => text(part.get("text"))
                            .map(|text| {
                                Event::SubText(
                                    serde_json::json!({"parent": parent, "text": text}).to_string(),
                                )
                            })
                            .into_iter()
                            .collect(),
                        // * A sub-agent is a `Task` (newer CLIs: `Agent`) call of the main agent.
                        (Some("tool_use"), None) if is_subagent_call(part) => {
                            vec![tool_started(part, None), subagent_started(part)]
                        }
                        (Some("tool_use"), parent) => vec![tool_started(part, parent)],
                        _ => Vec::new(),
                    })
                    .collect()
            }
            Some("user") if value["isReplay"] == true => text(value.get("uuid"))
                .map(Event::Steered)
                .into_iter()
                .collect(),
            // * The results of tool calls; for a sub-agent the result also means it is done.
            Some("user") => {
                let parent = value["parent_tool_use_id"].as_str();

                value["message"]["content"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter(|part| part["type"] == "tool_result")
                    .flat_map(|part| {
                        let id = part["tool_use_id"].as_str().unwrap_or_default().to_string();
                        let finished = tool_finished(part, parent);

                        match parent {
                            // * A background sub-agent's call returns at once ("launched"): it is not done; its `task_notification` says when it is.
                            None if is_background_launch(part) => vec![finished],
                            None => vec![finished, Event::SubagentDone(id)],
                            Some(_) => vec![finished],
                        }
                    })
                    .collect()
            }
            // * A task (sub-agent, background shell) ended; only the ids of started sub-agents pass the event filter.
            Some("system") if value["subtype"] == "task_notification" => subagent_usage(&value)
                .into_iter()
                .chain(text(value.get("tool_use_id")).map(Event::SubagentDone))
                .collect(),
            Some("system") if value["subtype"] == "task_progress" => {
                subagent_usage(&value).into_iter().collect()
            }
            Some("result") if value["is_error"] == true => text(value.get("result"))
                .map(Event::Error)
                .into_iter()
                .collect(),
            Some("result") => context_event(&value).into_iter().collect(),
            _ => Vec::new(),
        }
    }

    fn background_change(&self, line: &str) -> Option<crate::background::BackgroundChange> {
        super::claude_background::change(line)
    }

    fn supports_ask_mode(&self) -> bool {
        true
    }

    fn running_agents(&self, line: &str) -> Option<bool> {
        super::claude_background::running_agents(line)
    }

    fn turn_environment(&self, api_keys: cli::Environment, agent_team: bool) -> cli::Environment {
        let mut environment = api_keys;

        // * Agent teams are an experimental feature of the Claude CLI, switched on through this variable.
        if agent_team {
            environment.push(("CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS", "1".to_string()));
        }

        environment
    }
}

impl ClaudeAgent {
    /// Asks the Claude CLI one question and returns its plain answer; Err carries the real reason (CLI missing, stderr, exit code).
    pub fn ask_once(
        &self,
        root: &Path,
        prompt: &str,
        environment: &[(&str, String)],
    ) -> Result<String, String> {
        let program = cli::locate(CliKind::Claude.program())
            .ok_or_else(|| "agent.claude_missing".to_string())?;
        let mut child = cli::command(&program, environment)
            .arg("-p")
            // * One plain question: the text is in the prompt, so no tools, MCP servers, skills, project settings (`CLAUDE.md`) or saved session are loaded, and the cheapest model answers.
            .args(["--model", "haiku", "--tools", ""])
            .args(["--strict-mcp-config", "--disable-slash-commands"])
            .args(["--setting-sources", "", "--no-session-persistence"])
            .current_dir(root)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|error| format!("agent.claude_spawn_failed|{error}"))?;

        child
            .stdin
            .take()
            .ok_or_else(|| "agent.claude_stdin_failed".to_string())?
            .write_all(prompt.as_bytes())
            .map_err(|error| format!("agent.claude_send_failed|{error}"))?;

        let output = child
            .wait_with_output()
            .map_err(|error| format!("agent.claude_aborted|{error}"))?;
        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();

        if output.status.success() {
            return if stdout.is_empty() {
                Err("agent.claude_empty".to_string())
            } else {
                Ok(stdout)
            };
        }

        // * Auth failures are often printed on stdout, other errors on stderr: show whichever has text.
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let detail = [stderr, stdout]
            .into_iter()
            .find(|text| !text.is_empty())
            .unwrap_or_else(|| "-".to_string());

        Err(format!("agent.claude_failed|{}: {detail}", output.status))
    }
}

fn subagent_usage(value: &serde_json::Value) -> Option<Event> {
    let id = value["tool_use_id"].as_str()?;
    let tokens = value["usage"]["total_tokens"].as_u64()?;

    Some(Event::SubagentUsage(
        serde_json::json!({"id": id, "tokens": tokens}).to_string(),
    ))
}

/// Longest label or input shown for a tool call.
const MAX_TOOL_DETAIL_CHARS: usize = 80;
/// Longest tool output sent to the chat (the rest is cut).
const MAX_TOOL_OUTPUT_CHARS: usize = 2000;
/// Largest base64 picture of a tool result that is shown in the chat (about 6 MB of image).
const MAX_TOOL_IMAGE_CHARS: usize = 8 * 1024 * 1024;

/// The step for a `tool_use` part: tool name, the AI's own description of the call and what it works on (command, path, pattern...); an edit of a file also carries the text before and after, so the chat can show it as a diff.
fn tool_started(part: &serde_json::Value, parent: Option<&str>) -> Event {
    let input = &part["input"];
    let target = ["command", "file_path", "path", "pattern", "url", "prompt"]
        .iter()
        .find_map(|key| input[key].as_str())
        .unwrap_or_default();
    let mut step = serde_json::json!({
        "id": part["id"].as_str().unwrap_or_default(),
        "name": part["name"].as_str().unwrap_or("Tool"),
        "description": input["description"].as_str().unwrap_or_default(),
        "input": cut(target, MAX_TOOL_OUTPUT_CHARS),
    });

    if let Some(parent) = parent {
        step["parent"] = parent.into();
    }

    if let Some((before, after)) = file_change(part) {
        step["before"] = before.into();
        step["after"] = after.into();
    }

    Event::Tool(step.to_string())
}

/// The text a file edit (`Edit`, `MultiEdit`, `Write`) replaces and the text it puts there, each cut to `MAX_TOOL_OUTPUT_CHARS` before it is copied.
fn file_change(part: &serde_json::Value) -> Option<(String, String)> {
    let input = &part["input"];

    match part["name"].as_str()? {
        "Edit" => Some((
            cut(input["old_string"].as_str()?, MAX_TOOL_OUTPUT_CHARS),
            cut(input["new_string"].as_str()?, MAX_TOOL_OUTPUT_CHARS),
        )),
        "MultiEdit" => {
            let edits = input["edits"].as_array()?;
            let join = |key: &str| {
                edits
                    .iter()
                    .filter_map(|edit| edit[key].as_str())
                    .collect::<Vec<_>>()
                    .join("\n")
            };

            Some((
                cut(&join("old_string"), MAX_TOOL_OUTPUT_CHARS),
                cut(&join("new_string"), MAX_TOOL_OUTPUT_CHARS),
            ))
        }
        "Write" => Some((
            String::new(),
            cut(input["content"].as_str()?, MAX_TOOL_OUTPUT_CHARS),
        )),
        _ => None,
    }
}

/// The result of a tool call (`tool_result` part): its text, cut to a size the chat can show, and whether it failed.
fn tool_finished(part: &serde_json::Value, parent: Option<&str>) -> Event {
    let output = match &part["content"] {
        serde_json::Value::String(text) => text.clone(),
        serde_json::Value::Array(parts) => parts
            .iter()
            .filter_map(|piece| piece["text"].as_str())
            .collect::<Vec<_>>()
            .join("\n"),
        _ => String::new(),
    };

    let mut result = serde_json::json!({
        "id": part["tool_use_id"].as_str().unwrap_or_default(),
        "output": cut(&output, MAX_TOOL_OUTPUT_CHARS),
        "error": part["is_error"] == true,
    });
    let images = tool_images(&part["content"]);

    if !images.is_empty() {
        result["images"] = images.into();
    }

    if let Some(parent) = parent {
        result["parent"] = parent.into();
    }

    Event::ToolResult(result.to_string())
}

/// The pictures a tool returned (`image` blocks with a base64 source) as `data:` URLs; a picture too large to send as an event, or not a known picture type, is left out.
fn tool_images(content: &serde_json::Value) -> Vec<String> {
    content
        .as_array()
        .into_iter()
        .flatten()
        .filter(|piece| piece["type"] == "image" && piece["source"]["type"] == "base64")
        .filter_map(|piece| {
            let media = piece["source"]["media_type"].as_str()?;
            let data = piece["source"]["data"].as_str()?;

            (matches!(
                media,
                "image/png" | "image/jpeg" | "image/gif" | "image/webp"
            ) && data.len() <= MAX_TOOL_IMAGE_CHARS)
                .then(|| format!("data:{media};base64,{data}"))
        })
        .collect()
}

/// `text` cut to `limit` characters.
fn cut(text: &str, limit: usize) -> String {
    text.chars().take(limit).collect()
}

/// The tool that runs a workflow script: its agents work in the background like a background sub-agent, and its `task_notification` says when it is done.
const WORKFLOW_TOOL: &str = "Workflow";

/// Whether a `tool_use` part starts a sub-agent (or a workflow of sub-agents).
fn is_subagent_call(part: &serde_json::Value) -> bool {
    matches!(
        part["name"].as_str(),
        Some("Task" | "Agent" | WORKFLOW_TOOL)
    )
}

/// Whether a `tool_result` only reports that a sub-agent or a workflow was launched in the background.
fn is_background_launch(part: &serde_json::Value) -> bool {
    const MARKS: [&str; 2] = ["Async agent launched", "Workflow launched in background"];
    let is_launch = |text: &str| MARKS.iter().any(|mark| text.starts_with(mark));

    match &part["content"] {
        serde_json::Value::String(text) => is_launch(text),
        serde_json::Value::Array(parts) => parts
            .iter()
            .filter_map(|piece| piece["text"].as_str())
            .any(is_launch),
        _ => false,
    }
}

/// The name of a workflow call: its `name` input, the `name` in the `meta` of its inline script, or the file name of its saved script.
fn workflow_name(input: &serde_json::Value) -> Option<String> {
    if let Some(name) = input["name"].as_str().filter(|name| !name.is_empty()) {
        return Some(name.to_string());
    }

    if let Some(script) = input["script"].as_str() {
        let rest = script.split_once("name:")?.1.trim_start();
        let quote = rest
            .chars()
            .next()
            .filter(|quote| "'\"`".contains(*quote))?;
        let name = rest[quote.len_utf8()..].split(quote).next()?;

        return Some(name.to_string()).filter(|name| !name.is_empty());
    }

    input["scriptPath"]
        .as_str()
        .and_then(|path| std::path::Path::new(path).file_stem())
        .and_then(|stem| stem.to_str())
        .map(str::to_string)
}

/// The event for a sub-agent that was just started: its tool-call id and a short label (kind and description; `workflow` and its name for a workflow).
fn subagent_started(part: &serde_json::Value) -> Event {
    let input = &part["input"];
    let label = if part["name"] == WORKFLOW_TOOL {
        ["workflow".to_string()]
            .into_iter()
            .chain(workflow_name(input))
            .collect::<Vec<_>>()
            .join(": ")
    } else {
        [
            input["subagent_type"].as_str(),
            input["description"].as_str(),
        ]
        .into_iter()
        .flatten()
        .filter(|piece| !piece.is_empty())
        .collect::<Vec<_>>()
        .join(": ")
    };
    let label = cut(&label, MAX_TOOL_DETAIL_CHARS);

    Event::Subagent(
        serde_json::json!({
            "id": part["id"].as_str().unwrap_or_default(),
            "label": if label.is_empty() { "Agent".to_string() } else { label },
        })
        .to_string(),
    )
}
/// The context level after a turn, from its `result` line.
///
/// `result.usage` and `modelUsage` add up every model call of the turn, so they would overstate the context. The last call alone is `usage.iterations[-1]` (the `usage` of the last `assistant` message); `modelUsage.<model>.contextWindow` gives the window `[đã kiểm: claude 2.1.319]`.
fn context_event(result: &serde_json::Value) -> Option<Event> {
    let last_call = result["usage"]["iterations"].as_array()?.last()?;
    let (model, model_usage) = result["modelUsage"].as_object()?.iter().next()?;
    let window = model_usage["contextWindow"].as_u64();
    let context = ContextUsage::from_usage(CliKind::Claude, model, last_call, window)?;

    serde_json::to_string(&context).ok().map(Event::Context)
}
