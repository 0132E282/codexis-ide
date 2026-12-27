use super::state::AppState;
use crate::attachments::{self, AttachmentError};
use std::path::{Path, PathBuf};
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Manager, State};

/// Folder in the app cache where pasted attachments live.
pub(super) fn attachments_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_cache_dir()
        .map(|dir| dir.join("attachments"))
        .map_err(|_| AttachmentError::SaveFailed.to_string())
}

/// Saves raw bytes in the app cache and returns the local path for the CLI.
/// The x-name header carries the percent-encoded file name.
#[tauri::command]
pub fn attachment_save(app: AppHandle, request: Request<'_>) -> Result<String, String> {
    let InvokeBody::Raw(data) = request.body() else {
        return Err(AttachmentError::Empty.to_string());
    };
    let name = request
        .headers()
        .get("x-name")
        .and_then(|value| value.to_str().ok())
        .map(|value| percent_decode(truncate_to_boundary(value, attachments::MAX_RAW_NAME_BYTES)))
        .unwrap_or_default();
    let dir = attachments_dir(&app)?;
    let path = attachments::save(&dir, &name, data).map_err(|error| error.to_string())?;

    Ok(path.display().to_string())
}

/// Bytes of a pasted image or file saved earlier by `attachment_save`, so the chat can show it; paths outside the attachments folder are refused.
#[tauri::command]
pub fn attachment_read(app: AppHandle, path: String) -> Result<tauri::ipc::Response, String> {
    let dir = attachments_dir(&app)?;

    attachments::read(&dir, Path::new(&path))
        .map(tauri::ipc::Response::new)
        .map_err(|error| error.to_string())
}

/// Bytes of a picture the AI saved to disk (the project, including `.playwright-mcp`, or a temp folder) so the chat can show it; any other path is refused.
#[tauri::command]
pub fn chat_image_read(
    state: State<AppState>,
    root: Option<String>,
    path: String,
) -> Result<tauri::ipc::Response, String> {
    let project = state.workspace_for(root.as_deref())?.root().to_path_buf();
    let roots: Vec<PathBuf> = [project.clone(), std::env::temp_dir(), PathBuf::from("/tmp")]
        .iter()
        .filter_map(|dir| std::fs::canonicalize(dir).ok())
        .collect();

    attachments::read_image(&roots, &project, Path::new(&path))
        .map(tauri::ipc::Response::new)
        .map_err(|error| error.to_string())
}

/// At most `limit` bytes of `text`, cut on a character boundary.
fn truncate_to_boundary(text: &str, limit: usize) -> &str {
    let mut end = limit.min(text.len());

    while !text.is_char_boundary(end) {
        end -= 1;
    }

    &text[..end]
}

/// Decodes `%XX` escapes (what `encodeURIComponent` produces); anything malformed is kept as it is.
fn percent_decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut decoded = Vec::with_capacity(bytes.len());
    let mut index = 0;

    while index < bytes.len() {
        let escaped = (bytes[index] == b'%')
            .then(|| text.get(index + 1..index + 3))
            .flatten()
            .and_then(|hex| u8::from_str_radix(hex, 16).ok());

        match escaped {
            Some(byte) => {
                decoded.push(byte);
                index += 3;
            }
            None => {
                decoded.push(bytes[index]);
                index += 1;
            }
        }
    }

    String::from_utf8_lossy(&decoded).into_owned()
}

#[cfg(test)]
#[path = "../../tests/unit/commands_attachments.rs"]
mod tests;
