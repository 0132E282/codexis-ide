use super::*;
use std::io::Write;

fn claude_line(id: &str, request: &str, timestamp: &str, model: &str, usage: &str) -> String {
    format!(
        r#"{{"parentUuid":null,"cwd":"/Users/someone/work/jam-bernard","message":{{"id":"{id}","model":"{model}","role":"assistant","content":[{{"type":"text","text":"hi"}}],"usage":{usage}}},"requestId":"{request}","type":"assistant","uuid":"u-{id}","timestamp":"{timestamp}"}}"#
    )
}

const CLAUDE_USAGE: &str = r#"{"input_tokens":2,"cache_creation_input_tokens":100,"cache_read_input_tokens":1000,"output_tokens":50}"#;

fn codex_lines() -> Vec<String> {
    vec![
        r#"{"timestamp":"2026-11-26T13:27:07.488Z","type":"session_meta","payload":{"id":"s1","cwd":"/Users/someone/work/web"}}"#.to_string(),
        r#"{"timestamp":"2026-11-26T13:27:08.000Z","type":"turn_context","payload":{"model":"gpt-5-codex","cwd":"/Users/someone/work/web"}}"#.to_string(),
        r#"{"timestamp":"2026-11-26T13:30:59.974Z","type":"event_msg","payload":{"type":"token_count","info":null}}"#.to_string(),
        r#"{"timestamp":"2026-11-26T13:31:00.000Z","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":1000,"cached_input_tokens":200,"output_tokens":50,"total_tokens":1050},"last_token_usage":{"input_tokens":1000,"cached_input_tokens":200,"output_tokens":50,"total_tokens":1050}}}}"#.to_string(),
        // * The same event written twice.
        r#"{"timestamp":"2026-11-26T13:31:00.100Z","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":1000,"cached_input_tokens":200,"output_tokens":50,"total_tokens":1050},"last_token_usage":{"input_tokens":1000,"cached_input_tokens":200,"output_tokens":50,"total_tokens":1050}}}}"#.to_string(),
        r#"{"timestamp":"2026-11-26T13:32:00.000Z","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":3000,"cached_input_tokens":1700,"output_tokens":80,"total_tokens":3080},"last_token_usage":{"input_tokens":2000,"cached_input_tokens":1500,"output_tokens":30,"total_tokens":2030}}}}"#.to_string(),
    ]
}

fn write_file(path: &Path, lines: &[String]) {
    fs::create_dir_all(path.parent().expect("parent")).expect("folder");
    let mut file = File::create(path).expect("file");

    for line in lines {
        writeln!(file, "{line}").expect("line");
    }
}

fn cache() -> SessionLogCache {
    SessionLogCache::new(Connection::open_in_memory().expect("memory")).expect("cache")
}

#[test]
fn parses_timestamps_with_fractions_and_offsets() {
    assert_eq!(parse_timestamp("1970-01-02T00:00:00Z"), Some(86_400));
    assert_eq!(
        parse_timestamp("2026-11-17T07:22:14.620Z"),
        Some(1_794_900_134)
    );
    assert_eq!(
        parse_timestamp("2026-11-17T14:22:14+07:00"),
        parse_timestamp("2026-11-17T07:22:14Z")
    );
    assert_eq!(parse_timestamp("2024-02-29T12:00:00Z"), Some(1_709_208_000));
    assert_eq!(parse_timestamp("not a time"), None);
    assert_eq!(parse_timestamp("2026-13-01T00:00:00Z"), None);
}

#[test]
fn claude_lines_of_one_message_count_once_with_cache_fields() {
    let lines = [
        claude_line(
            "m1",
            "r1",
            "2026-11-17T07:22:14.620Z",
            "claude-opus-4-5",
            CLAUDE_USAGE,
        ),
        claude_line(
            "m1",
            "r1",
            "2026-11-17T07:22:15.792Z",
            "claude-opus-4-5",
            CLAUDE_USAGE,
        ),
        claude_line(
            "m2",
            "r2",
            "2026-11-17T07:23:00.000Z",
            "claude-sonnet-4-5",
            r#"{"input_tokens":5,"output_tokens":7}"#,
        ),
        claude_line(
            "m3",
            "r3",
            "2026-11-17T07:24:00.000Z",
            "<synthetic>",
            CLAUDE_USAGE,
        ),
        r#"{"type":"user","message":{"content":"the word \"assistant\" and \"usage\""}}"#
            .to_string(),
        "not json at all".to_string(),
    ]
    .join("\n");
    let records = parse_claude(lines.as_bytes()).expect("parse");

    assert_eq!(records.len(), 2);

    let first = &records[0];

    assert_eq!(first.model.as_deref(), Some("claude-opus-4-5"));
    assert_eq!(first.workspace.as_deref(), Some("jam-bernard"));
    assert_eq!(
        first.timestamp,
        parse_timestamp("2026-11-17T07:22:14Z").expect("time")
    );
    assert_eq!(
        (
            first.input_tokens,
            first.cache_write_tokens,
            first.cache_read_tokens,
            first.output_tokens
        ),
        (2, 100, 1000, 50)
    );
    assert_eq!(
        (
            records[1].input_tokens,
            records[1].cache_read_tokens,
            records[1].output_tokens
        ),
        (5, 0, 7)
    );
}

#[test]
fn codex_token_counts_take_the_last_request_and_split_the_cached_input() {
    let records = parse_codex(codex_lines().join("\n").as_bytes()).expect("parse");

    assert_eq!(records.len(), 2);
    assert_eq!(records[0].model.as_deref(), Some("gpt-5-codex"));
    assert_eq!(records[0].workspace.as_deref(), Some("web"));
    assert_eq!(
        (
            records[0].input_tokens,
            records[0].cache_read_tokens,
            records[0].output_tokens
        ),
        (800, 200, 50)
    );
    assert_eq!(
        (
            records[1].input_tokens,
            records[1].cache_read_tokens,
            records[1].output_tokens
        ),
        (500, 1500, 30)
    );
}

#[test]
fn a_forked_codex_session_does_not_count_its_parent_again() {
    let folder = tempfile::tempdir().expect("folder");
    let sessions = folder.path().join("sessions");
    let parent = codex_lines();
    let mut fork = parent.clone();

    fork[0] = r#"{"timestamp":"2026-11-27T08:00:00.000Z","type":"session_meta","payload":{"id":"s2","forked_from_id":"s1","cwd":"/Users/someone/work/web"}}"#.to_string();
    fork.push(r#"{"timestamp":"2026-11-27T08:05:00.000Z","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":3400,"cached_input_tokens":1700,"output_tokens":90,"total_tokens":3490},"last_token_usage":{"input_tokens":400,"cached_input_tokens":0,"output_tokens":10,"total_tokens":410}}}}"#.to_string());
    write_file(&sessions.join("2026/11/26/parent.jsonl"), &parent);
    write_file(&sessions.join("2026/11/27/fork.jsonl"), &fork);

    let cache = cache();

    cache
        .refresh(&[LogSource {
            cli: LogCli::Codex,
            root: sessions,
        }])
        .expect("refresh");

    let usage = cache.daily(0).expect("daily");
    let requests: i64 = usage.iter().map(|row| row.requests).sum();
    let input: i64 = usage.iter().map(|row| row.input_tokens).sum();

    assert_eq!(requests, 3);
    assert_eq!(input, 800 + 500 + 400);
}

#[test]
fn refresh_reads_only_new_or_changed_files_and_forgets_deleted_ones() {
    let folder = tempfile::tempdir().expect("folder");
    let projects = folder.path().join("projects");
    let first = projects.join("-work-a/one.jsonl");
    let second = projects.join("-work-a/two.jsonl");

    write_file(
        &first,
        &[claude_line(
            "m1",
            "r1",
            "2026-11-17T07:22:14Z",
            "claude-opus-4-5",
            CLAUDE_USAGE,
        )],
    );
    write_file(
        &second,
        &[claude_line(
            "m2",
            "r2",
            "2026-11-18T07:22:14Z",
            "claude-opus-4-5",
            CLAUDE_USAGE,
        )],
    );

    let sources = [LogSource {
        cli: LogCli::Claude,
        root: projects.clone(),
    }];
    let cache = cache();

    assert_eq!(
        cache.refresh(&sources).expect("cold"),
        RefreshSummary {
            parsed: 2,
            unchanged: 0,
            removed: 0
        }
    );
    assert_eq!(
        cache.refresh(&sources).expect("warm"),
        RefreshSummary {
            parsed: 0,
            unchanged: 2,
            removed: 0
        }
    );

    // * A resumed session copies the earlier message into a new file: still one request.
    write_file(
        &second,
        &[
            claude_line(
                "m2",
                "r2",
                "2026-11-18T07:22:14Z",
                "claude-opus-4-5",
                CLAUDE_USAGE,
            ),
            claude_line(
                "m1",
                "r1",
                "2026-11-17T07:22:14Z",
                "claude-opus-4-5",
                CLAUDE_USAGE,
            ),
        ],
    );
    fs::remove_file(&first).expect("remove");

    assert_eq!(
        cache.refresh(&sources).expect("changed"),
        RefreshSummary {
            parsed: 1,
            unchanged: 0,
            removed: 1
        }
    );

    let requests: i64 = cache
        .daily(0)
        .expect("daily")
        .iter()
        .map(|row| row.requests)
        .sum();

    assert_eq!(requests, 2);
}

#[test]
fn days_follow_the_local_offset() {
    let folder = tempfile::tempdir().expect("folder");
    let projects = folder.path().join("projects");

    // * 20:00 UTC on Nov 17 is already Nov 18 at UTC+7, still Nov 17 at UTC-5.
    write_file(
        &projects.join("-work-a/one.jsonl"),
        &[claude_line(
            "m1",
            "r1",
            "2026-11-17T20:00:00Z",
            "claude-opus-4-5",
            CLAUDE_USAGE,
        )],
    );

    let cache = cache();

    cache
        .refresh(&[LogSource {
            cli: LogCli::Claude,
            root: projects,
        }])
        .expect("refresh");

    let utc_day = parse_timestamp("2026-11-17T00:00:00Z").expect("time") / SECONDS_PER_DAY;

    assert_eq!(cache.daily(7 * 60).expect("east")[0].day, utc_day + 1);
    assert_eq!(cache.daily(-5 * 60).expect("west")[0].day, utc_day);
    assert_eq!(cache.daily(0).expect("utc")[0].cli, "claude");
    assert!(cache.daily(15 * 60).is_err());
}

#[test]
fn sources_cover_default_and_profile_folders_once() {
    let folder = tempfile::tempdir().expect("folder");
    let home = folder.path();
    let profile = home.join("profiles/claude-3");
    let sources = log_sources(
        Some(home),
        &[
            (LogCli::Claude, profile.clone()),
            (LogCli::Claude, profile.clone()),
        ],
    );
    let claude: Vec<&LogSource> = sources
        .iter()
        .filter(|source| source.cli == LogCli::Claude)
        .collect();

    assert!(claude
        .iter()
        .any(|source| source.root.ends_with("profiles/claude-3/projects")));
    assert_eq!(
        claude
            .iter()
            .filter(|source| source.root.ends_with("profiles/claude-3/projects"))
            .count(),
        1
    );
    assert!(sources
        .iter()
        .any(|source| source.cli == LogCli::Codex && source.root.ends_with("sessions")));
}
