//! Active CLI connections and the default used by the chat shell.
use super::{blocking, AuthTool, ClaudeAuth, CodexAuth, LimitUsage, ProfileStore, ProviderStatus};
use crate::auth::AntigravityAuth;
use crate::settings::SettingsStore;
use serde::Serialize;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

pub(super) fn active_profiles(profiles: &ProfileStore) -> [i64; 3] {
    [
        profiles.active_id("claude"),
        profiles.active_id("codex"),
        profiles.active_id("antigravity"),
    ]
}

struct LoginCheck {
    at: Instant,
    active: [i64; 3],
    connected: [bool; 3],
}

// Reuse the login screen's status check once, only for the same active profiles.
#[derive(Default)]
pub(crate) struct LoginSnapshot(Mutex<Option<LoginCheck>>);

impl LoginSnapshot {
    pub(super) fn remember(&self, active: [i64; 3], statuses: &[ProviderStatus]) {
        let connected = ["claude", "codex", "antigravity"].map(|cli| {
            statuses
                .iter()
                .any(|status| status.provider == cli && status.installed && status.logged_in)
        });
        if let Ok(mut snapshot) = self.0.lock() {
            *snapshot = Some(LoginCheck {
                at: Instant::now(),
                active,
                connected,
            });
        }
    }

    fn take(&self, active: [i64; 3]) -> Option<[bool; 3]> {
        let check = self.0.lock().ok()?.take()?;
        (active == check.active && check.at.elapsed() < Duration::from_secs(3))
            .then_some(check.connected)
    }
}

#[derive(Serialize)]
struct Limits {
    claude: Option<Vec<LimitUsage>>,
    codex: Option<Vec<LimitUsage>>,
    antigravity: Option<Vec<LimitUsage>>,
}

impl Limits {
    fn fallback(&self, claude: bool, codex: bool) -> Option<&'static str> {
        let (cli, usage) = match (claude, codex) {
            (true, false) => ("claude", &self.claude),
            (false, true) => ("codex", &self.codex),
            _ => return None,
        };
        usage
            .iter()
            .flatten()
            .all(|limit| limit.percent < 100)
            .then_some(cli)
    }

    fn quota_fallback(&self, current: &str) -> Option<&'static str> {
        let (used, alternative, cli) = match current {
            "claude" => (self.claude.as_ref()?, self.codex.as_ref()?, "codex"),
            "codex" => (self.codex.as_ref()?, self.claude.as_ref()?, "claude"),
            _ => return None,
        };
        let windows = ["Current session", "Current week (all models)"];
        let exhausted = used
            .iter()
            .any(|limit| windows.contains(&limit.label.as_str()) && limit.percent >= 100);
        let available = windows.iter().all(|label| {
            alternative
                .iter()
                .any(|limit| limit.label == *label && limit.percent < 100)
        });
        (exhausted && available).then_some(cli)
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CliAvailability {
    claude: bool,
    codex: bool,
    antigravity: bool,
    limits: Limits,
    fallback: Option<&'static str>,
    quota_fallback: Option<&'static str>,
    default_cli: String,
    default_changed: bool,
}

#[tauri::command]
pub async fn cli_availability(app: AppHandle) -> Result<CliAvailability, String> {
    blocking("auth.status_failed", move || {
        let profiles = app.state::<ProfileStore>();
        let active = active_profiles(&profiles);
        let snapshot = app.state::<LoginSnapshot>().take(active);
        let probe = |index: usize, tool: &dyn AuthTool| {
            let environment = profiles
                .environment(tool.kind().name(), active[index])
                .map_err(|error| error.to_string())?;
            let connected = snapshot.map_or_else(
                || {
                    let status = tool.status(&environment);
                    status.installed && status.logged_in
                },
                |flags| flags[index],
            );
            let usage = if !connected {
                None
            } else {
                match index {
                    0 => ClaudeAuth.usage(&environment),
                    1 => CodexAuth.usage(&environment),
                    _ => AntigravityAuth.usage(&environment),
                }
            };
            Ok::<_, String>((connected, usage))
        };
        let (claude_result, codex_result, antigravity_result) = std::thread::scope(|scope| {
            let claude = scope.spawn(|| probe(0, &ClaudeAuth));
            let codex = scope.spawn(|| probe(1, &CodexAuth));
            let antigravity = probe(2, &AntigravityAuth);
            (claude.join(), codex.join(), antigravity)
        });
        let (claude, claude_limits) = claude_result.map_err(|_| "auth.status_failed")??;
        let (codex, codex_limits) = codex_result.map_err(|_| "auth.status_failed")??;
        let (antigravity, antigravity_limits) = antigravity_result?;
        if active != active_profiles(&profiles) {
            return Err("auth.status_failed".to_owned());
        }
        let limits = Limits {
            claude: claude_limits,
            codex: codex_limits,
            antigravity: antigravity_limits,
        };
        let fallback = limits.fallback(claude, codex);
        let (default_cli, default_changed) = app
            .state::<SettingsStore>()
            .resolve_default_cli(fallback)
            .map_err(|error| error.to_string())?;
        Ok(CliAvailability {
            claude,
            codex,
            antigravity,
            fallback,
            quota_fallback: limits.quota_fallback(&default_cli),
            limits,
            default_cli,
            default_changed,
        })
    })
    .await
}
