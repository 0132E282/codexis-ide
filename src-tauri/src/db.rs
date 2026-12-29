//! The one SQLite file of the IDE (saved projects and chat history) in the app data folder.
//!
//! The file may hold environment values, so it is owner-only on Unix. A file that is not a database is moved aside (`*.corrupt`) and replaced by a new one, so the IDE still starts.

use crate::migrations;
use rusqlite::Connection;
use std::fs;
use std::path::{Path, PathBuf};

/// Environment variable naming the database file (falls back to `codexis.db` in the app data folder).
pub const DB_ENV: &str = "RYNOX_DB";

/// Name of the database file in the app data folder.
const FILE_NAME: &str = "codexis.db";

/// Name the file had before the IDE was renamed; a file under it is moved to `FILE_NAME`.
const LEGACY_FILE_NAME: &str = "rynox.db";

/// The database file: `RYNOX_DB` when set and not empty, else `codexis.db` inside `data_dir`.
///
/// A `rynox.db` left by an earlier version is renamed to `codexis.db` (with its `-wal` and `-shm` files) when there is no `codexis.db` yet, so the saved projects and chats come along. Nothing is deleted or overwritten.
pub fn path(data_dir: &Path) -> PathBuf {
    std::env::var_os(DB_ENV)
        .filter(|value| !value.is_empty())
        .map_or_else(
            || {
                move_legacy_file(data_dir);
                data_dir.join(FILE_NAME)
            },
            PathBuf::from,
        )
}

/// Renames the old database file (and its journal files) to the new name, only when the new one does not exist.
fn move_legacy_file(data_dir: &Path) {
    let current = data_dir.join(FILE_NAME);
    let legacy = data_dir.join(LEGACY_FILE_NAME);

    if current.exists() || !legacy.exists() {
        return;
    }

    for suffix in ["", "-wal", "-shm"] {
        let from = data_dir.join(format!("{LEGACY_FILE_NAME}{suffix}"));
        let to = data_dir.join(format!("{FILE_NAME}{suffix}"));

        // Best effort: when the rename fails the new file is made empty, and the old one stays where it was.
        if from.exists() {
            if let Err(error) = fs::rename(from, to) {
                tracing::warn!(%error, suffix, "old database file not renamed");
            }
        }
    }
}

/// Opens (creating it when missing) the database at `path` with the tables in place.
///
/// # Errors
/// Fails when the folder or the file cannot be created, or the file is still not a database after being moved aside.
pub fn open(path: &Path) -> rusqlite::Result<Connection> {
    if let Some(parent) = path.parent() {
        if let Err(error) = fs::create_dir_all(parent) {
            tracing::warn!(%error, "database folder not created");
        }
    }

    match prepare(path) {
        Ok(connection) => Ok(connection),
        Err(error) if path.exists() => {
            tracing::error!(
                code = error_code(&error),
                "database file is not usable; moving it aside"
            );
            // Best effort: if the rename fails the second attempt fails too and the caller falls back.
            if let Err(error) = fs::rename(path, path.with_extension("db.corrupt")) {
                tracing::error!(%error, "database file not moved aside");
            }

            prepare(path)
        }
        Err(error) => Err(error),
    }
}

fn prepare(path: &Path) -> rusqlite::Result<Connection> {
    let connection = Connection::open(path)?;

    connection.execute_batch(migrations::CREATE_CORE_TABLES)?;
    connection.execute_batch(migrations::CREATE_CHAT_GRID_TABLE)?;
    // The file may hold secrets: owner only.
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;

        if let Err(error) = fs::set_permissions(path, fs::Permissions::from_mode(0o600)) {
            tracing::warn!(%error, "database file not restricted to its owner");
        }
    }

    Ok(connection)
}

pub(crate) fn error_code(error: &rusqlite::Error) -> String {
    error
        .sqlite_error_code()
        .map_or_else(|| "other".to_string(), |code| format!("{code:?}"))
}

pub fn open_or_in_memory(path: &Path, store: &str) -> Connection {
    open(path).unwrap_or_else(|error| {
        tracing::error!(
            code = error_code(&error),
            store,
            "database cannot be opened; kept in memory only"
        );

        in_memory()
    })
}

/// Used when the file cannot be opened at all: the IDE keeps working, nothing is kept after it closes.
pub fn in_memory() -> Connection {
    let connection = Connection::open_in_memory().expect("in-memory database");

    connection
        .execute_batch(migrations::CREATE_CORE_TABLES)
        .expect("schema");
    connection
        .execute_batch(migrations::CREATE_CHAT_GRID_TABLE)
        .expect("schema");

    connection
}
