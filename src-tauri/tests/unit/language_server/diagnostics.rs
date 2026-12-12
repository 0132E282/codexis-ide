use super::*;

#[test]
fn diagnostics_are_sent_in_editor_coordinates_and_cleared_on_close_and_stop() {
    let fixture = Fixture::new();
    let a = fixture.uri();
    let launcher = FakeLauncher::new(move |_, mut ends, received| {
        serve(&mut ends, &received, &everything(), &silent, |ends| {
            ends.send(&notification_message(
                    "textDocument/publishDiagnostics",
                    json!({
                        "uri": a,
                        "version": 3,
                        "diagnostics": [
                            {
                                "range": { "start": { "line": 0, "character": 3 }, "end": { "line": 0, "character": 4 } },
                                "severity": 2,
                                "message": "unused",
                                "source": "rustc",
                                "code": 42,
                                "relatedInformation": [{ "location": { "uri": "file:///secret" } }]
                            },
                            { "message": "no range" },
                            { "range": { "start": { "line": 1, "character": 0 }, "end": { "line": 1, "character": 1 } }, "message": "x", "code": "E1" }
                        ]
                    }),
                ));
        });
    });

    fixture.start(&launcher);
    fixture.open("fn main() {}").unwrap();
    wait_until("diagnostics", || {
        !fixture.sink.diagnostics.lock().unwrap().is_empty()
    });

    let first = fixture.sink.diagnostics.lock().unwrap()[0].clone();

    assert_eq!(first.path, "a.rs");
    assert_eq!(first.version, Some(3));
    assert_eq!(first.server_id, "rust-analyzer");
    assert_eq!(first.diagnostics.len(), 2);
    assert_eq!(first.diagnostics[0]["range"]["startColumn"], 4);
    assert_eq!(first.diagnostics[0]["severity"], 2);
    assert_eq!(first.diagnostics[0]["code"], "42");
    assert_eq!(first.diagnostics[0]["source"], "rustc");
    assert!(first.diagnostics[0].get("relatedInformation").is_none());
    assert_eq!(first.diagnostics[1]["severity"], 1);
    assert_eq!(first.diagnostics[1]["code"], "E1");

    fixture
        .servers
        .close_document(&fixture.root, "rust-analyzer", "a.rs");

    let after_close = fixture
        .sink
        .diagnostics
        .lock()
        .unwrap()
        .last()
        .unwrap()
        .clone();

    assert!(after_close.diagnostics.is_empty());
    assert_eq!(after_close.path, "a.rs");

    fixture.open("again").unwrap();
    fixture.servers.stop(&fixture.root, "rust-analyzer");

    let after_stop = fixture
        .sink
        .diagnostics
        .lock()
        .unwrap()
        .last()
        .unwrap()
        .clone();

    assert!(after_stop.diagnostics.is_empty());
}
