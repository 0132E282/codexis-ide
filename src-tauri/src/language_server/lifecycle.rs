//! Lifecycle.

use super::connection::Connection;
use super::{
    did_open_params, incremental_sync, lock, LanguageServerError, Result, Server, ServerState,
    POLL_INTERVAL,
};
use crate::language_server_protocol::file_uri;
use serde_json::{json, Value};
use std::io;
use std::sync::mpsc::{Receiver, RecvTimeoutError};
use std::sync::Arc;
use std::thread::{self};
use std::time::{Duration, Instant};

impl Server {
    pub(super) fn initialize_params(&self) -> Value {
        let root = &self.key.root;
        let name = root
            .file_name()
            .map_or_else(String::new, |name| name.to_string_lossy().into_owned());
        let markup = json!(["markdown", "plaintext"]);

        json!({
            "processId": std::process::id(),
            "clientInfo": { "name": "Codexis IDE" },
            "rootUri": file_uri(root),
            "workspaceFolders": [{ "uri": file_uri(root), "name": name }],
            "initializationOptions": self.initialization_options,
            "capabilities": {
                "general": { "positionEncodings": ["utf-16"] },
                "window": { "workDoneProgress": true },
                "workspace": {
                    "configuration": true,
                    "workspaceFolders": true,
                    "applyEdit": false,
                    "workspaceEdit": { "documentChanges": true, "resourceOperations": [] },
                },
                "textDocument": {
                    "synchronization": { "dynamicRegistration": false, "didSave": true },
                    "publishDiagnostics": { "relatedInformation": false },
                    "completion": {
                        "contextSupport": true,
                        "completionItem": {
                            "snippetSupport": true,
                            "documentationFormat": markup,
                            "resolveSupport": {
                                "properties": ["documentation", "detail", "additionalTextEdits"],
                            },
                        },
                    },
                    "hover": { "contentFormat": markup },
                    "signatureHelp": {
                        "contextSupport": true,
                        "signatureInformation": {
                            "documentationFormat": markup,
                            "parameterInformation": { "labelOffsetSupport": true },
                        },
                    },
                    "definition": { "linkSupport": true },
                    "rename": { "prepareSupport": true },
                    "formatting": {},
                },
            },
        })
    }

    /// Starts the process, does the handshake and moves to `Running`, sending every mirrored document.
    pub(super) fn connect(self: &Arc<Self>) -> Result<(Arc<Connection>, Receiver<()>)> {
        let transport = self.launcher.launch().map_err(|error| {
            self.log(format!("start failed: {error}"));

            // * The file was there when the sources were scanned: an extension update replaced it since.
            if error.kind() == io::ErrorKind::NotFound {
                LanguageServerError::ExtensionChanged
            } else {
                LanguageServerError::StartFailed
            }
        })?;
        let (connection, closed) = Connection::open(transport, self);

        // * Installed before the handshake so `stop` can end a server that is still starting; checked under the lock so a stop that came first is not missed.
        {
            let mut shared = lock(&self.shared);

            if self.is_stopping() {
                drop(shared);
                connection.kill();

                return Err(LanguageServerError::NotRunning);
            }

            shared.connection = Some(connection.clone());
        }

        let answer = match connection.request(
            "initialize",
            self.initialize_params(),
            self.limits.initialize,
        ) {
            Ok(answer) => answer,
            Err(error) => {
                connection.kill();

                return Err(match error {
                    LanguageServerError::Timeout => LanguageServerError::Timeout,
                    _ => LanguageServerError::StartFailed,
                });
            }
        };

        let Some(capabilities) = answer.get("capabilities").filter(|value| value.is_object())
        else {
            connection.kill();

            return Err(LanguageServerError::StartFailed);
        };

        // * Positions are UTF-16 here; a server that answers with another encoding would put markers in the wrong place.
        if capabilities
            .get("positionEncoding")
            .and_then(Value::as_str)
            .is_some_and(|encoding| encoding != "utf-16")
        {
            connection.kill();

            return Err(LanguageServerError::EncodingUnsupported);
        }

        connection.notify("initialized", json!({}));

        let _order = lock(&self.order);
        let mut shared = lock(&self.shared);

        if self.is_stopping() {
            drop(shared);
            connection.kill();

            return Err(LanguageServerError::NotRunning);
        }

        shared.incremental = incremental_sync(capabilities);
        shared.capabilities = capabilities.clone();

        for document in shared.documents.values() {
            connection.notify("textDocument/didOpen", did_open_params(document));
        }

        drop(shared);
        self.set_state(ServerState::Running, None);

        Ok((connection, closed))
    }

    /// Keeps the server alive until it is stopped: waits for it to die, restarts it within the limits, gives up with `Error` after that.
    pub(super) fn supervise(self: &Arc<Self>) {
        loop {
            if self.is_stopping() {
                return;
            }

            self.set_state(ServerState::Starting, None);

            let (connection, closed) = match self.connect() {
                Ok(connected) => connected,
                Err(error) => {
                    if !self.is_stopping() {
                        self.set_state(ServerState::Error, Some(error.key()));
                    }

                    return;
                }
            };

            loop {
                match closed.recv_timeout(POLL_INTERVAL) {
                    Err(RecvTimeoutError::Timeout)
                        if !self.is_stopping() && !connection.child_exited() => {}
                    _ => break,
                }
            }

            // * `stop` ends the process itself, politely first; this thread must not cut its handshake short.
            if self.is_stopping() {
                return;
            }

            // * A process that is not already gone (a broken stream) is ended, helpers included.
            connection.kill();
            lock(&self.shared).connection = None;

            self.log("the server exited");
            self.clear_diagnostics();

            let Some(deaths) = self.record_death() else {
                let last = lock(&self.shared).last_error.take();

                self.set_state(
                    ServerState::Error,
                    Some(last.unwrap_or(LanguageServerError::Crashed.key())),
                );

                return;
            };

            // * Each death in the window waits a little longer: 1 s, 2 s, 3 s.
            self.wait_or_stop(self.limits.restart_delay * u32::try_from(deaths).unwrap_or(1));
        }
    }

    /// Sleeps for `duration`, or less when the server is stopped meanwhile (a stop must not wait for a restart delay).
    pub(super) fn wait_or_stop(&self, duration: Duration) {
        let started = Instant::now();

        while !self.is_stopping() && started.elapsed() < duration {
            thread::sleep(Duration::from_millis(20).min(duration));
        }
    }

    /// Notes that the server died; the number of deaths in the window, or `None` when it died more often than the limit.
    pub(super) fn record_death(&self) -> Option<usize> {
        let mut shared = lock(&self.shared);
        let now = Instant::now();

        shared.deaths.push_back(now);

        while shared
            .deaths
            .front()
            .is_some_and(|death| now.duration_since(*death) > self.limits.restart_window)
        {
            shared.deaths.pop_front();
        }

        (shared.deaths.len() <= self.limits.max_restarts).then_some(shared.deaths.len())
    }
}
