//! Notifications.

use super::connection::Connection;
use super::{diagnostic, lock, Server, LOG_LINE_CHARS, MAX_DIAGNOSTICS};
use crate::language_server_protocol::{
    classify, file_uri, uri_to_relative, Incoming, MessageReader, METHOD_NOT_FOUND,
};
use serde_json::{json, Value};
use std::io::Read;
use std::sync::Arc;

impl Server {
    pub(super) fn read_loop(&self, connection: &Arc<Connection>, reader: Box<dyn Read + Send>) {
        let mut reader = MessageReader::new(reader);

        loop {
            match reader.next_message() {
                Ok(Some(message)) => {
                    if let Some(incoming) = classify(message) {
                        self.handle(connection, incoming);
                    }
                }
                Ok(None) => return,
                Err(error) => {
                    self.log(format!("protocol error: {}", error.key()));

                    if !connection.is_closed() {
                        lock(&self.shared).last_error = Some(error.key());
                    }

                    return;
                }
            }
        }
    }

    /// Copies what the server writes on stderr into the log, line by line, without ever holding more than a few KiB.
    pub(super) fn pump_stderr(&self, mut stderr: Box<dyn Read + Send>) {
        let mut chunk = [0u8; 4096];
        let mut line: Vec<u8> = Vec::new();

        while let Ok(read) = stderr.read(&mut chunk) {
            if read == 0 {
                break;
            }

            for byte in &chunk[..read] {
                if *byte == b'\n' || line.len() >= LOG_LINE_CHARS {
                    self.flush_stderr_line(&mut line);
                }

                if *byte != b'\n' {
                    line.push(*byte);
                }
            }
        }

        self.flush_stderr_line(&mut line);
    }

    pub(super) fn flush_stderr_line(&self, line: &mut Vec<u8>) {
        if !line.is_empty() {
            self.log(format!(
                "stderr: {}",
                String::from_utf8_lossy(line).trim_end()
            ));
            line.clear();
        }
    }

    pub(super) fn handle(&self, connection: &Arc<Connection>, incoming: Incoming) {
        match incoming {
            Incoming::Response { id, result } => connection.resolve(id, result),
            Incoming::Request { id, method, params } => match self.answer(&method, &params) {
                Some(result) => connection.respond(&id, result),
                None => {
                    self.log(format!("request refused: {method}"));
                    connection.respond_error(&id, METHOD_NOT_FOUND, "method not found");
                }
            },
            Incoming::Notification { method, params } => self.notification(&method, &params),
        }
    }

    /// The answer to a request the server makes of us, `None` for one we do not support. The server never edits files: `workspace/applyEdit` is declined.
    pub(super) fn answer(&self, method: &str, params: &Value) -> Option<Value> {
        match method {
            "workspace/configuration" => {
                let count = params
                    .get("items")
                    .and_then(Value::as_array)
                    .map_or(0, Vec::len);

                Some(Value::Array(vec![Value::Null; count]))
            }
            "client/registerCapability"
            | "client/unregisterCapability"
            | "window/workDoneProgress/create"
            | "window/showMessageRequest"
            | "window/showDocument" => Some(Value::Null),
            // * "The data changed, ask again": nothing here caches it.
            refresh if refresh.starts_with("workspace/") && refresh.ends_with("/refresh") => {
                Some(Value::Null)
            }
            "workspace/workspaceFolders" => Some(json!([{
                "uri": file_uri(&self.key.root),
                "name": self.key.root.file_name().map_or_else(String::new, |name| name.to_string_lossy().into_owned()),
            }])),
            "workspace/applyEdit" => Some(json!({
                "applied": false,
                "failureReason": "The editor applies edits itself, after the person confirmed.",
            })),
            _ => None,
        }
    }

    pub(super) fn notification(&self, method: &str, params: &Value) {
        match method {
            "textDocument/publishDiagnostics" => self.publish_diagnostics(params),
            "window/logMessage" | "window/showMessage" => {
                if let Some(message) = params.get("message").and_then(Value::as_str) {
                    self.log(message);
                }
            }
            _ => {}
        }
    }

    pub(super) fn publish_diagnostics(&self, params: &Value) {
        let Some(path) = params
            .get("uri")
            .and_then(Value::as_str)
            .and_then(|uri| uri_to_relative(&self.sandbox, uri))
        else {
            return;
        };
        let diagnostics = params
            .get("diagnostics")
            .and_then(Value::as_array)
            .map(|list| {
                list.iter()
                    .take(MAX_DIAGNOSTICS)
                    .filter_map(diagnostic)
                    .collect()
            })
            .unwrap_or_default();

        self.send_diagnostics(
            path,
            params.get("version").and_then(Value::as_i64),
            diagnostics,
        );
    }
}
