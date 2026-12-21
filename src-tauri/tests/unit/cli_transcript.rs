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
