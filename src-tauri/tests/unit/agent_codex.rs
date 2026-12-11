use super::*;

#[test]
fn codex_lines_map_to_events() {
    let thread = r#"{"type":"thread.started","thread_id":"t1"}"#;
    let message = r#"{"type":"item.completed","item":{"type":"agent_message","text":"Hi"}}"#;
    let notice = r#"{"type":"item.completed","item":{"type":"error","message":"noise"}}"#;
    let failed = r#"{"type":"turn.failed","error":{"message":"bad model"}}"#;

    assert_eq!(
        CodexAgent.parse_line(thread),
        vec![Event::Session("t1".into())]
    );
    assert_eq!(
        CodexAgent.parse_line(message),
        vec![Event::Text("Hi".into())]
    );
    assert!(CodexAgent.parse_line(notice).is_empty());
    assert_eq!(
        CodexAgent.parse_line(failed),
        vec![Event::Error("bad model".into())]
    );
    assert!(CodexAgent.parse_line("not json").is_empty());
}

#[test]
fn codex_turn_completed_gives_context_assumed_format() {
    let done = r#"{"type":"turn.completed","usage":{"input_tokens":1000,"cached_input_tokens":400,"output_tokens":20}}"#;
    let events = CodexAgent.parse_line(done);
    let [Event::Context(json)] = events.as_slice() else {
        panic!("expected one context event: {events:?}");
    };
    let context: serde_json::Value = serde_json::from_str(json).unwrap();

    assert_eq!(context["used"], 1000);
    assert_eq!(context["cacheRead"], 400);
    assert!(context["percent"].is_null());
    assert!(CodexAgent
        .parse_line(r#"{"type":"turn.completed"}"#)
        .is_empty());
}

#[test]
fn codex_arguments_follow_the_documented_order() {
    let dirs = vec!["/a".to_string(), "/b".to_string()];
    let args = CodexAgent.turn_args(&TurnOptions {
        session: Some("s"),
        model: Some("gpt-5"),
        mode: Some("read-only"),
        add_dirs: &dirs,
        blocked_dirs: &[],
        fork: false,
    });

    assert_eq!(
        args,
        [
            "exec",
            "--add-dir",
            "/a",
            "--add-dir",
            "/b",
            "-m",
            "gpt-5",
            "--sandbox",
            "read-only",
            "resume",
            "s",
            "--json",
            "--skip-git-repo-check",
            "-"
        ]
    );
}

#[test]
fn codex_execution_modes_use_their_cli_flags() {
    for (mode, expected) in [
        ("workspace-write", vec!["--sandbox", "workspace-write"]),
        ("approve-for-me", vec!["--approve-for-me"]),
        (
            "bypassPermissions",
            vec!["--dangerously-bypass-approvals-and-sandbox"],
        ),
    ] {
        let args = CodexAgent.turn_args(&TurnOptions {
            session: None,
            model: None,
            mode: Some(mode),
            add_dirs: &[],
            blocked_dirs: &[],
            fork: false,
        });

        for flag in expected {
            assert!(
                args.iter().any(|argument| argument == flag),
                "{mode}: {flag}"
            );
        }
    }
}

#[test]
fn codex_command_steps_keep_command_result_and_activity() {
    let started = CodexAgent.parse_line(r#"{"type":"item.started","item":{"id":"cmd1","type":"command_execution","command":"rg TODO src"}}"#);
    assert!(matches!(started[0], Event::Activity(_)));
    let Event::Tool(call) = &started[1] else {
        panic!("tool step missing");
    };
    let call: serde_json::Value = serde_json::from_str(call).unwrap();
    assert_eq!(call["name"], "Bash");
    assert_eq!(call["input"], "rg TODO src");
    let completed = CodexAgent.parse_line(r#"{"type":"item.completed","item":{"id":"cmd1","type":"command_execution","command":"rg TODO src","exit_code":1,"aggregated_output":"nothing found"}}"#);
    let Event::ToolResult(result) = &completed[2] else {
        panic!("result missing");
    };
    let result: serde_json::Value = serde_json::from_str(result).unwrap();
    assert_eq!(result["id"], "cmd1");
    assert_eq!(result["output"], "nothing found");
    assert_eq!(result["error"], true);
}

#[test]
fn codex_completed_only_steps_remain_safe_for_env_reads() {
    let guard = super::super::EnvGuard::default();
    let events = CodexAgent.parse_line(r#"{"type":"item.completed","item":{"id":"env1","type":"command_execution","command":"cat .env","exit_code":0,"aggregated_output":"SECRET=value"}}"#);
    let filtered: Vec<_> = events
        .into_iter()
        .map(|event| guard.filter(event))
        .collect();
    let Event::ToolResult(result) = &filtered[2] else {
        panic!("result missing");
    };
    assert!(!result.contains("SECRET=value"));
    assert!(result.contains("hidden: .env content"));
}

#[test]
fn codex_mcp_result_does_not_forward_arbitrary_credentials() {
    let events = CodexAgent.parse_line(r#"{"type":"item.completed","item":{"id":"m1","type":"mcp_tool_call","server":"tools","tool":"lookup","arguments":{"token":"secret"},"result":{"password":"secret"}}}"#);
    assert_eq!(events.len(), 3);
    assert!(events
        .iter()
        .all(|event| !format!("{event:?}").contains("secret")));
}
