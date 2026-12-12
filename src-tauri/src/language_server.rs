//! Runs language servers (rust-analyzer, Intelephense, csharp-ls) as child processes that speak LSP over stdin/stdout, one per project folder and server.
//!
//! A [`LanguageServers`] handle owns the sessions. Each session has a supervisor thread that launches the process, performs the `initialize` handshake, waits for it to die and restarts it a limited number of times; a reader thread decodes what the server sends; a writer thread serialises what we send, so a server that stops reading can never block a caller or the reader. The text of every open document is mirrored here (positions are UTF-16, as the protocol counts them), so a restarted server gets the documents back.
//!
//! Safety rules kept in this module: only a [`LaunchPlan`] built by the catalog is run, never through a shell, always with the project folder as working directory; messages are limited to 16 MiB; every wait has a time limit; the server may not edit files (`workspace/applyEdit` is refused, a rename comes back as data and is applied only through [`apply_file_edits`] after the person confirmed); every URI in a result is turned back into a project-relative path.

mod manager;

mod queries;

mod documents;

mod notifications;

mod lifecycle;

mod connection;
mod edits;
mod request;

use crate::language_server_catalog::{joined_path, LaunchPlan};
use crate::language_server_convert as convert;
use crate::language_server_protocol::ProtocolError;
use crate::permission::Sandbox;
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::{HashMap, VecDeque};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use connection::Connection;
pub use edits::{apply_file_edits, ApplyReport, FailedEdit, FileEdit, TextEditInput};
pub use request::{ContentChange, RequestKind, RequestOptions};

/// Servers running at the same time, over all projects.
const MAX_SERVERS: usize = 8;

/// Open documents mirrored per server.
const MAX_DOCUMENTS: usize = 500;

/// Lines kept in the log of a server.
const LOG_LINES: usize = 500;

/// Longest log line kept, in characters.
const LOG_LINE_CHARS: usize = 2000;

/// Diagnostics sent to the front end for one file.
const MAX_DIAGNOSTICS: usize = 1000;

/// Places a go-to-definition answer can list.
const MAX_LOCATIONS: usize = 50;

/// Completion items passed on to the editor for one answer.
const MAX_COMPLETIONS: usize = 2000;

const MAX_NEW_NAME_CHARS: usize = 256;

const POLL_INTERVAL: Duration = Duration::from_millis(100);

/// Time a server that was asked to exit gets before it is killed.
const EXIT_GRACE: Duration = Duration::from_millis(500);

/// Time limits and counts; the defaults are the product's, tests use shorter ones.
#[derive(Debug, Clone)]
pub struct Limits {
    pub request: Duration,
    pub initialize: Duration,
    pub shutdown: Duration,
    pub restart_window: Duration,
    pub max_restarts: usize,
    pub restart_delay: Duration,
}

impl Default for Limits {
    fn default() -> Self {
        Self {
            request: Duration::from_secs(10),
            initialize: Duration::from_secs(60),
            shutdown: Duration::from_secs(3),
            restart_window: Duration::from_secs(3 * 60),
            max_restarts: 3,
            restart_delay: Duration::from_secs(1),
        }
    }
}

/// Why something failed. Only the fixed key reaches the front end.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LanguageServerError {
    /// The server is not running (yet, or any more).
    NotRunning,
    NotOpen,
    Unsupported,
    Timeout,
    Cancelled,
    RequestFailed,
    BadPath,
    NotFound,
    TooLarge,
    TooMany,
    OutOfSync,
    BadRequest,
    StartFailed,
    EncodingUnsupported,
    Crashed,
    ExtensionChanged,
    Protocol(ProtocolError),
}

impl LanguageServerError {
    /// Fixed user-facing text.
    pub fn key(self) -> &'static str {
        match self {
            Self::NotRunning => "language_server.not_running",
            Self::NotOpen => "language_server.not_open",
            Self::Unsupported => "language_server.unsupported",
            Self::Timeout => "language_server.timeout",
            Self::Cancelled => "language_server.cancelled",
            Self::RequestFailed => "language_server.request_failed",
            Self::BadPath => "workspace.bad_path",
            Self::NotFound => "workspace.not_found",
            Self::TooLarge => "language_server.too_large",
            Self::TooMany => "language_server.too_many",
            Self::OutOfSync => "language_server.out_of_sync",
            Self::BadRequest => "language_server.bad_request",
            Self::StartFailed => "language_server.start_failed",
            Self::EncodingUnsupported => "language_server.encoding_unsupported",
            Self::Crashed => "language_server.crashed",
            Self::ExtensionChanged => "language_server.extension_changed",
            Self::Protocol(_) => "language_server.bad_message",
        }
    }
}

impl std::fmt::Display for LanguageServerError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.key())
    }
}

impl std::error::Error for LanguageServerError {}

type Result<T> = std::result::Result<T, LanguageServerError>;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ServerState {
    /// No usable source for the server (decided by the caller from the catalog).
    Missing,
    Stopped,
    Starting,
    Running,
    Error,
}

/// The diagnostics of one file, sent to the front end as `language-server-diagnostics`.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagnosticsEvent {
    pub root: String,
    pub server_id: String,
    pub path: String,
    /// Version of the document the diagnostics are for, when the server said.
    pub version: Option<i64>,
    pub diagnostics: Vec<Value>,
}

/// A change of state, sent to the front end as `language-server-status`. `root` is `None` when the setting changed for every project.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StatusEvent {
    pub root: Option<String>,
    pub server_id: String,
    pub state: ServerState,
    /// Filled in by the event sink from the saved setting.
    pub enabled: bool,
    pub last_error: Option<&'static str>,
    pub features: Option<ServerFeatures>,
}

/// What the running server can do, for the editor to switch its providers on.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerFeatures {
    pub completion: bool,
    pub completion_resolve: bool,
    pub completion_trigger_characters: Vec<String>,
    pub hover: bool,
    pub signature_help: bool,
    pub signature_trigger_characters: Vec<String>,
    pub signature_retrigger_characters: Vec<String>,
    pub definition: bool,
    pub rename: bool,
    /// Always offered with rename: a server without `prepareProvider` is answered from the document text.
    pub prepare_rename: bool,
    pub formatting: bool,
}

impl ServerFeatures {
    pub fn from_capabilities(capabilities: &Value) -> Self {
        let provides = |name: &str| {
            capabilities
                .get(name)
                .is_some_and(|value| !matches!(value, Value::Null | Value::Bool(false)))
        };
        let characters = |pointer: &str| -> Vec<String> {
            capabilities
                .pointer(pointer)
                .and_then(Value::as_array)
                .map(|list| {
                    list.iter()
                        .filter_map(Value::as_str)
                        .map(str::to_string)
                        .collect()
                })
                .unwrap_or_default()
        };

        Self {
            completion: provides("completionProvider"),
            completion_resolve: capabilities.pointer("/completionProvider/resolveProvider")
                == Some(&Value::Bool(true)),
            completion_trigger_characters: characters("/completionProvider/triggerCharacters"),
            hover: provides("hoverProvider"),
            signature_help: provides("signatureHelpProvider"),
            signature_trigger_characters: characters("/signatureHelpProvider/triggerCharacters"),
            signature_retrigger_characters: characters(
                "/signatureHelpProvider/retriggerCharacters",
            ),
            definition: provides("definitionProvider"),
            rename: provides("renameProvider"),
            prepare_rename: provides("renameProvider"),
            formatting: provides("documentFormattingProvider"),
        }
    }
}

/// Where events go: the app window in production, a recorder in tests.
pub trait EventSink: Send + Sync {
    fn diagnostics(&self, event: DiagnosticsEvent);
    fn status(&self, event: StatusEvent);
}

/// The two ends of a connection to a server, and the process behind it if there is one.
pub struct Transport {
    reader: Box<dyn Read + Send>,
    writer: Box<dyn Write + Send>,
    stderr: Option<Box<dyn Read + Send>>,
    child: Option<Child>,
}

/// Starts (and restarts) the process of a server.
pub trait Launcher: Send + Sync {
    fn launch(&self) -> io::Result<Transport>;
}

/// Runs a [`LaunchPlan`]: the program directly (no shell), the project folder as working directory.
struct ProcessLauncher {
    plan: LaunchPlan,
    root: PathBuf,
}

impl Launcher for ProcessLauncher {
    fn launch(&self) -> io::Result<Transport> {
        let mut command = Command::new(&self.plan.program);

        command
            .args(&self.plan.arguments)
            .current_dir(&self.root)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        if let Some(path) = joined_path(&self.plan.extra_path) {
            command.env("PATH", path);
        }

        // * Its own process group, so what the server starts (cargo, proc-macro servers) can be stopped with it.
        #[cfg(unix)]
        {
            use std::os::unix::process::CommandExt;

            command.process_group(0);
        }

        let mut child = command.spawn()?;
        let (stdin, stdout, stderr) =
            (child.stdin.take(), child.stdout.take(), child.stderr.take());

        match (stdin, stdout, stderr) {
            (Some(stdin), Some(stdout), Some(stderr)) => Ok(Transport {
                reader: Box::new(stdout),
                writer: Box::new(stdin),
                stderr: Some(Box::new(stderr)),
                child: Some(child),
            }),
            _ => {
                let _ = child.kill();
                let _ = child.wait();

                Err(io::Error::other("pipes"))
            }
        }
    }
}

/// An open document as the server knows it.
struct Document {
    uri: String,
    language_id: String,
    text: String,
    version: i64,
    /// The items of the last completion answer, for `completion_resolve`; replaced by the next completion.
    last_completion: Vec<Value>,
    completion_generation: u64,
}

#[derive(Default)]
struct Shared {
    state: Option<ServerState>,
    last_error: Option<&'static str>,
    connection: Option<Arc<Connection>>,
    capabilities: Value,
    /// Whether the server wants changes as ranges (`textDocumentSync.change = 2`) rather than the whole text.
    incremental: bool,
    documents: HashMap<String, Document>,
    log: VecDeque<String>,
    deaths: VecDeque<Instant>,
}

impl Shared {
    fn state(&self) -> ServerState {
        self.state.unwrap_or(ServerState::Starting)
    }

    /// The connection, only while the handshake is done.
    fn running_connection(&self) -> Option<Arc<Connection>> {
        (self.state() == ServerState::Running)
            .then(|| self.connection.clone())
            .flatten()
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
struct Key {
    root: PathBuf,
    id: &'static str,
}

/// One server for one project: its sessions over time, its documents and its log.
struct Server {
    key: Key,
    sandbox: Sandbox,
    launcher: Arc<dyn Launcher>,
    initialization_options: Value,
    sink: Arc<dyn EventSink>,
    limits: Limits,
    stopping: AtomicBool,
    /// Held while a document notification is queued, so notifications reach the server in the order the mirror changed.
    order: Mutex<()>,
    shared: Mutex<Shared>,
    supervisor: Mutex<Option<JoinHandle<()>>>,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

impl Server {
    fn is_stopping(&self) -> bool {
        self.stopping.load(Ordering::SeqCst)
    }

    fn log(&self, line: impl AsRef<str>) {
        let line: String = line.as_ref().chars().take(LOG_LINE_CHARS).collect();
        let mut shared = lock(&self.shared);

        shared.log.push_back(line);

        while shared.log.len() > LOG_LINES {
            shared.log.pop_front();
        }
    }

    fn set_state(&self, state: ServerState, last_error: Option<&'static str>) {
        let features = {
            let mut shared = lock(&self.shared);

            shared.state = Some(state);
            shared.last_error = last_error;

            (state == ServerState::Running)
                .then(|| ServerFeatures::from_capabilities(&shared.capabilities))
        };

        self.sink.status(StatusEvent {
            root: Some(self.key.root.display().to_string()),
            server_id: self.key.id.to_string(),
            state,
            enabled: true,
            last_error,
            features,
        });
    }

    /// Empty diagnostics for every open document, so the editor drops its markers (the server is gone or the file closed).
    fn clear_diagnostics(&self) {
        let paths: Vec<String> = lock(&self.shared).documents.keys().cloned().collect();

        for path in paths {
            self.send_diagnostics(path, None, Vec::new());
        }
    }

    fn send_diagnostics(&self, path: String, version: Option<i64>, diagnostics: Vec<Value>) {
        self.sink.diagnostics(DiagnosticsEvent {
            root: self.key.root.display().to_string(),
            server_id: self.key.id.to_string(),
            path,
            version,
            diagnostics,
        });
    }

    /// Ends the server for good: shutdown handshake, kill after the time limit, supervisor stopped.
    fn stop(&self) {
        self.stopping.store(true, Ordering::SeqCst);

        let connection = lock(&self.shared).connection.take();

        if let Some(connection) = connection {
            connection.shutdown(self.limits.shutdown);
        }

        if let Some(handle) = lock(&self.supervisor).take() {
            let _ = handle.join();
        }

        self.clear_diagnostics();
        self.set_state(ServerState::Stopped, None);
    }
}

impl Document {
    /// The original completion item `options.resolve_key` (`"<generation>:<index>"`) names; the key is stale after the next completion.
    fn completion_item(&self, options: &RequestOptions) -> Result<Value> {
        let (generation, index) = options
            .resolve_key
            .as_deref()
            .and_then(|key| key.split_once(':'))
            .and_then(|(generation, index)| {
                Some((
                    generation.parse::<u64>().ok()?,
                    index.parse::<usize>().ok()?,
                ))
            })
            .ok_or(LanguageServerError::BadRequest)?;

        if generation != self.completion_generation {
            return Err(LanguageServerError::Cancelled);
        }

        self.last_completion
            .get(index)
            .cloned()
            .ok_or(LanguageServerError::BadRequest)
    }
}

/// A file path for the person to read: the home folder is shown as `~`.
fn display_path(path: &Path) -> String {
    let home = std::env::var_os("HOME").map(PathBuf::from);

    match home
        .as_deref()
        .and_then(|home| path.strip_prefix(home).ok())
    {
        Some(rest)
            if !home
                .as_deref()
                .is_some_and(|home| home.as_os_str().is_empty()) =>
        {
            Path::new("~").join(rest).display().to_string()
        }
        _ => path.display().to_string(),
    }
}

/// One diagnostic in editor form; one without a usable range or message is dropped. Related locations carry file URIs of this machine and are not passed on.
fn diagnostic(diagnostic: &Value) -> Option<Value> {
    let code = diagnostic.get("code").and_then(|code| match code {
        Value::String(text) => Some(text.clone()),
        Value::Number(number) => Some(number.to_string()),
        _ => None,
    });

    Some(json!({
        "range": convert::editor_range(diagnostic.get("range")?)?,
        "severity": diagnostic
            .get("severity")
            .and_then(Value::as_u64)
            .filter(|severity| (1..=4).contains(severity))
            .unwrap_or(1),
        "message": diagnostic.get("message")?.as_str()?,
        "source": diagnostic.get("source").and_then(Value::as_str),
        "code": code,
    }))
}

/// Whether the server wants range changes: `textDocumentSync` is `2` or an object with `change: 2`.
fn incremental_sync(capabilities: &Value) -> bool {
    let sync = capabilities.get("textDocumentSync");

    sync.and_then(Value::as_u64) == Some(2)
        || sync
            .and_then(|sync| sync.get("change"))
            .and_then(Value::as_u64)
            == Some(2)
}

fn did_open_params(document: &Document) -> Value {
    json!({ "textDocument": {
        "uri": document.uri,
        "languageId": document.language_id,
        "version": document.version,
        "text": document.text,
    } })
}

fn did_change_params(document: &Document, changes: Vec<Value>) -> Value {
    json!({
        "textDocument": { "uri": document.uri, "version": document.version },
        "contentChanges": changes,
    })
}

/// The sessions of every project, as one cheap-to-clone handle.
#[derive(Clone)]
pub struct LanguageServers {
    inner: Arc<Inner>,
}

struct Inner {
    servers: Mutex<HashMap<Key, Arc<Server>>>,
    sink: Arc<dyn EventSink>,
    limits: Limits,
}

#[cfg(test)]
#[path = "../tests/unit/language_server.rs"]
mod tests;
