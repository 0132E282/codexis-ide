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
