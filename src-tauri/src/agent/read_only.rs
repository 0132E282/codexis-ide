//! Read only.

use crate::cli::{self, CliKind};
use std::io::Write;
use std::path::Path;
use std::process::Stdio;

/// Runs one read-only question with the selected chat CLI and returns its plain answer.
pub fn ask_once_read_only(
    kind: CliKind,
    root: &Path,
    prompt: &str,
    model: Option<&str>,
    environment: &[(&str, String)],
) -> Result<String, String> {
    let cli = kind
        .agent()
        .ok_or_else(|| "agent.cli_unsupported".to_string())?;
    let program = cli.program();
    let path = cli::locate(program).ok_or_else(|| format!("agent.command_missing|{program}"))?;
    let (args, prompt_in_stdin) = read_only_question_args(kind, model, prompt);
    let mut child = cli::command(&path, environment)
        .args(args)
        .current_dir(root)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| format!("agent.command_failed|{program}: {error}"))?;

    if prompt_in_stdin {
        child
            .stdin
            .take()
            .ok_or_else(|| format!("agent.command_failed|{program}: stdin unavailable"))?
            .write_all(prompt.as_bytes())
            .map_err(|error| format!("agent.command_failed|{program}: {error}"))?;
    }

    let output = child
        .wait_with_output()
        .map_err(|error| format!("agent.command_failed|{program}: {error}"))?;
    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let detail = if stderr.is_empty() { stdout } else { stderr };

        return Err(format!("agent.command_failed|{program}: {detail}"));
    }

    if stdout.is_empty() {
        return Err(format!("agent.command_failed|{program}: empty response"));
    }

    Ok(stdout)
}

pub(super) const ANTIGRAVITY_READ_ONLY_SETTINGS: &str = r#"{"agentMode":"","permissions":{"deny":["read_file(*)","write_file(*)","command(*)","mcp(*)","read_url(*)","execute_url(*)"]}}"#;

pub(super) fn read_only_question_args(
    kind: CliKind,
    model: Option<&str>,
    prompt: &str,
) -> (Vec<String>, bool) {
    let mut args = match kind {
        CliKind::Claude | CliKind::Ollama => vec![
            "-p",
            "--tools",
            "",
            "--strict-mcp-config",
            "--disable-slash-commands",
            "--setting-sources",
            "",
            "--no-session-persistence",
        ]
        .into_iter()
        .map(str::to_string)
        .collect::<Vec<_>>(),
        CliKind::Codex => [
            "exec",
            "--sandbox",
            "read-only",
            "--skip-git-repo-check",
            "--ephemeral",
        ]
        .into_iter()
        .map(str::to_string)
        .collect(),
        CliKind::Antigravity => [
            "--sandbox",
            "--disable-slash-commands",
            "--settings",
            ANTIGRAVITY_READ_ONLY_SETTINGS,
        ]
        .into_iter()
        .map(str::to_string)
        .collect(),
        CliKind::Gemini | CliKind::Github | CliKind::OpenClaw => return (Vec::new(), false),
    };

    if let Some(model) = model {
        args.push(
            if kind == CliKind::Codex {
                "-m"
            } else {
                "--model"
            }
            .to_string(),
        );
        args.push(model.to_string());
    }

    if kind == CliKind::Codex {
        args.push("-".to_string());
    } else if kind == CliKind::Antigravity {
        args.push(format!("--print={prompt}"));
    }

    (args, kind != CliKind::Antigravity)
}
