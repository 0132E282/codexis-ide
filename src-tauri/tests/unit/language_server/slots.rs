use super::*;

#[test]
fn error_keys_are_fixed_language_server_keys() {
    for error in [
        LanguageServerError::NotRunning,
        LanguageServerError::NotOpen,
        LanguageServerError::Unsupported,
        LanguageServerError::Timeout,
        LanguageServerError::Cancelled,
        LanguageServerError::RequestFailed,
        LanguageServerError::BadPath,
        LanguageServerError::TooLarge,
        LanguageServerError::TooMany,
        LanguageServerError::OutOfSync,
        LanguageServerError::BadRequest,
        LanguageServerError::StartFailed,
        LanguageServerError::EncodingUnsupported,
        LanguageServerError::ExtensionChanged,
        LanguageServerError::NotFound,
        LanguageServerError::Crashed,
        LanguageServerError::Protocol(ProtocolError::TooLarge),
    ] {
        assert!(
            error.key().starts_with("language_server.") || error.key().starts_with("workspace."),
            "{error:?}"
        );
        assert_eq!(error.to_string(), error.key());
    }

    let _unused = Fixture::new().dir;
}

// ---- design contract: stop, features, conversions ---------------------------

#[test]
fn a_stopped_slot_keeps_its_documents_and_starts_again_with_them() {
    let launcher = FakeLauncher::serving(everything(), silent);
    let fixture = Fixture::running(&launcher);

    fixture.open("one").unwrap();
    fixture.servers.stop(&fixture.root, "rust-analyzer");

    assert!(fixture.servers.is_stopped(&fixture.root, "rust-analyzer"));
    assert_eq!(fixture.state(), ServerState::Stopped);
    assert!(fixture.servers.has_session(&fixture.root, "rust-analyzer"));
    assert_eq!(fixture.mirror(), Some(("one".to_string(), 1)));

    // * Opening a file in a stopped slot only mirrors it; the process is not started.
    fixture.open("two").unwrap();

    assert_eq!(launcher.launches(), 1);
    assert_eq!(fixture.mirror(), Some(("two".to_string(), 2)));

    // * A restart (a new start over the stopped slot) sends the mirrored text again.
    fixture.start(&launcher);
    fixture.wait_for(ServerState::Running);

    assert_eq!(launcher.launches(), 2);
    assert!(!fixture.servers.is_stopped(&fixture.root, "rust-analyzer"));

    let opened = launcher.all("textDocument/didOpen");

    assert_eq!(opened.len(), 2);
    assert_eq!(opened[1]["params"]["textDocument"]["text"], "two");

    fixture.servers.stop_all();
}

#[test]
fn slots_can_be_listed_by_server_and_forgotten() {
    let launcher = FakeLauncher::serving(everything(), silent);
    let fixture = Fixture::running(&launcher);

    assert_eq!(
        fixture.servers.slots_of("rust-analyzer"),
        vec![(fixture.root.clone(), false)]
    );

    fixture.open("x").unwrap();

    assert_eq!(
        fixture.servers.slots_of("rust-analyzer"),
        vec![(fixture.root.clone(), true)]
    );
    assert!(fixture.servers.slots_of("intelephense").is_empty());

    fixture.servers.forget(&fixture.root, "rust-analyzer");

    assert!(!fixture.servers.has_session(&fixture.root, "rust-analyzer"));
}

#[test]
fn only_slots_that_start_or_run_count_towards_the_limit_of_eight() {
    let launcher = FakeLauncher::serving(everything(), silent);
    let fixture = Fixture::new();
    let folders: Vec<TempDir> = (0..9).map(|_| TempDir::new().unwrap()).collect();

    for folder in &folders[..8] {
        fixture
            .start_in(&fs::canonicalize(folder.path()).unwrap(), &launcher)
            .unwrap();
    }

    assert_eq!(
        fixture.start_in(&fs::canonicalize(folders[8].path()).unwrap(), &launcher),
        Err(LanguageServerError::TooMany)
    );

    // * A stopped slot no longer counts.
    fixture.servers.stop(
        &fs::canonicalize(folders[0].path()).unwrap(),
        "rust-analyzer",
    );
    fixture
        .start_in(&fs::canonicalize(folders[8].path()).unwrap(), &launcher)
        .unwrap();

    fixture.servers.stop_all();
}

#[test]
fn the_running_state_carries_the_features_the_server_announced() {
    let launcher = FakeLauncher::serving(
        json!({
            "completionProvider": { "resolveProvider": true, "triggerCharacters": [".", ":"] },
            "hoverProvider": true,
            "signatureHelpProvider": { "triggerCharacters": ["("], "retriggerCharacters": [","] },
            "renameProvider": true,
        }),
        silent,
    );
    let fixture = Fixture::running(&launcher);
    let features = fixture
        .servers
        .features(&fixture.root, "rust-analyzer")
        .unwrap();

    assert!(features.completion && features.completion_resolve && features.hover);
    assert_eq!(features.completion_trigger_characters, vec![".", ":"]);
    assert_eq!(features.signature_trigger_characters, vec!["("]);
    assert_eq!(features.signature_retrigger_characters, vec![","]);
    assert!(features.rename && features.prepare_rename);
    assert!(!features.definition && !features.formatting);

    let statuses = fixture.sink.statuses.lock().unwrap().clone();
    let running = statuses
        .iter()
        .find(|event| event.state == ServerState::Running)
        .unwrap();

    assert_eq!(running.features.as_ref(), Some(&features));
    assert_eq!(
        running.root.as_deref(),
        Some(fixture.root.to_str().unwrap())
    );
    assert_eq!(running.server_id, "rust-analyzer");
    assert!(statuses
        .iter()
        .filter(|event| event.state != ServerState::Running)
        .all(|event| event.features.is_none()));

    fixture.servers.stop_all();
    assert_eq!(
        fixture.servers.features(&fixture.root, "rust-analyzer"),
        None
    );
}
