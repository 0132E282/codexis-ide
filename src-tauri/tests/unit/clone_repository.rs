use super::*;
use std::fs;
use tempfile::TempDir;

#[test]
fn clones_a_temporary_repository_without_overwriting_existing_paths() {
    let temp = TempDir::new().unwrap();
    let source = temp.path().join("source");
    fs::create_dir(&source).unwrap();
    assert!(Command::new("git")
        .args(["init", "-q"])
        .arg(&source)
        .status()
        .unwrap()
        .success());
    let target = clone_to(source.to_str().unwrap(), temp.path(), "copy", None).unwrap();
    assert!(Path::new(&target).join(".git").is_dir());
    fs::write(Path::new(&target).join("keep"), "safe").unwrap();
    assert_eq!(
        clone_to(source.to_str().unwrap(), temp.path(), "copy", None).unwrap_err(),
        "projects.clone_destination_exists"
    );
    assert_eq!(
        fs::read_to_string(Path::new(&target).join("keep")).unwrap(),
        "safe"
    );
    assert!(clone_to(source.to_str().unwrap(), temp.path(), "../escape", None).is_err());
    assert!(clone_repository("--upload-pack=bad", temp.path().to_str().unwrap(), "x").is_err());
}
