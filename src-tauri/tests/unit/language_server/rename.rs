use super::*;

#[test]
fn definitions_come_back_as_project_paths_or_external_paths() {
    let fixture_dir = Fixture::new();
    let uri_in = file_uri(&fixture_dir.root.join("a.rs"));
    let answer_in = uri_in.clone();
    let launcher = FakeLauncher::serving(everything(), move |method, _| {
        (method == "textDocument/definition").then(|| {
            json!([
                { "uri": answer_in, "range": { "start": { "line": 3, "character": 1 }, "end": { "line": 3, "character": 4 } } },
                {
                    "targetUri": "file:///usr/lib/rustlib/src/lib.rs",
                    "targetRange": { "start": { "line": 0, "character": 0 }, "end": { "line": 9, "character": 0 } },
                    "targetSelectionRange": { "start": { "line": 1, "character": 1 }, "end": { "line": 1, "character": 3 } },
                },
                { "uri": "http://example.com/x", "range": { "start": { "line": 0, "character": 0 }, "end": { "line": 0, "character": 0 } } },
            ])
        })
    });

    fixture_dir.start(&launcher);
    fixture_dir.wait_for(ServerState::Running);
    fixture_dir.open("x").unwrap();

    let reply = fixture_dir
        .request(
            RequestKind::Definition,
            Some(position(0, 0)),
            &RequestOptions::default(),
        )
        .unwrap();

    assert_eq!(
        reply,
        json!([
            { "path": "a.rs", "external": null, "range": { "startLineNumber": 4, "startColumn": 2, "endLineNumber": 4, "endColumn": 5 } },
            { "path": null, "external": "/usr/lib/rustlib/src/lib.rs", "range": { "startLineNumber": 2, "startColumn": 2, "endLineNumber": 2, "endColumn": 4 } },
        ])
    );

    fixture_dir.servers.stop_all();
}

/// Runs a rename against a server that answers with `answer`; `b.rs` and `.env` exist next to the fixture's `a.rs`.
fn rename_with(answer: impl FnOnce(&Fixture) -> Value) -> (Fixture, Result<Value>) {
    let fixture = Fixture::new();

    fs::write(fixture.root.join("b.rs"), "let b = 1;\n").unwrap();
    fs::write(fixture.root.join(".env"), "SECRET=1\n").unwrap();

    let answer = answer(&fixture);
    let launcher = FakeLauncher::serving(everything(), move |method, _| {
        (method == "textDocument/rename").then(|| answer.clone())
    });

    fixture.start(&launcher);
    fixture.wait_for(ServerState::Running);
    fixture.open("fn main() {}\n").unwrap();

    let reply = fixture.request(
        RequestKind::Rename,
        Some(position(0, 0)),
        &RequestOptions {
            new_name: Some("new".into()),
            ..RequestOptions::default()
        },
    );

    fixture.servers.stop_all();

    (fixture, reply)
}

fn edit_at(line: u32) -> Value {
    json!({ "range": { "start": { "line": line, "character": 0 }, "end": { "line": line, "character": 2 } }, "newText": "new" })
}

#[test]
fn a_rename_is_returned_as_edits_per_project_file_and_nothing_is_written() {
    let (fixture, reply) = rename_with(|fixture| {
        let uri = |name: &str| file_uri(&fixture.root.join(name));

        json!({ "changes": {
            uri("a.rs"): [edit_at(0)],
            uri(".env"): [edit_at(0)],
            "file:///etc/hosts": [edit_at(0)],
            uri("gone.rs"): [edit_at(0)],
        } })
    });
    let reply = reply.unwrap();
    let files = reply["files"].as_array().unwrap();

    assert_eq!(files.len(), 1);
    assert_eq!(files[0]["path"], "a.rs");
    assert_eq!(files[0]["expectedHash"], workspace::hash("fn main() {}\n"));
    assert_eq!(files[0]["editCount"], 1);
    assert_eq!(files[0]["edits"][0]["text"], "new");
    assert_eq!(files[0]["edits"][0]["range"]["startLineNumber"], 1);
    assert_eq!(files[0]["edits"][0]["range"]["endColumn"], 3);

    let skipped: Vec<(&str, &str)> = reply["skipped"]
        .as_array()
        .unwrap()
        .iter()
        .map(|entry| {
            (
                entry["display"].as_str().unwrap(),
                entry["reason"].as_str().unwrap(),
            )
        })
        .collect();

    assert!(skipped.contains(&("/etc/hosts", "workspace.bad_path")));
    assert!(skipped.contains(&(".env", "workspace.denied")));
    assert!(skipped.contains(&("gone.rs", "workspace.not_found")));
    assert_eq!(skipped.len(), 3);

    // * The rename only described changes.
    assert_eq!(
        fs::read_to_string(fixture.root.join("b.rs")).unwrap(),
        "let b = 1;\n"
    );
    assert_eq!(
        fs::read_to_string(fixture.root.join("a.rs")).unwrap(),
        "fn main() {}\n"
    );
}

#[test]
fn document_changes_win_over_changes_and_resource_operations_are_unsupported() {
    let (_, reply) = rename_with(|fixture| {
        let uri = |name: &str| file_uri(&fixture.root.join(name));

        json!({
            "changes": { uri("a.rs"): [edit_at(0)] },
            "documentChanges": [{
                "textDocument": { "uri": uri("b.rs"), "version": null },
                "edits": [edit_at(0), { "range": edit_at(1)["range"], "newText": "again", "annotationId": "x" }],
            }],
        })
    });
    let reply = reply.unwrap();
    let files = reply["files"].as_array().unwrap();

    assert_eq!(files.len(), 1);
    assert_eq!(files[0]["path"], "b.rs");
    assert_eq!(files[0]["editCount"], 2);
    assert_eq!(files[0]["edits"][1]["text"], "again");

    let (_, reply) = rename_with(|fixture| {
        let uri = file_uri(&fixture.root.join("b.rs"));

        json!({ "documentChanges": [
            { "textDocument": { "uri": uri, "version": null }, "edits": [edit_at(0)] },
            { "kind": "rename", "oldUri": uri, "newUri": format!("{uri}2") },
        ] })
    });

    assert_eq!(reply, Err(LanguageServerError::Unsupported));
}

// ---- what the server sends on its own ----------------------------------------
