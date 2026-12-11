//! Store.
use super::{base64_encode, image_mime};

use super::images::safe_name;
use super::{
    now_seconds, ActivityError, ActivityStore, ChatImage, FileEvent, FileEventFilter, ImageData,
    NewFileEvent, NewPlanRecord, Page, PlanRecord, MAX_IDS, MAX_IMAGE_BYTES, MAX_PAGE,
    MAX_PROJECT_IMAGE_BYTES, THUMBNAIL_MAX_BYTES,
};
use crate::migrations;
use rusqlite::types::Value as SqlValue;
use rusqlite::{params, params_from_iter, Connection, OptionalExtension};
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::sync::Mutex;

impl ActivityStore {
    /// # Errors
    /// Fails when the tables cannot be created.
    pub fn new(connection: Connection) -> Result<Self, ActivityError> {
        connection
            .execute_batch(migrations::CREATE_ACTIVITY_TABLES)
            .map_err(|_| ActivityError::SaveFailed)?;

        Ok(Self {
            connection: Mutex::new(connection),
        })
    }

    pub(super) fn lock(
        &self,
        error: ActivityError,
    ) -> Result<std::sync::MutexGuard<'_, Connection>, ActivityError> {
        self.connection.lock().map_err(|_| error)
    }

    /// Runs `work` with the connection (the storage report reads other tables of the same file).
    ///
    /// # Errors
    /// `activity.load_failed` when the connection is unusable or `work` fails.
    pub fn read<T>(
        &self,
        work: impl FnOnce(&Connection) -> rusqlite::Result<T>,
    ) -> Result<T, ActivityError> {
        let connection = self.lock(ActivityError::LoadFailed)?;

        work(&connection).map_err(|_| ActivityError::LoadFailed)
    }

    // ---- file events -------------------------------------------------------------------

    /// Stores an event at the current time.
    ///
    /// # Errors
    /// `activity.save_failed` when the row cannot be written.
    pub fn record_file_event(&self, event: &NewFileEvent) -> Result<(), ActivityError> {
        self.record_file_event_at(event, now_seconds())
    }

    pub fn record_file_event_at(
        &self,
        event: &NewFileEvent,
        seconds: i64,
    ) -> Result<(), ActivityError> {
        self.lock(ActivityError::SaveFailed)?
            .execute(
                "INSERT INTO file_events (project_root, path, action, source, bytes_after, lines_added, lines_removed, old_path, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
                params![
                    event.project_root,
                    event.path,
                    event.action.as_str(),
                    event.source.as_str(),
                    event.bytes_after,
                    event.lines_added,
                    event.lines_removed,
                    event.old_path,
                    seconds,
                ],
            )
            .map(|_| ())
            .map_err(|_| ActivityError::SaveFailed)
    }

    /// The events of a project, newest first.
    ///
    /// # Errors
    /// `activity.load_failed` when the rows cannot be read.
    pub fn list_file_events(
        &self,
        root: &str,
        filter: &FileEventFilter,
        limit: u32,
        offset: u32,
    ) -> Result<Page<FileEvent>, ActivityError> {
        let connection = self.lock(ActivityError::LoadFailed)?;
        let (clause, values) = file_event_clause(root, filter);
        let total: i64 = connection
            .query_row(
                &format!("SELECT COUNT(*) FROM file_events WHERE {clause}"),
                params_from_iter(values.clone()),
                |row| row.get(0),
            )
            .map_err(|_| ActivityError::LoadFailed)?;
        let mut page_values = values;

        page_values.push(SqlValue::Integer(i64::from(limit.clamp(1, MAX_PAGE))));
        page_values.push(SqlValue::Integer(i64::from(offset)));

        let mut statement = connection
            .prepare(&format!(
                "SELECT id, project_root, path, action, source, bytes_after, lines_added, lines_removed, old_path, created_at FROM file_events WHERE {clause} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?"
            ))
            .map_err(|_| ActivityError::LoadFailed)?;
        let items = statement
            .query_map(params_from_iter(page_values), |row| {
                Ok(FileEvent {
                    id: row.get(0)?,
                    project_root: row.get(1)?,
                    path: row.get(2)?,
                    action: row.get(3)?,
                    source: row.get(4)?,
                    bytes_after: row.get(5)?,
                    lines_added: row.get(6)?,
                    lines_removed: row.get(7)?,
                    old_path: row.get(8)?,
                    created_at: row.get(9)?,
                })
            })
            .and_then(Iterator::collect)
            .map_err(|_| ActivityError::LoadFailed)?;

        Ok(Page { items, total })
    }

    /// Deletes the events with these ids; returns how many rows went.
    ///
    /// # Errors
    /// `activity.too_many_ids` over [`MAX_IDS`], `activity.delete_failed` when the rows cannot be deleted.
    pub fn delete_file_events(&self, ids: &[i64]) -> Result<usize, ActivityError> {
        self.delete_by_ids("file_events", ids)
    }

    /// Deletes the events of a project, only those before `before` (Unix seconds) when given.
    ///
    /// # Errors
    /// `activity.delete_failed` when the rows cannot be deleted.
    pub fn clear_file_events(
        &self,
        root: &str,
        before: Option<i64>,
    ) -> Result<usize, ActivityError> {
        self.delete_older("file_events", "created_at", root, before)
    }

    // ---- chat images -------------------------------------------------------------------

    /// Keeps a picture of the chat; the same content in a project is one row. Older pictures of the project go when the total passes the quota (so a paste never fails for lack of room).
    ///
    /// # Errors
    /// `chat_images.not_image` when the bytes are no known picture, `chat_images.too_large` over [`MAX_IMAGE_BYTES`], `activity.save_failed` on a database error.
    pub fn save_image(
        &self,
        root: &str,
        conversation: Option<i64>,
        name: &str,
        data: &[u8],
    ) -> Result<i64, ActivityError> {
        self.save_image_with(
            root,
            conversation,
            name,
            data,
            MAX_PROJECT_IMAGE_BYTES,
            now_seconds(),
        )
    }

    pub fn save_image_with(
        &self,
        root: &str,
        conversation: Option<i64>,
        name: &str,
        data: &[u8],
        quota: i64,
        seconds: i64,
    ) -> Result<i64, ActivityError> {
        let mime = image_mime(data).ok_or(ActivityError::ImageNotImage)?;

        if data.len() > MAX_IMAGE_BYTES {
            return Err(ActivityError::ImageTooLarge);
        }

        let hash = format!("{:x}", Sha256::digest(data));
        let size = i64::try_from(data.len()).map_err(|_| ActivityError::ImageTooLarge)?;
        let mut connection = self.lock(ActivityError::SaveFailed)?;
        let transaction = connection
            .transaction()
            .map_err(|_| ActivityError::SaveFailed)?;
        let existing: Option<i64> = transaction
            .query_row(
                "SELECT id FROM chat_images WHERE project_root = ?1 AND sha256 = ?2",
                params![root, hash],
                |row| row.get(0),
            )
            .optional()
            .map_err(|_| ActivityError::SaveFailed)?;

        if let Some(id) = existing {
            return Ok(id);
        }

        transaction
            .execute(
                "INSERT INTO chat_images (project_root, conversation_id, name, mime, size_bytes, sha256, data, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                params![root, conversation, safe_name(name), mime, size, hash, data, seconds],
            )
            .map_err(|_| ActivityError::SaveFailed)?;

        let id = transaction.last_insert_rowid();

        // * Oldest first, never the picture just kept.
        transaction
            .execute(
                "DELETE FROM chat_images WHERE project_root = ?1 AND id != ?2 AND id IN (SELECT id FROM (SELECT id, SUM(size_bytes) OVER (ORDER BY created_at DESC, id DESC) AS running FROM chat_images WHERE project_root = ?1) WHERE running > ?3)",
                params![root, id, quota],
            )
            .map_err(|_| ActivityError::SaveFailed)?;
        transaction
            .commit()
            .map_err(|_| ActivityError::SaveFailed)?;

        Ok(id)
    }

    /// The pictures of a project, newest first, without their bytes (small ones carry a thumbnail).
    ///
    /// # Errors
    /// `activity.load_failed` when the rows cannot be read.
    pub fn list_images(
        &self,
        root: &str,
        limit: u32,
        offset: u32,
    ) -> Result<Page<ChatImage>, ActivityError> {
        let connection = self.lock(ActivityError::LoadFailed)?;
        let total: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM chat_images WHERE project_root = ?1",
                [root],
                |row| row.get(0),
            )
            .map_err(|_| ActivityError::LoadFailed)?;
        let mut statement = connection
            .prepare("SELECT id, conversation_id, name, mime, size_bytes, sha256, created_at, CASE WHEN size_bytes <= ?2 THEN data END FROM chat_images WHERE project_root = ?1 ORDER BY created_at DESC, id DESC LIMIT ?3 OFFSET ?4")
            .map_err(|_| ActivityError::LoadFailed)?;
        let items = statement
            .query_map(
                params![
                    root,
                    THUMBNAIL_MAX_BYTES,
                    i64::from(limit.clamp(1, MAX_PAGE)),
                    i64::from(offset)
                ],
                |row| {
                    let thumbnail: Option<Vec<u8>> = row.get(7)?;

                    Ok(ChatImage {
                        id: row.get(0)?,
                        conversation_id: row.get(1)?,
                        name: row.get(2)?,
                        mime: row.get(3)?,
                        size_bytes: row.get(4)?,
                        sha256: row.get(5)?,
                        created_at: row.get(6)?,
                        thumbnail_base64: thumbnail.map(|bytes| base64_encode(&bytes)),
                    })
                },
            )
            .and_then(Iterator::collect)
            .map_err(|_| ActivityError::LoadFailed)?;

        Ok(Page { items, total })
    }

    /// The picture `id` as base64.
    ///
    /// # Errors
    /// `chat_images.not_found` when there is no such picture, `activity.load_failed` on a database error.
    pub fn image(&self, id: i64) -> Result<ImageData, ActivityError> {
        let connection = self.lock(ActivityError::LoadFailed)?;
        let found: Option<(String, Vec<u8>)> = connection
            .query_row(
                "SELECT mime, data FROM chat_images WHERE id = ?1",
                [id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()
            .map_err(|_| ActivityError::LoadFailed)?;

        found
            .map(|(mime, data)| ImageData {
                mime,
                data_base64: base64_encode(&data),
            })
            .ok_or(ActivityError::ImageNotFound)
    }

    /// Deletes the pictures kept for `conversation` and returns their content hashes (hex), so the caller can remove the copies it holds elsewhere.
    ///
    /// # Errors
    /// `activity.delete_failed` when the database cannot be read or written.
    pub fn delete_conversation_images(
        &self,
        conversation: i64,
    ) -> Result<Vec<String>, ActivityError> {
        let connection = self.lock(ActivityError::DeleteFailed)?;
        let mut statement = connection
            .prepare("SELECT sha256 FROM chat_images WHERE conversation_id = ?1")
            .map_err(|_| ActivityError::DeleteFailed)?;
        let hashes = statement
            .query_map([conversation], |row| row.get::<_, String>(0))
            .and_then(Iterator::collect::<rusqlite::Result<Vec<String>>>)
            .map_err(|_| ActivityError::DeleteFailed)?;

        drop(statement);
        connection
            .execute(
                "DELETE FROM chat_images WHERE conversation_id = ?1",
                [conversation],
            )
            .map_err(|_| ActivityError::DeleteFailed)?;

        Ok(hashes)
    }

    /// # Errors
    /// See [`Self::delete_file_events`].
    pub fn delete_images(&self, ids: &[i64]) -> Result<usize, ActivityError> {
        self.delete_by_ids("chat_images", ids)
    }

    // ---- plan records ------------------------------------------------------------------

    /// Adds the index row of a plan file, or refreshes it when the project already has one for that path.
    ///
    /// # Errors
    /// `activity.save_failed` when the row cannot be written.
    pub fn upsert_plan_record(
        &self,
        root: &str,
        record: &NewPlanRecord,
    ) -> Result<i64, ActivityError> {
        let connection = self.lock(ActivityError::SaveFailed)?;

        upsert_plan(&connection, root, record, now_seconds()).map_err(|_| ActivityError::SaveFailed)
    }

    /// Makes the index match `plans` (the files found now): adds and refreshes rows, and with `prune` drops the rows of files that are gone. Returns `(upserted, removed)`.
    ///
    /// # Errors
    /// `activity.save_failed` when a row cannot be written.
    pub fn sync_plan_records(
        &self,
        root: &str,
        plans: &[NewPlanRecord],
        prune: bool,
    ) -> Result<(usize, usize), ActivityError> {
        let mut connection = self.lock(ActivityError::SaveFailed)?;
        let transaction = connection
            .transaction()
            .map_err(|_| ActivityError::SaveFailed)?;
        let seconds = now_seconds();

        for plan in plans {
            upsert_plan(&transaction, root, plan, seconds)
                .map_err(|_| ActivityError::SaveFailed)?;
        }

        let mut removed = 0;

        if prune {
            let known: Vec<String> = {
                let mut statement = transaction
                    .prepare("SELECT path FROM plan_records WHERE project_root = ?1")
                    .map_err(|_| ActivityError::SaveFailed)?;

                statement
                    .query_map([root], |row| row.get(0))
                    .and_then(Iterator::collect)
                    .map_err(|_| ActivityError::SaveFailed)?
            };

            // * A set of the kept paths makes the prune O(rows + plans) instead of O(rows * plans).
            let kept: HashSet<&str> = plans.iter().map(|plan| plan.path.as_str()).collect();

            for path in known {
                if !kept.contains(path.as_str()) {
                    removed += transaction
                        .execute(
                            "DELETE FROM plan_records WHERE project_root = ?1 AND path = ?2",
                            params![root, path],
                        )
                        .map_err(|_| ActivityError::SaveFailed)?;
                }
            }
        }

        transaction
            .commit()
            .map_err(|_| ActivityError::SaveFailed)?;

        Ok((plans.len(), removed))
    }

    /// The index rows of a project, most recently updated first.
    ///
    /// # Errors
    /// `activity.load_failed` when the rows cannot be read.
    pub fn list_plan_records(&self, root: &str) -> Result<Vec<PlanRecord>, ActivityError> {
        let connection = self.lock(ActivityError::LoadFailed)?;
        let mut statement = connection
            .prepare("SELECT id, project_root, path, title, status, tasks_total, tasks_done, format, created_at, updated_at FROM plan_records WHERE project_root = ?1 ORDER BY updated_at DESC, id DESC")
            .map_err(|_| ActivityError::LoadFailed)?;

        statement
            .query_map([root], |row| {
                Ok(PlanRecord {
                    id: row.get(0)?,
                    project_root: row.get(1)?,
                    path: row.get(2)?,
                    title: row.get(3)?,
                    status: row.get(4)?,
                    tasks_total: row.get(5)?,
                    tasks_done: row.get(6)?,
                    format: row.get(7)?,
                    created_at: row.get(8)?,
                    updated_at: row.get(9)?,
                })
            })
            .and_then(Iterator::collect)
            .map_err(|_| ActivityError::LoadFailed)
    }

    /// Deletes index rows only; the plan files stay where they are.
    ///
    /// # Errors
    /// See [`Self::delete_file_events`].
    pub fn delete_plan_records(&self, ids: &[i64]) -> Result<usize, ActivityError> {
        self.delete_by_ids("plan_records", ids)
    }

    // ---- shared ------------------------------------------------------------------------

    /// `table` is one of this module's fixed names.
    pub(super) fn delete_by_ids(&self, table: &str, ids: &[i64]) -> Result<usize, ActivityError> {
        if ids.len() > MAX_IDS {
            return Err(ActivityError::TooManyIds);
        }

        if ids.is_empty() {
            return Ok(0);
        }

        let marks = vec!["?"; ids.len()].join(", ");

        self.lock(ActivityError::DeleteFailed)?
            .execute(
                &format!("DELETE FROM {table} WHERE id IN ({marks})"),
                params_from_iter(ids),
            )
            .map_err(|_| ActivityError::DeleteFailed)
    }

    /// Deletes the rows of a project whose `column` (a Unix time) is before `before`, or all of them when it is none. `table` and `column` are fixed names of this module.
    pub(crate) fn delete_older(
        &self,
        table: &str,
        column: &str,
        root: &str,
        before: Option<i64>,
    ) -> Result<usize, ActivityError> {
        let connection = self.lock(ActivityError::DeleteFailed)?;
        let result = match before {
            Some(before) => connection.execute(
                &format!("DELETE FROM {table} WHERE project_root = ?1 AND {column} < ?2"),
                params![root, before],
            ),
            None => connection.execute(
                &format!("DELETE FROM {table} WHERE project_root = ?1"),
                [root],
            ),
        };

        result.map_err(|_| ActivityError::DeleteFailed)
    }
}

pub(super) fn upsert_plan(
    connection: &Connection,
    root: &str,
    record: &NewPlanRecord,
    seconds: i64,
) -> rusqlite::Result<i64> {
    connection.execute(
        "INSERT INTO plan_records (project_root, path, title, status, tasks_total, tasks_done, format, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8) ON CONFLICT (project_root, path) DO UPDATE SET title = excluded.title, status = excluded.status, tasks_total = excluded.tasks_total, tasks_done = excluded.tasks_done, format = excluded.format, updated_at = excluded.updated_at",
        params![
            root,
            record.path,
            record.title,
            record.status,
            record.tasks_total,
            record.tasks_done,
            record.format,
            seconds,
        ],
    )?;

    connection.query_row(
        "SELECT id FROM plan_records WHERE project_root = ?1 AND path = ?2",
        params![root, record.path],
        |row| row.get(0),
    )
}

/// The `WHERE` text of a file-event query and its values; only fixed fragments are written into the text.
pub(super) fn file_event_clause(root: &str, filter: &FileEventFilter) -> (String, Vec<SqlValue>) {
    let mut clause = String::from("project_root = ?");
    let mut values = vec![SqlValue::Text(root.to_string())];

    if let Some(path) = filter.path.as_deref().filter(|path| !path.is_empty()) {
        let escaped = path
            .replace('\\', "\\\\")
            .replace('%', "\\%")
            .replace('_', "\\_");

        clause.push_str(" AND (path LIKE ? ESCAPE '\\' OR old_path LIKE ? ESCAPE '\\')");
        values.push(SqlValue::Text(format!("%{escaped}%")));
        values.push(SqlValue::Text(format!("%{escaped}%")));
    }

    if let Some(action) = &filter.action {
        clause.push_str(" AND action = ?");
        values.push(SqlValue::Text(action.clone()));
    }

    if let Some(source) = &filter.source {
        clause.push_str(" AND source = ?");
        values.push(SqlValue::Text(source.clone()));
    }

    if let Some(from) = filter.from {
        clause.push_str(" AND created_at >= ?");
        values.push(SqlValue::Integer(from));
    }

    if let Some(to) = filter.to {
        clause.push_str(" AND created_at <= ?");
        values.push(SqlValue::Integer(to));
    }

    (clause, values)
}
