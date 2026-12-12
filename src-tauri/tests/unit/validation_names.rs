use super::*;

fn key<T>(result: Result<T, ValidationError>) -> String {
    result.err().expect("rejected").key().to_string()
}

#[test]
fn display_name_bounds() {
    assert!(display_name("Phúc").is_ok());
    assert!(display_name(&"a".repeat(100)).is_ok());
    assert!(display_name(&"é".repeat(100)).is_ok());
    assert_eq!(key(display_name(&"a".repeat(101))), KEY_TOO_LONG);
    assert_eq!(key(display_name(&"é".repeat(101))), KEY_TOO_LONG);
    assert_eq!(key(display_name("")), KEY_EMPTY);
    assert_eq!(key(display_name("  \t ")), KEY_EMPTY);
    assert_eq!(key(display_name("a\nb")), KEY_CONTROL_CHAR);
    assert_eq!(key(display_name("a\0b")), KEY_CONTROL_CHAR);
    assert!(display_name("Nguyễn Hoàng 🚀").is_ok());
}

#[test]
fn entry_name_rules() {
    assert!(entry_name("main.rs").is_ok());
    assert!(entry_name("báo cáo.md").is_ok());
    assert!(entry_name("archive..tar").is_ok());
    assert!(entry_name(" padded.txt \n").is_ok());
    assert!(entry_name(&"a".repeat(255)).is_ok());
    assert_eq!(key(entry_name(&"a".repeat(256))), KEY_TOO_LONG);
    assert_eq!(key(entry_name("")), KEY_EMPTY);
    assert_eq!(key(entry_name("   ")), KEY_EMPTY);
    assert_eq!(key(entry_name("..")), KEY_RESERVED_NAME);
    assert_eq!(key(entry_name(".")), KEY_RESERVED_NAME);
    assert_eq!(key(entry_name("../x")), KEY_FORBIDDEN_CHAR);
    assert_eq!(key(entry_name("a/b")), KEY_FORBIDDEN_CHAR);
    assert_eq!(key(entry_name("a\\b")), KEY_FORBIDDEN_CHAR);
    assert_eq!(key(entry_name("a\0b")), KEY_CONTROL_CHAR);
}

#[test]
fn entry_name_counts_bytes_not_characters() {
    // 128 two-byte characters are 256 bytes.
    assert!(entry_name(&"é".repeat(127)).is_ok());
    assert_eq!(key(entry_name(&"é".repeat(128))), KEY_TOO_LONG);
}

#[test]
fn path_rules() {
    assert!(relative_path("src/lib.rs").is_ok());
    assert!(relative_path("tài liệu/ghi chú.md").is_ok());
    assert!(relative_path(&"a".repeat(4096)).is_ok());
    assert_eq!(key(relative_path(&"a".repeat(4097))), KEY_TOO_LONG);
    assert_eq!(key(relative_path("")), KEY_EMPTY);
    assert_eq!(key(relative_path("a\0b")), KEY_CONTROL_CHAR);
}

#[test]
fn commit_message_rules() {
    assert!(commit_message("fix: lỗi\n\nMô tả\tchi tiết\r\n").is_ok());
    assert!(commit_message(&"a".repeat(10_000)).is_ok());
    assert_eq!(key(commit_message(&"a".repeat(10_001))), KEY_TOO_LONG);
    assert_eq!(key(commit_message("")), KEY_EMPTY);
    assert_eq!(key(commit_message(" \n ")), KEY_EMPTY);
    assert_eq!(key(commit_message("a\0b")), KEY_CONTROL_CHAR);
    assert_eq!(key(commit_message("a\u{1b}[31m")), KEY_CONTROL_CHAR);
}

#[test]
fn branch_name_rules() {
    for good in [
        "main",
        "feature/đăng-nhập",
        "release-1.2",
        "a.b/c_d",
        "v1.0.0",
    ] {
        assert!(branch_name(good).is_ok(), "{good}");
    }

    for bad in [
        "-rf",
        "a..b",
        "a b",
        "a~1",
        "a^",
        "a:b",
        "a?",
        "a*",
        "a[",
        "a\\b",
        "/a",
        "a/",
        "a//b",
        ".a",
        "a/.b",
        "a.",
        "a.lock",
        "a/b.lock/c",
        "@",
        "a@{u}",
    ] {
        assert_eq!(key(branch_name(bad)), KEY_BAD_BRANCH, "{bad}");
    }

    assert_eq!(key(branch_name("")), KEY_EMPTY);
    assert_eq!(key(branch_name("a\0b")), KEY_CONTROL_CHAR);
    assert!(branch_name(&"a".repeat(255)).is_ok());
    assert_eq!(key(branch_name(&"a".repeat(256))), KEY_TOO_LONG);
}

#[test]
fn run_id_rules() {
    assert!(run_id("run-lx3k9-0", "run-").is_ok());
    assert!(run_id("run-A_b-9", "run-").is_ok());
    assert!(run_id(&format!("run-{}", "a".repeat(60)), "run-").is_ok());
    assert_eq!(
        key(run_id(&format!("run-{}", "a".repeat(61)), "run-")),
        KEY_BAD_RUN_ID
    );

    for bad in [
        "", "run-", "abc", "run-a/b", "run-a b", "run-a\0", "run-..", "run-é", "RUN-1",
    ] {
        assert_eq!(key(run_id(bad, "run-")), KEY_BAD_RUN_ID, "{bad}");
    }

    assert!(run_id("bg-1", "bg-").is_ok());
}

#[test]
fn question_and_snippet_rules() {
    assert!(question("Giải thích đoạn này?").is_ok());
    assert_eq!(key(question("  ")), KEY_EMPTY);
    assert_eq!(key(question("a\0")), KEY_CONTROL_CHAR);
    assert!(question(&"a".repeat(20_000)).is_ok());
    assert_eq!(key(question(&"a".repeat(20_001))), KEY_TOO_LONG);

    assert!(snippet("").is_ok());
    assert!(snippet("fn main() {\n\tprintln!(\"é\");\n}").is_ok());
    assert_eq!(key(snippet("a\0")), KEY_CONTROL_CHAR);
    assert!(snippet(&"a".repeat(1_000_000)).is_ok());
    assert_eq!(key(snippet(&"a".repeat(1_000_001))), KEY_TOO_LONG);
}

#[test]
fn error_never_carries_the_value() {
    let error = entry_name("secret-token/\0").unwrap_err();

    assert!(!error.to_string().contains("secret"));
    assert_eq!(String::from(error), KEY_CONTROL_CHAR);
}
