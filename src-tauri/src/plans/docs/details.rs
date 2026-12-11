//! Details.

use super::{
    checklist_mark, format_of, is_plan_name, key_of, plans_folder, read_index, read_plan,
    read_text, split_front_matter, text_field, PlanDoc, PlanFormat, PlanStatus, PLANS_FOLDER,
};
use crate::workspace::Workspace;
use serde::Serialize;
use serde_json::Value;

/// Most items of one section (requirements, tasks...) and blocks of a Markdown plan that the detail carries.
pub(super) const MAX_DETAIL_ITEMS: usize = 500;

/// A requirement, acceptance criterion or open question of a plan.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanItem {
    pub id: Option<String>,
    pub text: String,
    /// Where it comes from, which requirement it checks, or its default answer.
    pub note: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanTask {
    pub id: Option<String>,
    pub title: String,
    pub status: PlanStatus,
    pub raw_status: Option<String>,
    pub priority: Option<String>,
    /// Files the task says it changes.
    pub files: Vec<String>,
    /// What was done and how it was checked (the `result` field), when the task has one.
    pub result: Option<String>,
}

/// One block of a Markdown plan, ready for the front end to draw.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum MarkdownBlock {
    Heading { level: usize, text: String },
    Paragraph { text: String },
    Bullet { text: String },
    Checklist { text: String, checked: bool },
    Code { text: String },
}

/// Everything the detail view of one plan shows.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanDocDetail {
    #[serde(flatten)]
    pub summary: PlanDoc,
    pub requirements: Vec<PlanItem>,
    pub tasks: Vec<PlanTask>,
    pub acceptance_criteria: Vec<PlanItem>,
    pub open_questions: Vec<PlanItem>,
    /// The Markdown body (empty for a JSON plan).
    pub blocks: Vec<MarkdownBlock>,
}

/// Reads one plan of `docs/plans/` in full. `path` is the `path` of a card (`docs/plans/<name>`); anything else is refused with a fixed key.
pub fn read(workspace: &Workspace, path: &str) -> Result<PlanDocDetail, &'static str> {
    let name = path
        .strip_prefix(&format!("{PLANS_FOLDER}/"))
        .filter(|name| is_plan_name(name))
        .filter(|_| crate::workspace::normalise(path).as_deref() == Some(path))
        .ok_or("plan_docs.bad_path")?;
    let format = format_of(name).ok_or("plan_docs.bad_path")?;
    let (sandbox, folder) = plans_folder(workspace).ok_or("plan_docs.not_found")?;
    let (text, _) = read_text(&sandbox, &folder, name).ok_or("plan_docs.not_found")?;
    let has_markdown = format == PlanFormat::Json
        && sandbox
            .resolve(&folder.join(format!("{}.md", key_of(name))))
            .is_some();
    let index = read_index(&sandbox, &folder);
    let summary = read_plan(&sandbox, &folder, name, format, has_markdown, &index)
        .ok_or("plan_docs.unreadable")?;

    Ok(match format {
        PlanFormat::Json => json_detail(summary, &text).ok_or("plan_docs.unreadable")?,
        PlanFormat::Md => PlanDocDetail {
            summary,
            requirements: Vec::new(),
            tasks: Vec::new(),
            acceptance_criteria: Vec::new(),
            open_questions: Vec::new(),
            blocks: markdown_blocks(&text),
        },
    })
}

pub(super) fn json_detail(summary: PlanDoc, text: &str) -> Option<PlanDocDetail> {
    let root: Value = serde_json::from_str(text).ok()?;
    let content = root.get("content").filter(|content| content.is_object());
    let bodies: Vec<&Value> = std::iter::once(&root).chain(content).collect();
    let items = |key: &str| -> Vec<PlanItem> {
        bodies
            .iter()
            .find_map(|body| body.get(key).and_then(Value::as_array))
            .map(|list| {
                list.iter()
                    .filter_map(plan_item)
                    .take(MAX_DETAIL_ITEMS)
                    .collect()
            })
            .unwrap_or_default()
    };
    let mut task_values: Vec<&Value> = Vec::new();

    for body in &bodies {
        task_values.extend(
            body.get("tasks")
                .and_then(Value::as_array)
                .into_iter()
                .flatten(),
        );

        for group in body
            .get("groups")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
        {
            task_values.extend(
                group
                    .get("tasks")
                    .and_then(Value::as_array)
                    .into_iter()
                    .flatten(),
            );
        }
    }

    Some(PlanDocDetail {
        requirements: items("requirements"),
        acceptance_criteria: items("acceptanceCriteria"),
        open_questions: items("openQuestions"),
        tasks: task_values
            .into_iter()
            .map(plan_task)
            .take(MAX_DETAIL_ITEMS)
            .collect(),
        blocks: Vec::new(),
        summary,
    })
}

/// An entry written either as a plain string or as an object with `id` and a text field.
pub(super) fn plan_item(value: &Value) -> Option<PlanItem> {
    if let Some(text) = value.as_str() {
        let text = text.trim();

        return (!text.is_empty()).then(|| PlanItem {
            id: None,
            text: text.to_string(),
            note: None,
        });
    }

    let text = ["text", "question", "title", "description"]
        .iter()
        .find_map(|key| text_field(value, key))?;
    let note = ["source", "requirement", "default"]
        .iter()
        .find_map(|key| text_field(value, key));

    Some(PlanItem {
        id: text_field(value, "id"),
        text,
        note,
    })
}

pub(super) fn plan_task(value: &Value) -> PlanTask {
    let raw_status = text_field(value, "status");
    let files = value
        .get("filesToChange")
        .and_then(Value::as_array)
        .map(|list| {
            list.iter()
                .filter_map(|file| {
                    file.as_str()
                        .map(str::to_string)
                        .or_else(|| text_field(file, "path"))
                })
                .collect()
        })
        .unwrap_or_default();

    PlanTask {
        id: text_field(value, "id"),
        title: text_field(value, "title").unwrap_or_default(),
        status: raw_status
            .as_deref()
            .map_or(PlanStatus::Unknown, PlanStatus::from_word),
        raw_status,
        priority: text_field(value, "priority"),
        files,
        result: text_field(value, "result"),
    }
}

/// The Markdown body (front matter left out) as headings, paragraphs, list items, checklist items and code blocks.
pub(super) fn markdown_blocks(text: &str) -> Vec<MarkdownBlock> {
    let (_, body) = split_front_matter(text);
    let mut blocks = Vec::new();
    let mut paragraph: Vec<&str> = Vec::new();
    let mut code: Option<Vec<&str>> = None;

    pub(super) fn close(paragraph: &mut Vec<&str>, blocks: &mut Vec<MarkdownBlock>) {
        if !paragraph.is_empty() {
            blocks.push(MarkdownBlock::Paragraph {
                text: paragraph.join(" "),
            });
            paragraph.clear();
        }
    }

    for line in body.lines() {
        let trimmed = line.trim();

        if trimmed.starts_with("```") || trimmed.starts_with("~~~") {
            match code.take() {
                Some(lines) => blocks.push(MarkdownBlock::Code {
                    text: lines.join("\n"),
                }),
                None => {
                    close(&mut paragraph, &mut blocks);
                    code = Some(Vec::new());
                }
            }

            continue;
        }

        if let Some(lines) = code.as_mut() {
            lines.push(line);

            continue;
        }

        if trimmed.is_empty() {
            close(&mut paragraph, &mut blocks);
        } else if let Some(mark) = checklist_mark(trimmed) {
            close(&mut paragraph, &mut blocks);
            blocks.push(MarkdownBlock::Checklist {
                text: trimmed[5..].trim().to_string(),
                checked: mark,
            });
        } else if let Some(item) = trimmed
            .strip_prefix("- ")
            .or_else(|| trimmed.strip_prefix("* "))
        {
            close(&mut paragraph, &mut blocks);
            blocks.push(MarkdownBlock::Bullet {
                text: item.trim().to_string(),
            });
        } else if trimmed.starts_with('#') {
            close(&mut paragraph, &mut blocks);

            let level = trimmed.chars().take_while(|c| *c == '#').count();

            blocks.push(MarkdownBlock::Heading {
                level: level.min(6),
                text: trimmed[level..].trim().to_string(),
            });
        } else {
            paragraph.push(trimmed);
        }

        if blocks.len() >= MAX_DETAIL_ITEMS {
            break;
        }
    }

    close(&mut paragraph, &mut blocks);

    if let Some(lines) = code {
        blocks.push(MarkdownBlock::Code {
            text: lines.join("\n"),
        });
    }

    blocks
}
