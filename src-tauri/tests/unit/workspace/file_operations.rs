use super::*;

#[test]
fn viewer_creates_copies_and_moves_entries_inside_the_project() {
    let (dir, workspace) = project();

    fs::create_dir_all(dir.path().join("src/inner")).unwrap();
    fs::create_dir_all(dir.path().join("lib")).unwrap();
    fs::write(dir.path().join("src/a.txt"), "a").unwrap();
    fs::write(dir.path().join("src/inner/b.txt"), "b").unwrap();

    // * Create: a file and a folder, in a folder and in the root; an existing name or a bad one is refused.
    assert_eq!(
        workspace.create_for_viewer("src", "new.txt", false),
        Ok("src/new.txt".to_string())
    );
    assert_eq!(
        workspace.create_for_viewer("", "top", true),
        Ok("top".to_string())
    );
    assert!(dir.path().join("src/new.txt").is_file());
    assert!(dir.path().join("top").is_dir());
    assert_eq!(
        workspace.create_for_viewer("src", "new.txt", false),
        Err(WorkspaceError::Conflict)
    );
    for bad in ["", "a/b", "..", "nul"] {
        assert_eq!(
            workspace.create_for_viewer("src", bad, false),
            Err(WorkspaceError::BadPath),
            "{bad:?}"
        );
    }
    assert_eq!(
        workspace.create_for_viewer("../outside", "x", false),
        Err(WorkspaceError::BadPath)
    );
    assert_eq!(
        workspace.create_for_viewer(".git", "x", false),
        Err(WorkspaceError::Denied)
    );

    // * Copy: a free name each time, a folder with what is inside it.
    assert_eq!(
        workspace.copy_for_viewer("src/a.txt", "src"),
        Ok("src/a copy.txt".to_string())
    );
    assert_eq!(
        workspace.copy_for_viewer("src/a.txt", "src"),
        Ok("src/a copy 2.txt".to_string())
    );
    assert_eq!(
        workspace.copy_for_viewer("src/inner", "lib"),
        Ok("lib/inner".to_string())
    );
    assert_eq!(
        fs::read_to_string(dir.path().join("lib/inner/b.txt")).unwrap(),
        "b"
    );
    assert_eq!(
        workspace.copy_for_viewer("src", "src/inner"),
        Err(WorkspaceError::BadPath)
    );

    // * Move: into a folder, never over an existing entry, a folder never into itself.
    assert_eq!(
        workspace.move_for_viewer("src/a.txt", "lib"),
        Ok("lib/a.txt".to_string())
    );
    assert!(!dir.path().join("src/a.txt").exists());
    assert_eq!(
        fs::read_to_string(dir.path().join("lib/a.txt")).unwrap(),
        "a"
    );
    assert_eq!(
        workspace.move_for_viewer("src/a copy.txt", "lib"),
        Ok("lib/a copy.txt".to_string())
    );
    fs::write(dir.path().join("src/a.txt"), "again").unwrap();
    assert_eq!(
        workspace.move_for_viewer("src/a.txt", "lib"),
        Err(WorkspaceError::Conflict)
    );
    assert_eq!(
        workspace.move_for_viewer("src", "src/inner"),
        Err(WorkspaceError::BadPath)
    );
    assert_eq!(
        workspace.move_for_viewer("src/new.txt", ""),
        Ok("new.txt".to_string())
    );
    assert_eq!(
        workspace.move_for_viewer("lib/a.txt", ".git"),
        Err(WorkspaceError::Denied)
    );
    assert!(dir.path().join("lib/a.txt").is_file());
}

#[test]
fn files_from_outside_the_project_are_imported_under_a_free_name() {
    let (dir, workspace) = project();
    let outside = tempfile::tempdir().unwrap();

    fs::create_dir(dir.path().join("src")).unwrap();
    fs::write(outside.path().join("sync.sh"), "pull").unwrap();
    fs::create_dir(outside.path().join("docs")).unwrap();
    fs::write(outside.path().join("docs/a.md"), "a").unwrap();

    assert_eq!(
        workspace.import_for_viewer(&outside.path().join("sync.sh"), "src"),
        Ok("src/sync.sh".to_string())
    );
    assert_eq!(
        workspace.import_for_viewer(&outside.path().join("sync.sh"), "src"),
        Ok("src/sync copy.sh".to_string())
    );
    assert_eq!(
        workspace.import_for_viewer(&outside.path().join("docs"), ""),
        Ok("docs".to_string())
    );
    assert_eq!(
        fs::read_to_string(dir.path().join("docs/a.md")).unwrap(),
        "a"
    );

    // * A link, a missing file and a relative path are refused; the project folder itself never goes inside.
    symlink(outside.path().join("sync.sh"), outside.path().join("link")).unwrap();
    assert_eq!(
        workspace.import_for_viewer(&outside.path().join("link"), ""),
        Err(WorkspaceError::BadPath)
    );
    assert_eq!(
        workspace.import_for_viewer(&outside.path().join("none"), ""),
        Err(WorkspaceError::NotFound)
    );
    assert_eq!(
        workspace.import_for_viewer(Path::new("sync.sh"), ""),
        Err(WorkspaceError::BadPath)
    );
    assert_eq!(
        workspace.import_for_viewer(dir.path(), "src"),
        Err(WorkspaceError::BadPath)
    );
}

#[test]
fn a_file_is_deleted() {
    let (dir, workspace) = project();

    fs::write(dir.path().join("a.txt"), "x").unwrap();

    assert_eq!(workspace.delete_for_viewer("a.txt"), Ok(()));
    assert!(!dir.path().join("a.txt").exists());
}

#[test]
fn a_folder_is_deleted_with_what_it_holds() {
    let (dir, workspace) = project();

    fs::create_dir_all(dir.path().join("src/inner/deep")).unwrap();
    fs::write(dir.path().join("src/a.txt"), "x").unwrap();
    fs::write(dir.path().join("src/inner/deep/b.txt"), "y").unwrap();
    fs::write(dir.path().join("keep.txt"), "z").unwrap();

    assert_eq!(workspace.delete_for_viewer("src"), Ok(()));
    assert!(!dir.path().join("src").exists());
    assert!(dir.path().join("keep.txt").exists());
}

#[test]
fn deleting_the_root_or_nothing_is_refused() {
    let (dir, workspace) = project();

    for bad in ["", ".", "/", "../x"] {
        assert_eq!(
            workspace.delete_for_viewer(bad),
            Err(WorkspaceError::BadPath),
            "{bad:?}"
        );
    }

    assert!(dir.path().exists());
}

#[test]
fn the_person_may_delete_inside_denied_folders() {
    let (dir, workspace) = project();

    fs::create_dir_all(dir.path().join("storage/app/.backup")).unwrap();
    fs::create_dir_all(dir.path().join("node_modules")).unwrap();
    fs::write(dir.path().join("storage/app/.backup/a.sql"), "x").unwrap();
    fs::write(dir.path().join("node_modules/x"), "x").unwrap();

    assert_eq!(
        workspace.delete_for_viewer("storage/app/.backup/a.sql"),
        Ok(())
    );
    assert_eq!(workspace.delete_for_viewer("node_modules"), Ok(()));

    assert!(!dir.path().join("storage/app/.backup/a.sql").exists());
    assert!(!dir.path().join("node_modules").exists());
    assert!(dir.path().join("storage/app/.backup").exists());
}

#[test]
fn deleting_a_link_leaves_its_target_alone() {
    let (dir, workspace) = project();
    let outside = tempfile::tempdir().unwrap();

    fs::write(outside.path().join("secret.txt"), "x").unwrap();
    symlink(
        outside.path().join("secret.txt"),
        dir.path().join("file-link"),
    )
    .unwrap();
    symlink(outside.path(), dir.path().join("folder-link")).unwrap();

    assert_eq!(workspace.delete_for_viewer("file-link"), Ok(()));
    assert_eq!(workspace.delete_for_viewer("folder-link"), Ok(()));

    assert!(fs::symlink_metadata(dir.path().join("file-link")).is_err());
    assert!(fs::symlink_metadata(dir.path().join("folder-link")).is_err());
    assert!(outside.path().join("secret.txt").exists());
}

#[test]
fn a_path_through_a_link_out_of_the_root_is_refused() {
    let (dir, workspace) = project();
    let outside = tempfile::tempdir().unwrap();

    fs::write(outside.path().join("secret.txt"), "x").unwrap();
    symlink(outside.path(), dir.path().join("out")).unwrap();

    assert_eq!(
        workspace.delete_for_viewer("out/secret.txt"),
        Err(WorkspaceError::BadPath)
    );
    assert!(outside.path().join("secret.txt").exists());
}

#[test]
fn deleting_a_missing_path_is_not_found() {
    let (_dir, workspace) = project();

    assert_eq!(
        workspace.delete_for_viewer("nope.txt"),
        Err(WorkspaceError::NotFound)
    );
    assert_eq!(
        workspace.delete_for_viewer("no/such/file.txt"),
        Err(WorkspaceError::NotFound)
    );
}
