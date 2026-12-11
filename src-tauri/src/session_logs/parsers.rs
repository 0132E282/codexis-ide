//! Parsers.

use super::{LogRecord, SECONDS_PER_DAY, SYNTHETIC_MODEL};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::io::{self, BufRead};

/// Unix seconds of an RFC 3339 time such as `2026-11-17T07:22:14.620Z` or `2026-11-17T14:22:14+07:00`.
pub fn parse_timestamp(text: &str) -> Option<i64> {
    let bytes = text.as_bytes();
    let number = |range: std::ops::Range<usize>| -> Option<i64> {
        let part = text.get(range)?;

        part.bytes()
            .all(|byte| byte.is_ascii_digit())
            .then(|| part.parse().ok())
            .flatten()
    };

    if bytes.len() < 19 || bytes[4] != b'-' || bytes[7] != b'-' || bytes[10] != b'T' {
        return None;
    }

    let year = number(0..4)?;
    let month = number(5..7)?;
    let day = number(8..10)?;
    let hour = number(11..13)?;
    let minute = number(14..16)?;
    let second = number(17..19)?;

    if !(1..=12).contains(&month) || !(1..=31).contains(&day) || hour > 23 || minute > 59 {
        return None;
    }

    let mut rest = &text[19..];

    if let Some(fraction) = rest.strip_prefix('.') {
        let digits = fraction.bytes().take_while(u8::is_ascii_digit).count();
        rest = &fraction[digits..];
    }

    let offset = match rest {
        "Z" | "z" => 0,
        _ => {
            let sign = match rest.as_bytes().first()? {
                b'+' => 1,
                b'-' => -1,
                _ => return None,
            };
            let hours: i64 = rest.get(1..3)?.parse().ok()?;
            let minutes: i64 = rest.get(4..6)?.parse().ok()?;

            sign * (hours * 3_600 + minutes * 60)
        }
    };

    let timestamp =
        days_from_civil(year, month, day) * SECONDS_PER_DAY + hour * 3_600 + minute * 60 + second
            - offset;

    // * Times before 1970 are not real log times, and would break the day grouping.
    (timestamp > 0).then_some(timestamp)
}

/// Days since 1970-01-01 of a proleptic Gregorian date (Howard Hinnant's algorithm).
pub(super) fn days_from_civil(year: i64, month: i64, day: i64) -> i64 {
    let year = if month <= 2 { year - 1 } else { year };
    let era = year.div_euclid(400);
    let year_of_era = year - era * 400;
    let shifted_month = (month + 9) % 12;
    let day_of_year = (153 * shifted_month + 2) / 5 + day - 1;
    let day_of_era = year_of_era * 365 + year_of_era / 4 - year_of_era / 100 + day_of_year;

    era * 146_097 + day_of_era - 719_468
}

/// A stable 64-bit key of the parts that name one request.
pub(super) fn record_key(parts: &[&str]) -> i64 {
    let mut hasher = Sha256::new();

    for part in parts {
        hasher.update(part.as_bytes());
        hasher.update([0]);
    }

    let digest = hasher.finalize();
    let mut first = [0_u8; 8];

    first.copy_from_slice(&digest[..8]);

    i64::from_le_bytes(first)
}

/// Last segment of a folder path, the name the statistics show for a workspace.
pub(super) fn workspace_name(cwd: &str) -> Option<String> {
    cwd.trim_end_matches(['/', '\\'])
        .rsplit(['/', '\\'])
        .next()
        .filter(|name| !name.is_empty())
        .map(str::to_string)
}

#[derive(Deserialize)]
pub(super) struct ClaudeLine {
    #[serde(rename = "type")]
    kind: Option<String>,
    timestamp: Option<String>,
    cwd: Option<String>,
    #[serde(rename = "requestId")]
    request_id: Option<String>,
    uuid: Option<String>,
    message: Option<ClaudeMessage>,
}

#[derive(Deserialize)]
pub(super) struct ClaudeMessage {
    id: Option<String>,
    model: Option<String>,
    usage: Option<ClaudeUsage>,
}

#[derive(Deserialize, Default)]
#[serde(default)]
pub(super) struct ClaudeUsage {
    input_tokens: i64,
    output_tokens: i64,
    cache_creation_input_tokens: i64,
    cache_read_input_tokens: i64,
}

/// Reads each line of `reader`, handing the ones that may hold a record to `handle`; a line that is not UTF-8 is skipped.
pub(super) fn for_each_line(
    mut reader: impl BufRead,
    mut handle: impl FnMut(&str),
) -> io::Result<()> {
    let mut buffer = Vec::new();

    loop {
        buffer.clear();

        if reader.read_until(b'\n', &mut buffer)? == 0 {
            return Ok(());
        }

        if let Ok(line) = std::str::from_utf8(&buffer) {
            handle(line.trim_end());
        }
    }
}

/// Assistant messages of a Claude Code session log. A message is logged once per content block with the same usage, so the lines of one message id and request id give one record.
///
/// # Errors
/// Fails when the reader fails; lines that are not JSON or carry no usage are skipped.
pub fn parse_claude(reader: impl BufRead) -> io::Result<Vec<LogRecord>> {
    let mut records: HashMap<i64, LogRecord> = HashMap::new();

    for_each_line(reader, |line| {
        if !line.contains("\"assistant\"") || !line.contains("\"usage\"") {
            return;
        }

        let Ok(parsed) = serde_json::from_str::<ClaudeLine>(line) else {
            return;
        };

        if parsed.kind.as_deref() != Some("assistant") {
            return;
        }

        let Some(message) = parsed.message else {
            return;
        };
        let Some(usage) = message.usage else {
            return;
        };

        if message.model.as_deref() == Some(SYNTHETIC_MODEL) {
            return;
        }

        let Some(timestamp) = parsed.timestamp.as_deref().and_then(parse_timestamp) else {
            return;
        };
        let key = match (&message.id, &parsed.request_id, &parsed.uuid) {
            (Some(id), request, _) => record_key(&["claude", id, request.as_deref().unwrap_or("")]),
            (None, _, Some(uuid)) => record_key(&["claude-line", uuid]),
            (None, _, None) => return,
        };
        let record = LogRecord {
            key,
            timestamp,
            model: message.model,
            workspace: parsed.cwd.as_deref().and_then(workspace_name),
            input_tokens: usage.input_tokens.max(0),
            cache_write_tokens: usage.cache_creation_input_tokens.max(0),
            cache_read_tokens: usage.cache_read_input_tokens.max(0),
            output_tokens: usage.output_tokens.max(0),
        };

        if record.input_tokens
            + record.cache_write_tokens
            + record.cache_read_tokens
            + record.output_tokens
            == 0
        {
            return;
        }

        records
            .entry(key)
            .and_modify(|kept| {
                // * The streamed lines of one message carry the same usage; the largest is the final one.
                kept.timestamp = kept.timestamp.min(record.timestamp);
                kept.input_tokens = kept.input_tokens.max(record.input_tokens);
                kept.cache_write_tokens = kept.cache_write_tokens.max(record.cache_write_tokens);
                kept.cache_read_tokens = kept.cache_read_tokens.max(record.cache_read_tokens);
                kept.output_tokens = kept.output_tokens.max(record.output_tokens);
            })
            .or_insert(record);
    })?;

    let mut list: Vec<LogRecord> = records.into_values().collect();

    list.sort_by_key(|record| (record.timestamp, record.key));

    Ok(list)
}

#[derive(Deserialize)]
pub(super) struct CodexLine {
    #[serde(rename = "type")]
    kind: Option<String>,
    timestamp: Option<String>,
    payload: Option<serde_json::Value>,
}

#[derive(Deserialize, Default, Clone, Copy)]
#[serde(default)]
pub(super) struct CodexTokens {
    input_tokens: i64,
    cached_input_tokens: i64,
    cache_write_input_tokens: i64,
    output_tokens: i64,
    total_tokens: i64,
}

/// Model requests of a Codex session log, one per `token_count` event.
///
/// Each event carries the running total of the session and the usage of the last request (`last_token_usage`). The request is keyed by the running total: a forked session copies the events of its parent with the same totals, and an event written twice repeats them, so both are counted once.
/// Codex counts cached tokens inside `input_tokens` and reasoning inside `output_tokens`; the cached part is taken out of the input here.
///
/// # Errors
/// Fails when the reader fails; lines that are not JSON are skipped.
pub fn parse_codex(reader: impl BufRead) -> io::Result<Vec<LogRecord>> {
    let mut records: HashMap<i64, LogRecord> = HashMap::new();
    let mut model: Option<String> = None;
    let mut workspace: Option<String> = None;

    for_each_line(reader, |line| {
        // * The event type sits near the start of each line; the long lines (messages, tool output) are skipped unread.
        let head = line.get(..line.len().min(256)).unwrap_or(line);

        if !(head.contains("\"token_count\"")
            || head.contains("\"turn_context\"")
            || head.contains("\"session_meta\""))
        {
            return;
        }

        let Ok(parsed) = serde_json::from_str::<CodexLine>(line) else {
            return;
        };
        let Some(payload) = parsed.payload else {
            return;
        };

        match parsed.kind.as_deref() {
            Some("session_meta") | Some("turn_context") => {
                if let Some(name) = payload
                    .get("cwd")
                    .and_then(serde_json::Value::as_str)
                    .and_then(workspace_name)
                {
                    workspace = Some(name);
                }

                if let Some(name) = payload.get("model").and_then(serde_json::Value::as_str) {
                    model = Some(name.to_string());
                }
            }
            Some("event_msg")
                if payload.get("type").and_then(serde_json::Value::as_str)
                    == Some("token_count") =>
            {
                let Some(info) = payload.get("info").filter(|info| !info.is_null()) else {
                    return;
                };
                let tokens = |name: &str| {
                    info.get(name)
                        .and_then(|value| CodexTokens::deserialize(value).ok())
                };
                let (Some(total), Some(last)) =
                    (tokens("total_token_usage"), tokens("last_token_usage"))
                else {
                    return;
                };
                let Some(timestamp) = parsed.timestamp.as_deref().and_then(parse_timestamp) else {
                    return;
                };
                let cached = last.cached_input_tokens.clamp(0, last.input_tokens.max(0));
                let record = LogRecord {
                    key: record_key(&[
                        "codex",
                        &total.input_tokens.to_string(),
                        &total.cached_input_tokens.to_string(),
                        &total.output_tokens.to_string(),
                        &total.total_tokens.to_string(),
                    ]),
                    timestamp,
                    model: model.clone(),
                    workspace: workspace.clone(),
                    input_tokens: (last.input_tokens - cached).max(0),
                    cache_write_tokens: last.cache_write_input_tokens.max(0),
                    cache_read_tokens: cached,
                    output_tokens: last.output_tokens.max(0),
                };

                if record.input_tokens + record.cache_read_tokens + record.output_tokens == 0 {
                    return;
                }

                records.entry(record.key).or_insert(record);
            }
            _ => {}
        }
    })?;

    let mut list: Vec<LogRecord> = records.into_values().collect();

    list.sort_by_key(|record| (record.timestamp, record.key));

    Ok(list)
}
