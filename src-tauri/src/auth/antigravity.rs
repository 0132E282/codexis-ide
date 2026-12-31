//! Antigravity sign-in and account status via the CLI's dedicated login commands.

use super::{AuthTool, LimitUsage, SignIn};
use crate::cli::{command, locate, CliKind};
use portable_pty::{native_pty_system, ChildKiller, CommandBuilder, MasterPty, PtySize};
use std::io::{Read, Write};
use std::process::{Output, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;
use tauri::Url;

pub struct AntigravityAuth;

const SIGNED_IN_MARKER: &str = "Signed in as ";

/// How long a sign-in process may wait: `agy` gives up after 60 seconds by itself, and then the code it was given is still exchanged.
const LOGIN_SECONDS: u64 = 120;

/// How long the sign-in URL may take to appear.
const URL_WAIT_SECONDS: u64 = 20;

/// Wait for the CLI to finish the exchange before reporting success.
const REPLY_WAIT_MILLISECONDS: u64 = 30_000;
const REPLY_POLL_MILLISECONDS: u64 = 100;

/// Longest authorization code accepted; real ones are about 100 characters.
const MAX_CODE_CHARS: usize = 2048;

/// Newest output kept to look for the URL and for the refusal; the URL is about 800 characters.
const KEPT_OUTPUT_CHARS: usize = 4096;

impl AuthTool for AntigravityAuth {
    fn kind(&self) -> CliKind {
        CliKind::Antigravity
    }

    fn status_args(&self) -> &'static [&'static str] {
        &["login", "--status"]
    }

    fn login_args(&self) -> &'static [&'static str] {
        &["login", "--no-browser"]
    }

    /// Sign-out remains unsupported by this adapter.
    fn logout_args(&self) -> &'static [&'static str] {
        &[]
    }

    fn read_sign_in(&self, output: &Output, _environment: &[(&'static str, String)]) -> SignIn {
        let logged_in = output.status.success();
        let account = logged_in
            .then(|| {
                [&output.stdout, &output.stderr]
                    .into_iter()
                    .find_map(|stream| {
                        String::from_utf8_lossy(stream)
                            .lines()
                            .find_map(email_in_line)
                    })
            })
            .flatten();

        SignIn {
            logged_in,
            account,
            details: Vec::new(),
        }
    }

    /// Runs the interactive code prompt on a pseudo-terminal, opens the sign-in URL it prints and returns it.
    /// The process stays alive for [`LOGIN_SECONDS`], waiting for the sign-in or for the authorization code sent through [`AuthTool::submit_code`].
    fn start_login(
        &self,
        environment: &[(&'static str, String)],
    ) -> Result<Option<String>, String> {
        #[cfg(unix)]
        protect_profile_home(environment).map_err(|_| "profiles.failed".to_string())?;

        let program = self.kind().program();
        let path = locate(program).ok_or_else(|| format!("auth.command_missing|{program}"))?;
        let failed = || format!("auth.command_failed|{program}");
        let pair = native_pty_system()
            .openpty(PtySize {
                rows: 24,
                // * Wide enough that the very long sign-in URL is never wrapped.
                cols: 2000,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|_| failed())?;
        let mut command = CommandBuilder::new(path);

        command.args(self.login_args());
        command.env("TERM", "xterm-256color");

        for (name, value) in environment {
            command.env(name, value);
        }

        let mut child = pair.slave.spawn_command(command).map_err(|_| failed())?;
        let reader = pair.master.try_clone_reader().map_err(|_| failed())?;
        let writer = pair.master.take_writer().map_err(|_| failed())?;
        let key = login_key(environment);
        let state = Arc::new(LoginState::default());
        let (url_sender, url_receiver) = mpsc::channel();
        let mut watchdog = Terminator {
            killer: child.clone_killer(),
            process_id: child.process_id(),
        };
        let login = Login {
            writer,
            terminator: Terminator {
                killer: child.clone_killer(),
                process_id: child.process_id(),
            },
            state: Arc::clone(&state),
            _master: pair.master,
        };

        // * A second login of the same account replaces the first one, which would otherwise wait on its own for a minute.
        if let Some(previous) = LOGINS.replace(key.clone(), login) {
            previous.stop();
        }

        let reader_state = Arc::clone(&state);

        std::thread::spawn(move || {
            watch_output(reader, &reader_state, &url_sender);
            let succeeded = child.wait().is_ok_and(|status| status.success());
            if !succeeded {
                reader_state.rejected.store(true, Ordering::SeqCst);
            }
            reader_state.finished.store(true, Ordering::SeqCst);
            LOGINS.remove_if_current(&key, &reader_state);
        });

        let watchdog_state = Arc::clone(&state);

        std::thread::spawn(move || {
            for _ in 0..LOGIN_SECONDS {
                if watchdog_state.finished.load(Ordering::SeqCst) {
                    return;
                }

                std::thread::sleep(Duration::from_secs(1));
            }

            watchdog.terminate();
        });

        match url_receiver.recv_timeout(Duration::from_secs(URL_WAIT_SECONDS)) {
            Ok(url) => {
                let url = require_account_selection(url);
                open_in_browser(&url);

                Ok(Some(url))
            }
            Err(mpsc::RecvTimeoutError::Disconnected) => Err("auth.login_failed".to_string()),
            Err(mpsc::RecvTimeoutError::Timeout) => {
                self.cancel_login(environment);

                Err("auth.login_failed".to_string())
            }
        }
    }

    /// Types the authorization code of the sign-in page into the waiting `agy` and reports whether it was refused.
    /// The code is never logged or kept.
    fn submit_code(
        &self,
        environment: &[(&'static str, String)],
        code: &str,
    ) -> Result<(), String> {
        let code = check_code(code)?;
        let state = LOGINS
            .send_line(&login_key(environment), code)
            .ok_or_else(|| "auth.no_pending_login".to_string())?
            .map_err(|_| "auth.code_failed".to_string())?;

        for _ in 0..(REPLY_WAIT_MILLISECONDS / REPLY_POLL_MILLISECONDS) {
            if state.rejected.load(Ordering::SeqCst) {
                return Err("auth.code_rejected".to_string());
            }

            if state.finished.load(Ordering::SeqCst) {
                return if state.rejected.load(Ordering::SeqCst) {
                    Err("auth.code_rejected".to_string())
                } else {
                    Ok(())
                };
            }

            std::thread::sleep(Duration::from_millis(REPLY_POLL_MILLISECONDS));
        }

        Err("auth.code_failed".to_string())
    }

    fn cancel_login(&self, environment: &[(&'static str, String)]) {
        if let Some(login) = LOGINS.take(&login_key(environment)) {
            login.stop();
        }
    }

    fn logout(&self, _environment: &[(&'static str, String)]) -> Result<(), String> {
        Err("auth.logout_unsupported".to_string())
    }
}

impl AntigravityAuth {
    /// Plan usage of an Antigravity account, read from `agy usage --json` under `environment`; `None` when the CLI is missing or prints nothing readable.
    pub fn usage(&self, environment: &[(&'static str, String)]) -> Option<Vec<LimitUsage>> {
        let program = locate(self.kind().program())?;
        let output = command(&program, environment)
            .current_dir(std::env::temp_dir())
            .args(["usage", "--json"])
            .output()
            .ok()?;

        if !output.status.success() {
            return None;
        }

        let limits = parse_usage(&String::from_utf8_lossy(&output.stdout));

        (!limits.is_empty()).then_some(limits)
    }
}

fn parse_usage(stdout: &str) -> Vec<LimitUsage> {
    let Ok(value) = serde_json::from_str::<serde_json::Value>(stdout) else {
        return Vec::new();
    };

    if value["status"].as_str() != Some("SUCCESS") {
        return Vec::new();
    }

    let Some(groups) = value["command"]["data"]["groups"].as_array() else {
        return Vec::new();
    };
    let single_group = groups.len() == 1;
    let mut limits = Vec::new();

    for group in groups {
        let group_name = group["name"].as_str().unwrap_or_default().trim();
        let Some(buckets) = group["buckets"].as_array() else {
            continue;
        };

        let models = if single_group || group_name.is_empty() {
            "all models"
        } else {
            group_name
        };

        for bucket in buckets {
            let Some(remaining) = bucket["remaining_fraction"]
                .as_f64()
                .filter(|fraction| fraction.is_finite())
            else {
                continue;
            };
            let label = match bucket["window"].as_str() {
                Some("weekly") => format!("Current week ({models})"),
                Some("monthly") => format!("Current month ({models})"),
                Some("session") => "Current session".to_string(),
                _ => {
                    let non_empty = |field: &str| {
                        bucket[field]
                            .as_str()
                            .map(str::trim)
                            .filter(|text| !text.is_empty())
                    };
                    let Some(fallback) = non_empty("name")
                        .or_else(|| non_empty("id"))
                        .or_else(|| (!group_name.is_empty()).then_some(group_name))
                    else {
                        continue;
                    };

                    fallback.to_string()
                }
            };
            let percent = ((1.0 - remaining.clamp(0.0, 1.0)) * 100.0).round() as u8;
            let resets = bucket["reset_time"]
                .as_str()
                .filter(|time| !time.is_empty())
                .map(str::to_string);

            limits.push(LimitUsage {
                label,
                percent,
                resets,
            });
        }
    }

    limits
}

/// What the reader thread learned from the output of a sign-in process.
#[derive(Default)]
struct LoginState {
    /// `agy` printed that the authentication failed (a wrong code, or the 60 seconds ran out).
    rejected: AtomicBool,
    /// The process ended.
    finished: AtomicBool,
}

/// Ends a sign-in process for good: `agy` ignores the hang-up `portable-pty` sends and would wait out its own minute, so it is killed outright.
struct Terminator {
    killer: Box<dyn ChildKiller + Send + Sync>,
    process_id: Option<u32>,
}

impl Terminator {
    fn terminate(&mut self) {
        let _ = self.killer.kill();

        #[cfg(unix)]
        if let Some(process_id) = self.process_id {
            let _ = std::process::Command::new("kill")
                .args(["-KILL", &process_id.to_string()])
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status();
        }
    }
}

/// A sign-in process waiting for its code.
struct Login {
    writer: Box<dyn Write + Send>,
    terminator: Terminator,
    state: Arc<LoginState>,
    /// Kept open: closing the master hangs the process up.
    _master: Box<dyn MasterPty + Send>,
}

impl Login {
    fn stop(mut self) {
        self.terminator.terminate();
    }
}

/// The sign-in processes waiting right now, by account.
struct PendingLogins(Mutex<Vec<(String, Login)>>);

static LOGINS: PendingLogins = PendingLogins(Mutex::new(Vec::new()));

impl PendingLogins {
    fn entries(&self) -> MutexGuard<'_, Vec<(String, Login)>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Stores `login` for `key`; returns the one it replaced.
    fn replace(&self, key: String, login: Login) -> Option<Login> {
        let mut entries = self.entries();
        let previous = entries
            .iter()
            .position(|(existing, _)| *existing == key)
            .map(|index| entries.remove(index).1);

        entries.push((key, login));
        previous
    }

    fn take(&self, key: &str) -> Option<Login> {
        let mut entries = self.entries();
        let index = entries.iter().position(|(existing, _)| existing == key)?;

        Some(entries.remove(index).1)
    }

    /// Drops the entry of `key` when it still belongs to the process of `state`.
    fn remove_if_current(&self, key: &str, state: &Arc<LoginState>) {
        self.entries()
            .retain(|(existing, login)| existing != key || !Arc::ptr_eq(&login.state, state));
    }

    /// Writes `line` and Enter to the process of `key`; `None` when none is waiting.
    fn send_line(&self, key: &str, line: &str) -> Option<std::io::Result<Arc<LoginState>>> {
        let mut entries = self.entries();
        let (_, login) = entries.iter_mut().find(|(existing, _)| existing == key)?;
        let written = login
            .writer
            .write_all(format!("{line}\r").as_bytes())
            .and_then(|()| login.writer.flush());

        Some(written.map(|()| Arc::clone(&login.state)))
    }
}

/// Older profiles may predate private folders. Never chmod the user's normal HOME
/// or follow a profile symlink when preparing file-backed account storage.
#[cfg(unix)]
fn protect_profile_home(environment: &[(&str, String)]) -> std::io::Result<()> {
    use std::fs::{self, File, Permissions};
    use std::os::unix::fs::{MetadataExt, PermissionsExt};

    let Some((_, home)) = environment.iter().find(|(name, _)| *name == "HOME") else {
        return Ok(());
    };
    let metadata = fs::symlink_metadata(home)?;
    if !metadata.is_dir() {
        return Err(std::io::ErrorKind::InvalidInput.into());
    }
    let folder = File::open(home)?;
    let opened = folder.metadata()?;
    if (opened.dev(), opened.ino()) != (metadata.dev(), metadata.ino()) {
        return Err(std::io::ErrorKind::InvalidInput.into());
    }
    folder.set_permissions(Permissions::from_mode(0o700))
}

/// One waiting sign-in per account: the config folder of the profile, or empty for the CLI's own login.
fn login_key(environment: &[(&'static str, String)]) -> String {
    environment
        .iter()
        .find(|(name, _)| *name == CliKind::Antigravity.config_variable())
        .map(|(_, value)| value.clone())
        .unwrap_or_default()
}

/// Reads the output of the process until it closes: sends the sign-in URL once and notes a refusal.
/// The output is never logged or stored beyond the newest [`KEPT_OUTPUT_CHARS`] characters.
fn watch_output(mut reader: impl Read, state: &LoginState, url_sender: &mpsc::Sender<String>) {
    let mut buffer = [0u8; 4096];
    let mut recent = String::new();
    let mut url_sent = false;

    while let Ok(read) = reader.read(&mut buffer) {
        if read == 0 {
            break;
        }

        recent.push_str(&String::from_utf8_lossy(&buffer[..read]));

        let excess = recent.chars().count().saturating_sub(KEPT_OUTPUT_CHARS);

        if excess > 0 {
            recent = recent.chars().skip(excess).collect();
        }

        if !url_sent {
            if let Some(url) = find_url(&recent) {
                url_sent = true;
                let _ = url_sender.send(url);
            }
        }

        if is_rejection(&recent) {
            state.rejected.store(true, Ordering::SeqCst);
        }
    }
}

/// The first complete `https://` URL of `output`: it ends at the first whitespace or control character, which must have arrived.
fn find_url(output: &str) -> Option<String> {
    let rest = &output[output.find("https://")?..];
    let end = rest.find(|character: char| character.is_whitespace() || character.is_control())?;

    Some(rest[..end].to_string())
}

/// Ask Google to show its account chooser when `agy` supplies a direct OAuth URL.
fn require_account_selection(url: String) -> String {
    let Ok(mut parsed) = Url::parse(&url) else {
        return url;
    };

    if parsed.host_str() != Some("accounts.google.com") || !parsed.path().starts_with("/o/oauth2/")
    {
        return url;
    }

    let query: Vec<(String, String)> = parsed
        .query_pairs()
        .filter(|(name, _)| name != "prompt")
        .map(|(name, value)| (name.into_owned(), value.into_owned()))
        .collect();
    let prompt = parsed
        .query_pairs()
        .find(|(name, _)| name == "prompt")
        .map(|(_, value)| value.into_owned())
        .unwrap_or_default();
    let prompt = if prompt
        .split_whitespace()
        .any(|part| part == "select_account")
    {
        prompt
    } else if prompt.is_empty() {
        "select_account".to_string()
    } else {
        format!("{prompt} select_account")
    };

    parsed
        .query_pairs_mut()
        .clear()
        .extend_pairs(query)
        .append_pair("prompt", &prompt);
    parsed.into()
}

#[cfg(test)]
mod account_selection_tests {
    use super::require_account_selection;
    use tauri::Url;

    #[test]
    fn direct_google_oauth_url_selects_account_and_keeps_existing_parameters() {
        let url = require_account_selection(
            "https://accounts.google.com/o/oauth2/auth?state=example&prompt=consent".to_string(),
        );
        let parsed = Url::parse(&url).unwrap();
        let pairs: Vec<_> = parsed.query_pairs().collect();

        assert!(pairs
            .iter()
            .any(|(name, value)| name == "state" && value == "example"));
        assert!(pairs
            .iter()
            .any(|(name, value)| { name == "prompt" && value == "consent select_account" }));
    }

    #[test]
    fn intermediate_url_is_unchanged() {
        let url = "https://antigravity.google/oauth-callback?state=example".to_string();
        assert_eq!(require_account_selection(url.clone()), url);
    }
}

/// `agy` says "authentication failed" for a refused code and for the timeout alike.
fn is_rejection(output: &str) -> bool {
    output.to_lowercase().contains("authentication failed")
}

/// The code without the spaces around it, when it can be typed as one line.
fn check_code(code: &str) -> Result<&str, String> {
    let code = code.trim();
    let valid = !code.is_empty()
        && code.chars().count() <= MAX_CODE_CHARS
        && !code.chars().any(char::is_control);

    valid
        .then_some(code)
        .ok_or_else(|| "auth.code_invalid".to_string())
}

fn open_in_browser(url: &str) {
    let opener = if cfg!(target_os = "macos") {
        "open"
    } else {
        "xdg-open"
    };

    let _ = std::process::Command::new(opener)
        .arg(url)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn();
}

/// The email after the last marker of `line` that is followed by one; later text on the line is ignored.
fn email_in_line(line: &str) -> Option<String> {
    line.rmatch_indices(SIGNED_IN_MARKER)
        .find_map(|(start, marker)| email_at_start(&line[start + marker.len()..]))
}

/// The first token of `text` when it looks like an email: one `@`, a local part, and a dotted domain.
fn email_at_start(text: &str) -> Option<String> {
    let token = text
        .trim_start()
        .split(|character: char| !is_email_character(character))
        .next()?
        .trim_end_matches('.');
    let (local, domain) = token.split_once('@')?;
    let is_email = !local.is_empty()
        && !domain.contains('@')
        && domain.contains('.')
        && domain.split('.').all(|label| !label.is_empty());

    is_email.then(|| token.to_string())
}

fn is_email_character(character: char) -> bool {
    character.is_ascii_alphanumeric() || "._%+-@".contains(character)
}
