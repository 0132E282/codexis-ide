//! Metadata.

use super::{Base, HookEntry, Listing, McpServer, Scope, ToolEntry, MAX_EXCERPT_CHARS};
use serde_json::Value;
use std::path::Path;

#[derive(Default)]
pub(super) struct Meta {
    pub(super) name: Option<String>,
    pub(super) description: Option<String>,
    pub(super) model: Option<String>,
    pub(super) tools: Option<String>,
}

pub(super) fn unquote(value: &str) -> String {
    let value = value.trim();

    for quote in ['"', '\''] {
        if let Some(inner) = value
            .strip_prefix(quote)
            .and_then(|v| v.strip_suffix(quote))
        {
            return inner.to_owned();
        }
    }

    value.to_owned()
}

/// Reads the `---` block at the top of a Markdown file: plain values, folded/literal blocks (`>`, `|`) and `- item` lists.
pub(super) fn front_matter(text: &str) -> Meta {
    let mut meta = Meta::default();
    let mut lines = text.lines();

    if lines.next().map(str::trim) != Some("---") {
        return meta;
    }

    let block: Vec<&str> = lines.take_while(|line| line.trim() != "---").collect();
    let mut index = 0;

    while index < block.len() {
        let line = block[index];
        index += 1;

        let Some((key, value)) = line
            .split_once(':')
            .filter(|_| !line.starts_with([' ', '\t']))
        else {
            continue;
        };
        let mut value = value.trim().to_owned();
        let continuation = matches!(value.as_str(), "" | ">" | "|" | ">-" | "|-");

        if continuation {
            let mut parts = Vec::new();

            while index < block.len()
                && (block[index].starts_with([' ', '\t', '-']) || block[index].trim().is_empty())
            {
                let part = block[index].trim().trim_start_matches("- ");

                if !part.is_empty() {
                    parts.push(unquote(part));
                }

                index += 1;
            }

            value = parts.join(if value.is_empty() { ", " } else { " " });
        } else {
            value = unquote(&value);
        }

        match key.trim() {
            "name" => meta.name = Some(value),
            "description" => meta.description = Some(value),
            "model" => meta.model = Some(value),
            "tools" | "allowed-tools" => meta.tools = Some(value),
            _ => {}
        }
    }

    meta
}

/// `key = "value"` lines at the top level of a TOML file (Codex agents).
pub(super) fn toml_meta(text: &str) -> Meta {
    let mut meta = Meta::default();

    for line in text.lines() {
        let line = line.trim();

        if line.starts_with('[') {
            break;
        }

        let Some((key, value)) = line.split_once('=') else {
            continue;
        };
        let value = unquote(value);

        match key.trim() {
            "name" => meta.name = Some(value),
            "description" => meta.description = Some(value),
            "model" => meta.model = Some(value),
            _ => {}
        }
    }

    meta
}

pub(super) fn entry(base: &Base, path: &Path, fallback_name: &str, meta: Meta) -> ToolEntry {
    ToolEntry {
        name: meta
            .name
            .filter(|name| !name.is_empty())
            .unwrap_or_else(|| fallback_name.to_owned()),
        description: meta.description.unwrap_or_default(),
        model: meta.model.filter(|model| !model.is_empty()),
        tools: meta.tools.filter(|tools| !tools.is_empty()),
        scope: base.scope,
        path: base.display(path),
        relative_path: base.relative(path),
    }
}

pub(super) fn stem(path: &Path) -> String {
    path.file_stem()
        .map_or_else(String::new, |stem| stem.to_string_lossy().into_owned())
}

pub(super) fn collect<T>(
    listing: &mut Listing<T>,
    read: Result<Option<String>, String>,
    build: impl FnOnce(String) -> Vec<T>,
) {
    match read {
        Ok(Some(text)) => listing.items.extend(build(text)),
        Ok(None) => {}
        Err(warning) => listing.warnings.push(warning),
    }
}

// ---------- skills / agents ----------

// ---------- rules ----------

/// First lines of a Markdown file (after its front matter), cut to a short excerpt.
pub(super) fn excerpt(text: &str) -> String {
    let mut lines = text.lines().peekable();

    if lines.peek().map(|line| line.trim()) == Some("---") {
        lines.next();
        lines
            .by_ref()
            .take_while(|line| line.trim() != "---")
            .for_each(drop);
    }

    let joined = lines
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .take(4)
        .collect::<Vec<_>>()
        .join(" ");

    if joined.chars().count() > MAX_EXCERPT_CHARS {
        let cut: String = joined.chars().take(MAX_EXCERPT_CHARS).collect();

        format!("{cut}…")
    } else {
        joined
    }
}

// ---------- MCP ----------

/// Drops credentials (`user:pass@`), query and fragment from a URL.
pub(super) fn clean_url(url: &str) -> String {
    let without_tail = url.split(['?', '#']).next().unwrap_or_default();

    match without_tail.split_once("://") {
        Some((scheme, rest)) => {
            let host = rest.rsplit_once('@').map_or(rest, |(_, host)| host);

            format!("{scheme}://{host}")
        }
        None => without_tail.to_owned(),
    }
}

pub(super) fn mcp_from_json(servers: &Value, scope: Scope, path: &str, items: &mut Vec<McpServer>) {
    let Some(servers) = servers.as_object() else {
        return;
    };

    for (name, server) in servers {
        let text = |key: &str| server.get(key).and_then(Value::as_str);
        let (kind, target) = match (text("command"), text("url")) {
            (Some(command), _) => (text("type").unwrap_or("stdio"), command.to_owned()),
            (None, Some(url)) => (text("type").unwrap_or("http"), clean_url(url)),
            (None, None) => (text("type").unwrap_or("?"), String::new()),
        };

        items.push(McpServer {
            name: name.clone(),
            kind: kind.to_owned(),
            target,
            scope,
            path: path.to_owned(),
        });
    }
}

/// `[mcp_servers.NAME]` tables of a Codex `config.toml`: only the `command` / `url` keys, never env or headers.
pub(super) fn mcp_from_toml(text: &str, path: &str, items: &mut Vec<McpServer>) {
    let mut current: Option<usize> = None;

    for line in text.lines() {
        let line = line.trim();

        if let Some(header) = line
            .strip_prefix('[')
            .and_then(|rest| rest.strip_suffix(']'))
        {
            current = header
                .strip_prefix("mcp_servers.")
                .filter(|name| !name.contains('.'))
                .map(|name| {
                    items.push(McpServer {
                        name: unquote(name),
                        kind: "stdio".to_owned(),
                        target: String::new(),
                        scope: Scope::Machine,
                        path: path.to_owned(),
                    });

                    items.len() - 1
                });
            continue;
        }

        let (Some(index), Some((key, value))) = (current, line.split_once('=')) else {
            continue;
        };

        match key.trim() {
            "command" => items[index].target = unquote(value),
            "url" => {
                items[index].kind = "http".to_owned();
                items[index].target = clean_url(&unquote(value));
            }
            _ => {}
        }
    }
}

/// A readable file that is not valid JSON deserves a visible warning rather than an empty list.
pub(super) fn json_parse_warning(base: &Base, path: &Path, limit: u64) -> Option<String> {
    let text = base.read(path, limit).ok().flatten()?;

    serde_json::from_str::<Value>(&text)
        .is_err()
        .then(|| format!("tools.invalid_json|{}", base.display(path)))
}

// ---------- hooks ----------

pub(super) fn hooks_from_json(value: &Value, base: &Base, path: &str, items: &mut Vec<HookEntry>) {
    let Some(events) = value.get("hooks").and_then(Value::as_object) else {
        return;
    };

    for (event, groups) in events {
        for group in groups.as_array().into_iter().flatten() {
            let matcher = group.get("matcher").and_then(Value::as_str).unwrap_or("*");

            for hook in group
                .get("hooks")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
            {
                let text = |key: &str| hook.get(key).and_then(Value::as_str).unwrap_or_default();

                items.push(HookEntry {
                    event: event.clone(),
                    matcher: matcher.to_owned(),
                    kind: if text("type").is_empty() {
                        "command"
                    } else {
                        text("type")
                    }
                    .to_owned(),
                    command: if text("command").is_empty() {
                        text("prompt")
                    } else {
                        text("command")
                    }
                    .to_owned(),
                    scope: base.scope,
                    path: path.to_owned(),
                });
            }
        }
    }
}
