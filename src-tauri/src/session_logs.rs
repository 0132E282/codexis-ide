//! Real token counts of Claude Code and Codex, read from the session logs the CLIs write on this machine.
//!
//! The logs are only read, never written: `~/.claude/projects/**/*.jsonl` (assistant messages with `message.usage`) and `~/.codex/sessions/**/*.jsonl` (`token_count` events), plus the folders of the extra accounts (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`).
//! What each file holds is kept in a cache database of its own, keyed by path, size and modification time, so only new or changed files are read again.
//! The same message can sit in several files (a resumed Claude session, a forked Codex one): every record carries a key, and a key is counted once.

mod parsers;
pub use parsers::parse_claude;
pub use parsers::parse_codex;
pub use parsers::parse_timestamp;

use crate::migrations;
use rusqlite::{params, Connection};
use serde::Serialize;
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{self, BufReader};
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
    let _ = fs::create_dir_all(data_dir);
    let connection = Connection::open(data_dir.join(CACHE_FILE_NAME))
        .or_else(|_| Connection::open_in_memory())?;

    // * WAL keeps a slow refresh from blocking nothing else but itself; a failure leaves the default journal.
    let _ = connection.pragma_update(None, "journal_mode", "WAL");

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

#[cfg(test)]
#[path = "../tests/unit/session_logs.rs"]
mod tests;
