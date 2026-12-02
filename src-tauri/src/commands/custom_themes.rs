//! Commands of the custom color themes. The files are picked and saved with the native dialogs here, so the front end never hands over a path.

use crate::custom_themes::{self, CustomTheme, ThemeError};
use std::path::PathBuf;
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;

fn themes_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|dir| dir.join(custom_themes::THEMES_DIR))
        .map_err(|_| ThemeError::ReadFailed.to_string())
}

/// The imported themes, sorted by name.
#[tauri::command]
pub async fn custom_themes_list(app: AppHandle) -> Result<Vec<CustomTheme>, String> {
    let dir = themes_dir(&app)?;

    super::blocking(ThemeError::ReadFailed.message(), move || {
        custom_themes::list(&dir).map_err(|error| error.to_string())
    })
    .await
}

/// Asks for a theme JSON file, checks it and keeps it; `None` when the person cancels.
#[tauri::command]
pub async fn custom_theme_import(app: AppHandle) -> Result<Option<CustomTheme>, String> {
    let dir = themes_dir(&app)?;

    super::blocking(ThemeError::ReadFailed.message(), move || {
        let Some(picked) = app
            .dialog()
            .file()
            .add_filter("JSON", &["json"])
            .blocking_pick_file()
        else {
            return Ok(None);
        };
        let source = picked
            .into_path()
            .map_err(|_| ThemeError::ReadFailed.to_string())?;

        custom_themes::import(&dir, &source)
            .map(Some)
            .map_err(|error| error.to_string())
    })
    .await
}

/// Deletes an imported theme.
#[tauri::command]
pub async fn custom_theme_remove(app: AppHandle, id: String) -> Result<(), String> {
    let dir = themes_dir(&app)?;

    super::blocking(ThemeError::SaveFailed.message(), move || {
        custom_themes::remove(&dir, &id).map_err(|error| error.to_string())
    })
    .await
}

/// Asks where to save the starter theme and writes it there; `false` when the person cancels.
#[tauri::command]
pub async fn custom_theme_download_starter(app: AppHandle) -> Result<bool, String> {
    super::blocking(ThemeError::SaveFailed.message(), move || {
        let json = custom_themes::starter_json().map_err(|error| error.to_string())?;
        let Some(picked) = app
            .dialog()
            .file()
            .add_filter("JSON", &["json"])
            .set_file_name(custom_themes::STARTER_FILE_NAME)
            .blocking_save_file()
        else {
            return Ok(false);
        };
        let target = picked
            .into_path()
            .map_err(|_| ThemeError::SaveFailed.to_string())?;

        std::fs::write(target, json).map_err(|_| ThemeError::SaveFailed.to_string())?;

        Ok(true)
    })
    .await
}
