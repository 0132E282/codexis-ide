pub mod accounts;
pub mod availability;

use super::blocking;
use crate::auth::{
    self, AuthTool, ClaudeAuth, CodexAuth, GithubAccount, GithubAuth, GithubProfile, LimitUsage,
    ProviderStatus,
};
use crate::cli::{CliKind, Environment};
use crate::profiles::{self, ProfileStore};
use tauri::{AppHandle, Manager};

/// Sign-in state of the AI CLIs (under their active account); runs the tools' status commands off the UI thread.
#[tauri::command]
pub async fn auth_status(app: AppHandle) -> Result<Vec<ProviderStatus>, String> {
    blocking("auth.status_failed", move || {
        let profiles = app.state::<ProfileStore>();

        let active = availability::active_profiles(&profiles);
        let statuses = auth::status_all(|kind| profiles.active_environment(kind.name()));
        if active == availability::active_profiles(&profiles) {
            app.state::<availability::LoginSnapshot>()
                .remember(active, &statuses);
        }
        Ok(statuses)
    })
    .await
}

/// Sign-in state of one AI CLI under the account `profile`.
#[tauri::command]
pub async fn auth_status_profile(
    app: AppHandle,
    provider: String,
    profile: i64,
) -> Result<ProviderStatus, String> {
    let provider = parse_provider(&provider)?;

    blocking("auth.status_failed", move || {
        let environment = profile_environment(&app, provider, profile)?;

        Ok(provider
            .auth()
            .ok_or("auth.unsupported")?
            .status(&environment))
    })
    .await
}

#[tauri::command]
pub async fn github_accounts(app: AppHandle) -> Result<Vec<GithubAccount>, String> {
    blocking("auth.status_failed", move || {
        let environment = profile_environment(&app, CliKind::Github, profiles::DEFAULT_PROFILE)?;
        GithubAuth.accounts(&environment)
    })
    .await
}

#[tauri::command]
pub async fn github_switch_account(app: AppHandle, login: String) -> Result<(), String> {
    blocking("auth.gh_failed", move || {
        let environment = profile_environment(&app, CliKind::Github, profiles::DEFAULT_PROFILE)?;
        GithubAuth.switch_account(&environment, &login)
    })
    .await
}

/// Profile of the GitHub account signed in with `gh`.
#[tauri::command]
pub async fn github_profile(app: AppHandle) -> Result<GithubProfile, String> {
    blocking("github.profile_unreadable", move || {
        let environment = profile_environment(&app, CliKind::Github, profiles::DEFAULT_PROFILE)?;
        GithubAuth.profile(&environment)
    })
    .await
}

/// Plan usage (session and week limits) of a Claude account, from the CLI's own `/usage`; can take several seconds.
#[tauri::command]
pub async fn claude_usage_profile(
    app: AppHandle,
    profile: i64,
) -> Result<Option<Vec<LimitUsage>>, String> {
    blocking("auth.usage_failed", move || {
        let environment = profile_environment(&app, CliKind::Claude, profile)?;

        Ok(ClaudeAuth.usage(&environment))
    })
    .await
}

/// Rate limits of a Codex account, read from the Codex app-server account usage endpoint.
#[tauri::command]
pub async fn codex_usage_profile(
    app: AppHandle,
    profile: i64,
) -> Result<Option<Vec<LimitUsage>>, String> {
    blocking("auth.usage_failed", move || {
        let environment = profile_environment(&app, CliKind::Codex, profile)?;

        Ok(CodexAuth.usage(&environment))
    })
    .await
}

/// Creates an isolated profile. Only Codex imports keys through its native stdin flow.
#[tauri::command]
pub async fn auth_add_token(
    app: AppHandle,
    provider: String,
    name: String,
    token: String,
) -> Result<(), String> {
    let kind = parse_provider(&provider)?;
    let token = token.trim().to_owned();
    crate::validation::api_key(&token).map_err(|_| "credentials.invalid")?;
    blocking("auth.login_failed", move || {
        let profiles = app.state::<ProfileStore>();
        let stored = match kind {
            CliKind::Claude | CliKind::Github | CliKind::Gemini => Some(token.as_str()),
            CliKind::Codex => None,
            _ => return Err("auth.unsupported".to_owned()),
        };
        let id = profiles
            .create_profile(kind.name(), &name, stored)
            .map_err(|error| error.to_string())?;
        if kind == CliKind::Codex {
            let login = profile_environment(&app, kind, id)
                .and_then(|environment| CodexAuth.login_key(&environment, &token));
            if login.is_err() {
                profiles
                    .remove(kind.name(), id)
                    .map_err(|error| error.to_string())?;
            }
            login?;
        }
        Ok(())
    })
    .await
}

/// Starts the login flow of `provider` (`claude`, `codex`, `gemini`, `antigravity` or `github`), for the account `profile` of an AI CLI (the default one when absent); Antigravity returns its sign-in URL and then waits for `auth_submit_code`.
#[tauri::command]
pub async fn auth_login(
    app: AppHandle,
    provider: String,
    profile: Option<i64>,
) -> Result<Option<String>, String> {
    let provider = parse_provider(&provider)?;

    blocking("auth.login_failed", move || {
        let environment =
            profile_environment(&app, provider, profile.unwrap_or(profiles::DEFAULT_PROFILE))?;

        provider
            .auth()
            .ok_or_else(|| "auth.unsupported".to_string())?
            .start_login(&environment)
    })
    .await
}

/// Gives the authorization code of the sign-in page to the login of `provider` left waiting by `auth_login` (Antigravity); fails when the code is refused.
#[tauri::command]
pub async fn auth_submit_code(
    app: AppHandle,
    provider: String,
    profile: Option<i64>,
    code: String,
) -> Result<(), String> {
    let provider = parse_provider(&provider)?;

    blocking("auth.code_failed", move || {
        let environment =
            profile_environment(&app, provider, profile.unwrap_or(profiles::DEFAULT_PROFILE))?;

        provider
            .auth()
            .ok_or_else(|| "auth.unsupported".to_string())?
            .submit_code(&environment, &code)
    })
    .await
}

/// Stops the login of `provider` left waiting by `auth_login`.
#[tauri::command]
pub async fn auth_cancel_login(
    app: AppHandle,
    provider: String,
    profile: Option<i64>,
) -> Result<(), String> {
    let provider = parse_provider(&provider)?;

    blocking("auth.login_failed", move || {
        let environment =
            profile_environment(&app, provider, profile.unwrap_or(profiles::DEFAULT_PROFILE))?;

        provider
            .auth()
            .ok_or_else(|| "auth.unsupported".to_string())?
            .cancel_login(&environment);

        Ok(())
    })
    .await
}

/// Signs the account `profile` of `provider` out with the tool's own logout command.
#[tauri::command]
pub async fn auth_logout(
    app: AppHandle,
    provider: String,
    profile: Option<i64>,
) -> Result<(), String> {
    let provider = parse_provider(&provider)?;

    blocking("auth.logout_failed", move || {
        if let Some(id) = profile.filter(|id| *id != profiles::DEFAULT_PROFILE) {
            if app
                .state::<ProfileStore>()
                .forget_token(provider.name(), id)
                .map_err(|error| error.to_string())?
            {
                return Ok(());
            }
        }
        let environment =
            profile_environment(&app, provider, profile.unwrap_or(profiles::DEFAULT_PROFILE))?;

        provider
            .auth()
            .ok_or_else(|| "auth.unsupported".to_string())?
            .logout(&environment)
    })
    .await
}

fn parse_provider(name: &str) -> Result<CliKind, String> {
    CliKind::parse(name)
        .filter(|kind| kind.auth().is_some())
        .ok_or_else(|| "auth.unsupported".to_string())
}

/// Environment of the account `profile` for `kind`.
fn profile_environment(
    app: &AppHandle,
    kind: CliKind,
    profile: i64,
) -> Result<Environment, String> {
    app.state::<ProfileStore>()
        .environment(kind.name(), profile)
        .map_err(|error| error.to_string())
}
