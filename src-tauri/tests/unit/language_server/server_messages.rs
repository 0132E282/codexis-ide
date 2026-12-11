use super::*;

#[test]
fn requests_from_the_server_are_answered_and_it_may_not_edit_files() {
    let launcher = FakeLauncher::new(|_, mut ends, received| {
        serve(&mut ends, &received, &incremental(), &silent, |ends| {
            ends.send(&request_message(
                101,
                "workspace/configuration",
                json!({ "items": [{}, {}] }),
            ));
            ends.send(&request_message(
                102,
                "client/registerCapability",
                json!({ "registrations": [] }),
            ));
            ends.send(&request_message(
                103,
                "window/workDoneProgress/create",
                json!({ "token": 1 }),
            ));
            ends.send(&request_message(
                104,
                "workspace/applyEdit",
                json!({ "edit": { "changes": {} } }),
            ));
            ends.send(&request_message(105, "custom/unknown", Value::Null));
            ends.send(&request_message(
                106,
                "workspace/diagnostic/refresh",
                Value::Null,
            ));
            ends.send(&notification_message(
                "window/logMessage",
                json!({ "type": 3, "message": "indexing done" }),
            ));
            ends.send(&notification_message("$/progress", json!({ "token": 1 })));
            let _ = write!(ends.stderr, "boom: something\nsecond line");
        });
    });
    let fixture = Fixture::running(&launcher);

    wait_until("six answers", || {
        launcher
            .messages()
            .iter()
            .filter(|message| message.get("method").is_none() && message.get("id").is_some())
            .count()
            >= 6
    });

    let answer = |id: u64| {
        launcher
            .messages()
            .into_iter()
            .find(|message| {
                message.get("id") == Some(&json!(id)) && message.get("method").is_none()
            })
            .unwrap()
    };

    assert_eq!(answer(101)["result"], json!([null, null]));
    assert_eq!(answer(102)["result"], Value::Null);
    assert_eq!(answer(103)["result"], Value::Null);
    assert_eq!(answer(104)["result"]["applied"], false);
    assert_eq!(answer(105)["error"]["code"], METHOD_NOT_FOUND);
    assert_eq!(answer(106)["result"], Value::Null);

    wait_until("log lines", || {
        let log = fixture.servers.log(&fixture.root, "rust-analyzer");

        log.iter().any(|line| line == "indexing done")
            && log.iter().any(|line| line == "stderr: boom: something")
    });

    fixture.servers.stop_all();
}

#[test]
fn diagnostics_become_project_relative_events_and_outside_files_are_dropped() {
    let fixture = Fixture::new();
    let uri = file_uri(&fixture.root.join("a.rs"));
    let outside = "file:///etc/hosts".to_string();
    let launcher = FakeLauncher::new(move |_, mut ends, received| {
        let (uri, outside) = (uri.clone(), outside.clone());

        serve(&mut ends, &received, &incremental(), &silent, move |ends| {
            let diagnostic = json!({
                "range": { "start": { "line": 0, "character": 3 }, "end": { "line": 0, "character": 7 } },
                "severity": 1,
                "message": "mismatched types",
                "relatedInformation": [{ "location": { "uri": "file:///Users/someone/x.rs" }, "message": "here" }],
            });

            ends.send(&notification_message(
                "textDocument/publishDiagnostics",
                json!({ "uri": outside, "diagnostics": [diagnostic.clone()] }),
            ));
            ends.send(&notification_message(
                "textDocument/publishDiagnostics",
                json!({ "uri": uri, "diagnostics": [diagnostic] }),
            ));
            ends.send(&notification_message(
                "textDocument/publishDiagnostics",
                json!({ "uri": uri, "diagnostics": [] }),
            ));
        });
    });

    fixture.start(&launcher);
    wait_until("two events", || {
        fixture.sink.diagnostics.lock().unwrap().len() == 2
    });

    let events = fixture.sink.diagnostics.lock().unwrap().clone();

    assert_eq!(events[0].path, "a.rs");
    assert_eq!(events[0].server_id, "rust-analyzer");
    assert_eq!(events[0].root, fixture.root.display().to_string());
    assert_eq!(events[0].diagnostics.len(), 1);
    assert_eq!(events[0].diagnostics[0]["message"], "mismatched types");
    assert!(events[0].diagnostics[0].get("relatedInformation").is_none());
    assert!(events[1].diagnostics.is_empty());

    fixture.servers.stop_all();
}

// ---- failures ---------------------------------------------------------------
