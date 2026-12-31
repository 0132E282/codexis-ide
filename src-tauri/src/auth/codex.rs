//! Codex: sign-in state from the exit code of `codex login status`; the account email is read from the login's `id_token`.

use super::{combined_text, detail, AuthTool, LimitUsage, SignIn};
use crate::cli::{command, locate, CliKind};
use crate::process_tree;
use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Output, Stdio};
use std::sync::mpsc;
use std::time::Duration;

pub struct CodexAuth;

const APP_SERVER_TIMEOUT: Duration = Duration::from_secs(10);

impl AuthTool for CodexAuth {
    fn kind(&self) -> CliKind {
        CliKind::Codex
    }

    fn status_args(&self) -> &'static [&'static str] {
        &["login", "status"]
    }

    fn login_args(&self) -> &'static [&'static str] {
        &["login"]
    }

    fn logout_args(&self) -> &'static [&'static str] {
        &["logout"]
    }

    fn read_sign_in(&self, output: &Output, environment: &[(&'static str, String)]) -> SignIn {
        let logged_in = output.status.success();

        SignIn {
            logged_in,
            account: codex_account(environment).filter(|_| logged_in),
            details: combined_text(output)
                .lines()
                .find_map(|line| detail("auth.detail.status", line))
                .into_iter()
                .collect(),
        }
    }
}

impl CodexAuth {
    pub(crate) fn login_key(
        &self,
        environment: &[(&str, String)],
        token: &str,
    ) -> Result<(), String> {
        let program = locate(self.kind().program()).ok_or("auth.login_failed")?;
        let mut child = command(&program, environment)
            .current_dir(std::env::temp_dir())
            .args(["login", "--with-api-key"])
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|_| "auth.login_failed")?;
        let sent = child
            .stdin
            .take()
            .is_some_and(|mut input| input.write_all(token.as_bytes()).is_ok());
        let status = child.wait().map_err(|_| "auth.login_failed")?;
        if sent && status.success() {
            Ok(())
        } else {
            Err("auth.login_failed".to_owned())
        }
    }

    /// Reads the signed-in account's rate limits through Codex app-server.
    pub fn usage(&self, environment: &[(&'static str, String)]) -> Option<Vec<LimitUsage>> {
        let program = locate(self.kind().program())?;
        let mut app_server = command(&program, environment);

        app_server
            .current_dir(std::env::temp_dir())
            .args(["app-server", "--listen", "stdio://"])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());

        let mut child = process_tree::spawn(app_server).ok()?;
        let mut stdin = child.stdin().take()?;
        let stdout = child.stdout().take()?;
        let (sender, receiver) = mpsc::channel();

        std::thread::spawn(move || {
            for line in BufReader::new(stdout).lines() {
                if sender.send(line).is_err() {
                    break;
                }
            }
        });

        let initialize = json!({
            "id": 1,
            "method": "initialize",
            "params": {
                "clientInfo": { "name": "codexis-ide", "version": env!("CARGO_PKG_VERSION") }
            }
        });
        let initialized = json!({ "method": "initialized" });
        let usage = json!({
            "id": 2,
            "method": "account/rateLimits/read",
            "params": {}
        });

        let response = if writeln!(stdin, "{initialize}").is_ok()
            && stdin.flush().is_ok()
            && app_server_response(&receiver, 1).is_some()
            && writeln!(stdin, "{initialized}").is_ok()
            && writeln!(stdin, "{usage}").is_ok()
            && stdin.flush().is_ok()
        {
            app_server_response(&receiver, 2).and_then(|message| message.get("result").cloned())
        } else {
            None
        };

        drop(stdin);
        let _ = child.kill();
        let _ = child.wait();
        response.and_then(|value| codex_limits(&value))
    }
}

fn app_server_response(
    receiver: &mpsc::Receiver<std::io::Result<String>>,
    id: u64,
) -> Option<Value> {
    loop {
        let line = receiver.recv_timeout(APP_SERVER_TIMEOUT).ok()?.ok()?;
        let message = serde_json::from_str::<Value>(&line).ok()?;
        if message["id"] == id {
            return message.get("error").is_none().then_some(message);
        }
    }
}

fn codex_limits(response: &Value) -> Option<Vec<LimitUsage>> {
    const MINUTES_PER_DAY: i64 = 24 * 60;

    let rate_limits = response
        .get("rateLimitsByLimitId")
        .and_then(Value::as_object)
        .and_then(|limits| limits.get("codex"))
        .or_else(|| response.get("rateLimits"))?;
    let windows = [("primary", "Primary"), ("secondary", "Secondary")];
    let limits: Vec<LimitUsage> = windows
        .into_iter()
        .filter_map(|(key, fallback_label)| {
            let window = rate_limits.get(key)?;
            let duration = window.get("windowDurationMins").and_then(Value::as_i64);
            let label = match duration {
                Some(minutes) if minutes <= 5 * 60 => "Current session".to_string(),
                Some(minutes)
                    if minutes % MINUTES_PER_DAY == 0
                        && (28..=31).contains(&(minutes / MINUTES_PER_DAY)) =>
                {
                    "Current month (all models)".to_string()
                }
                Some(minutes) if minutes >= MINUTES_PER_DAY => {
                    "Current week (all models)".to_string()
                }
                Some(minutes) => format!("{minutes}-minute limit"),
                None => fallback_label.to_string(),
            };
            let percent = window.get("usedPercent")?.as_i64()?;
            let percent = u8::try_from(percent.clamp(0, 100)).ok()?;
            let resets = window
                .get("resetsAt")
                .and_then(Value::as_i64)
                .and_then(unix_timestamp_label);

            Some(LimitUsage {
                label,
                percent,
                resets,
            })
        })
        .collect();

    (!limits.is_empty()).then_some(limits)
}

fn unix_timestamp_label(timestamp: i64) -> Option<String> {
    let days = timestamp.div_euclid(86_400);
    let seconds = timestamp.rem_euclid(86_400);
    let shifted_days = days.checked_add(719_468)?;
    let era = if shifted_days >= 0 {
        shifted_days
    } else {
        shifted_days - 146_096
    } / 146_097;
    let day_of_era = shifted_days - era * 146_097;
    let year_of_era =
        (day_of_era - day_of_era / 1_460 + day_of_era / 36_524 - day_of_era / 146_096) / 365;
    let year = year_of_era + era * 400;
    let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let month_prime = (5 * day_of_year + 2) / 153;
    let day = day_of_year - (153 * month_prime + 2) / 5 + 1;
    let month = month_prime + if month_prime < 10 { 3 } else { -9 };
    let year = year + i64::from(month <= 2);
    let hour = seconds / 3_600;
    let minute = (seconds % 3_600) / 60;

    Some(format!(
        "{year:04}-{month:02}-{day:02}T{hour:02}:{minute:02}:00Z"
    ))
}

/// Email in the `id_token` of the Codex login: `<CODEX_HOME>/auth.json`, or `~/.codex/auth.json` for the default account. Only the email claim is read; tokens are never returned.
fn codex_account(environment: &[(&'static str, String)]) -> Option<String> {
    let home = environment
        .iter()
        .find(|(name, _)| *name == CliKind::Codex.config_variable())
        .map(|(_, value)| PathBuf::from(value))
        .or_else(|| std::env::var_os("HOME").map(|home| PathBuf::from(home).join(".codex")))?;
    let text = std::fs::read_to_string(home.join("auth.json")).ok()?;

    id_token_email(&text)
}

fn id_token_email(auth_json: &str) -> Option<String> {
    let value: serde_json::Value = serde_json::from_str(auth_json).ok()?;
    let token = value["tokens"]["id_token"].as_str()?;
    let payload = decode_base64_url(token.split('.').nth(1)?)?;
    let claims: serde_json::Value = serde_json::from_slice(&payload).ok()?;

    claims["email"].as_str().map(str::to_string)
}

/// Unpadded URL-safe base64, as in a JWT segment.
fn decode_base64_url(text: &str) -> Option<Vec<u8>> {
    let mut bytes = Vec::with_capacity(text.len() * 3 / 4);
    let mut buffer = 0u32;
    let mut bits = 0u32;

    for character in text.bytes() {
        let sextet = match character {
            b'A'..=b'Z' => character - b'A',
            b'a'..=b'z' => character - b'a' + 26,
            b'0'..=b'9' => character - b'0' + 52,
            b'-' => 62,
            b'_' => 63,
            b'=' => break,
            _ => return None,
        };

        buffer = (buffer << 6) | u32::from(sextet);
        bits += 6;

        if bits >= 8 {
            bits -= 8;
            bytes.push(u8::try_from((buffer >> bits) & 0xff).ok()?);
        }
    }

    Some(bytes)
}
