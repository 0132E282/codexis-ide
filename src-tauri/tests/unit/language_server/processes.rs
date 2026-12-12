use super::*;

/// Runs a real program like production does and remembers its process id.
#[cfg(unix)]
struct SpyLauncher {
    inner: ProcessLauncher,
    pids: Mutex<Vec<u32>>,
}

#[cfg(unix)]
impl Launcher for SpyLauncher {
    fn launch(&self) -> io::Result<Transport> {
        let transport = self.inner.launch()?;

        if let Some(child) = &transport.child {
            self.pids.lock().unwrap().push(child.id());
        }

        Ok(transport)
    }
}

#[cfg(unix)]
fn plan(program: &str, arguments: &[&str]) -> LaunchPlan {
    LaunchPlan {
        program: PathBuf::from(program),
        arguments: arguments
            .iter()
            .map(|argument| (*argument).to_string())
            .collect(),
        extra_path: Vec::new(),
        initialization_options: Value::Null,
    }
}

#[cfg(unix)]
fn start_real(fixture: &Fixture, plan: LaunchPlan) -> Arc<SpyLauncher> {
    let launcher = Arc::new(SpyLauncher {
        inner: ProcessLauncher {
            plan,
            root: fixture.root.clone(),
        },
        pids: Mutex::new(Vec::new()),
    });

    fixture
        .servers
        .start_with(
            Sandbox::open(&fixture.root).unwrap(),
            "rust-analyzer",
            launcher.clone(),
            Value::Null,
            HashMap::new(),
        )
        .unwrap();

    launcher
}

#[cfg(unix)]
fn is_alive(pid: u32) -> bool {
    Command::new("/bin/kill")
        .args(["-0", &pid.to_string()])
        .stderr(Stdio::null())
        .status()
        .is_ok_and(|status| status.success())
}

#[cfg(unix)]
#[test]
fn a_real_process_that_never_answers_the_handshake_is_an_error_and_is_gone() {
    let fixture = Fixture::with_limits(Limits {
        initialize: Duration::from_millis(300),
        ..limits()
    });
    let launcher = start_real(&fixture, plan("/bin/sleep", &["30"]));

    fixture.wait_for(ServerState::Error);

    assert_eq!(
        fixture.servers.status(&fixture.root, "rust-analyzer").1,
        Some("language_server.timeout")
    );

    let pid = launcher.pids.lock().unwrap()[0];

    wait_until("process gone", || !is_alive(pid));
}

#[cfg(unix)]
#[test]
fn a_real_process_that_echoes_our_messages_fails_the_handshake() {
    let fixture = Fixture::new();
    let launcher = start_real(&fixture, plan("/bin/cat", &[]));

    fixture.wait_for(ServerState::Error);

    // * `cat` sends our `initialize` back as if it were the server's request; we refuse it and it echoes that error as the answer.
    assert_eq!(
        fixture.servers.status(&fixture.root, "rust-analyzer").1,
        Some("language_server.start_failed")
    );

    let pid = launcher.pids.lock().unwrap()[0];

    wait_until("process gone", || !is_alive(pid));
}

#[cfg(unix)]
#[test]
fn a_program_that_is_gone_says_the_extension_changed() {
    let fixture = Fixture::new();

    start_real(&fixture, plan("/nonexistent/language-server", &[]));
    fixture.wait_for(ServerState::Error);

    assert_eq!(
        fixture.servers.status(&fixture.root, "rust-analyzer").1,
        Some("language_server.extension_changed")
    );
}

#[cfg(unix)]
#[test]
fn stop_all_leaves_no_process_behind_not_even_the_helpers_of_a_server() {
    let fixture = Fixture::new();
    let script = "pwd > cwd.txt; sleep 61 & echo $! > helper.pid; wait";
    let launcher = start_real(&fixture, plan("/bin/sh", &["-c", script]));

    wait_until("helper started", || {
        fixture.root.join("helper.pid").exists()
    });
    wait_until("helper pid written", || {
        fs::read_to_string(fixture.root.join("helper.pid"))
            .is_ok_and(|text| text.trim().parse::<u32>().is_ok())
    });

    let helper: u32 = fs::read_to_string(fixture.root.join("helper.pid"))
        .unwrap()
        .trim()
        .parse()
        .unwrap();
    let pid = launcher.pids.lock().unwrap()[0];

    // * The server runs in the project folder, with no shell around the command but the one it was given.
    assert_eq!(
        fs::read_to_string(fixture.root.join("cwd.txt"))
            .unwrap()
            .trim(),
        fixture.root.display().to_string()
    );
    assert!(is_alive(pid) && is_alive(helper));

    fixture.servers.stop_all();

    wait_until("server gone", || !is_alive(pid));
    wait_until("helper gone", || !is_alive(helper));
    assert!(!fixture.servers.has_session(&fixture.root, "rust-analyzer"));
}

#[test]
fn server_launches_take_only_catalog_plans() {
    let fixture = Fixture::new();
    let plan = LaunchPlan {
        program: PathBuf::from("/bin/sh"),
        arguments: Vec::new(),
        extra_path: Vec::new(),
        initialization_options: Value::Null,
    };

    // * An id outside the catalog never starts, whatever the plan.
    assert_eq!(
        fixture.servers.start(&fixture.root, "evil", plan.clone()),
        Err(LanguageServerError::BadRequest)
    );
    assert_eq!(
        fixture
            .servers
            .start(&fixture.root.join("missing"), "rust-analyzer", plan),
        Err(LanguageServerError::BadPath)
    );
}
