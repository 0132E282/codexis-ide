use super::*;

#[test]
fn completion_items_can_be_resolved_until_the_next_completion() {
    let launcher = FakeLauncher::serving(everything(), |method, params| {
        Some(match method {
            "textDocument/completion" => {
                json!([{ "label": "push", "data": 1 }, { "label": "pop" }])
            }
            "completionItem/resolve" => json!({
                "label": params["label"],
                "detail": "resolved",
                "documentation": { "kind": "markdown", "value": "docs" },
            }),
            _ => return None,
        })
    });
    let fixture = Fixture::running(&launcher);
    let at = Some(position(0, 0));
    let options = RequestOptions::default();

    fixture.open("x").unwrap();

    let first = fixture
        .request(RequestKind::Completion, at, &options)
        .unwrap();
    let key = first["items"][1]["resolveKey"]
        .as_str()
        .unwrap()
        .to_string();

    assert_eq!(key, "1:1");

    let resolve = |key: &str| {
        fixture.request(
            RequestKind::CompletionResolve,
            None,
            &RequestOptions {
                resolve_key: Some(key.to_string()),
                ..RequestOptions::default()
            },
        )
    };
    let resolved = resolve(&key).unwrap();

    assert_eq!(resolved["label"], "pop");
    assert_eq!(resolved["detail"], "resolved");
    assert_eq!(resolved["documentation"], "docs");
    assert_eq!(resolved["resolveKey"], key.as_str());

    // * The original item (with its `data`) goes back to the server.
    let sent = launcher.first("completionItem/resolve").unwrap();

    assert_eq!(sent["params"]["label"], "pop");

    for bad in ["", "1", "x:y", "1:9"] {
        assert_eq!(resolve(bad), Err(LanguageServerError::BadRequest), "{bad}");
    }

    // * A newer completion makes the old keys stale.
    fixture
        .request(RequestKind::Completion, at, &options)
        .unwrap();

    assert_eq!(resolve(&key), Err(LanguageServerError::Cancelled));
    assert!(resolve("2:0").is_ok());

    fixture.servers.stop_all();
}

#[test]
fn a_server_without_a_prepare_provider_is_answered_from_the_text() {
    let launcher = FakeLauncher::serving(json!({ "renameProvider": true }), silent);
    let fixture = Fixture::running(&launcher);

    fixture.open("let value = 1;").unwrap();

    let answer = fixture
        .request(
            RequestKind::PrepareRename,
            Some(position(0, 6)),
            &RequestOptions::default(),
        )
        .unwrap();

    assert_eq!(answer["placeholder"], "value");
    assert_eq!(answer["range"]["startColumn"], 5);
    assert_eq!(answer["range"]["endColumn"], 10);
    assert!(launcher.first("textDocument/prepareRename").is_none());

    let nothing = fixture
        .request(
            RequestKind::PrepareRename,
            Some(position(0, 3)),
            &RequestOptions::default(),
        )
        .unwrap();

    assert_eq!(nothing["placeholder"], "let");

    fixture.servers.stop_all();
}

#[test]
fn the_answers_of_hover_signature_and_formatting_are_normalised() {
    let launcher = FakeLauncher::serving(everything(), |method, _| {
        Some(match method {
            "textDocument/hover" => json!({
                "contents": { "kind": "markdown", "value": "docs" },
                "range": { "start": { "line": 0, "character": 0 }, "end": { "line": 0, "character": 2 } },
            }),
            "textDocument/signatureHelp" => json!({
                "signatures": [{ "label": "f(a)", "parameters": [{ "label": "a" }] }],
                "activeParameter": 0,
            }),
            "textDocument/formatting" => json!([
                { "range": { "start": { "line": 0, "character": 0 }, "end": { "line": 0, "character": 1 } }, "newText": "F" }
            ]),
            _ => return None,
        })
    });
    let fixture = Fixture::running(&launcher);
    let at = Some(position(0, 0));
    let options = RequestOptions::default();

    fixture.open("x").unwrap();

    let hover = fixture.request(RequestKind::Hover, at, &options).unwrap();

    assert_eq!(hover["contents"], "docs");
    assert_eq!(hover["range"]["endColumn"], 3);

    let help = fixture
        .request(RequestKind::SignatureHelp, at, &options)
        .unwrap();

    assert_eq!(help["signatures"][0]["parameters"][0]["label"], "a");

    let edits = fixture
        .request(RequestKind::Formatting, None, &options)
        .unwrap();

    assert_eq!(edits[0]["text"], "F");
    assert_eq!(edits[0]["range"]["startLineNumber"], 1);

    fixture.servers.stop_all();
}

#[test]
fn a_cancelled_answer_and_a_superseded_request_are_cancelled() {
    let launcher = FakeLauncher::new(|_, mut ends, received| {
        let mut hovers = 0;

        while let Some(message) = ends.receive() {
            record(&received, &message);

            if let Some(Incoming::Request { id, method, .. }) = classify(message) {
                match method.as_str() {
                    "initialize" => ends.reply(&id, json!({ "capabilities": everything() })),
                    "shutdown" => ends.reply(&id, Value::Null),
                    "textDocument/definition" => {
                        ends.send(&error_response_message(&id, -32800, "cancelled"));
                    }
                    "textDocument/hover" => {
                        hovers += 1;

                        // * The first hover is never answered; the second one is.
                        if hovers == 2 {
                            ends.reply(&id, json!({ "contents": "second" }));
                        }
                    }
                    _ => {}
                }
            }
        }
    });
    let fixture = Fixture::with_limits(Limits {
        request: Duration::from_secs(5),
        ..limits()
    });

    fixture.start(&launcher);
    fixture.wait_for(ServerState::Running);
    fixture.open("x").unwrap();

    assert_eq!(
        fixture.request(
            RequestKind::Definition,
            Some(position(0, 0)),
            &RequestOptions::default()
        ),
        Err(LanguageServerError::Cancelled)
    );

    let (first, second) = thread::scope(|scope| {
        let first = scope.spawn(|| {
            fixture.request(
                RequestKind::Hover,
                Some(position(0, 0)),
                &RequestOptions::default(),
            )
        });

        wait_until("first hover sent", || {
            launcher.first("textDocument/hover").is_some()
        });

        let second = fixture.request(
            RequestKind::Hover,
            Some(position(0, 0)),
            &RequestOptions::default(),
        );

        (first.join().unwrap(), second)
    });

    assert_eq!(first, Err(LanguageServerError::Cancelled));
    assert_eq!(second.unwrap()["contents"], "second");
    assert!(launcher.first("$/cancelRequest").is_some());

    fixture.servers.stop_all();
}

#[test]
fn a_server_that_answers_in_another_position_encoding_is_refused() {
    let launcher = FakeLauncher::serving(json!({ "positionEncoding": "utf-8" }), silent);
    let fixture = Fixture::new();

    fixture.start(&launcher);
    fixture.wait_for(ServerState::Error);

    assert_eq!(
        fixture.servers.status(&fixture.root, "rust-analyzer").1,
        Some("language_server.encoding_unsupported")
    );
}

#[test]
fn wait_started_returns_once_the_server_runs() {
    let launcher = FakeLauncher::serving(everything(), silent);
    let fixture = Fixture::new();

    fixture.start(&launcher);

    let (state, error) =
        fixture
            .servers
            .wait_started(&fixture.root, "rust-analyzer", Duration::from_secs(10));

    assert_eq!((state, error), (ServerState::Running, None));

    fixture.servers.stop_all();
}

#[test]
fn request_options_check_the_trigger_kind() {
    let launcher = FakeLauncher::serving(everything(), |_, _| Some(Value::Null));
    let fixture = Fixture::running(&launcher);

    fixture.open("x").unwrap();

    for kind in [0, 4] {
        assert_eq!(
            fixture.request(
                RequestKind::Completion,
                Some(position(0, 0)),
                &RequestOptions {
                    trigger_kind: Some(kind),
                    ..RequestOptions::default()
                }
            ),
            Err(LanguageServerError::BadRequest)
        );
    }

    fixture.servers.stop_all();
}
