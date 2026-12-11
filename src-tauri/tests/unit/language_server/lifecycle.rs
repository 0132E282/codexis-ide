use super::*;

#[test]
fn a_server_that_dies_is_restarted_with_its_open_documents() {
    let launcher = FakeLauncher::new(|launch, mut ends, received| {
        if launch == 0 {
            // * The first process dies as soon as it hears of the document.
            let mut handshake_done = false;

            while let Some(message) = ends.receive() {
                record(&received, &message);

                match classify(message) {
                    Some(Incoming::Request { id, method, .. }) if method == "initialize" => {
                        ends.reply(&id, json!({ "capabilities": incremental() }));
                    }
                    Some(Incoming::Notification { method, .. }) if method == "initialized" => {
                        handshake_done = true;
                    }
                    Some(Incoming::Notification { method, .. })
                        if handshake_done && method == "textDocument/didOpen" =>
                    {
                        return;
                    }
                    _ => {}
                }
            }
        } else {
            serve(&mut ends, &received, &incremental(), &silent, |_| {});
        }
    });
    let fixture = Fixture::running(&launcher);

    fixture.open("fn main() {}\n").unwrap();

    wait_until("second process", || launcher.launches() == 2);
    wait_until("document sent again", || {
        launcher.all("textDocument/didOpen").len() == 2
    });
    fixture.wait_for(ServerState::Running);

    let opens = launcher.all("textDocument/didOpen");

    assert_eq!(opens[1]["params"]["textDocument"]["text"], "fn main() {}\n");
    assert_eq!(
        opens[1]["params"]["textDocument"]["uri"],
        fixture.uri().as_str()
    );
    assert_eq!(fixture.mirror(), Some(("fn main() {}\n".to_string(), 1)));
    assert_eq!(
        fixture.sink.states(),
        vec![
            ServerState::Starting,
            ServerState::Running,
            ServerState::Starting,
            ServerState::Running
        ]
    );

    fixture.servers.stop_all();
}

#[test]
fn a_server_that_keeps_dying_ends_in_error_after_three_restarts() {
    let launcher = FakeLauncher::new(|_, mut ends, received| {
        // * Handshake, then gone.
        while let Some(message) = ends.receive() {
            record(&received, &message);

            if let Some(Incoming::Request { id, method, .. }) = classify(message.clone()) {
                if method == "initialize" {
                    ends.reply(&id, json!({ "capabilities": incremental() }));
                }
            }

            if message.get("method").and_then(Value::as_str) == Some("initialized") {
                return;
            }
        }
    });
    let fixture = Fixture::new();

    fixture.start(&launcher);
    fixture.wait_for(ServerState::Error);

    assert_eq!(launcher.launches(), 4);
    assert_eq!(
        fixture.servers.status(&fixture.root, "rust-analyzer"),
        (ServerState::Error, Some("language_server.crashed"))
    );

    // * Editing goes on without a server: documents can still be opened, requests say it is not ready.
    assert!(fixture.open("x").is_ok());
    assert_eq!(
        fixture.request(
            RequestKind::Hover,
            Some(position(0, 0)),
            &RequestOptions::default()
        ),
        Err(LanguageServerError::NotRunning)
    );

    fixture.servers.stop_all();
}

#[test]
fn a_failed_handshake_is_an_error_at_once_without_restarts() {
    let rejected = FakeLauncher::new(|_, mut ends, received| {
        while let Some(message) = ends.receive() {
            record(&received, &message);

            if let Some(Incoming::Request { id, .. }) = classify(message) {
                ends.send(&error_response_message(&id, -32603, "no"));
            }
        }
    });
    let fixture = Fixture::new();

    fixture.start(&rejected);
    fixture.wait_for(ServerState::Error);

    assert_eq!(
        fixture.servers.status(&fixture.root, "rust-analyzer").1,
        Some("language_server.start_failed")
    );
    assert_eq!(rejected.launches(), 1);

    let no_capabilities = FakeLauncher::new(|_, mut ends, received| {
        while let Some(message) = ends.receive() {
            record(&received, &message);

            if let Some(Incoming::Request { id, .. }) = classify(message) {
                ends.reply(&id, json!({ "nothing": true }));
            }
        }
    });
    let other = Fixture::new();

    other.start(&no_capabilities);
    other.wait_for(ServerState::Error);

    assert_eq!(
        other.servers.status(&other.root, "rust-analyzer").1,
        Some("language_server.start_failed")
    );
}

#[test]
fn a_handshake_that_never_finishes_times_out() {
    let launcher = FakeLauncher::new(|_, mut ends, received| {
        while let Some(message) = ends.receive() {
            record(&received, &message);
        }
    });
    let fixture = Fixture::with_limits(Limits {
        initialize: Duration::from_millis(300),
        ..limits()
    });

    fixture.start(&launcher);
    fixture.wait_for(ServerState::Error);

    assert_eq!(
        fixture.servers.status(&fixture.root, "rust-analyzer").1,
        Some("language_server.timeout")
    );
    assert_eq!(launcher.launches(), 1);
}

#[test]
fn a_broken_stream_closes_the_session_and_the_last_error_is_the_protocol_one() {
    for (garbage, key) in [
        (
            "Content-Length: nope\r\n\r\n{}".to_string(),
            "language_server.bad_header",
        ),
        (
            format!("Content-Length: {}\r\n\r\n", 17 * 1024 * 1024),
            "language_server.message_too_large",
        ),
        (
            "Content-Length: 4\r\n\r\nabcd".to_string(),
            "language_server.bad_message",
        ),
    ] {
        let launcher = FakeLauncher::new(move |_, mut ends, received| {
            let garbage = garbage.clone();

            serve(&mut ends, &received, &incremental(), &silent, move |ends| {
                let _ = ends.outgoing.write_all(garbage.as_bytes());
            });
        });
        let fixture = Fixture::new();

        fixture.start(&launcher);
        fixture.wait_for(ServerState::Error);

        assert_eq!(
            fixture.servers.status(&fixture.root, "rust-analyzer").1,
            Some(key)
        );
        assert!(fixture
            .servers
            .log(&fixture.root, "rust-analyzer")
            .iter()
            .any(|line| line.starts_with("protocol error")));
    }
}

#[test]
fn restart_keeps_the_documents_and_starts_a_new_process() {
    let launcher = FakeLauncher::serving(incremental(), silent);
    let fixture = Fixture::running(&launcher);

    fixture.open("fn main() {}\n").unwrap();

    let old_documents = fixture
        .servers
        .stop_taking_documents(&fixture.root, "rust-analyzer");

    assert_eq!(old_documents.len(), 1);
    assert!(!fixture.servers.has_session(&fixture.root, "rust-analyzer"));

    fixture
        .servers
        .start_with(
            Sandbox::open(&fixture.root).unwrap(),
            "rust-analyzer",
            launcher.clone(),
            Value::Null,
            old_documents,
        )
        .unwrap();
    fixture.wait_for(ServerState::Running);
    wait_until("document sent to the new process", || {
        launcher.all("textDocument/didOpen").len() == 2
    });

    assert_eq!(launcher.launches(), 2);
    assert_eq!(fixture.mirror(), Some(("fn main() {}\n".to_string(), 1)));

    fixture.servers.stop_all();
}

// ---- stopping ----------------------------------------------------------------

#[test]
fn a_server_that_ignores_shutdown_is_not_waited_for_longer_than_the_limit() {
    let launcher = FakeLauncher::new(|_, mut ends, received| {
        while let Some(message) = ends.receive() {
            record(&received, &message);

            if let Some(Incoming::Request { id, method, .. }) = classify(message) {
                if method == "initialize" {
                    ends.reply(&id, json!({ "capabilities": incremental() }));
                }
            }
        }
    });
    let fixture = Fixture::running(&launcher);
    let started = Instant::now();

    fixture.servers.stop(&fixture.root, "rust-analyzer");

    assert!(
        started.elapsed() < Duration::from_secs(3),
        "{:?}",
        started.elapsed()
    );
    assert_eq!(fixture.state(), ServerState::Stopped);

    wait_until("exit", || launcher.methods().contains(&"exit".to_string()));
}

#[test]
fn stop_all_stops_every_server_at_the_same_time() {
    let launcher = FakeLauncher::new(|_, mut ends, received| {
        while let Some(message) = ends.receive() {
            record(&received, &message);

            if let Some(Incoming::Request { id, method, .. }) = classify(message) {
                if method == "initialize" {
                    ends.reply(&id, json!({ "capabilities": incremental() }));
                }
            }
        }
    });
    let fixture = Fixture::with_limits(Limits {
        shutdown: Duration::from_millis(500),
        ..limits()
    });
    let folders: Vec<TempDir> = (0..4).map(|_| TempDir::new().unwrap()).collect();

    for folder in &folders {
        fixture.start_in(folder.path(), &launcher).unwrap();
    }

    wait_until("all running", || {
        folders.iter().all(|folder| {
            fixture
                .servers
                .status(&fs::canonicalize(folder.path()).unwrap(), "rust-analyzer")
                .0
                == ServerState::Running
        })
    });

    let started = Instant::now();

    fixture.servers.stop_all();

    // * Four servers that never answer `shutdown`, 0.5 s each: one after the other would take 2 s.
    assert!(
        started.elapsed() < Duration::from_millis(1800),
        "{:?}",
        started.elapsed()
    );

    for folder in &folders {
        assert!(!fixture
            .servers
            .has_session(&fs::canonicalize(folder.path()).unwrap(), "rust-analyzer"));
    }
}

#[test]
fn stopping_a_project_leaves_the_others_and_stopping_a_server_id_stops_it_everywhere() {
    let launcher = FakeLauncher::serving(incremental(), silent);
    let fixture = Fixture::running(&launcher);
    let other = TempDir::new().unwrap();
    let other_root = fs::canonicalize(other.path()).unwrap();

    fixture.start_in(&other_root, &launcher).unwrap();
    wait_until("other running", || {
        fixture.servers.status(&other_root, "rust-analyzer").0 == ServerState::Running
    });

    fixture.servers.stop_root(&other_root);

    assert!(!fixture.servers.has_session(&other_root, "rust-analyzer"));
    assert_eq!(fixture.state(), ServerState::Running);

    fixture.start_in(&other_root, &launcher).unwrap();
    fixture.servers.stop_id("intelephense");

    assert!(fixture.servers.has_session(&other_root, "rust-analyzer"));

    fixture.servers.stop_id("rust-analyzer");

    assert!(!fixture.servers.has_session(&other_root, "rust-analyzer"));
    assert!(!fixture.servers.has_session(&fixture.root, "rust-analyzer"));
}

#[test]
fn a_server_stopped_while_it_is_still_starting_does_not_linger() {
    let launcher = FakeLauncher::new(|_, mut ends, received| {
        // * Never answers `initialize`.
        while let Some(message) = ends.receive() {
            record(&received, &message);
        }
    });
    let fixture = Fixture::with_limits(Limits {
        initialize: Duration::from_secs(30),
        ..limits()
    });

    fixture.start(&launcher);
    wait_until("initialize sent", || launcher.first("initialize").is_some());

    let started = Instant::now();

    fixture.servers.stop(&fixture.root, "rust-analyzer");

    assert!(
        started.elapsed() < Duration::from_secs(5),
        "{:?}",
        started.elapsed()
    );
    assert_eq!(launcher.launches(), 1);
    assert!(fixture.servers.is_stopped(&fixture.root, "rust-analyzer"));
}

// ---- applying a rename -------------------------------------------------------
