//! Manager.
use super::{ContentChange, RequestKind, RequestOptions};

use super::{
    lock, Document, EventSink, Inner, Key, LanguageServerError, LanguageServers, Launcher, Limits,
    ProcessLauncher, Result, Server, ServerFeatures, ServerState, Shared, MAX_SERVERS,
};
use crate::language_server_catalog::{self as catalog, LaunchPlan};
use crate::language_server_protocol::Position;
use crate::permission::Sandbox;
use serde_json::Value;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use std::thread::{self};
use std::time::{Duration, Instant};

impl LanguageServers {
    pub fn new(sink: Arc<dyn EventSink>) -> Self {
        Self::with_limits(sink, Limits::default())
    }

    pub fn with_limits(sink: Arc<dyn EventSink>, limits: Limits) -> Self {
        Self {
            inner: Arc::new(Inner {
                servers: Mutex::new(HashMap::new()),
                sink,
                limits,
            }),
        }
    }

    /// Starts the server `id` for the project at `root` from a plan the catalog built, unless it is already there (any state). The handshake runs on its own thread: this returns at once and the state is `Starting`.
    ///
    /// # Errors
    /// Fails for an unknown server, a root that is not a folder, or when 8 servers already run.
    pub fn start(&self, root: &Path, id: &str, plan: LaunchPlan) -> Result<()> {
        self.start_with_documents(root, id, plan, HashMap::new())
    }

    pub(super) fn start_with_documents(
        &self,
        root: &Path,
        id: &str,
        plan: LaunchPlan,
        documents: HashMap<String, Document>,
    ) -> Result<()> {
        let spec = catalog::spec(id).ok_or(LanguageServerError::BadRequest)?;
        let sandbox = Sandbox::open(root).ok_or(LanguageServerError::BadPath)?;
        let options = plan.initialization_options.clone();
        let launcher = Arc::new(ProcessLauncher {
            plan,
            root: sandbox.root().to_path_buf(),
        });

        self.start_with(sandbox, spec.id, launcher, options, documents)
            .map(|_| ())
    }

    pub(super) fn start_with(
        &self,
        sandbox: Sandbox,
        id: &'static str,
        launcher: Arc<dyn Launcher>,
        initialization_options: Value,
        documents: HashMap<String, Document>,
    ) -> Result<Arc<Server>> {
        let key = Key {
            root: sandbox.root().to_path_buf(),
            id,
        };
        let mut servers = lock(&self.inner.servers);
        let mut documents = documents;

        if let Some(existing) = servers.get(&key) {
            if !existing.is_stopping() {
                return Ok(existing.clone());
            }

            // * A slot the person stopped starts again with the documents it kept.
            documents.extend(std::mem::take(&mut lock(&existing.shared).documents));
            servers.remove(&key);
        }

        let active = servers
            .values()
            .filter(|server| {
                !server.is_stopping()
                    && matches!(
                        lock(&server.shared).state(),
                        ServerState::Starting | ServerState::Running
                    )
            })
            .count();

        if active >= MAX_SERVERS {
            return Err(LanguageServerError::TooMany);
        }

        let server = Arc::new(Server {
            key: key.clone(),
            sandbox,
            launcher,
            initialization_options,
            sink: self.inner.sink.clone(),
            limits: self.inner.limits.clone(),
            stopping: AtomicBool::new(false),
            order: Mutex::new(()),
            shared: Mutex::new(Shared {
                state: Some(ServerState::Starting),
                documents,
                ..Shared::default()
            }),
            supervisor: Mutex::new(None),
        });
        let running = server.clone();

        // * The supervisor handle is stored under the map lock, before anyone can call `stop` on this server.
        *lock(&server.supervisor) = Some(thread::spawn(move || running.supervise()));
        servers.insert(key, server.clone());

        Ok(server)
    }

    pub(super) fn find(&self, root: &Path, id: &str) -> Option<Arc<Server>> {
        lock(&self.inner.servers)
            .iter()
            .find(|(key, _)| key.root == root && key.id == id)
            .map(|(_, server)| server.clone())
    }

    /// The state of the server and the key of its last error; `Stopped` when there is no session.
    pub fn status(&self, root: &Path, id: &str) -> (ServerState, Option<&'static str>) {
        self.find(root, id)
            .map_or((ServerState::Stopped, None), |server| {
                let shared = lock(&server.shared);

                (shared.state(), shared.last_error)
            })
    }

    /// Whether the server of this project has a session in any state.
    pub fn has_session(&self, root: &Path, id: &str) -> bool {
        self.find(root, id).is_some()
    }

    /// The last 500 log lines (the server's stderr, its log messages and our notes).
    pub fn log(&self, root: &Path, id: &str) -> Vec<String> {
        self.find(root, id)
            .map(|server| lock(&server.shared).log.iter().cloned().collect())
            .unwrap_or_default()
    }

    /// Opens a document (or replaces the text of an open one) and returns its version.
    ///
    /// # Errors
    /// Fails when there is no session, the path is not a file of the project, or the text is over the size limit.
    pub fn open_document(
        &self,
        root: &Path,
        id: &str,
        relative: &str,
        language_id: &str,
        text: String,
    ) -> Result<i64> {
        self.session(root, id)?
            .open_document(relative, language_id, text)
    }

    /// Applies change events to the mirror and forwards them; returns the new version.
    ///
    /// # Errors
    /// Fails when the document is not open or a range does not fit the text (the front end must open the document again).
    pub fn change_document(
        &self,
        root: &Path,
        id: &str,
        relative: &str,
        changes: &[ContentChange],
    ) -> Result<i64> {
        self.session(root, id)?.change_document(relative, changes)
    }

    /// Tells the server the document was saved, after sending the saved text first when it differs from the mirror.
    ///
    /// # Errors
    /// Fails when the document is not open.
    pub fn save_document(
        &self,
        root: &Path,
        id: &str,
        relative: &str,
        text: Option<String>,
    ) -> Result<i64> {
        self.session(root, id)?.save_document(relative, text)
    }

    pub fn close_document(&self, root: &Path, id: &str, relative: &str) {
        if let Some(server) = self.find(root, id) {
            server.close_document(relative);
        }
    }

    /// Asks the server about an open document.
    ///
    /// # Errors
    /// Fails when the server is not running, the document is not open, the server cannot do it, or it does not answer in time.
    pub fn request(
        &self,
        root: &Path,
        id: &str,
        relative: &str,
        kind: RequestKind,
        position: Option<Position>,
        options: &RequestOptions,
    ) -> Result<Value> {
        self.session(root, id)?
            .request(relative, kind, position, options)
    }

    pub(super) fn session(&self, root: &Path, id: &str) -> Result<Arc<Server>> {
        self.find(root, id).ok_or(LanguageServerError::NotRunning)
    }

    /// Stops the session and starts it again from `plan`, with the open documents.
    ///
    /// # Errors
    /// Fails like [`LanguageServers::start`].
    pub fn restart(&self, root: &Path, id: &str, plan: LaunchPlan) -> Result<()> {
        let documents = self.stop_taking_documents(root, id);

        self.start_with_documents(root, id, plan, documents)
    }

    pub(super) fn stop_taking_documents(&self, root: &Path, id: &str) -> HashMap<String, Document> {
        let Some(server) = self.remove(root, id) else {
            return HashMap::new();
        };

        server.stop();

        let documents = std::mem::take(&mut lock(&server.shared).documents);

        documents
    }

    pub(super) fn remove(&self, root: &Path, id: &str) -> Option<Arc<Server>> {
        let mut servers = lock(&self.inner.servers);
        let key = servers
            .keys()
            .find(|key| key.root == root && key.id == id)
            .cloned()?;

        servers.remove(&key)
    }

    /// Stops one server of one project (shutdown, then kill after the limit). The slot stays, `Stopped`, with its open documents, so they are sent again by a restart; `is_stopped` tells a later open not to start it.
    pub fn stop(&self, root: &Path, id: &str) {
        if let Some(server) = self.find(root, id) {
            server.stop();
        }
    }

    /// The projects that have a slot for server `id`, and whether the slot holds open documents.
    pub fn slots_of(&self, id: &str) -> Vec<(PathBuf, bool)> {
        lock(&self.inner.servers)
            .iter()
            .filter(|(key, _)| key.id == id)
            .map(|(key, server)| (key.root.clone(), !lock(&server.shared).documents.is_empty()))
            .collect()
    }

    /// Stops the server and drops the slot with its documents.
    pub fn forget(&self, root: &Path, id: &str) {
        if let Some(server) = self.remove(root, id) {
            server.stop();
        }
    }

    /// Whether the person stopped this server and has not restarted it.
    pub fn is_stopped(&self, root: &Path, id: &str) -> bool {
        self.find(root, id)
            .is_some_and(|server| server.is_stopping())
    }

    /// Waits while the server starts; returns its state and last error then (at most `timeout`).
    pub fn wait_started(
        &self,
        root: &Path,
        id: &str,
        timeout: Duration,
    ) -> (ServerState, Option<&'static str>) {
        let started = Instant::now();

        loop {
            let status = self.status(root, id);

            if status.0 != ServerState::Starting || started.elapsed() >= timeout {
                return status;
            }

            thread::sleep(Duration::from_millis(20));
        }
    }

    /// The features of a running server, `None` otherwise.
    pub fn features(&self, root: &Path, id: &str) -> Option<ServerFeatures> {
        let server = self.find(root, id)?;
        let shared = lock(&server.shared);

        (shared.state() == ServerState::Running)
            .then(|| ServerFeatures::from_capabilities(&shared.capabilities))
    }

    /// Stops every server of the project at `root`.
    pub fn stop_root(&self, root: &Path) {
        self.stop_where(|key| key.root == root);
    }

    /// Stops the server `id` in every project (it was switched off or its source changed).
    pub fn stop_id(&self, id: &str) {
        self.stop_where(|key| key.id == id);
    }

    /// Stops everything, all servers at the same time: the app is closing.
    pub fn stop_all(&self) {
        self.stop_where(|_| true);
    }

    pub(super) fn stop_where(&self, matches: impl Fn(&Key) -> bool) {
        let stopped: Vec<Arc<Server>> = {
            let mut servers = lock(&self.inner.servers);
            let keys: Vec<Key> = servers.keys().filter(|key| matches(key)).cloned().collect();

            keys.iter().filter_map(|key| servers.remove(key)).collect()
        };

        thread::scope(|scope| {
            for server in &stopped {
                scope.spawn(|| server.stop());
            }
        });
    }
}
