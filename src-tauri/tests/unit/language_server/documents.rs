use super::*;

#[test]
fn documents_opened_while_the_server_starts_are_sent_after_the_handshake() {
    let launcher = FakeLauncher::new(|_, mut ends, received| {
        // * The document is opened right after `start`, usually while the handshake is still going on.
        serve(&mut ends, &received, &incremental(), &silent, |_| {});
    });
    let fixture = Fixture::new();

    fixture.start(&launcher);
    assert_eq!(fixture.open("fn main() {}\n").unwrap(), 1);
    fixture.wait_for(ServerState::Running);
    wait_until("didOpen", || {
        launcher.first("textDocument/didOpen").is_some()
    });

    let methods = launcher.methods();
    let open = launcher.first("textDocument/didOpen").unwrap();

    assert!(
        methods
            .iter()
            .position(|method| method == "initialized")
            .unwrap()
            < methods
                .iter()
                .position(|method| method == "textDocument/didOpen")
                .unwrap()
    );
    assert_eq!(
        open["params"]["textDocument"]["uri"],
        fixture.uri().as_str()
    );
    assert_eq!(open["params"]["textDocument"]["languageId"], "rust");
    assert_eq!(open["params"]["textDocument"]["version"], 1);
    assert_eq!(open["params"]["textDocument"]["text"], "fn main() {}\n");
    assert_eq!(launcher.all("textDocument/didOpen").len(), 1);

    fixture.servers.stop_all();
}

#[test]
fn opening_an_open_document_again_replaces_its_text_and_bumps_the_version() {
    let launcher = FakeLauncher::serving(incremental(), silent);
    let fixture = Fixture::running(&launcher);

    assert_eq!(fixture.open("one").unwrap(), 1);
    assert_eq!(fixture.open("two").unwrap(), 2);
    wait_until("didChange", || {
        launcher.first("textDocument/didChange").is_some()
    });

    let replaced = launcher.first("textDocument/didChange").unwrap();

    assert_eq!(replaced["params"]["textDocument"]["version"], 2);
    assert_eq!(
        replaced["params"]["contentChanges"],
        json!([{ "text": "two" }])
    );
    assert_eq!(fixture.mirror(), Some(("two".to_string(), 2)));

    fixture.servers.stop_all();
}

// ---- document sync -----------------------------------------------------------

#[test]
fn changes_bump_the_version_and_the_mirror_follows_the_editor() {
    let launcher = FakeLauncher::serving(incremental(), silent);
    let fixture = Fixture::running(&launcher);
    let mut editor = "fn à() {\r\n    \"😀\";\r\n}\r\n".to_string();

    fixture.open(&editor).unwrap();

    let edits = [
        change(Some(range((1, 5), (1, 7))), "ả😀"),
        change(Some(range((0, 0), (0, 0))), "// tiêu đề\r\n"),
        change(Some(range((3, 0), (3, 1))), "}\r\n// end"),
    ];

    for (index, edit) in edits.iter().enumerate() {
        let version = fixture
            .servers
            .change_document(
                &fixture.root,
                "rust-analyzer",
                "a.rs",
                std::slice::from_ref(edit),
            )
            .unwrap();

        assert_eq!(version, i64::try_from(index).unwrap() + 2);

        // * The editor applies the same edit by its own offsets.
        let start = crate::language_server_protocol::offset_of(&editor, edit.range.unwrap().start);
        let end = crate::language_server_protocol::offset_of(&editor, edit.range.unwrap().end);

        editor.replace_range(start..end, &edit.text);
    }

    assert_eq!(fixture.mirror().unwrap(), (editor, 4));

    wait_until("three changes", || {
        launcher.all("textDocument/didChange").len() == 3
    });

    let versions: Vec<i64> = launcher
        .all("textDocument/didChange")
        .iter()
        .map(|message| {
            message["params"]["textDocument"]["version"]
                .as_i64()
                .unwrap()
        })
        .collect();

    assert_eq!(versions, vec![2, 3, 4]);
    assert_eq!(
        launcher.all("textDocument/didChange")[0]["params"]["contentChanges"],
        json!([{ "range": { "start": { "line": 1, "character": 5 }, "end": { "line": 1, "character": 7 } }, "text": "ả😀" }])
    );

    fixture.servers.stop_all();
}

#[test]
fn a_server_that_wants_the_whole_text_gets_it_from_the_mirror() {
    let launcher = FakeLauncher::serving(json!({ "textDocumentSync": 1 }), silent);
    let fixture = Fixture::running(&launcher);

    fixture.open("hello").unwrap();
    fixture
        .servers
        .change_document(
            &fixture.root,
            "rust-analyzer",
            "a.rs",
            &[change(Some(range((0, 5), (0, 5))), " world")],
        )
        .unwrap();
    wait_until("didChange", || {
        launcher.first("textDocument/didChange").is_some()
    });

    assert_eq!(
        launcher.first("textDocument/didChange").unwrap()["params"]["contentChanges"],
        json!([{ "text": "hello world" }])
    );

    fixture.servers.stop_all();
}

#[test]
fn saving_sends_the_saved_text_first_when_it_differs_then_didsave() {
    let launcher = FakeLauncher::serving(incremental(), silent);
    let fixture = Fixture::running(&launcher);

    fixture.open("let a=1;").unwrap();

    let save = |text: Option<&str>| {
        fixture
            .servers
            .save_document(
                &fixture.root,
                "rust-analyzer",
                "a.rs",
                text.map(str::to_string),
            )
            .unwrap()
    };

    assert_eq!(save(Some("let a = 1;")), 2);
    assert_eq!(save(Some("let a = 1;")), 2);
    assert_eq!(save(None), 2);

    wait_until("three saves", || {
        launcher.all("textDocument/didSave").len() == 3
    });

    let relevant: Vec<String> = launcher
        .methods()
        .into_iter()
        .filter(|method| method.starts_with("textDocument/did") && method != "textDocument/didOpen")
        .collect();

    assert_eq!(
        relevant,
        vec![
            "textDocument/didChange",
            "textDocument/didSave",
            "textDocument/didSave",
            "textDocument/didSave"
        ]
    );
    assert_eq!(
        launcher.first("textDocument/didSave").unwrap()["params"]["textDocument"]["uri"],
        fixture.uri().as_str()
    );

    fixture.servers.stop_all();
}

#[test]
fn closing_forgets_the_document_and_tells_the_server() {
    let launcher = FakeLauncher::serving(incremental(), silent);
    let fixture = Fixture::running(&launcher);

    fixture.open("x").unwrap();
    fixture
        .servers
        .close_document(&fixture.root, "rust-analyzer", "a.rs");
    wait_until("didClose", || {
        launcher.first("textDocument/didClose").is_some()
    });

    assert_eq!(fixture.mirror(), None);
    assert_eq!(
        fixture.servers.change_document(
            &fixture.root,
            "rust-analyzer",
            "a.rs",
            &[change(None, "y")]
        ),
        Err(LanguageServerError::NotOpen)
    );
    assert_eq!(
        fixture
            .servers
            .save_document(&fixture.root, "rust-analyzer", "a.rs", None),
        Err(LanguageServerError::NotOpen)
    );

    fixture.servers.stop_all();
}

#[test]
fn documents_that_cannot_be_sent_are_refused() {
    let launcher = FakeLauncher::serving(incremental(), silent);
    let fixture = Fixture::running(&launcher);
    let outside = TempDir::new().unwrap();

    fs::write(outside.path().join("secret.rs"), "x").unwrap();

    #[cfg(unix)]
    std::os::unix::fs::symlink(
        outside.path().join("secret.rs"),
        fixture.root.join("link.rs"),
    )
    .unwrap();

    let open = |path: &str, text: String| {
        fixture
            .servers
            .open_document(&fixture.root, "rust-analyzer", path, "rust", text)
    };

    for path in ["../a.rs", "/etc/passwd", "missing.rs", "", "a/../a.rs"] {
        assert_eq!(
            open(path, "x".into()),
            Err(LanguageServerError::BadPath),
            "{path:?}"
        );
    }

    #[cfg(unix)]
    assert_eq!(
        open("link.rs", "x".into()),
        Err(LanguageServerError::BadPath)
    );

    assert_eq!(
        open("a.rs", "x".repeat(MAX_WRITE_BYTES + 1)),
        Err(LanguageServerError::TooLarge)
    );
    assert!(open("a.rs", "x".repeat(MAX_WRITE_BYTES)).is_ok());

    fixture.servers.stop_all();
}

#[test]
fn a_change_that_does_not_fit_leaves_the_document_alone() {
    let launcher = FakeLauncher::serving(incremental(), silent);
    let fixture = Fixture::running(&launcher);

    fixture.open("abc").unwrap();

    let backwards = change(Some(range((0, 2), (0, 1))), "x");
    let fine = change(Some(range((0, 0), (0, 1))), "A");

    assert_eq!(
        fixture.servers.change_document(
            &fixture.root,
            "rust-analyzer",
            "a.rs",
            &[fine.clone(), backwards]
        ),
        Err(LanguageServerError::OutOfSync)
    );
    assert_eq!(fixture.mirror(), Some(("abc".to_string(), 1)));
    assert_eq!(
        fixture.servers.change_document(
            &fixture.root,
            "rust-analyzer",
            "a.rs",
            &[change(None, &"x".repeat(MAX_WRITE_BYTES + 1))]
        ),
        Err(LanguageServerError::TooLarge)
    );
    assert_eq!(fixture.mirror(), Some(("abc".to_string(), 1)));
    assert_eq!(
        fixture
            .servers
            .change_document(&fixture.root, "rust-analyzer", "a.rs", &[fine])
            .unwrap(),
        2
    );

    fixture.servers.stop_all();
}

#[test]
fn documents_are_capped_per_server() {
    let launcher = FakeLauncher::serving(incremental(), silent);
    let fixture = Fixture::running(&launcher);

    for index in 0..MAX_DOCUMENTS {
        fs::write(fixture.root.join(format!("f{index}.rs")), "x").unwrap();
        fixture
            .servers
            .open_document(
                &fixture.root,
                "rust-analyzer",
                &format!("f{index}.rs"),
                "rust",
                "x".into(),
            )
            .unwrap();
    }

    assert_eq!(fixture.open("x"), Err(LanguageServerError::TooMany));

    // * One that is already open can still be replaced.
    assert!(fixture
        .servers
        .open_document(&fixture.root, "rust-analyzer", "f0.rs", "rust", "y".into())
        .is_ok());

    fixture.servers.stop_all();
}

// ---- requests ----------------------------------------------------------------
