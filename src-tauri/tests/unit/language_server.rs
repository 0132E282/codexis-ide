use super::*;
use crate::language_server_protocol::{
    classify, Incoming, MessageReader, Position, METHOD_NOT_FOUND,
};
use crate::language_server_protocol::{
    error_response_message, file_uri, notification_message, request_message, response_message,
    write_message, Range,
};
use crate::workspace::{self, Workspace, MAX_WRITE_BYTES};
use std::fs;
use std::sync::atomic::AtomicUsize;
use std::sync::mpsc::Receiver;
use std::sync::mpsc::{self, Sender};
use std::thread;
use tempfile::TempDir;

const DEADLINE: Duration = Duration::from_secs(10);

// ---- in-memory pipes -------------------------------------------------------

struct PipeReader {
    receiver: Receiver<Vec<u8>>,
    pending: Vec<u8>,
    at: usize,
}

impl Read for PipeReader {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        if self.at >= self.pending.len() {
            match self.receiver.recv() {
                Ok(chunk) => {
                    self.pending = chunk;
                    self.at = 0;
                }
                Err(_) => return Ok(0),
            }
        }

        let count = buffer.len().min(self.pending.len() - self.at);

        buffer[..count].copy_from_slice(&self.pending[self.at..self.at + count]);
        self.at += count;

        Ok(count)
    }
}

struct PipeWriter(Sender<Vec<u8>>);

impl Write for PipeWriter {
    fn write(&mut self, buffer: &[u8]) -> io::Result<usize> {
        self.0
            .send(buffer.to_vec())
            .map_err(|_| io::Error::from(io::ErrorKind::BrokenPipe))?;

        Ok(buffer.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

fn pipe() -> (PipeWriter, PipeReader) {
    let (sender, receiver) = mpsc::channel();

    (
        PipeWriter(sender),
        PipeReader {
            receiver,
            pending: Vec::new(),
            at: 0,
        },
    )
}

// ---- a scripted server -----------------------------------------------------

/// The server's side of the connection.
struct Ends {
    incoming: MessageReader<PipeReader>,
    outgoing: PipeWriter,
    stderr: PipeWriter,
}

impl Ends {
    fn receive(&mut self) -> Option<Value> {
        self.incoming.next_message().ok().flatten()
    }

    fn send(&mut self, message: &Value) {
        let _ = write_message(&mut self.outgoing, message);
    }

    fn reply(&mut self, id: &Value, result: Value) {
        self.send(&response_message(id, result));
    }
}

type Received = Arc<Mutex<Vec<Value>>>;

type Behaviour = Arc<dyn Fn(usize, Ends, Received) + Send + Sync>;

/// Launches scripted servers over in-memory pipes and records everything the client sent.
struct FakeLauncher {
    behaviour: Behaviour,
    launches: AtomicUsize,
    received: Received,
}

impl FakeLauncher {
    fn new(behaviour: impl Fn(usize, Ends, Received) + Send + Sync + 'static) -> Arc<Self> {
        Arc::new(Self {
            behaviour: Arc::new(behaviour),
            launches: AtomicUsize::new(0),
            received: Arc::new(Mutex::new(Vec::new())),
        })
    }

    /// A server that completes the handshake and answers requests with `answer` (`None` = no answer).
    fn serving(
        capabilities: Value,
        answer: impl Fn(&str, &Value) -> Option<Value> + Send + Sync + 'static,
    ) -> Arc<Self> {
        Self::new(move |_, mut ends, received| {
            serve(&mut ends, &received, &capabilities, &answer, |_| {});
        })
    }

    fn launches(&self) -> usize {
        self.launches.load(Ordering::SeqCst)
    }

    fn messages(&self) -> Vec<Value> {
        self.received.lock().unwrap().clone()
    }

    fn methods(&self) -> Vec<String> {
        self.messages()
            .iter()
            .filter_map(|message| message.get("method")?.as_str().map(str::to_string))
            .collect()
    }

    fn first(&self, method: &str) -> Option<Value> {
        self.messages()
            .into_iter()
            .find(|message| message.get("method").and_then(Value::as_str) == Some(method))
    }

    fn all(&self, method: &str) -> Vec<Value> {
        self.messages()
            .into_iter()
            .filter(|message| message.get("method").and_then(Value::as_str) == Some(method))
            .collect()
    }
}

impl Launcher for FakeLauncher {
    fn launch(&self) -> io::Result<Transport> {
        let launch = self.launches.fetch_add(1, Ordering::SeqCst);
        let (client_writer, server_reader) = pipe();
        let (server_writer, client_reader) = pipe();
        let (stderr_writer, stderr_reader) = pipe();
        let ends = Ends {
            incoming: MessageReader::new(server_reader),
            outgoing: server_writer,
            stderr: stderr_writer,
        };
        let behaviour = self.behaviour.clone();
        let received = self.received.clone();

        thread::spawn(move || behaviour(launch, ends, received));

        Ok(Transport {
            reader: Box::new(client_reader),
            writer: Box::new(client_writer),
            stderr: Some(Box::new(stderr_reader)),
            child: None,
        })
    }
}

fn record(received: &Received, message: &Value) {
    received.lock().unwrap().push(message.clone());
}

/// Handshake, then `after_initialized`, then answers requests until `exit` or the end of the stream. `shutdown` is answered with `null`.
fn serve(
    ends: &mut Ends,
    received: &Received,
    capabilities: &Value,
    answer: &dyn Fn(&str, &Value) -> Option<Value>,
    after_initialized: impl FnOnce(&mut Ends),
) {
    let mut after_initialized = Some(after_initialized);

    while let Some(message) = ends.receive() {
        record(received, &message);

        match classify(message) {
            Some(Incoming::Request { id, method, params }) => match method.as_str() {
                "initialize" => ends.reply(&id, json!({ "capabilities": capabilities })),
                "shutdown" => ends.reply(&id, Value::Null),
                _ => {
                    if let Some(result) = answer(&method, &params) {
                        ends.reply(&id, result);
                    }
                }
            },
            Some(Incoming::Notification { method, .. }) => match method.as_str() {
                "initialized" => {
                    if let Some(action) = after_initialized.take() {
                        action(ends);
                    }
                }
                "exit" => return,
                _ => {}
            },
            _ => {}
        }
    }
}

fn silent(_: &str, _: &Value) -> Option<Value> {
    None
}

// ---- recording sink and fixtures --------------------------------------------

#[derive(Default)]
struct RecordingSink {
    diagnostics: Mutex<Vec<DiagnosticsEvent>>,
    statuses: Mutex<Vec<StatusEvent>>,
}

impl EventSink for RecordingSink {
    fn diagnostics(&self, event: DiagnosticsEvent) {
        self.diagnostics.lock().unwrap().push(event);
    }

    fn status(&self, event: StatusEvent) {
        self.statuses.lock().unwrap().push(event);
    }
}

impl RecordingSink {
    fn states(&self) -> Vec<ServerState> {
        self.statuses
            .lock()
            .unwrap()
            .iter()
            .map(|event| event.state)
            .collect()
    }
}

fn limits() -> Limits {
    Limits {
        request: Duration::from_millis(400),
        initialize: Duration::from_secs(10),
        shutdown: Duration::from_millis(300),
        restart_window: Duration::from_secs(60),
        max_restarts: 3,
        restart_delay: Duration::ZERO,
    }
}

struct Fixture {
    dir: TempDir,
    root: PathBuf,
    servers: LanguageServers,
    sink: Arc<RecordingSink>,
}

impl Fixture {
    fn new() -> Self {
        Self::with_limits(limits())
    }

    fn with_limits(limits: Limits) -> Self {
        let dir = TempDir::new().unwrap();
        let root = fs::canonicalize(dir.path()).unwrap();
        let sink = Arc::new(RecordingSink::default());

        fs::write(root.join("a.rs"), "fn main() {}\n").unwrap();

        Self {
            dir,
            root,
            servers: LanguageServers::with_limits(sink.clone(), limits),
            sink,
        }
    }

    fn start(&self, launcher: &Arc<FakeLauncher>) {
        self.start_in(&self.root, launcher).unwrap();
    }

    fn start_in(&self, root: &Path, launcher: &Arc<FakeLauncher>) -> Result<()> {
        self.servers
            .start_with(
                Sandbox::open(root).unwrap(),
                "rust-analyzer",
                launcher.clone(),
                Value::Null,
                HashMap::new(),
            )
            .map(|_| ())
    }

    fn state(&self) -> ServerState {
        self.servers.status(&self.root, "rust-analyzer").0
    }

    fn wait_for(&self, state: ServerState) {
        wait_until(&format!("state {state:?}"), || self.state() == state);
    }

    fn running(launcher: &Arc<FakeLauncher>) -> Self {
        let fixture = Self::new();

        fixture.start(launcher);
        fixture.wait_for(ServerState::Running);

        fixture
    }

    fn open(&self, text: &str) -> Result<i64> {
        self.servers.open_document(
            &self.root,
            "rust-analyzer",
            "a.rs",
            "rust",
            text.to_string(),
        )
    }

    fn request(
        &self,
        kind: RequestKind,
        position: Option<Position>,
        options: &RequestOptions,
    ) -> Result<Value> {
        self.servers
            .request(&self.root, "rust-analyzer", "a.rs", kind, position, options)
    }

    fn mirror(&self) -> Option<(String, i64)> {
        let server = self.servers.find(&self.root, "rust-analyzer")?;
        let shared = lock(&server.shared);
        let document = shared.documents.get("a.rs")?;

        Some((document.text.clone(), document.version))
    }

    fn uri(&self) -> String {
        file_uri(&self.root.join("a.rs"))
    }
}

fn wait_until(what: &str, condition: impl Fn() -> bool) {
    let started = Instant::now();

    while !condition() {
        assert!(started.elapsed() < DEADLINE, "timed out waiting for {what}");

        thread::sleep(Duration::from_millis(5));
    }
}

fn position(line: u32, character: u32) -> Position {
    Position { line, character }
}

fn range(start: (u32, u32), end: (u32, u32)) -> Range {
    Range {
        start: position(start.0, start.1),
        end: position(end.0, end.1),
    }
}

fn change(range: Option<Range>, text: &str) -> ContentChange {
    ContentChange {
        range,
        text: text.to_string(),
    }
}

fn incremental() -> Value {
    json!({ "textDocumentSync": { "change": 2 } })
}

fn everything() -> Value {
    json!({
        "textDocumentSync": 2,
        "completionProvider": { "resolveProvider": true },
        "hoverProvider": true,
        "signatureHelpProvider": {},
        "definitionProvider": true,
        "renameProvider": { "prepareProvider": true },
        "documentFormattingProvider": true,
    })
}

// ---- lifecycle ---------------------------------------------------------------

#[path = "language_server/server_messages.rs"]
mod server_messages;

#[path = "language_server/diagnostics.rs"]
mod diagnostics;

#[path = "language_server/documents.rs"]
mod documents;

#[path = "language_server/slots.rs"]
mod slots;

#[path = "language_server/rename.rs"]
mod rename;

#[path = "language_server/completion.rs"]
mod completion;

#[path = "language_server/handshake.rs"]
mod handshake;

#[path = "language_server/requests.rs"]
mod requests;

#[path = "language_server/lifecycle.rs"]
mod lifecycle;

#[path = "language_server/processes.rs"]
mod processes;

#[path = "language_server/edits.rs"]
mod edits;
