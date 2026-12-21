//! Parsing of text messages in native CLI JSONL transcripts.

use serde_json::Value;

/// A text message recovered from a CLI transcript.
#[derive(Debug, PartialEq, Eq)]
pub struct TranscriptMessage {
    pub role: String,
    pub text: String,
}

/// The format of the transcript being parsed.
#[derive(Debug, Clone, Copy)]
pub enum TranscriptFormat {
    Claude,
    Codex,
}

/// Extract user and assistant text messages, preserving their order.
///
/// # Errors
/// Returns an error if any nonempty line is not valid JSON.
pub fn parse_transcript(
    input: &str,
    format: TranscriptFormat,
) -> Result<Vec<TranscriptMessage>, serde_json::Error> {
    let mut messages = Vec::new();
    for line in input.lines().filter(|line| !line.trim().is_empty()) {
        let record: Value = serde_json::from_str(line)?;
        let message = match format {
            TranscriptFormat::Claude
                if matches!(record["type"].as_str(), Some("user" | "assistant")) =>
            {
                &record["message"]
            }
            TranscriptFormat::Codex
                if record["type"] == "response_item" && record["payload"]["type"] == "message" =>
            {
                &record["payload"]
            }
            _ => continue,
        };
        let Some(role @ ("user" | "assistant")) = message["role"].as_str() else {
            continue;
        };
        let content = &message["content"];
        let text = if let Some(text) = content.as_str() {
            text.to_owned()
        } else if let Some(blocks) = content.as_array() {
            blocks
                .iter()
                .filter_map(|block| match block["type"].as_str() {
                    Some("text" | "input_text" | "output_text") => block["text"].as_str(),
                    _ => None,
                })
                .collect::<Vec<_>>()
                .join("\n")
        } else {
            String::new()
        };
        if !text.is_empty() {
            messages.push(TranscriptMessage {
                role: role.to_owned(),
                text,
            });
        }
    }
    Ok(messages)
}

#[cfg(test)]
#[path = "../tests/unit/cli_transcript.rs"]
mod tests;

/// Finds a transcript whose metadata identifies both the session and workspace.
/// `root` is the CLI's projects or sessions directory.
///
/// # Errors
/// Returns an error for unsafe identifiers, ambiguous matches, or unreadable files.
pub fn read_session_transcript(
    root: &std::path::Path,
    workspace: &std::path::Path,
    session: &str,
    format: TranscriptFormat,
) -> Result<Option<Vec<TranscriptMessage>>, Box<dyn std::error::Error>> {
    use std::fs;
    if session.is_empty()
        || !session
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-')
    {
        return Err("invalid session identifier".into());
    }
    let mut directories = vec![root.to_path_buf()];
    let mut found = None;
    while let Some(directory) = directories.pop() {
        for entry in fs::read_dir(directory)? {
            let entry = entry?;
            let kind = entry.file_type()?;
            if kind.is_dir() {
                directories.push(entry.path());
                continue;
            }
            if !kind.is_file() {
                continue;
            }
            let name = entry.file_name();
            let name = name.to_string_lossy();
            let matches = match format {
                TranscriptFormat::Claude => name == format!("{session}.jsonl"),
                TranscriptFormat::Codex => {
                    name.starts_with("rollout-") && name.ends_with(&format!("-{session}.jsonl"))
                }
            };
            if !matches {
                continue;
            }
            let contents = fs::read_to_string(entry.path())?;
            let mut verified = false;
            for line in contents.lines().filter(|line| !line.trim().is_empty()) {
                let record: Value = serde_json::from_str(line)?;
                let (id, cwd) = match format {
                    TranscriptFormat::Claude => {
                        (record["sessionId"].as_str(), record["cwd"].as_str())
                    }
                    TranscriptFormat::Codex if record["type"] == "session_meta" => (
                        record["payload"]["id"].as_str(),
                        record["payload"]["cwd"].as_str(),
                    ),
                    TranscriptFormat::Codex => continue,
                };
                if id == Some(session)
                    && cwd.is_some_and(|cwd| std::path::Path::new(cwd) == workspace)
                {
                    verified = true;
                    break;
                }
            }
            if verified {
                if found.is_some() {
                    return Err("ambiguous session transcript".into());
                }
                found = Some(parse_transcript(&contents, format)?);
            }
        }
    }
    Ok(found)
}
