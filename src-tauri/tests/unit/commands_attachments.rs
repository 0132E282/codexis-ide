use super::{generated_images_root, percent_decode, truncate_to_boundary};
use crate::attachments::read_image;
use std::{fs, path::Path};

#[test]
fn generated_image_folder_does_not_grant_access_to_its_parent_or_siblings() {
    let home = tempfile::tempdir().unwrap();
    assert!(generated_images_root(home.path()).is_none());
    let generated = home.path().join(".codex/generated_images");
    fs::create_dir_all(&generated).unwrap();
    fs::write(generated.join("mockup.png"), b"png").unwrap();
    fs::write(home.path().join(".codex/secret.png"), b"private").unwrap();
    fs::write(generated.join("notes.txt"), b"text").unwrap();
    let sibling = home.path().join(".codex/generated_images-old");
    fs::create_dir_all(&sibling).unwrap();
    fs::write(sibling.join("private.png"), b"private").unwrap();
    fs::File::create(generated.join("large.png"))
        .unwrap()
        .set_len((crate::attachments::MAX_BYTES + 1) as u64)
        .unwrap();
    let root = generated_images_root(home.path()).unwrap();
    assert_eq!(root, fs::canonicalize(&generated).unwrap());
    let roots = [root];
    assert_eq!(
        read_image(&roots, &generated, Path::new("mockup.png")).unwrap(),
        b"png"
    );
    assert!(read_image(&roots, &generated, Path::new("../secret.png")).is_err());
    assert!(read_image(&roots, &generated, Path::new("notes.txt")).is_err());
    assert!(read_image(&roots, &generated, &sibling.join("private.png")).is_err());
    assert!(read_image(&roots, &generated, Path::new("large.png")).is_err());
}

#[test]
#[cfg(unix)]
fn generated_images_reject_symlinks_outside_the_folder() {
    let home = tempfile::tempdir().unwrap();
    let generated = home.path().join(".codex/generated_images");
    let outside = tempfile::tempdir().unwrap();
    fs::create_dir_all(&generated).unwrap();
    fs::write(outside.path().join("secret.png"), b"private").unwrap();
    std::os::unix::fs::symlink(
        outside.path().join("secret.png"),
        generated.join("escape.png"),
    )
    .unwrap();
    let roots = [generated_images_root(home.path()).unwrap()];
    assert!(read_image(&roots, &generated, Path::new("escape.png")).is_err());
    fs::remove_file(generated.join("escape.png")).unwrap();
    fs::remove_dir(&generated).unwrap();
    std::os::unix::fs::symlink(outside.path(), &generated).unwrap();
    assert!(generated_images_root(home.path()).is_none());
}

#[test]
fn percent_escapes_are_decoded_and_bad_ones_kept() {
    assert_eq!(percent_decode("a%20b.png"), "a b.png");
    assert_eq!(percent_decode("%E1%BA%A2nh.png"), "Ảnh.png");
    assert_eq!(percent_decode("100%"), "100%");
    assert_eq!(percent_decode("%zz"), "%zz");
}

#[test]
fn long_names_are_cut_on_a_character_boundary() {
    assert_eq!(truncate_to_boundary("abc", 10), "abc");
    assert_eq!(truncate_to_boundary("abcd", 2), "ab");
    assert_eq!(truncate_to_boundary("\u{1EA1}\u{1EA1}", 4), "\u{1EA1}");
}
