//! Store.

use super::{ChatSettings, SettingsError, KEY};
use crate::sql;
use crate::{db, migrations};
use rusqlite::Connection;
use sea_query::Value;
use std::path::Path;
use std::sync::Mutex;
use tauri::{Manager, State};

pub struct SettingsStore {
    pub(super) connection: Mutex<Connection>,
}

impl SettingsStore {
    pub(super) fn new(connection: Connection) -> Result<Self, rusqlite::Error> {
        connection.execute_batch(migrations::CREATE_SETTINGS_TABLE)?;

        Ok(Self {
            connection: Mutex::new(connection),
        })
    }

    /// Saved settings, or the defaults when nothing was saved yet.
    ///
    /// # Errors
    /// Fails when the row cannot be read or is not valid JSON.
    pub fn get(&self) -> Result<ChatSettings, SettingsError> {
        let connection = self
            .connection
            .lock()
            .map_err(|_| SettingsError::LoadFailed)?;
        let value: Option<String> =
            sql::find_by_key(&connection, "settings", &["value"], "key", KEY, |row| {
                row.get(0)
            })
            .map_err(|_| SettingsError::LoadFailed)?;

        value.map_or_else(
            || Ok(ChatSettings::default()),
            |json| {
                serde_json::from_str::<ChatSettings>(&json)
                    .map(ChatSettings::sanitized)
                    .map_err(|_| SettingsError::LoadFailed)
            },
        )
    }

    /// Validates and replaces the saved settings.
    ///
    /// # Errors
    /// Fails on invalid values or when the row cannot be written.
    pub fn save(&self, settings: &ChatSettings) -> Result<(), SettingsError> {
        settings.validate()?;

        let json = serde_json::to_string(settings).map_err(|_| SettingsError::SaveFailed)?;
        let connection = self
            .connection
            .lock()
            .map_err(|_| SettingsError::SaveFailed)?;

        sql::upsert(
            &connection,
            "settings",
            &["key"],
            vec![("key", Value::from(KEY)), ("value", Value::from(json))],
        )
        .map_err(|_| SettingsError::SaveFailed)?;

        Ok(())
    }
}

/// Called once at start-up with the database path: create the module's own tables and `app.manage(...)` its state here.
///
/// # Errors
/// Fails when the module cannot be set up.
pub fn setup(app: &tauri::App, database: &Path) -> Result<(), Box<dyn std::error::Error>> {
    let connection = db::open(database).unwrap_or_else(|_| db::in_memory());

    app.manage(SettingsStore::new(connection)?);

    Ok(())
}

#[tauri::command]
pub fn settings_get(store: State<SettingsStore>) -> Result<ChatSettings, String> {
    store.get().map_err(|error| error.to_string())
}

#[tauri::command]
pub fn settings_save(
    store: State<SettingsStore>,
    settings: ChatSettings,
) -> Result<ChatSettings, String> {
    store.save(&settings).map_err(|error| error.to_string())?;

    Ok(settings)
}
