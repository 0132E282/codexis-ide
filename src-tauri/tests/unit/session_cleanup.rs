use super::*;

const HOUR: Duration = Duration::from_secs(60 * 60);
const DAY: Duration = Duration::from_secs(24 * 60 * 60);
const LARGE_BYTES: usize = 50 * 1024;

/// A Claude projects folder and a fake filesystem root its project names resolve against.
struct Fixture {
    _sessions: tempfile::TempDir,
    _filesystem: tempfile::TempDir,
    sessions_root: PathBuf,
    filesystem_root: PathBuf,
}

fn fixture() -> Fixture {
    let sessions = tempfile::tempdir().unwrap();
    let filesystem = tempfile::tempdir().unwrap();
    let sessions_root = sessions.path().to_path_buf();
    let filesystem_root = filesystem.path().to_path_buf();

    Fixture {
        _sessions: sessions,
        _filesystem: filesystem,
        sessions_root,
        filesystem_root,
    }
}

/// Writes a session file of `size` bytes last modified `age` ago.
fn session(root: &Path, relative: &str, size: usize, age: Duration) -> PathBuf {
    let path = root.join(relative);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(&path, vec![b'x'; size]).unwrap();
    fs::File::options()
        .write(true)
        .open(&path)
        .unwrap()
        .set_modified(SystemTime::now() - age)
        .unwrap();
    path
}

fn suggestions_for(
    fixture: &Fixture,
    kind: CliKind,
    protected_sessions: &HashSet<String>,
) -> HashMap<String, Vec<SuggestionReason>> {
    let context = SuggestContext {
        kind,
        filesystem_root: &fixture.filesystem_root,
        protected_sessions,
        now: SystemTime::now(),
    };
    let names: HashMap<String, String> = list_under(&fixture.sessions_root, SystemTime::now())
        .unwrap()
        .into_iter()
        .map(|session| (session.file.id, session.file.name))
        .collect();

    suggest_under(&fixture.sessions_root, &context)
        .unwrap()
        .into_iter()
        .map(|suggestion| (names[&suggestion.id].clone(), suggestion.reasons))
        .collect()
}

#[test]
fn a_recent_large_session_of_an_existing_project_is_not_suggested() {
    let fixture = fixture();
    fs::create_dir_all(fixture.filesystem_root.join("work/my-app")).unwrap();
    session(
        &fixture.sessions_root,
        "-work-my-app/normal.jsonl",
        LARGE_BYTES,
        2 * DAY,
    );

    let suggestions = suggestions_for(&fixture, CliKind::Claude, &HashSet::new());

    assert!(suggestions.is_empty(), "{suggestions:?}");
}

#[test]
fn a_project_that_is_gone_is_suggested_and_one_that_exists_is_not() {
    let fixture = fixture();
    fs::create_dir_all(fixture.filesystem_root.join("work/.hidden/app")).unwrap();
    session(
        &fixture.sessions_root,
        "-work--hidden-app/kept.jsonl",
        LARGE_BYTES,
        2 * DAY,
    );
    session(
        &fixture.sessions_root,
        "-work-deleted-app/gone.jsonl",
        LARGE_BYTES,
        2 * DAY,
    );

    let suggestions = suggestions_for(&fixture, CliKind::Claude, &HashSet::new());

    assert_eq!(suggestions.len(), 1, "{suggestions:?}");
    assert_eq!(suggestions["gone"], vec![SuggestionReason::MissingProject]);
}

#[test]
fn a_temp_folder_project_is_suggested() {
    let fixture = fixture();
    fs::create_dir_all(
        fixture
            .filesystem_root
            .join("private/var/folders/ab/xyz/T/run1"),
    )
    .unwrap();
    session(
        &fixture.sessions_root,
        "-private-var-folders-ab-xyz-T-run1/temp.jsonl",
        LARGE_BYTES,
        2 * DAY,
    );

    let suggestions = suggestions_for(&fixture, CliKind::Claude, &HashSet::new());

    assert_eq!(suggestions["temp"], vec![SuggestionReason::TempProject]);
}

#[test]
fn temp_prefixes_match_whole_folder_names_only() {
    assert!(is_temp_project("-tmp"));
    assert!(is_temp_project("-tmp-build"));
    assert!(is_temp_project("-private-var-folders-ab-xyz-T-run"));
    assert!(!is_temp_project("-tmpfiles-app"));
    assert!(!is_temp_project("-Users-me-tmp"));
}

#[test]
fn a_tiny_session_is_suggested() {
    let fixture = fixture();
    fs::create_dir_all(fixture.filesystem_root.join("work/app")).unwrap();
    session(
        &fixture.sessions_root,
        "-work-app/tiny.jsonl",
        usize::try_from(SUGGEST_TINY_BYTES).unwrap() - 1,
        2 * DAY,
    );
    session(&fixture.sessions_root, "-work-app/empty.jsonl", 0, 2 * DAY);

    let suggestions = suggestions_for(&fixture, CliKind::Claude, &HashSet::new());

    assert_eq!(suggestions["tiny"], vec![SuggestionReason::Tiny]);
    assert_eq!(suggestions["empty"], vec![SuggestionReason::Tiny]);
}

#[test]
fn an_old_session_is_suggested() {
    let fixture = fixture();
    fs::create_dir_all(fixture.filesystem_root.join("work/app")).unwrap();
    session(
        &fixture.sessions_root,
        "-work-app/old.jsonl",
        LARGE_BYTES,
        SUGGEST_OLD_AGE + DAY,
    );

    let suggestions = suggestions_for(&fixture, CliKind::Claude, &HashSet::new());

    assert_eq!(suggestions["old"], vec![SuggestionReason::Old]);
}

#[test]
fn a_session_changed_within_the_hour_is_never_suggested() {
    let fixture = fixture();
    session(
        &fixture.sessions_root,
        "-tmp-gone/recent.jsonl",
        0,
        HOUR / 2,
    );

    let suggestions = suggestions_for(&fixture, CliKind::Claude, &HashSet::new());

    assert!(suggestions.is_empty(), "{suggestions:?}");
}

#[test]
fn a_session_a_saved_chat_can_resume_is_never_suggested() {
    let fixture = fixture();
    session(
        &fixture.sessions_root,
        "-tmp-gone/resumable.jsonl",
        0,
        SUGGEST_OLD_AGE + DAY,
    );
    session(
        &fixture.sessions_root,
        "-tmp-gone/resumable/subagents/agent-1.jsonl",
        0,
        SUGGEST_OLD_AGE + DAY,
    );
    let protected_sessions = HashSet::from(["resumable".to_string()]);

    let suggestions = suggestions_for(&fixture, CliKind::Claude, &protected_sessions);

    assert!(suggestions.is_empty(), "{suggestions:?}");
}

#[test]
fn codex_sessions_use_size_and_age_and_respect_saved_chats() {
    let fixture = fixture();
    session(
        &fixture.sessions_root,
        "2026/01/02/rollout-2026-01-02T10-00-00-aaaa.jsonl",
        LARGE_BYTES,
        SUGGEST_OLD_AGE + DAY,
    );
    session(
        &fixture.sessions_root,
        "2026/01/02/rollout-2026-01-02T11-00-00-bbbb.jsonl",
        0,
        SUGGEST_OLD_AGE + DAY,
    );
    session(
        &fixture.sessions_root,
        "2026/11/20/rollout-2026-11-20T10-00-00-cccc.jsonl",
        LARGE_BYTES,
        2 * DAY,
    );
    let protected_sessions = HashSet::from(["bbbb".to_string()]);

    let suggestions = suggestions_for(&fixture, CliKind::Codex, &protected_sessions);

    assert_eq!(suggestions.len(), 1, "{suggestions:?}");
    assert_eq!(
        suggestions["rollout-2026-01-02T10-00-00-aaaa"],
        vec![SuggestionReason::Old]
    );
}

#[test]
fn several_reasons_are_reported_together() {
    let fixture = fixture();
    session(
        &fixture.sessions_root,
        "-tmp-vanished/all.jsonl",
        10,
        SUGGEST_OLD_AGE + DAY,
    );

    let suggestions = suggestions_for(&fixture, CliKind::Claude, &HashSet::new());

    assert_eq!(
        suggestions["all"],
        vec![
            SuggestionReason::TempProject,
            SuggestionReason::MissingProject,
            SuggestionReason::Tiny,
            SuggestionReason::Old,
        ]
    );
}

#[test]
fn project_names_encode_like_claude() {
    assert_eq!(encode_project_name("my.app"), "my-app");
    assert_eq!(encode_project_name("a b_c"), "a-b-c");
    assert_eq!(encode_project_name("a😀"), "a--");
}

/// Names of the listed temp files, newest first.
fn temp_names(dir: &Path, referenced: &HashSet<String>) -> Vec<String> {
    list_temp_under(dir, referenced, SystemTime::now())
        .unwrap()
        .into_iter()
        .map(|file| file.name)
        .collect()
}

#[test]
fn temp_listing_skips_recent_files_folders_and_symlinks() {
    let cache = tempfile::tempdir().unwrap();
    let outside = tempfile::tempdir().unwrap();
    let dir = cache.path().join("attachments");
    session(&dir, "aaaa-old.png", 10, 2 * HOUR);
    session(&dir, "bbbb-new.png", 10, Duration::from_secs(60));
    session(&dir, "nested/cccc-inner.png", 10, 2 * HOUR);
    let target = session(outside.path(), "secret.png", 10, 2 * HOUR);
    #[cfg(unix)]
    std::os::unix::fs::symlink(&target, dir.join("dddd-link.png")).unwrap();

    assert_eq!(temp_names(&dir, &HashSet::new()), vec!["aaaa-old.png"]);
}

#[test]
fn temp_listing_of_a_missing_folder_is_empty() {
    let cache = tempfile::tempdir().unwrap();

    assert!(temp_names(&cache.path().join("attachments"), &HashSet::new()).is_empty());
}

#[test]
fn temp_listing_marks_files_a_saved_chat_shows() {
    let cache = tempfile::tempdir().unwrap();
    let dir = cache.path().join("attachments");
    session(&dir, "aaaa-shown.png", 10, 2 * HOUR);
    session(&dir, "bbbb-free.png", 10, 3 * HOUR);
    let prefix = dir.display().to_string();
    let prompts = vec![format!("look\n@{prefix}/aaaa-shown.png\nthanks")];
    let referenced = attachment_names(&prompts, &prefix);

    let files = list_temp_under(&dir, &referenced, SystemTime::now()).unwrap();
    let in_chat: Vec<(&str, bool)> = files
        .iter()
        .map(|file| (file.name.as_str(), file.in_chat))
        .collect();

    assert_eq!(
        in_chat,
        vec![("aaaa-shown.png", true), ("bbbb-free.png", false)]
    );
}

#[test]
fn attachment_names_take_only_safe_name_characters_after_the_folder() {
    let prompts = vec![
        "@/c/attachments/ab12-image.png\n@/c/attachments/cd34-a_b.c-d.txt end".to_string(),
        "/c/attachments-other/x.png and /c/attachments/ and /c/attachmentsy.png".to_string(),
    ];

    let mut names: Vec<String> = attachment_names(&prompts, "/c/attachments")
        .into_iter()
        .collect();
    names.sort();

    assert_eq!(names, vec!["ab12-image.png", "cd34-a_b.c-d.txt"]);
}

#[test]
fn temp_suggestions_include_old_files_not_shown_in_a_chat() {
    let cache = tempfile::tempdir().unwrap();
    let dir = cache.path().join("attachments");
    session(&dir, "aaaa-old.png", 10, 2 * HOUR);
    session(&dir, "bbbb-shown.png", 10, 2 * HOUR);
    session(&dir, "cccc-new.png", 10, Duration::from_secs(60));
    let referenced = HashSet::from(["bbbb-shown.png".to_string()]);

    let suggestions = suggest_temp_under(&dir, &referenced, SystemTime::now()).unwrap();

    assert_eq!(
        suggestions,
        vec![SessionSuggestion {
            id: "aaaa-old.png".into(),
            reasons: vec![SuggestionReason::TempFile],
        }]
    );
}

#[test]
fn temp_delete_requires_confirmation() {
    let cache = tempfile::tempdir().unwrap();
    let dir = cache.path().join("attachments");
    let path = session(&dir, "aaaa-old.png", 10, 2 * HOUR);

    assert_eq!(
        delete_temp_under(&dir, &["aaaa-old.png".into()], false, SystemTime::now()),
        Err(SessionCleanupError::ConfirmRequired)
    );
    assert!(path.exists());
}

#[test]
fn temp_delete_removes_only_the_requested_old_files() {
    let cache = tempfile::tempdir().unwrap();
    let dir = cache.path().join("attachments");
    let first = session(&dir, "aaaa-one.png", 10, 2 * HOUR);
    let kept = session(&dir, "bbbb-two.png", 20, 2 * HOUR);
    let third = session(&dir, "cccc-three.png", 30, 2 * HOUR);
    let recent = session(&dir, "dddd-new.png", 40, Duration::from_secs(60));

    let result = delete_temp_under(
        &dir,
        &[
            "aaaa-one.png".into(),
            "cccc-three.png".into(),
            "cccc-three.png".into(),
            "dddd-new.png".into(),
            "missing.png".into(),
        ],
        true,
        SystemTime::now(),
    )
    .unwrap();

    assert_eq!(
        result,
        SessionCleanupResult {
            deleted: 2,
            bytes: 40
        }
    );
    assert!(!first.exists());
    assert!(!third.exists());
    assert!(kept.exists());
    assert!(recent.exists());
}

#[test]
fn temp_delete_rejects_names_that_leave_the_folder() {
    let cache = tempfile::tempdir().unwrap();
    let dir = cache.path().join("attachments");
    session(&dir, "aaaa-inside.png", 10, 2 * HOUR);
    let sibling = session(cache.path(), "sibling.png", 10, 2 * HOUR);
    let nested = session(&dir, "nested/inner.png", 10, 2 * HOUR);
    let outside = tempfile::tempdir().unwrap();
    let target = session(outside.path(), "secret.png", 10, 2 * HOUR);
    #[cfg(unix)]
    std::os::unix::fs::symlink(&target, dir.join("eeee-link.png")).unwrap();

    let result = delete_temp_under(
        &dir,
        &[
            "../sibling.png".into(),
            "..".into(),
            ".".into(),
            "nested/inner.png".into(),
            "nested\\inner.png".into(),
            "nested".into(),
            sibling.display().to_string(),
            target.display().to_string(),
            "eeee-link.png".into(),
            String::new(),
        ],
        true,
        SystemTime::now(),
    )
    .unwrap();

    assert_eq!(
        result,
        SessionCleanupResult {
            deleted: 0,
            bytes: 0
        }
    );
    assert!(sibling.exists());
    assert!(nested.exists());
    assert!(target.exists());
    assert!(dir.join("eeee-link.png").symlink_metadata().is_ok());
    assert!(dir.join("aaaa-inside.png").exists());
}

#[test]
fn plain_file_names_are_single_normal_components() {
    assert!(is_plain_file_name("ab12-image.png"));
    assert!(is_plain_file_name("a..b.png"));
    for name in ["", ".", "..", "../x", "a/b", "a\\b", "/abs", "x\0y"] {
        assert!(!is_plain_file_name(name), "{name:?}");
    }
}

/// Project, label and temp flag of each listed session, by name.
fn projects_for(
    fixture: &Fixture,
    kind: CliKind,
    encoded_home: Option<&str>,
) -> HashMap<String, (String, String, bool)> {
    let root = fs::canonicalize(&fixture.sessions_root).unwrap();
    let mut sessions = list_under(&root, SystemTime::now()).unwrap();
    assign_projects(
        kind,
        &root,
        &mut sessions,
        &fixture.filesystem_root,
        encoded_home,
    );

    sessions
        .into_iter()
        .map(|session| {
            (
                session.file.name,
                (
                    session.file.project,
                    session.file.project_label,
                    session.file.is_temp_project,
                ),
            )
        })
        .collect()
}

#[test]
fn claude_sessions_are_grouped_by_project_with_a_readable_label() {
    let fixture = fixture();
    fs::create_dir_all(fixture.filesystem_root.join("home/me/dev/jam-bernard")).unwrap();
    session(
        &fixture.sessions_root,
        "-home-me-dev-jam-bernard/one.jsonl",
        10,
        2 * HOUR,
    );
    session(
        &fixture.sessions_root,
        "-home-me-dev-jam-bernard/one/subagents/agent-a.jsonl",
        10,
        2 * HOUR,
    );
    session(
        &fixture.sessions_root,
        "-home-me-gone-app/two.jsonl",
        10,
        2 * HOUR,
    );
    session(
        &fixture.sessions_root,
        "-private-var-folders-jk-T/three.jsonl",
        10,
        2 * HOUR,
    );
    session(&fixture.sessions_root, "top.jsonl", 10, 2 * HOUR);

    let projects = projects_for(&fixture, CliKind::Claude, Some("-home-me"));
    let bernard = (
        "-home-me-dev-jam-bernard".to_string(),
        "jam-bernard".to_string(),
        false,
    );

    assert_eq!(projects["one"], bernard);
    assert_eq!(projects["agent-a"], bernard);
    assert_eq!(
        projects["two"],
        (
            "-home-me-gone-app".to_string(),
            "gone-app".to_string(),
            false
        )
    );
    assert!(projects["three"].2);
    assert_eq!(projects["top"], (String::new(), String::new(), false));
}

#[test]
fn codex_sessions_are_grouped_by_month() {
    let fixture = fixture();
    session(
        &fixture.sessions_root,
        "2026/11/30/rollout-a.jsonl",
        10,
        2 * HOUR,
    );

    let projects = projects_for(&fixture, CliKind::Codex, None);

    assert_eq!(
        projects["rollout-a"],
        ("2026/11".to_string(), "2026/11".to_string(), false)
    );
}

/// The panel reads these exact keys; an older binary without `tempFiles` broke "Optimize with AI".
#[test]
fn suggestions_serialize_with_the_keys_the_panel_reads() {
    let suggestions = SessionSuggestions {
        suggestions: vec![SessionSuggestion {
            id: "a".into(),
            reasons: vec![SuggestionReason::Tiny],
        }],
        temp_files: vec![SessionSuggestion {
            id: "aaaa-x.png".into(),
            reasons: vec![SuggestionReason::TempFile],
        }],
    };

    assert_eq!(
        serde_json::to_value(&suggestions).unwrap(),
        serde_json::json!({
            "suggestions": [{ "id": "a", "reasons": ["tiny"] }],
            "tempFiles": [{ "id": "aaaa-x.png", "reasons": ["temp_file"] }],
        })
    );
}
