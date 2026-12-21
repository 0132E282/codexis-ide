use super::{parse_transcript, TranscriptFormat, TranscriptMessage};

#[test]
fn parses_claude_text_and_ignores_tool_results() {
    let input = r#"{"type":"user","message":{"role":"user","content":"hello"}}
{"type":"user","message":{"role":"user","content":[{"type":"tool_result","content":"secret"}]}}
{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"hello back"}]}}"#;
    assert_eq!(
        parse_transcript(input, TranscriptFormat::Claude).unwrap(),
        vec![
            TranscriptMessage {
                role: "user".into(),
                text: "hello".into()
            },
            TranscriptMessage {
                role: "assistant".into(),
                text: "hello back".into()
            },
        ]
    );
}

#[test]
fn parses_codex_and_rejects_invalid_json() {
    let input = r#"{"type":"response_item","payload":{"type":"message","role":"assistant","content":[{"type":"output_text","text":"done"}]}}"#;
    assert_eq!(
        parse_transcript(input, TranscriptFormat::Codex).unwrap()[0].text,
        "done"
    );
    assert!(parse_transcript("{", TranscriptFormat::Codex).is_err());
}

#[test]
fn reads_only_exact_session_and_workspace() {
    use super::read_session_transcript;
    use std::fs;
    use std::path::Path;
    let root = tempfile::tempdir().unwrap();
    let workspace = Path::new("/workspace/project");
    fs::write(root.path().join("session-1.jsonl"), "{\"sessionId\":\"session-1\",\"cwd\":\"/workspace/project\",\"type\":\"user\",\"message\":{\"role\":\"user\",\"content\":\"hello\"}}\n").unwrap();
    assert_eq!(
        read_session_transcript(
            root.path(),
            workspace,
            "session-1",
            TranscriptFormat::Claude
        )
        .unwrap()
        .unwrap()[0]
            .text,
        "hello"
    );
    assert!(read_session_transcript(
        root.path(),
        Path::new("/other"),
        "session-1",
        TranscriptFormat::Claude
    )
    .unwrap()
    .is_none());
    assert!(read_session_transcript(
        root.path(),
        workspace,
        "../session-1",
        TranscriptFormat::Claude
    )
    .is_err());
    fs::write(root.path().join("rollout-2026-session-2.jsonl"), "{\"type\":\"session_meta\",\"payload\":{\"id\":\"session-2\",\"cwd\":\"/workspace/project\"}}\n{\"type\":\"response_item\",\"payload\":{\"type\":\"message\",\"role\":\"assistant\",\"content\":[{\"type\":\"output_text\",\"text\":\"done\"}]}}\n").unwrap();
    assert_eq!(
        read_session_transcript(root.path(), workspace, "session-2", TranscriptFormat::Codex)
            .unwrap()
            .unwrap()[0]
            .text,
        "done"
    );
}
