//! Documents.
use super::ContentChange;

use super::{
    did_change_params, did_open_params, lock, Document, LanguageServerError, Result, Server,
    MAX_DOCUMENTS,
};
use crate::language_server_protocol::{apply_change, path_to_uri};
use crate::workspace::MAX_WRITE_BYTES;
use serde_json::{json, Value};

impl Server {
    pub(super) fn open_document(
        &self,
        relative: &str,
        language_id: &str,
        text: String,
    ) -> Result<i64> {
        if text.len() > MAX_WRITE_BYTES {
            return Err(LanguageServerError::TooLarge);
        }

        let uri = path_to_uri(&self.sandbox, relative).ok_or(LanguageServerError::BadPath)?;
        let _order = lock(&self.order);
        let mut shared = lock(&self.shared);

        if !shared.documents.contains_key(relative) && shared.documents.len() >= MAX_DOCUMENTS {
            return Err(LanguageServerError::TooMany);
        }

        let (version, message) = match shared.documents.get_mut(relative) {
            Some(document) => {
                document.text = text;
                document.version += 1;

                (
                    document.version,
                    (
                        "textDocument/didChange",
                        did_change_params(document, vec![json!({ "text": document.text })]),
                    ),
                )
            }
            None => {
                let document = Document {
                    uri,
                    language_id: language_id.to_string(),
                    text,
                    version: 1,
                    last_completion: Vec::new(),
                    completion_generation: 0,
                };
                let message = ("textDocument/didOpen", did_open_params(&document));

                shared.documents.insert(relative.to_string(), document);

                (1, message)
            }
        };

        if let Some(connection) = shared.running_connection() {
            connection.notify(message.0, message.1);
        }

        Ok(version)
    }

    pub(super) fn change_document(&self, relative: &str, changes: &[ContentChange]) -> Result<i64> {
        let _order = lock(&self.order);
        let mut shared = lock(&self.shared);
        let incremental = shared.incremental;
        let document = shared
            .documents
            .get_mut(relative)
            .ok_or(LanguageServerError::NotOpen)?;
        let mut text = document.text.clone();

        for change in changes {
            if !apply_change(&mut text, change.range.as_ref(), &change.text) {
                return Err(LanguageServerError::OutOfSync);
            }
        }

        if text.len() > MAX_WRITE_BYTES {
            return Err(LanguageServerError::TooLarge);
        }

        document.text = text;
        document.version += 1;

        let events = if incremental {
            changes
                .iter()
                .map(|change| serde_json::to_value(change).unwrap_or(Value::Null))
                .collect()
        } else {
            vec![json!({ "text": document.text })]
        };
        let params = did_change_params(document, events);
        let version = document.version;

        if let Some(connection) = shared.running_connection() {
            connection.notify("textDocument/didChange", params);
        }

        Ok(version)
    }

    pub(super) fn save_document(&self, relative: &str, text: Option<String>) -> Result<i64> {
        let _order = lock(&self.order);
        let mut shared = lock(&self.shared);
        let document = shared
            .documents
            .get_mut(relative)
            .ok_or(LanguageServerError::NotOpen)?;
        let mut messages = Vec::new();

        // * The saved text can differ from the editor's (the formatter ran); the server is told before it hears of the save.
        if let Some(text) = text.filter(|text| *text != document.text) {
            if text.len() > MAX_WRITE_BYTES {
                return Err(LanguageServerError::TooLarge);
            }

            document.text = text;
            document.version += 1;
            messages.push((
                "textDocument/didChange",
                did_change_params(document, vec![json!({ "text": document.text })]),
            ));
        }

        messages.push((
            "textDocument/didSave",
            json!({ "textDocument": { "uri": document.uri } }),
        ));

        let version = document.version;

        if let Some(connection) = shared.running_connection() {
            for (method, params) in messages {
                connection.notify(method, params);
            }
        }

        Ok(version)
    }

    pub(super) fn close_document(&self, relative: &str) {
        let _order = lock(&self.order);
        let mut shared = lock(&self.shared);

        if let Some(document) = shared.documents.remove(relative) {
            if let Some(connection) = shared.running_connection() {
                connection.notify(
                    "textDocument/didClose",
                    json!({ "textDocument": { "uri": document.uri } }),
                );
            }

            drop(shared);
            self.send_diagnostics(relative.to_string(), None, Vec::new());
        }
    }
}
