//! Parsing.

use super::{Parsed, PlanStatus, MAX_DESCRIPTION_CHARS};
use serde_json::Value;
use std::collections::HashMap;

pub(super) fn text_field(value: &Value, key: &str) -> Option<String> {
    let text = value.get(key)?.as_str()?.trim();

    (!text.is_empty()).then(|| text.to_string())
}

pub(super) fn string_list(value: Option<&Value>) -> Vec<String> {
    value
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(Value::as_str)
                .map(|tag| tag.trim().to_string())
                .filter(|tag| !tag.is_empty())
                .collect()
        })
        .unwrap_or_default()
}

/// Reads a JSON plan: fields at the top, or inside a `content` object (some plans are wrapped that way, with the status under `content.meta`).
pub(super) fn parse_json(text: &str) -> Option<Parsed> {
    let root: Value = serde_json::from_str(text).ok()?;

    if !root.is_object() {
        return None;
    }

    let content = root.get("content").filter(|content| content.is_object());
    let bodies: Vec<&Value> = std::iter::once(&root).chain(content).collect();
    let meta = content.and_then(|content| content.get("meta"));
    let first = |key: &str| {
        bodies
            .iter()
            .chain(meta.iter())
            .find_map(|body| text_field(body, key))
    };
    let mut tags = Vec::new();

    for body in &bodies {
        if tags.is_empty() {
            tags = string_list(body.get("tags"));
        }
    }

    let mut statuses = Vec::new();

    for body in &bodies {
        collect_task_statuses(body, &mut statuses);
    }

    let is_done = |status: &String| PlanStatus::from_word(status) == PlanStatus::Done;

    Some(Parsed {
        title: first("title"),
        description: first("description"),
        tags,
        raw_status: first("status"),
        created_at: first("createdAt").or_else(|| first("created_at")),
        tasks_total: statuses.len(),
        tasks_done: statuses.iter().filter(|status| is_done(status)).count(),
        tasks_started: statuses
            .iter()
            .any(|status| PlanStatus::from_word(status) == PlanStatus::InProgress),
    })
}

/// The `status` of every task of a plan body: its `tasks`, and the `tasks` of each of its `groups`.
pub(super) fn collect_task_statuses(body: &Value, statuses: &mut Vec<String>) {
    let mut lists: Vec<&Value> = vec![];

    if let Some(tasks) = body.get("tasks") {
        lists.push(tasks);
    }

    if let Some(groups) = body.get("groups").and_then(Value::as_array) {
        lists.extend(groups.iter().filter_map(|group| group.get("tasks")));
    }

    for list in lists {
        for task in list.as_array().into_iter().flatten() {
            statuses.push(
                task.get("status")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string(),
            );
        }
    }
}

/// Reads a Markdown plan: simple front matter (`status:`, `tags:`, `title:`), the first `# ` heading, the first paragraph and the `- [x]` checklist.
pub(super) fn parse_markdown(text: &str) -> Parsed {
    let (front, body) = split_front_matter(text);
    let mut title = None;
    let mut description_lines: Vec<&str> = Vec::new();
    let mut in_fence = false;
    let mut total = 0;
    let mut done = 0;

    for line in body.lines() {
        let trimmed = line.trim();

        if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
            in_fence = !in_fence;

            continue;
        }

        if in_fence {
            continue;
        }

        if let Some(mark) = checklist_mark(trimmed) {
            total += 1;
            done += usize::from(mark);

            continue;
        }

        if title.is_none() {
            if let Some(heading) = trimmed.strip_prefix("# ") {
                title = Some(heading.trim().to_string());
            }

            continue;
        }

        // * The description is the first paragraph after the title.
        if trimmed.is_empty() {
            if !description_lines.is_empty() {
                // * Keep scanning for the checklist, but the paragraph is closed.
                description_lines.push("");
            }
        } else if !description_lines.contains(&"") && is_prose(trimmed) {
            description_lines.push(trimmed);
        } else if description_lines.is_empty() {
            // * A list, table or heading before any prose: no description from here.
            description_lines.push("");
        }
    }

    let description: String = description_lines
        .iter()
        .take_while(|line| !line.is_empty())
        .copied()
        .collect::<Vec<_>>()
        .join(" ");
    let status_word = front.get("status").cloned();

    Parsed {
        title: front
            .get("title")
            .cloned()
            .filter(|title| !title.is_empty())
            .or(title.filter(|title| !title.is_empty())),
        description: (!description.is_empty()).then(|| truncate(&description)),
        tags: front
            .get("tags")
            .map(|tags| parse_tags(tags))
            .unwrap_or_default(),
        raw_status: status_word.filter(|word| !word.is_empty()),
        created_at: front
            .get("createdAt")
            .or_else(|| front.get("created_at"))
            .or_else(|| front.get("date"))
            .cloned()
            .filter(|date| !date.is_empty()),
        tasks_total: total,
        tasks_done: done,
        tasks_started: false,
    }
}

/// `Some(true)` for `- [x]`, `Some(false)` for `- [ ]`, none for any other line.
pub(super) fn checklist_mark(line: &str) -> Option<bool> {
    let rest = line
        .strip_prefix("- ")
        .or_else(|| line.strip_prefix("* "))?;

    match rest.get(..3)? {
        "[x]" | "[X]" => Some(true),
        "[ ]" => Some(false),
        _ => None,
    }
}

/// A line of running text (not a heading, list item, table row, quote or HTML).
pub(super) fn is_prose(line: &str) -> bool {
    !line.starts_with(['#', '-', '*', '|', '>', '<', '!', '+'])
        && !line
            .chars()
            .next()
            .is_some_and(|first| first.is_ascii_digit())
}

pub(super) fn truncate(text: &str) -> String {
    if text.chars().count() <= MAX_DESCRIPTION_CHARS {
        return text.to_string();
    }

    let cut: String = text.chars().take(MAX_DESCRIPTION_CHARS).collect();

    format!("{}...", cut.trim_end())
}

/// Splits `---` front matter off a Markdown text: `key: value` lines (values unquoted; `- item` lines under a key join into a list) and the rest.
pub(super) fn split_front_matter(text: &str) -> (HashMap<String, String>, &str) {
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let Some(rest) = text
        .strip_prefix("---\n")
        .or_else(|| text.strip_prefix("---\r\n"))
    else {
        return (HashMap::new(), text);
    };
    let mut fields: HashMap<String, String> = HashMap::new();
    let mut last_key: Option<String> = None;
    let mut consumed = 0;

    for line in rest.split_inclusive('\n') {
        consumed += line.len();

        let trimmed = line.trim();

        if trimmed == "---" {
            return (fields, &rest[consumed..]);
        }

        if let Some(item) = trimmed.strip_prefix("- ") {
            if let Some(entry) = last_key.as_ref().and_then(|key| fields.get_mut(key)) {
                if !entry.is_empty() {
                    entry.push(',');
                }

                entry.push_str(item.trim());
            }

            continue;
        }

        if let Some((key, value)) = trimmed.split_once(':') {
            let key = key.trim().to_string();

            fields.insert(key.clone(), unquote(value.trim()).to_string());
            last_key = Some(key);
        }
    }

    // * No closing line: it was not front matter after all.
    (HashMap::new(), text)
}

pub(super) fn unquote(value: &str) -> &str {
    value
        .strip_prefix('"')
        .and_then(|rest| rest.strip_suffix('"'))
        .or_else(|| {
            value
                .strip_prefix('\'')
                .and_then(|rest| rest.strip_suffix('\''))
        })
        .unwrap_or(value)
}

/// `[a, b]`, `a, b` or the joined `- item` lines.
pub(super) fn parse_tags(text: &str) -> Vec<String> {
    text.trim_matches(['[', ']'])
        .split(',')
        .map(|tag| unquote(tag.trim()).to_string())
        .filter(|tag| !tag.is_empty())
        .collect()
}
