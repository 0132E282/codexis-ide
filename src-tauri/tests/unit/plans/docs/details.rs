use super::*;

#[test]
fn detail_of_a_json_plan_has_sections_tasks_and_files() {
    let (dir, workspace) = project();

    put(
        &dir,
        "d.json",
        r#"{"title":"D","status":"IN_PROGRESS",
        "requirements":[{"id":"REQ-1","source":"user","text":"Do it"}],
        "acceptanceCriteria":[{"id":"AC-1","requirement":"REQ-1","text":"Works"}],
        "openQuestions":[{"id":"Q1","question":"Why?","default":"Because"},"Plain question"],
        "tasks":[{"id":"T1","title":"One","status":"DONE","priority":"P0",
          "filesToChange":[{"path":"a.rs","changes":"x"},"b.rs"]}]}"#,
    );

    let detail = read(&workspace, "docs/plans/d.json").unwrap();

    assert_eq!(detail.summary.title, "D");
    assert_eq!(detail.requirements[0].id.as_deref(), Some("REQ-1"));
    assert_eq!(detail.requirements[0].note.as_deref(), Some("user"));
    assert_eq!(detail.acceptance_criteria[0].text, "Works");
    assert_eq!(detail.open_questions.len(), 2);
    assert_eq!(detail.open_questions[1].text, "Plain question");
    assert_eq!(detail.tasks[0].status, PlanStatus::Done);
    assert_eq!(detail.tasks[0].files, vec!["a.rs", "b.rs"]);
    assert_eq!(detail.tasks[0].priority.as_deref(), Some("P0"));
}

#[test]
fn detail_of_a_markdown_plan_has_blocks() {
    let (dir, workspace) = project();

    put(
        &dir,
        "m.md",
        "---\nstatus: done\n---\n# T\n\nSome\ntext.\n\n- item\n- [x] done\n- [ ] open\n\n```\ncode\n```\n## Sub\n",
    );

    let blocks = read(&workspace, "docs/plans/m.md").unwrap().blocks;

    assert_eq!(
        blocks,
        vec![
            MarkdownBlock::Heading {
                level: 1,
                text: "T".into()
            },
            MarkdownBlock::Paragraph {
                text: "Some text.".into()
            },
            MarkdownBlock::Bullet {
                text: "item".into()
            },
            MarkdownBlock::Checklist {
                text: "done".into(),
                checked: true
            },
            MarkdownBlock::Checklist {
                text: "open".into(),
                checked: false
            },
            MarkdownBlock::Code {
                text: "code".into()
            },
            MarkdownBlock::Heading {
                level: 2,
                text: "Sub".into()
            },
        ]
    );
}

#[test]
fn detail_refuses_other_paths_and_missing_files() {
    let (dir, workspace) = project();

    put(&dir, "ok.json", "{}");
    put(&dir, "index.json", "[]");

    for path in [
        "../secret.json",
        "docs/plans/../../x.json",
        "src/main.rs",
        "docs/plans/index.json",
        "docs/plans/sub/a.json",
        "docs/plans/a.txt",
        "/etc/passwd",
    ] {
        assert_eq!(
            read(&workspace, path).unwrap_err(),
            "plan_docs.bad_path",
            "{path}"
        );
    }

    assert_eq!(
        read(&workspace, "docs/plans/none.json").unwrap_err(),
        "plan_docs.not_found"
    );
    assert!(read(&workspace, "docs/plans/ok.json").is_ok());
}

#[cfg(unix)]
#[test]
fn detail_refuses_a_link_leaving_the_project() {
    use std::os::unix::fs::symlink;

    let (dir, workspace) = project();
    let outside = tempfile::tempdir().unwrap();

    fs::write(outside.path().join("e.json"), "{}").unwrap();
    symlink(
        outside.path().join("e.json"),
        dir.path().join("docs/plans/e.json"),
    )
    .unwrap();

    assert_eq!(
        read(&workspace, "docs/plans/e.json").unwrap_err(),
        "plan_docs.not_found"
    );
}

#[test]
fn fingerprint_of_a_missing_folder_is_empty() {
    let dir = tempfile::tempdir().unwrap();

    assert!(fingerprint(&dir.path().join("docs/plans")).is_empty());
}

#[test]
fn fingerprint_changes_when_a_plan_is_added_edited_or_removed() {
    let (dir, _workspace) = project();
    let folder = dir.path().join("docs/plans");
    let empty = fingerprint(&folder);

    put(&dir, "a.json", "{}");
    let added = fingerprint(&folder);
    assert_ne!(empty, added);
    assert_eq!(added, fingerprint(&folder));

    put(&dir, "a.json", "{\"status\":\"DONE\"}");
    let edited = fingerprint(&folder);
    assert_ne!(added, edited);

    put(&dir, "notes.txt", "ignored");
    assert_eq!(edited, fingerprint(&folder));

    fs::remove_file(folder.join("a.json")).unwrap();
    assert_eq!(empty, fingerprint(&folder));
}

#[test]
fn json_status_is_replaced_in_place_keeping_the_text() {
    let text = "{\n  \"title\": \"A\",\n  \"tasks\": [{\"status\": \"DONE\"}],\n  \"status\": \"DRAFT\",\n  \"zeta\": 1\n}\n";
    let updated = with_json_status(text, "CHO_KIEM_TRA").unwrap();

    assert_eq!(
        updated,
        text.replace("\"status\": \"DRAFT\"", "\"status\": \"CHO_KIEM_TRA\"")
    );
}

#[test]
fn json_status_inside_content_meta_and_missing_status() {
    let wrapped =
        "{\"content\": {\"meta\": {\"status\": \"TODO\"}, \"tasks\": [{\"status\": \"DONE\"}]}}";
    let updated = with_json_status(wrapped, "DONE").unwrap();

    assert!(updated.contains("\"meta\": {\"status\": \"DONE\"}"));
    assert!(updated.contains("\"tasks\": [{\"status\": \"DONE\"}]"));

    let bare = "{\n  \"title\": \"A\"\n}\n";
    let added = with_json_status(bare, "DRAFT").unwrap();

    assert_eq!(
        added,
        "{\n  \"status\": \"DRAFT\",\n  \"title\": \"A\"\n}\n"
    );
    assert!(with_json_status("[1]", "DONE").is_none());
}

#[test]
fn markdown_status_is_set_in_front_matter() {
    let text = "---\ntitle: A\nstatus: draft\ntags: x\n---\n# A\n";

    assert_eq!(
        with_markdown_status(text, "DONE"),
        "---\ntitle: A\nstatus: DONE\ntags: x\n---\n# A\n"
    );
    assert_eq!(
        with_markdown_status("---\ntitle: A\n---\nbody\n", "DONE"),
        "---\ntitle: A\nstatus: DONE\n---\nbody\n"
    );
    assert_eq!(
        with_markdown_status("# A\n", "DRAFT"),
        "---\nstatus: DRAFT\n---\n\n# A\n"
    );
}

#[test]
fn set_status_rewrites_the_file_and_refuses_bad_input() {
    let (dir, workspace) = project();

    put(
        &dir,
        "a.json",
        "{\n  \"title\": \"A\",\n  \"status\": \"DRAFT\"\n}\n",
    );
    assert_eq!(set_status(&workspace, "docs/plans/a.json", "done"), Ok(()));

    let detail = read(&workspace, "docs/plans/a.json").unwrap();

    assert_eq!(detail.summary.status, PlanStatus::Done);
    assert_eq!(
        set_status(&workspace, "docs/plans/a.json", "weird"),
        Err("plan_docs.bad_status")
    );
    assert_eq!(
        set_status(&workspace, "docs/plans/index.json", "done"),
        Err("plan_docs.bad_path")
    );
    assert_eq!(
        set_status(&workspace, "docs/plans/missing.json", "done"),
        Err("plan_docs.not_found")
    );
}

#[test]
fn a_plan_folder_is_read_like_a_plan_file() {
    let (dir, workspace) = project();

    put(
        &dir,
        "my-plan/plan.json",
        r#"{"title": "In a folder", "status": "CHO_KIEM_TRA", "tasks": [{"id": "T1", "status": "DONE"}]}"#,
    );
    put(&dir, "my-plan/evidence/shot.png", "not text");
    put(&dir, "my-plan/notes.md", "# not a plan");

    let list = list(&workspace);

    assert_eq!(list.plans.len(), 1);
    assert_eq!(list.plans[0].path, "docs/plans/my-plan/plan.json");
    assert_eq!(list.plans[0].title, "In a folder");

    let detail = read(&workspace, "docs/plans/my-plan/plan.json").unwrap();

    assert_eq!(detail.tasks.len(), 1);
    assert!(set_status(&workspace, "docs/plans/my-plan/plan.json", "done").is_ok());
    assert_eq!(
        read(&workspace, "docs/plans/my-plan/plan.json")
            .unwrap()
            .summary
            .status,
        PlanStatus::Done
    );
    assert_eq!(
        read(&workspace, "docs/plans/my-plan/notes.md").unwrap_err(),
        "plan_docs.bad_path"
    );
}

#[test]
fn delete_removes_only_a_finished_plan_with_its_folder() {
    let (dir, workspace) = project();

    put(&dir, "done-a/plan.json", r#"{"title":"A","status":"DONE"}"#);
    put(&dir, "done-a/evidence/shot.png", "png");
    put(
        &dir,
        "open-b/plan.json",
        r#"{"title":"B","status":"IN_PROGRESS"}"#,
    );
    put(&dir, "loose.json", r#"{"title":"L","status":"DONE"}"#);
    put(&dir, "loose.md", "# L");

    assert_eq!(
        delete(&workspace, "docs/plans/open-b/plan.json"),
        Err("plan_docs.not_done")
    );
    assert!(dir.path().join("docs/plans/open-b/plan.json").exists());

    assert_eq!(delete(&workspace, "docs/plans/done-a/plan.json"), Ok(()));
    assert!(!dir.path().join("docs/plans/done-a").exists());
    assert!(dir.path().join("docs/plans/open-b").exists());

    assert_eq!(delete(&workspace, "docs/plans/loose.json"), Ok(()));
    assert!(!dir.path().join("docs/plans/loose.json").exists());
    assert!(!dir.path().join("docs/plans/loose.md").exists());

    assert_eq!(
        delete(&workspace, "docs/plans/../../secret.json"),
        Err("plan_docs.bad_path")
    );
    assert_eq!(
        delete(&workspace, "docs/plans/gone.json"),
        Err("plan_docs.not_found")
    );
}
