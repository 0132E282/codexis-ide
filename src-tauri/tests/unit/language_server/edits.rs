use super::*;

fn workspace_with(files: &[(&str, &str)]) -> (TempDir, Workspace) {
    let dir = TempDir::new().unwrap();

    for (path, content) in files {
        let full = dir.path().join(path);

        fs::create_dir_all(full.parent().unwrap()).unwrap();
        fs::write(full, content).unwrap();
    }

    let workspace = Workspace::open(dir.path()).unwrap();

    (dir, workspace)
}

/// Start and end (line, character) of an edit, and its new text.
type Edit<'a> = ((u32, u32), (u32, u32), &'a str);

fn file_edit(path: &str, content: &str, edits: &[Edit]) -> FileEdit {
    FileEdit {
        path: path.to_string(),
        expected_hash: Some(workspace::hash(content)),
        edits: edits
            .iter()
            .map(|(start, end, new_text)| TextEditInput {
                range: range(*start, *end),
                text: (*new_text).to_string(),
            })
            .collect(),
    }
}

#[test]
fn confirmed_edits_are_written_with_the_hash_they_were_computed_against() {
    let (dir, workspace) =
        workspace_with(&[("a.rs", "let old = old + 1;\n"), ("src/b.rs", "old();\n")]);
    let report = apply_file_edits(
        &workspace,
        &[
            file_edit(
                "a.rs",
                "let old = old + 1;\n",
                &[((0, 4), (0, 7), "new"), ((0, 10), (0, 13), "new")],
            ),
            file_edit("src/b.rs", "old();\n", &[((0, 0), (0, 3), "new")]),
        ],
    );

    assert_eq!(report.written, vec!["a.rs", "src/b.rs"]);
    assert!(report.failed.is_empty());
    assert_eq!(
        fs::read_to_string(dir.path().join("a.rs")).unwrap(),
        "let new = new + 1;\n"
    );
    assert_eq!(
        fs::read_to_string(dir.path().join("src/b.rs")).unwrap(),
        "new();\n"
    );
}

#[test]
fn a_file_that_changed_since_or_is_off_limits_is_not_written_and_the_others_are() {
    let (dir, workspace) = workspace_with(&[
        ("a.rs", "one\n"),
        ("b.rs", "two\n"),
        (".env", "SECRET=1\n"),
        ("vendor/c.rs", "three\n"),
    ]);

    // * b.rs was edited after the rename was computed; a.rs is fine and still written.
    fs::write(dir.path().join("b.rs"), "two edited\n").unwrap();

    let report = apply_file_edits(
        &workspace,
        &[
            file_edit("a.rs", "one\n", &[((0, 0), (0, 3), "uno")]),
            file_edit("b.rs", "two\n", &[((0, 0), (0, 3), "dos")]),
            file_edit(".env", "SECRET=1\n", &[((0, 0), (0, 6), "X")]),
            file_edit("vendor/c.rs", "three\n", &[((0, 0), (0, 5), "tres")]),
            file_edit("../outside.rs", "x", &[]),
            file_edit("missing.rs", "x", &[]),
        ],
    );

    assert_eq!(report.written, vec!["a.rs"]);
    assert_eq!(
        report.failed,
        vec![
            FailedEdit {
                path: "b.rs".into(),
                error: "workspace.conflict"
            },
            FailedEdit {
                path: ".env".into(),
                error: "workspace.denied"
            },
            FailedEdit {
                path: "vendor/c.rs".into(),
                error: "workspace.denied"
            },
            FailedEdit {
                path: "../outside.rs".into(),
                error: "workspace.bad_path"
            },
            FailedEdit {
                path: "missing.rs".into(),
                error: "workspace.not_found"
            },
        ]
    );
    assert_eq!(
        fs::read_to_string(dir.path().join("a.rs")).unwrap(),
        "uno\n"
    );
    assert_eq!(
        fs::read_to_string(dir.path().join("b.rs")).unwrap(),
        "two edited\n"
    );
    assert_eq!(
        fs::read_to_string(dir.path().join(".env")).unwrap(),
        "SECRET=1\n"
    );
}

#[test]
fn overlapping_edits_and_oversized_results_are_refused() {
    let (dir, workspace) = workspace_with(&[("a.rs", "abcdef\n")]);
    let overlapping = file_edit(
        "a.rs",
        "abcdef\n",
        &[((0, 0), (0, 3), "x"), ((0, 2), (0, 4), "y")],
    );
    let huge = file_edit(
        "a.rs",
        "abcdef\n",
        &[((0, 0), (0, 1), &"z".repeat(MAX_WRITE_BYTES))],
    );

    assert_eq!(
        apply_file_edits(&workspace, &[overlapping]).failed,
        vec![FailedEdit {
            path: "a.rs".into(),
            error: "language_server.bad_request"
        }]
    );
    assert_eq!(
        apply_file_edits(&workspace, &[huge]).failed,
        vec![FailedEdit {
            path: "a.rs".into(),
            error: "workspace.too_large"
        }]
    );
    assert_eq!(
        fs::read_to_string(dir.path().join("a.rs")).unwrap(),
        "abcdef\n"
    );
}

// ---- real processes ----------------------------------------------------------
