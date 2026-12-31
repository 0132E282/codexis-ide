//! Account listing and automatic switching after expired-session or limit errors.

use super::blocking;
use crate::auth::{AntigravityAuth, ClaudeAuth, CodexAuth, LimitUsage, ProviderStatus};
use crate::cli::CliKind;
use crate::profiles::{Profile, ProfileStore};
use serde::Serialize;
use tauri::{AppHandle, Manager};

/// Account profile paired with its current sign-in status, optional limits, and availability.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CliAccount {
    pub profile: Profile,
    pub status: Option<ProviderStatus>,
    pub limits: Option<Vec<LimitUsage>>,
    pub available: bool,
}

/// Action to take after finding an alternative account for a failed turn.
#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum RetryAction {
    Switch,
    Retry,
}

/// Alternative account chosen to replace the active one after a switchable error.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RetryCandidate {
    pub action: RetryAction,
    pub expected_active: i64,
    pub selected: i64,
    pub tried: Vec<i64>,
}

fn parse_switch_cli(name: &str) -> Result<CliKind, String> {
    match CliKind::parse(name) {
        Some(kind @ (CliKind::Claude | CliKind::Codex | CliKind::Antigravity)) => Ok(kind),
        _ => Err("auth.unsupported".to_string()),
    }
}

fn parse_account_cli(name: &str) -> Result<CliKind, String> {
    CliKind::parse(name)
        .filter(|kind| kind.auth().is_some())
        .ok_or_else(|| "auth.unsupported".to_string())
}

fn usage_of(kind: CliKind, environment: &[(&'static str, String)]) -> Option<Vec<LimitUsage>> {
    match kind {
        CliKind::Claude => ClaudeAuth.usage(environment),
        CliKind::Codex => CodexAuth.usage(environment),
        CliKind::Antigravity => AntigravityAuth.usage(environment),
        _ => None,
    }
}

fn is_switchable_error(kind: CliKind, error: &str) -> bool {
    let lower = error.to_lowercase();
    let trimmed = lower.trim();

    (kind == CliKind::Antigravity && (trimmed == "error" || trimmed == "erro"))
        || lower.contains("oauth session expired and could not be refreshed")
        || crate::usage::is_limit_error(error)
        || (lower.contains("hit your ") && lower.contains("limit"))
        || lower.contains("hết hạn mức")
        || lower.contains("hết lượt")
        || lower.contains("hết tín dụng")
        || lower.contains("đã đạt giới hạn")
        || lower.contains("429")
        || lower.contains("overloaded")
        || lower.contains("unauthorized")
        || lower.contains("authentication_error")
        || lower.contains("invalid_api_key")
        || lower.contains("oauth session expired")
        || lower.contains("not logged in")
}

fn probe_account(store: &ProfileStore, profile: Profile, include_limits: bool) -> CliAccount {
    let Some(kind) = CliKind::parse(&profile.cli) else {
        return CliAccount {
            profile,
            status: None,
            limits: None,
            available: false,
        };
    };
    let Ok(environment) = store.environment(&profile.cli, profile.id) else {
        return CliAccount {
            profile,
            status: None,
            limits: None,
            available: false,
        };
    };
    let status = kind.auth().map(|tool| tool.status(&environment));
    let logged_in = status
        .as_ref()
        .is_some_and(|item| item.installed && item.logged_in);
    let limits = if include_limits && logged_in {
        usage_of(kind, &environment)
    } else {
        None
    };
    let available = if include_limits {
        logged_in
            && limits.as_ref().is_some_and(|list| {
                !list.is_empty() && list.iter().all(|limit| limit.percent < 100)
            })
    } else {
        logged_in
    };

    CliAccount {
        profile,
        status,
        limits,
        available,
    }
}

/// Lists CLI accounts with their sign-in state and optional plan usage, preserving profile order.
///
/// # Errors
/// Fails when `cli` is unsupported, profiles cannot be read, or probing panics.
#[tauri::command]
pub async fn cli_accounts(
    app: AppHandle,
    cli: Option<String>,
    include_limits: bool,
    alternatives_only: bool,
) -> Result<Vec<CliAccount>, String> {
    blocking("auth.status_failed", move || {
        let selected_cli = cli.as_deref().map(parse_account_cli).transpose()?;
        let store = app.state::<ProfileStore>();
        let profiles: Vec<Profile> = store
            .list()
            .map_err(|error| error.to_string())?
            .into_iter()
            .filter(|profile| {
                selected_cli.is_none_or(|kind| profile.cli == kind.name())
                    && (!alternatives_only || !profile.active)
            })
            .collect();
        let store_ref = &*store;

        std::thread::scope(|scope| {
            let handles: Vec<_> = profiles
                .into_iter()
                .map(|profile| {
                    scope.spawn(move || probe_account(store_ref, profile, include_limits))
                })
                .collect();

            handles
                .into_iter()
                .map(|handle| handle.join().map_err(|_| "auth.status_failed".to_string()))
                .collect()
        })
    })
    .await
}

/// Finds an alternative logged-in account with remaining quota for a switchable error.
///
/// # Errors
/// Fails when `cli` is unsupported or profiles cannot be read.
#[tauri::command]
pub async fn cli_retry_candidate(
    app: AppHandle,
    cli: String,
    error: String,
    tried: Vec<i64>,
    has_relay: bool,
    has_tools_or_followups: bool,
) -> Result<Option<RetryCandidate>, String> {
    let kind = parse_switch_cli(&cli)?;

    if has_relay || !is_switchable_error(kind, &error) {
        return Ok(None);
    }

    blocking("auth.status_failed", move || {
        let store = app.state::<ProfileStore>();
        let expected_active = store.active_id(kind.name());
        let profiles = store.list_for(kind).map_err(|error| error.to_string())?;
        let Some(tool) = kind.auth() else {
            return Ok(None);
        };
        let mut excluded: Vec<i64> = Vec::with_capacity(tried.len() + 1);

        for id in tried {
            if !excluded.contains(&id) {
                excluded.push(id);
            }
        }

        if !excluded.contains(&expected_active) {
            excluded.push(expected_active);
        }

        for profile in profiles {
            if profile.active || excluded.contains(&profile.id) {
                continue;
            }

            excluded.push(profile.id);

            let Ok(environment) = store.environment(kind.name(), profile.id) else {
                continue;
            };
            let status = tool.status(&environment);

            if !status.installed || !status.logged_in {
                continue;
            }

            let limits = usage_of(kind, &environment);

            if limits
                .as_ref()
                .is_some_and(|list| list.iter().any(|limit| limit.percent >= 100))
            {
                continue;
            }

            // Respect a manual account switch that happened while probing.
            if store.active_id(kind.name()) != expected_active {
                return Ok(None);
            }

            let action = if has_tools_or_followups {
                RetryAction::Switch
            } else {
                RetryAction::Retry
            };

            return Ok(Some(RetryCandidate {
                action,
                expected_active,
                selected: profile.id,
                tried: excluded,
            }));
        }

        Ok(None)
    })
    .await
}

/// Applies a retry candidate only if `expected_active` is still the active profile for `cli`.
///
/// # Errors
/// Fails when `cli` is unsupported or the profile database cannot be updated.
#[tauri::command]
pub async fn cli_apply_candidate(
    app: AppHandle,
    cli: String,
    expected_active: i64,
    selected: i64,
) -> Result<bool, String> {
    let kind = parse_switch_cli(&cli)?;

    blocking("auth.status_failed", move || {
        app.state::<ProfileStore>()
            .select_if_active(kind.name(), expected_active, selected)
            .map_err(|error| error.to_string())
    })
    .await
}
