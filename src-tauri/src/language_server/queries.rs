//! Queries.
use super::{RequestKind, RequestOptions};

use super::{
    display_path, lock, LanguageServerError, Result, Server, MAX_COMPLETIONS, MAX_LOCATIONS,
};
use crate::language_server_convert as convert;
use crate::language_server_protocol::{uri_to_path, uri_to_relative, Position};
use crate::workspace::{self, Workspace};
use serde_json::{json, Value};
use std::collections::HashMap;

impl Server {
    pub(super) fn request(
        &self,
        relative: &str,
        kind: RequestKind,
        position: Option<Position>,
        options: &RequestOptions,
    ) -> Result<Value> {
        let (connection, uri, without_prepare, text, resolving) = {
            let shared = lock(&self.shared);
            let connection = shared
                .running_connection()
                .ok_or(LanguageServerError::NotRunning)?;
            let document = shared
                .documents
                .get(relative)
                .ok_or(LanguageServerError::NotOpen)?;

            if !kind.is_supported(&shared.capabilities) {
                return Err(LanguageServerError::Unsupported);
            }

            let resolving = match kind {
                RequestKind::CompletionResolve => Some(document.completion_item(options)?),
                _ => None,
            };
            let text = (kind == RequestKind::PrepareRename).then(|| document.text.clone());
            // * A server without `prepareProvider` cannot be asked; the word under the cursor is the answer.
            let without_prepare = kind == RequestKind::PrepareRename
                && shared
                    .capabilities
                    .pointer("/renameProvider/prepareProvider")
                    != Some(&Value::Bool(true));

            (
                connection,
                document.uri.clone(),
                without_prepare,
                text,
                resolving,
            )
        };

        if without_prepare {
            let position = position.ok_or(LanguageServerError::BadRequest)?;

            return Ok(convert::prepare_rename(
                &json!({ "defaultBehavior": true }),
                text.as_deref().unwrap_or_default(),
                position,
            ));
        }

        let (method, params) = kind.build(&uri, position, options, resolving)?;
        // * A newer completion, hover or signature request replaces the one still waiting.
        let key = matches!(
            kind,
            RequestKind::Completion | RequestKind::Hover | RequestKind::SignatureHelp
        )
        .then(|| format!("{relative}|{method}"));
        let result = connection
            .request_keyed(method, params, self.limits.request, key.as_deref())
            .inspect_err(|error| self.log(format!("{method} failed: {}", error.key())))?;

        match kind {
            RequestKind::Completion => Ok(self.completion_answer(relative, result)),
            RequestKind::CompletionResolve => {
                convert::completion_item(&result, options.resolve_key.clone())
                    .ok_or(LanguageServerError::RequestFailed)
            }
            RequestKind::Hover => Ok(convert::hover(&result)),
            RequestKind::SignatureHelp => Ok(convert::signature_help(&result)),
            RequestKind::Definition => Ok(self.definition_targets(&result)),
            RequestKind::PrepareRename => Ok(convert::prepare_rename(
                &result,
                text.as_deref().unwrap_or_default(),
                position.ok_or(LanguageServerError::BadRequest)?,
            )),
            RequestKind::Rename => self.rename_plan(&result),
            RequestKind::Formatting => Ok(convert::text_edits(&result)),
        }
    }

    /// The completion answer for the editor; the original items are kept on the document under a new generation so one can be resolved later.
    pub(super) fn completion_answer(&self, relative: &str, result: Value) -> Value {
        let generation = lock(&self.shared)
            .documents
            .get(relative)
            .map_or(0, |document| document.completion_generation + 1);
        let (answer, originals) = convert::completion(result, MAX_COMPLETIONS, generation);

        if let Some(document) = lock(&self.shared).documents.get_mut(relative) {
            document.completion_generation = generation;
            document.last_completion = originals;
        }

        answer
    }

    /// `[{ path, external, range }]` from the shapes `textDocument/definition` can answer with. A place outside the project has no `path`, only a display path for the person.
    pub(super) fn definition_targets(&self, result: &Value) -> Value {
        let items: Vec<&Value> = match result {
            Value::Array(items) => items.iter().collect(),
            Value::Object(_) => vec![result],
            _ => Vec::new(),
        };
        let targets: Vec<Value> = items
            .into_iter()
            .take(MAX_LOCATIONS)
            .filter_map(|item| {
                let uri = item
                    .get("targetUri")
                    .or_else(|| item.get("uri"))
                    .and_then(Value::as_str)?;
                let range = convert::editor_range(
                    item.get("targetSelectionRange")
                        .or_else(|| item.get("range"))?,
                )?;
                let path = uri_to_relative(&self.sandbox, uri);
                let external = match path {
                    Some(_) => None,
                    None => Some(display_path(&uri_to_path(uri)?)),
                };

                Some(json!({ "path": path, "external": external, "range": range }))
            })
            .collect();

        Value::Array(targets)
    }

    /// The edits of a rename grouped by project file: `{ files: [{ path, edits, expectedHash, editCount }], skipped: [{ display, reason }] }`. A file outside the project, closed to the AI (`.env`, `vendor/`, ...) or not readable as text is listed in `skipped` and never written. Creating, renaming and deleting files is not supported. `expectedHash` is the hash of the file on disk, to be sent back with the edits.
    pub(super) fn rename_plan(&self, result: &Value) -> Result<Value> {
        // * Files in the order the server first named them; `position_of` finds one in O(1) instead of scanning the list.
        let mut by_uri: Vec<(String, Vec<Value>)> = Vec::new();
        let mut position_of: HashMap<String, usize> = HashMap::new();
        let mut add = |uri: &str, edits: &[Value]| {
            let edits = edits.iter().filter_map(convert::text_edit);

            match position_of.get(uri) {
                Some(&index) => by_uri[index].1.extend(edits),
                None => {
                    position_of.insert(uri.to_string(), by_uri.len());
                    by_uri.push((uri.to_string(), edits.collect()));
                }
            }
        };

        // * `documentChanges` wins over `changes` when the server sends both.
        match result.get("documentChanges").and_then(Value::as_array) {
            Some(changes) => {
                for change in changes {
                    match (
                        change.pointer("/textDocument/uri").and_then(Value::as_str),
                        change.get("edits").and_then(Value::as_array),
                    ) {
                        (Some(uri), Some(edits)) => add(uri, edits),
                        _ => return Err(LanguageServerError::Unsupported),
                    }
                }
            }
            None => {
                if let Some(changes) = result.get("changes").and_then(Value::as_object) {
                    for (uri, edits) in changes {
                        add(uri, edits.as_array().map(Vec::as_slice).unwrap_or_default());
                    }
                }
            }
        }

        let workspace = Workspace::open(&self.key.root).ok();
        let mut files = Vec::new();
        let mut skipped = Vec::new();

        for (uri, edits) in by_uri {
            let Some(path) = uri_to_relative(&self.sandbox, &uri) else {
                skipped.push(json!({
                    "display": uri_to_path(&uri).map_or(uri, |path| display_path(&path)),
                    "reason": LanguageServerError::BadPath.key(),
                }));

                continue;
            };
            let read = match workspace.as_ref() {
                Some(workspace) => workspace
                    .read(&path)
                    .map_err(workspace::WorkspaceError::message),
                None => Err(workspace::WorkspaceError::UnknownRoot.message()),
            };

            match read {
                Ok(content) => files.push(json!({
                    "path": path,
                    "editCount": edits.len(),
                    "edits": edits,
                    "expectedHash": workspace::hash(&content),
                })),
                Err(reason) => skipped.push(json!({ "display": path, "reason": reason })),
            }
        }

        Ok(json!({ "files": files, "skipped": skipped }))
    }
}
