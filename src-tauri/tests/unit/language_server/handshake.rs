use super::*;

#[test]
fn the_handshake_makes_the_server_running_and_stop_ends_it_politely() {
    let launcher = FakeLauncher::serving(incremental(), silent);
    let fixture = Fixture::running(&launcher);

    assert_eq!(
        launcher.methods()[..2],
        ["initialize".to_string(), "initialized".to_string()]
    );

    let initialize = launcher.first("initialize").unwrap();
    let root_uri = file_uri(&fixture.root);

    assert_eq!(initialize["params"]["rootUri"], root_uri.as_str());
    assert_eq!(
        initialize["params"]["workspaceFolders"][0]["uri"],
        root_uri.as_str()
    );
    assert_eq!(
        initialize["params"]["capabilities"]["general"]["positionEncodings"],
        json!(["utf-16"])
    );
    assert_eq!(
        initialize["params"]["capabilities"]["workspace"]["applyEdit"],
        false
    );
    assert_eq!(
        initialize["params"]["capabilities"]["workspace"]["workspaceEdit"]["resourceOperations"],
        json!([])
    );

    fixture.servers.stop(&fixture.root, "rust-analyzer");

    wait_until("exit", || launcher.methods().contains(&"exit".to_string()));

    let methods = launcher.methods();
    let shutdown = methods
        .iter()
        .position(|method| method == "shutdown")
        .unwrap();
    let exit = methods.iter().position(|method| method == "exit").unwrap();

    assert!(shutdown < exit);
    assert!(fixture.servers.is_stopped(&fixture.root, "rust-analyzer"));
    assert_eq!(fixture.state(), ServerState::Stopped);
    assert_eq!(
        fixture.sink.states(),
        vec![
            ServerState::Starting,
            ServerState::Running,
            ServerState::Stopped
        ]
    );
}

#[test]
fn starting_twice_keeps_one_process_and_another_project_gets_its_own() {
    let launcher = FakeLauncher::serving(incremental(), silent);
    let fixture = Fixture::running(&launcher);

    fixture.start(&launcher);
    fixture.start(&launcher);

    let other = Fixture::new();
    let other_launcher = FakeLauncher::serving(incremental(), silent);

    fixture.start_in(&other.root, &other_launcher).unwrap();

    wait_until("second project", || {
        fixture.servers.status(&other.root, "rust-analyzer").0 == ServerState::Running
    });

    assert_eq!(launcher.launches(), 1);
    assert_eq!(other_launcher.launches(), 1);

    fixture.servers.stop_all();
}

#[test]
fn at_most_eight_servers_run_at_once() {
    let launcher = FakeLauncher::serving(incremental(), silent);
    let fixture = Fixture::new();
    let folders: Vec<TempDir> = (0..9).map(|_| TempDir::new().unwrap()).collect();

    for folder in &folders[..8] {
        fixture.start_in(folder.path(), &launcher).unwrap();
    }

    assert_eq!(
        fixture.start_in(folders[8].path(), &launcher),
        Err(LanguageServerError::TooMany)
    );

    fixture.servers.stop_all();

    // * Stopped servers free their places.
    assert!(fixture.start_in(folders[8].path(), &launcher).is_ok());

    fixture.servers.stop_all();
}
