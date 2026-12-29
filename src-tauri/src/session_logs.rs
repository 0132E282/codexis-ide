//! Real token counts of Claude Code and Codex, read from the session logs the CLIs write on this machine.
//!
//! The logs are only read, never written: `~/.claude/projects/**/*.jsonl` (assistant messages with `message.usage`) and `~/.codex/sessions/**/*.jsonl` (`token_count` events), plus the folders of the extra accounts (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`).
//! What each file holds is kept in a cache database of its own, keyed by path, size and modification time, so only new or changed files are read again.
//! The same message can sit in several files (a resumed Claude session, a forked Codex one): every record carries a key, and a key is counted once.

use crate::migrations;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{self, BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::UNIX_EPOCH;
use tauri::Manager;

/// Name of the cache file in the app data folder; it holds counts only, and can be deleted at any time.
const CACHE_FILE_NAME: &str = "session-log-cache.db";
const READ_FAILED: &str = "session_logs.read_failed";
/// Largest UTC offset of a time zone, in minutes.
const MAX_OFFSET_MINUTES: i64 = 14 * 60;
const SECONDS_PER_DAY: i64 = 86_400;
/// Model name Claude Code writes on messages it makes itself, with no request behind them.
const SYNTHETIC_MODEL: &str = "<synthetic>";

/// The CLI a log folder belongs to.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LogCli {
    Claude,
    Codex,
}

impl LogCli {
    fn name(self) -> &'static str {
        match self {
            Self::Claude => "claude",
            Self::Codex => "codex",
        }
    }
}

/// A folder of session logs and the CLI that writes them.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LogSource {
    pub cli: LogCli,
    pub root: PathBuf,
}

/// Tokens of one model request, read from a log line.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LogRecord {
    /// Same request, same key, whichever file it was read from.
    pub key: i64,
    /// Unix seconds.
    pub timestamp: i64,
    pub model: Option<String>,
    /// Last segment of the folder the CLI ran in.
    pub workspace: Option<String>,
    /// Input tokens that were neither written to nor read from the prompt cache.
    pub input_tokens: i64,
    pub cache_write_tokens: i64,
    pub cache_read_tokens: i64,
    pub output_tokens: i64,
}

/// Tokens of one CLI, model and workspace on one local day.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionLogUsage {
    /// Days since 1970-01-01 in the caller's time zone.
    pub day: i64,
    pub cli: String,
    pub model: Option<String>,
    pub workspace: Option<String>,
    pub input_tokens: i64,
    pub cache_write_tokens: i64,
    pub cache_read_tokens: i64,
    pub output_tokens: i64,
    /// Model requests counted.
    pub requests: i64,
}

/// What one refresh did, for the tests and the timing check.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub struct RefreshSummary {
    pub parsed: usize,
    pub unchanged: usize,
    pub removed: usize,
}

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
fn days_from_civil(year: i64, month: i64, day: i64) -> i64 {
    let year = if month <= 2 { year - 1 } else { year };
    let era = year.div_euclid(400);
    let year_of_era = year - era * 400;
    let shifted_month = (month + 9) % 12;
    let day_of_year = (153 * shifted_month + 2) / 5 + day - 1;
    let day_of_era = year_of_era * 365 + year_of_era / 4 - year_of_era / 100 + day_of_year;

    era * 146_097 + day_of_era - 719_468
}

/// A stable 64-bit key of the parts that name one request.
fn record_key(parts: &[&str]) -> i64 {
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
fn workspace_name(cwd: &str) -> Option<String> {
    cwd.trim_end_matches(['/', '\\'])
        .rsplit(['/', '\\'])
        .next()
        .filter(|name| !name.is_empty())
        .map(str::to_string)
}

#[derive(Deserialize)]
struct ClaudeLine {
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
struct ClaudeMessage {
    id: Option<String>,
    model: Option<String>,
    usage: Option<ClaudeUsage>,
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct ClaudeUsage {
    input_tokens: i64,
    output_tokens: i64,
    cache_creation_input_tokens: i64,
    cache_read_input_tokens: i64,
}

/// Reads each line of `reader`, handing the ones that may hold a record to `handle`; a line that is not UTF-8 is skipped.
fn for_each_line(mut reader: impl BufRead, mut handle: impl FnMut(&str)) -> io::Result<()> {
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
struct CodexLine {
    #[serde(rename = "type")]
    kind: Option<String>,
    timestamp: Option<String>,
    payload: Option<serde_json::Value>,
}

#[derive(Deserialize, Default, Clone, Copy)]
#[serde(default)]
struct CodexTokens {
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

/// Every `.jsonl` file under `root`; symbolic links are not followed, and an unreadable folder is skipped.
fn collect_log_files(root: &Path, files: &mut Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(root) else {
        return;
    };

    for entry in entries.flatten() {
        let Ok(kind) = entry.file_type() else {
            continue;
        };
        let path = entry.path();

        if kind.is_dir() {
            collect_log_files(&path, files);
        } else if kind.is_file()
            && path
                .extension()
                .is_some_and(|extension| extension == "jsonl")
        {
            files.push(path);
        }
    }
}

/// Size and modification time (nanoseconds) of a file, the cache's sign that it changed.
fn file_stamp(path: &Path) -> Option<(i64, i64)> {
    let metadata = fs::metadata(path).ok()?;
    let modified = metadata
        .modified()
        .ok()?
        .duration_since(UNIX_EPOCH)
        .ok()
        .and_then(|elapsed| i64::try_from(elapsed.as_nanos()).ok())?;

    Some((i64::try_from(metadata.len()).ok()?, modified))
}

fn parse_file(cli: LogCli, path: &Path) -> io::Result<Vec<LogRecord>> {
    let reader = BufReader::with_capacity(1 << 20, File::open(path)?);

    match cli {
        LogCli::Claude => parse_claude(reader),
        LogCli::Codex => parse_codex(reader),
    }
}

struct Pending {
    cli: LogCli,
    path: PathBuf,
    stamp: (i64, i64),
}

/// Reads the files of `pending` on a few threads at once; a file that cannot be read gives no records and is tried again next time.
fn parse_all(pending: Vec<Pending>) -> Vec<(Pending, Option<Vec<LogRecord>>)> {
    let threads = std::thread::available_parallelism()
        .map_or(2, std::num::NonZeroUsize::get)
        .clamp(1, 8);
    let queue = Mutex::new(pending.into_iter());
    let results = Mutex::new(Vec::new());

    std::thread::scope(|scope| {
        for _ in 0..threads {
            scope.spawn(|| loop {
                let next = queue.lock().ok().and_then(|mut queue| queue.next());
                let Some(file) = next else {
                    return;
                };
                let records = parse_file(file.cli, &file.path).ok();

                if let Ok(mut results) = results.lock() {
                    results.push((file, records));
                }
            });
        }
    });

    results.into_inner().unwrap_or_default()
}

/// The cache of what each session log holds.
pub struct SessionLogCache {
    connection: Mutex<Connection>,
}

impl SessionLogCache {
    /// # Errors
    /// Fails when the tables cannot be created.
    pub fn new(connection: Connection) -> rusqlite::Result<Self> {
        connection.execute_batch(migrations::CREATE_SESSION_LOG_CACHE_TABLES)?;

        Ok(Self {
            connection: Mutex::new(connection),
        })
    }

    /// Reads the files of `sources` that are new or changed since the last refresh, and forgets the ones that are gone.
    ///
    /// # Errors
    /// Fails when the cache cannot be read or written.
    pub fn refresh(&self, sources: &[LogSource]) -> Result<RefreshSummary, &'static str> {
        let mut found: Vec<(LogCli, PathBuf)> = Vec::new();

        for source in sources {
            let mut files = Vec::new();

            collect_log_files(&source.root, &mut files);
            found.extend(files.into_iter().map(|path| (source.cli, path)));
        }

        let mut connection = self.connection.lock().map_err(|_| READ_FAILED)?;
        let cached: HashMap<String, (i64, i64, i64)> = {
            let mut statement = connection
                .prepare("SELECT path, id, size, modified FROM session_log_files")
                .map_err(|_| READ_FAILED)?;
            let rows = statement
                .query_map([], |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        (row.get(1)?, row.get(2)?, row.get(3)?),
                    ))
                })
                .map_err(|_| READ_FAILED)?;

            rows.collect::<Result<_, _>>().map_err(|_| READ_FAILED)?
        };
        let mut summary = RefreshSummary::default();
        let mut pending = Vec::new();
        let mut seen = std::collections::HashSet::new();

        for (cli, path) in found {
            let key = path.to_string_lossy().into_owned();

            if !seen.insert(key.clone()) {
                continue;
            }

            let Some(stamp) = file_stamp(&path) else {
                continue;
            };

            match cached.get(&key) {
                Some(&(_, size, modified)) if (size, modified) == stamp => summary.unchanged += 1,
                _ => pending.push(Pending { cli, path, stamp }),
            }
        }

        let parsed = parse_all(pending);
        let transaction = connection.transaction().map_err(|_| READ_FAILED)?;

        for (path, &(id, _, _)) in &cached {
            if !seen.contains(path) {
                transaction
                    .execute("DELETE FROM session_log_records WHERE file_id = ?1", [id])
                    .and_then(|_| {
                        transaction.execute("DELETE FROM session_log_files WHERE id = ?1", [id])
                    })
                    .map_err(|_| READ_FAILED)?;
                summary.removed += 1;
            }
        }

        for (file, records) in parsed {
            let Some(records) = records else {
                continue;
            };
            let path = file.path.to_string_lossy().into_owned();

            write_file(&transaction, file.cli, &path, file.stamp, &records)
                .map_err(|_| READ_FAILED)?;
            summary.parsed += 1;
        }

        transaction.commit().map_err(|_| READ_FAILED)?;

        Ok(summary)
    }

    /// Tokens by local day, CLI, model and workspace, each request counted once however many files hold it.
    ///
    /// # Errors
    /// Fails on an impossible offset or when the cache cannot be read.
    pub fn daily(&self, utc_offset_minutes: i64) -> Result<Vec<SessionLogUsage>, &'static str> {
        if utc_offset_minutes.abs() > MAX_OFFSET_MINUTES {
            return Err(READ_FAILED);
        }

        let connection = self.connection.lock().map_err(|_| READ_FAILED)?;
        let mut statement = connection
            .prepare(
                "WITH unique_records AS (
                    SELECT MAX(cli) AS cli, MIN(timestamp) AS timestamp, MAX(model) AS model,
                        MAX(workspace) AS workspace, MAX(input_tokens) AS input_tokens,
                        MAX(cache_write_tokens) AS cache_write_tokens,
                        MAX(cache_read_tokens) AS cache_read_tokens, MAX(output_tokens) AS output_tokens
                    FROM session_log_records GROUP BY record_key
                )
                SELECT (timestamp + ?1 * 60) / 86400 AS day, cli, model, workspace,
                    SUM(input_tokens), SUM(cache_write_tokens), SUM(cache_read_tokens),
                    SUM(output_tokens), COUNT(*)
                FROM unique_records
                GROUP BY day, cli, model, workspace",
            )
            .map_err(|_| READ_FAILED)?;
        let rows = statement
            .query_map([utc_offset_minutes], |row| {
                Ok(SessionLogUsage {
                    day: row.get(0)?,
                    cli: row.get(1)?,
                    model: row.get(2)?,
                    workspace: row.get(3)?,
                    input_tokens: row.get(4)?,
                    cache_write_tokens: row.get(5)?,
                    cache_read_tokens: row.get(6)?,
                    output_tokens: row.get(7)?,
                    requests: row.get(8)?,
                })
            })
            .map_err(|_| READ_FAILED)?;
        let mut usage: Vec<SessionLogUsage> =
            rows.collect::<Result<_, _>>().map_err(|_| READ_FAILED)?;

        usage.sort_by(|left, right| {
            (left.day, &left.cli, &left.model, &left.workspace).cmp(&(
                right.day,
                &right.cli,
                &right.model,
                &right.workspace,
            ))
        });

        Ok(usage)
    }
}

/// Replaces what the cache holds for one file.
fn write_file(
    transaction: &rusqlite::Transaction<'_>,
    cli: LogCli,
    path: &str,
    (size, modified): (i64, i64),
    records: &[LogRecord],
) -> rusqlite::Result<()> {
    transaction.execute(
        "INSERT INTO session_log_files (path, size, modified) VALUES (?1, ?2, ?3)
         ON CONFLICT(path) DO UPDATE SET size = excluded.size, modified = excluded.modified",
        params![path, size, modified],
    )?;

    let id: i64 = transaction.query_row(
        "SELECT id FROM session_log_files WHERE path = ?1",
        [path],
        |row| row.get(0),
    )?;

    transaction.execute("DELETE FROM session_log_records WHERE file_id = ?1", [id])?;

    let mut insert = transaction.prepare_cached(
        "INSERT OR REPLACE INTO session_log_records (file_id, record_key, cli, timestamp, model, workspace,
            input_tokens, cache_write_tokens, cache_read_tokens, output_tokens)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
    )?;

    for record in records {
        insert.execute(params![
            id,
            record.key,
            cli.name(),
            record.timestamp,
            record.model,
            record.workspace,
            record.input_tokens,
            record.cache_write_tokens,
            record.cache_read_tokens,
            record.output_tokens,
        ])?;
    }

    Ok(())
}

/// The log folders of the default logins (`CLAUDE_CONFIG_DIR` / `CODEX_HOME` when set, else `~/.claude`, `~/.codex`) and of the extra accounts' folders, each once.
pub fn log_sources(home: Option<&Path>, profile_folders: &[(LogCli, PathBuf)]) -> Vec<LogSource> {
    let from_environment = |name: &str| {
        std::env::var_os(name)
            .filter(|value| !value.is_empty())
            .map(PathBuf::from)
    };
    let claude_home =
        from_environment("CLAUDE_CONFIG_DIR").or_else(|| home.map(|home| home.join(".claude")));
    let codex_home =
        from_environment("CODEX_HOME").or_else(|| home.map(|home| home.join(".codex")));
    let mut configs: Vec<(LogCli, PathBuf)> = Vec::new();

    configs.extend(claude_home.map(|folder| (LogCli::Claude, folder)));
    configs.extend(codex_home.map(|folder| (LogCli::Codex, folder)));
    configs.extend(profile_folders.iter().cloned());

    let mut sources: Vec<LogSource> = Vec::new();

    for (cli, folder) in configs {
        let subfolders: &[&str] = match cli {
            LogCli::Claude => &["projects"],
            LogCli::Codex => &["sessions", "archived_sessions"],
        };

        for subfolder in subfolders {
            let root = folder.join(subfolder);
            let root = fs::canonicalize(&root).unwrap_or(root);

            if !sources.iter().any(|source| source.root == root) {
                sources.push(LogSource { cli, root });
            }
        }
    }

    sources
}

/// Opens the cache file in the app data folder; when it cannot be opened the cache lives in memory for this run.
///
/// # Errors
/// Fails when the tables cannot be created.
pub fn setup(app: &tauri::App, data_dir: &Path) -> Result<(), Box<dyn std::error::Error>> {
    if let Err(error) = fs::create_dir_all(data_dir) {
        tracing::warn!(%error, "session log cache folder not created");
    }

    let connection = Connection::open(data_dir.join(CACHE_FILE_NAME)).or_else(|error| {
        tracing::warn!(
            code = crate::db::error_code(&error),
            "session log cache cannot be opened; kept in memory only"
        );

        Connection::open_in_memory()
    })?;

    // * WAL keeps a slow refresh from blocking nothing else but itself; a failure leaves the default journal.
    if let Err(error) = connection.pragma_update(None, "journal_mode", "WAL") {
        tracing::warn!(
            code = crate::db::error_code(&error),
            "session log cache keeps the default journal"
        );
    }

    app.manage(Arc::new(SessionLogCache::new(connection)?));

    Ok(())
}

/// Real tokens of Claude Code and Codex by local day, CLI, model and workspace, read from their session logs (read-only) off the UI thread.
#[tauri::command]
pub async fn usage_session_logs(
    app: tauri::AppHandle,
    utc_offset_minutes: i64,
) -> Result<Vec<SessionLogUsage>, String> {
    let cache = app.state::<Arc<SessionLogCache>>().inner().clone();
    let profiles = app.state::<crate::profiles::ProfileStore>();
    let profile_folders: Vec<(LogCli, PathBuf)> = profiles
        .list()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|profile| {
            let cli = match profile.cli.as_str() {
                "claude" => LogCli::Claude,
                "codex" => LogCli::Codex,
                _ => return None,
            };
            let environment = profiles.environment(&profile.cli, profile.id).ok()?;

            environment
                .into_iter()
                .next()
                .map(|(_, folder)| (cli, PathBuf::from(folder)))
        })
        .collect();
    let home = std::env::var_os("HOME").map(PathBuf::from);
    let sources = log_sources(home.as_deref(), &profile_folders);

    tauri::async_runtime::spawn_blocking(move || {
        cache.refresh(&sources)?;
        cache.daily(utc_offset_minutes)
    })
    .await
    .map_err(|_| READ_FAILED.to_string())?
    .map_err(str::to_string)
}
