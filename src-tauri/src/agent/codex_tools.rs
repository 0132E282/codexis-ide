//! Converts Codex execution items into the chat's existing tool steps.

use super::Event;
use serde_json::{json, Value};

/// Match the existing Claude adapter's display limit.
const MAX_DETAIL_CHARS: usize = 2000;

fn bounded(text: &str) -> String {
    text.chars().take(MAX_DETAIL_CHARS).collect()
}

pub(super) fn events(value: &Value) -> Vec<Event> {
    let item = &value["item"];
    let Some(id) = item["id"].as_str().filter(|id| !id.is_empty()) else {
        return vec![Event::Activity(String::new())];
    };
    let kind = item["type"].as_str().unwrap_or_default();
    let (name, input) = match kind {
        "command_execution" => (
            "Bash".to_string(),
            item["command"].as_str().unwrap_or_default().to_string(),
        ),
        "file_change" => (
            "Edit".to_string(),
            item["changes"]
                .as_array()
                .map(|changes| {
                    changes
                        .iter()
                        .filter_map(|change| change["path"].as_str())
                        .collect::<Vec<_>>()
                        .join("\n")
                })
                .unwrap_or_default(),
        ),
        "mcp_tool_call" => (
            format!(
                "{} · {}",
                item["server"].as_str().unwrap_or("MCP"),
                item["tool"].as_str().unwrap_or("Tool")
            ),
            String::new(),
        ),
        "web_search" => (
            "WebSearch".to_string(),
            item["query"].as_str().unwrap_or_default().to_string(),
        ),
        _ => (
            item["tool"].as_str().unwrap_or(kind).to_string(),
            String::new(),
        ),
    };
    let mut events = vec![
        Event::Activity(String::new()),
        Event::Tool(
            json!({
                "id": id, "name": name, "description": "", "input": bounded(&input),
            })
            .to_string(),
        ),
    ];
    if value["type"] == "item.completed" {
        let error = item["status"] == "failed"
            || item["exit_code"].as_i64().is_some_and(|code| code != 0)
            || !item["error"].is_null();
        let reads_env = super::env_guard::tool_reads_env(&name, &json!({"command": input}));
        let output = if reads_env {
            "[hidden: .env content]".to_string()
        } else if kind == "command_execution" {
            bounded(item["aggregated_output"].as_str().unwrap_or_default())
        } else if kind == "file_change" {
            bounded(&input)
        } else {
            // Arbitrary MCP/dynamic results can contain credentials. Only the status is displayed.
            String::new()
        };
        events.push(Event::ToolResult(
            json!({"id": id, "output": output, "error": error}).to_string(),
        ));
    }
    events
}
