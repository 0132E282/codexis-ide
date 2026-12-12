use super::*;

#[test]
fn answers_are_matched_to_requests_by_id_even_when_they_arrive_in_reverse() {
    let launcher = FakeLauncher::new(|_, mut ends, received| {
        let mut held: Vec<Value> = Vec::new();

        while let Some(message) = ends.receive() {
            record(&received, &message);

            let Some(Incoming::Request { id, method, .. }) = classify(message) else {
                continue;
            };

            match method.as_str() {
                "initialize" => ends.reply(&id, json!({ "capabilities": everything() })),
                "shutdown" => ends.reply(&id, Value::Null),
                other => {
                    held.push(json!({ "id": id, "method": other }));

                    // * Both requests are in: answer the second one first.
                    if held.len() == 2 {
                        for request in held.iter().rev() {
                            ends.reply(&request["id"], json!({ "contents": request["method"] }));
                        }
                    }
                }
            }
        }
    });
    let fixture = Fixture::running(&launcher);

    fixture.open("x").unwrap();

    let slow = RequestOptions::default();
    let (hover, definition) = thread::scope(|scope| {
        let hover =
            scope.spawn(|| fixture.request(RequestKind::Hover, Some(position(0, 0)), &slow));
        let definition = scope.spawn(|| {
            // * The hover is sent first.
            wait_until("hover sent", || {
                launcher.first("textDocument/hover").is_some()
            });
            fixture.request(RequestKind::Definition, Some(position(0, 0)), &slow)
        });

        (hover.join().unwrap(), definition.join().unwrap())
    });

    assert_eq!(
        hover.unwrap(),
        json!({ "contents": "textDocument/hover", "range": null })
    );
    assert_eq!(
        definition.unwrap(),
        json!([]),
        "a definition answer that is not a location list becomes an empty list"
    );

    fixture.servers.stop_all();
}

#[test]
fn a_request_without_an_answer_times_out_and_is_cancelled() {
    let launcher = FakeLauncher::serving(everything(), silent);
    let fixture = Fixture::running(&launcher);

    fixture.open("x").unwrap();

    let started = Instant::now();
    let result = fixture.request(
        RequestKind::Hover,
        Some(position(0, 0)),
        &RequestOptions::default(),
    );

    assert_eq!(result, Err(LanguageServerError::Timeout));
    assert!(started.elapsed() < Duration::from_secs(5));

    wait_until("cancel", || launcher.first("$/cancelRequest").is_some());

    let hover = launcher.first("textDocument/hover").unwrap();

    assert_eq!(
        launcher.first("$/cancelRequest").unwrap()["params"]["id"],
        hover["id"]
    );

    // * The session is still usable.
    assert_eq!(fixture.state(), ServerState::Running);

    fixture.servers.stop_all();
}

#[test]
fn a_server_error_is_a_failed_request_not_a_crash() {
    let launcher = FakeLauncher::new(|_, mut ends, received| {
        while let Some(message) = ends.receive() {
            record(&received, &message);

            if let Some(Incoming::Request { id, method, .. }) = classify(message) {
                match method.as_str() {
                    "initialize" => ends.reply(&id, json!({ "capabilities": everything() })),
                    "shutdown" => ends.reply(&id, Value::Null),
                    _ => ends.send(&error_response_message(&id, -32603, "internal error")),
                }
            }
        }
    });
    let fixture = Fixture::running(&launcher);

    fixture.open("x").unwrap();

    assert_eq!(
        fixture.request(
            RequestKind::Hover,
            Some(position(0, 0)),
            &RequestOptions::default()
        ),
        Err(LanguageServerError::RequestFailed)
    );
    assert_eq!(fixture.state(), ServerState::Running);

    fixture.servers.stop_all();
}

#[test]
fn requests_are_refused_before_the_server_runs_and_for_what_it_cannot_do() {
    let launcher = FakeLauncher::serving(json!({ "hoverProvider": true }), silent);
    let fixture = Fixture::new();

    assert_eq!(
        fixture.request(
            RequestKind::Hover,
            Some(position(0, 0)),
            &RequestOptions::default()
        ),
        Err(LanguageServerError::NotRunning)
    );

    fixture.start(&launcher);
    fixture.wait_for(ServerState::Running);

    let options = RequestOptions::default();

    assert_eq!(
        fixture.request(RequestKind::Hover, Some(position(0, 0)), &options),
        Err(LanguageServerError::NotOpen)
    );

    fixture.open("x").unwrap();

    for kind in [
        RequestKind::Completion,
        RequestKind::CompletionResolve,
        RequestKind::SignatureHelp,
        RequestKind::Definition,
        RequestKind::PrepareRename,
        RequestKind::Rename,
        RequestKind::Formatting,
    ] {
        assert_eq!(
            fixture.request(kind, Some(position(0, 0)), &options),
            Err(LanguageServerError::Unsupported),
            "{kind:?}"
        );
    }

    // * What the server can do still needs its inputs.
    assert_eq!(
        fixture.request(RequestKind::Hover, None, &options),
        Err(LanguageServerError::BadRequest)
    );

    fixture.servers.stop_all();
}

#[test]
fn every_kind_of_request_builds_its_lsp_call() {
    let launcher = FakeLauncher::serving(everything(), |method, _| {
        Some(match method {
            "textDocument/definition" | "textDocument/rename" => Value::Null,
            "textDocument/completion" => json!({ "items": [{ "label": "push" }] }),
            "completionItem/resolve" => json!({ "label": "push", "detail": "resolved" }),
            _ => json!({ "ok": method }),
        })
    });
    let fixture = Fixture::running(&launcher);
    let at = Some(position(2, 5));

    fixture.open("x").unwrap();

    let context = json!({ "triggerKind": 2, "triggerCharacter": "." });
    let signature_context =
        json!({ "triggerKind": 2, "triggerCharacter": ".", "isRetrigger": false });
    let options = RequestOptions {
        trigger_kind: Some(2),
        trigger_character: Some(".".into()),
        is_retrigger: false,
        resolve_key: Some("1:0".into()),
        new_name: Some("renamed".into()),
        tab_size: Some(2),
        insert_spaces: Some(false),
    };
    let item = json!({ "label": "push" });

    for kind in [
        RequestKind::Completion,
        RequestKind::CompletionResolve,
        RequestKind::Hover,
        RequestKind::SignatureHelp,
        RequestKind::PrepareRename,
        RequestKind::Formatting,
    ] {
        assert!(fixture.request(kind, at, &options).is_ok(), "{kind:?}");
    }

    fixture
        .request(RequestKind::Definition, at, &options)
        .unwrap();
    fixture.request(RequestKind::Rename, at, &options).unwrap();

    let document = json!({ "uri": fixture.uri() });
    let position_json = json!({ "line": 2, "character": 5 });
    let params = |method: &str| launcher.first(method).unwrap()["params"].clone();

    assert_eq!(
        params("textDocument/completion"),
        json!({ "textDocument": document, "position": position_json, "context": context })
    );
    assert_eq!(params("completionItem/resolve"), item);
    assert_eq!(
        params("textDocument/hover"),
        json!({ "textDocument": document, "position": position_json })
    );
    assert_eq!(
        params("textDocument/signatureHelp"),
        json!({ "textDocument": document, "position": position_json, "context": signature_context })
    );
    assert_eq!(
        params("textDocument/rename"),
        json!({ "textDocument": document, "position": position_json, "newName": "renamed" })
    );
    assert_eq!(
        params("textDocument/formatting"),
        json!({ "textDocument": document, "options": { "tabSize": 2, "insertSpaces": false } })
    );
    assert!(launcher.first("textDocument/prepareRename").is_some());

    fixture.servers.stop_all();
}

#[test]
fn rename_and_formatting_inputs_are_checked() {
    let launcher = FakeLauncher::serving(everything(), |_, _| Some(Value::Null));
    let fixture = Fixture::running(&launcher);

    fixture.open("x").unwrap();

    let rename = |name: Option<&str>| {
        fixture.request(
            RequestKind::Rename,
            Some(position(0, 0)),
            &RequestOptions {
                new_name: name.map(str::to_string),
                ..RequestOptions::default()
            },
        )
    };
    let too_long = "n".repeat(MAX_NEW_NAME_CHARS + 1);

    for bad in [None, Some(""), Some("a\nb"), Some(too_long.as_str())] {
        assert_eq!(rename(bad), Err(LanguageServerError::BadRequest), "{bad:?}");
    }

    assert!(rename(Some("ok")).is_ok());

    for tab_size in [0, 17] {
        assert_eq!(
            fixture.request(
                RequestKind::Formatting,
                None,
                &RequestOptions {
                    tab_size: Some(tab_size),
                    ..RequestOptions::default()
                }
            ),
            Err(LanguageServerError::BadRequest)
        );
    }

    assert!(fixture
        .request(RequestKind::Formatting, None, &RequestOptions::default())
        .is_ok());
    assert_eq!(
        launcher.first("textDocument/formatting").unwrap()["params"]["options"],
        json!({ "tabSize": 4, "insertSpaces": true })
    );

    fixture.servers.stop_all();
}
