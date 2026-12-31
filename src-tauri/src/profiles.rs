//! Several accounts per AI CLI. Each extra account is a profile: a folder of its own inside Rynox's data folder, given to the CLI through `CLAUDE_CONFIG_DIR` / `CODEX_HOME`, so its login never touches `~/.claude` or `~/.codex`.
//! Profile `0` is the CLI's own default login and is always there; one profile per CLI is the active one that chats and statistics use.

use crate::cli::CliKind;
use crate::{db, migrations, sql, validation};
use rusqlite::{params, Connection, OptionalExtension};
use sea_query::{Alias, Condition, Expr, ExprTrait, Func, Query, Value};
use serde::Serialize;
use std::fmt;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{Manager, State};

/// The CLI's own login, not managed by Rynox.
pub const DEFAULT_PROFILE: i64 = 0;
const DEFAULT_NAME: &str = "Mặc định";
const MAX_NAME_CHARS: usize = 40;
const MAX_PER_CLI: i64 = 10;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ProfileError {
    Invalid,
    TooMany,
    NotFound,
    Failed,
}

impl ProfileError {
    /// Fixed user-facing text.
    pub fn message(self) -> &'static str {
        match self {
            Self::Invalid => "profiles.invalid",
            Self::TooMany => "profiles.too_many",
            Self::NotFound => "profiles.not_found",
            Self::Failed => "profiles.failed",
        }
    }
}

impl fmt::Display for ProfileError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.message())
    }
}

impl std::error::Error for ProfileError {}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct Profile {
    pub id: i64,
    pub cli: String,
    pub name: String,
    pub active: bool,
}

pub struct ProfileStore {
    connection: Mutex<Connection>,
    root: PathBuf,
}

impl ProfileStore {
    fn new(connection: Connection, root: PathBuf) -> Result<Self, rusqlite::Error> {
        connection.execute_batch(migrations::CREATE_PROFILES_TABLES)?;
        connection.execute_batch(migrations::CREATE_CREDENTIALS_TABLE)?;

        Ok(Self {
            connection: Mutex::new(connection),
            root,
        })
    }

    fn variable(cli: &str) -> Result<&'static str, ProfileError> {
        CliKind::parse(cli)
            .filter(|kind| CliKind::ALL.contains(kind))
            .map(CliKind::config_variable)
            .ok_or(ProfileError::Invalid)
    }

    fn folder(&self, cli: &str, id: i64) -> PathBuf {
        self.root.join(format!("{cli}-{id}"))
    }

    fn lock(&self) -> Result<std::sync::MutexGuard<'_, Connection>, ProfileError> {
        self.connection.lock().map_err(|_| ProfileError::Failed)
    }

    /// Id of the profile that `cli` currently uses; the default one when none was chosen or the chosen one is gone.
    pub fn active_id(&self, cli: &str) -> i64 {
        let Ok(connection) = self.lock() else {
            return DEFAULT_PROFILE;
        };

        Self::read_active_id(&connection, cli).unwrap_or(DEFAULT_PROFILE)
    }

    fn read_active_id(connection: &Connection, cli: &str) -> Result<i64, ProfileError> {
        connection
            .query_row(
                "SELECT a.profile_id FROM active_profiles a
                 JOIN profiles p ON p.id = a.profile_id AND p.cli = a.cli
                 WHERE a.cli = ?1",
                [cli],
                |row| row.get(0),
            )
            .optional()
            .map(|id| id.unwrap_or(DEFAULT_PROFILE))
            .map_err(|_| ProfileError::Failed)
    }

    /// Every profile of every CLI, the default one first in each.
    ///
    /// # Errors
    /// Fails when the table cannot be read.
    pub fn list(&self) -> Result<Vec<Profile>, ProfileError> {
        let mut profiles = Vec::new();

        for kind in CliKind::ALL {
            profiles.extend(self.list_for(kind)?);
        }
        Ok(profiles)
    }

    pub(crate) fn list_for(&self, kind: CliKind) -> Result<Vec<Profile>, ProfileError> {
        let cli = kind.name();
        let connection = self.lock()?;
        let active = Self::read_active_id(&connection, cli)?;
        let rows = sql::list_ordered(
            &connection,
            "profiles",
            &["id", "name"],
            Condition::all().add(same("cli", cli)),
            "id",
            |row| Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?)),
        )
        .map_err(|_| ProfileError::Failed)?;

        let mut profiles = vec![Profile {
            id: DEFAULT_PROFILE,
            cli: cli.to_string(),
            name: DEFAULT_NAME.to_string(),
            active: active == DEFAULT_PROFILE,
        }];
        profiles.extend(rows.into_iter().map(|(id, name)| Profile {
            id,
            cli: cli.to_string(),
            name,
            active: id == active,
        }));
        Ok(profiles)
    }

    /// Adds an account for `cli` and creates its folder.
    ///
    /// # Errors
    /// Fails on an unknown CLI, an empty or overlong name, too many accounts, or when the folder or row cannot be created.
    pub fn add(&self, cli: &str, name: &str) -> Result<(), ProfileError> {
        self.create_profile(cli, name, None).map(|_| ())
    }

    pub(crate) fn create_profile(
        &self,
        cli: &str,
        name: &str,
        token: Option<&str>,
    ) -> Result<i64, ProfileError> {
        Self::variable(cli)?;

        let name = name.trim();

        if name.chars().count() > MAX_NAME_CHARS || validation::display_name(name).is_err() {
            return Err(ProfileError::Invalid);
        }

        let mut database = self.lock()?;
        let connection = database.transaction().map_err(|_| ProfileError::Failed)?;
        let count = sql::query_first(
            &connection,
            Query::select()
                .expr(Func::count(Expr::cust("*")))
                .from(Alias::new("profiles"))
                .and_where(same("cli", cli)),
            |row| row.get::<_, i64>(0),
        )
        .map_err(|_| ProfileError::Failed)?
        .unwrap_or_default();

        if count >= MAX_PER_CLI {
            return Err(ProfileError::TooMany);
        }

        connection
            .execute(
                "INSERT INTO profiles (cli, name) VALUES (?1, ?2)",
                params![cli, name],
            )
            .map_err(|_| ProfileError::Failed)?;

        let id = connection.last_insert_rowid();

        if let Some(token) = token {
            connection
                .execute(
                    "INSERT INTO credentials (name, value) VALUES (?1, ?2)",
                    params![profile_secret(cli, id), token],
                )
                .map_err(|_| ProfileError::Failed)?;
        }
        create_private_folder(&self.folder(cli, id)).map_err(|_| ProfileError::Failed)?;
        connection.commit().map_err(|_| ProfileError::Failed)?;
        Ok(id)
    }

    pub(crate) fn forget_token(&self, cli: &str, id: i64) -> Result<bool, ProfileError> {
        let connection = self.lock()?;
        delete_token(&connection, cli, id)
    }

    /// Removes an account and its folder (its login with it). The default profile cannot be removed.
    ///
    /// # Errors
    /// Fails on the default or an unknown profile, or when the row cannot be removed.
    pub fn remove(&self, cli: &str, id: i64) -> Result<(), ProfileError> {
        Self::variable(cli)?;

        if id == DEFAULT_PROFILE {
            return Err(ProfileError::Invalid);
        }

        let mut database = self.lock()?;
        let connection = database.transaction().map_err(|_| ProfileError::Failed)?;
        let removed = sql::delete_where(
            &connection,
            "profiles",
            Condition::all().add(same("id", id)).add(same("cli", cli)),
        )
        .map_err(|_| ProfileError::Failed)?;

        if removed == 0 {
            return Err(ProfileError::NotFound);
        }

        sql::delete_where(
            &connection,
            "active_profiles",
            Condition::all()
                .add(same("cli", cli))
                .add(same("profile_id", id)),
        )
        .map_err(|_| ProfileError::Failed)?;
        delete_token(&connection, cli, id)?;
        connection.commit().map_err(|_| ProfileError::Failed)?;
        // Best effort: the folder is Rynox's own and sits exactly at `<root>/<cli>-<id>`.
        if let Err(error) = fs::remove_dir_all(self.folder(cli, id)) {
            if error.kind() != std::io::ErrorKind::NotFound {
                tracing::warn!(%error, cli, "removed account folder not deleted");
            }
        }

        Ok(())
    }

    /// Renames an account; the default profile keeps its fixed name.
    ///
    /// # Errors
    /// Fails on an unknown CLI, the default profile, an empty or overlong name, or an unknown account.
    pub fn rename(&self, cli: &str, id: i64, name: &str) -> Result<(), ProfileError> {
        Self::variable(cli)?;

        let name = name.trim();

        if id == DEFAULT_PROFILE
            || name.chars().count() > MAX_NAME_CHARS
            || validation::display_name(name).is_err()
        {
            return Err(ProfileError::Invalid);
        }

        let changed = sql::execute(
            &*self.lock()?,
            Query::update()
                .table(Alias::new("profiles"))
                .value(Alias::new("name"), name)
                .and_where(same("id", id))
                .and_where(same("cli", cli)),
        )
        .map_err(|_| ProfileError::Failed)?;

        if changed == 0 {
            return Err(ProfileError::NotFound);
        }

        Ok(())
    }

    /// Makes `id` the account `cli` chats with.
    ///
    /// # Errors
    /// Fails on an unknown CLI or profile, or when the choice cannot be saved.
    pub fn select(&self, cli: &str, id: i64) -> Result<(), ProfileError> {
        Self::variable(cli)?;
        self.environment(cli, id)?;

        Self::write_active_id(&*self.lock()?, cli, id)
    }

    /// Recheck both profiles under the same lock as manual selection and deletion.
    pub(crate) fn select_if_active(
        &self,
        cli: &str,
        expected: i64,
        selected: i64,
    ) -> Result<bool, ProfileError> {
        Self::variable(cli)?;
        let connection = self.lock()?;
        if Self::read_active_id(&connection, cli)? != expected || selected == expected {
            return Ok(false);
        }
        Self::validate_profile(&connection, cli, selected)?;
        Self::write_active_id(&connection, cli, selected)?;
        Ok(true)
    }

    fn write_active_id(connection: &Connection, cli: &str, id: i64) -> Result<(), ProfileError> {
        sql::upsert(
            connection,
            "active_profiles",
            &["cli"],
            vec![("cli", cli.into()), ("profile_id", id.into())],
        )
        .map_err(|_| ProfileError::Failed)?;

        Ok(())
    }

    fn validate_profile(connection: &Connection, cli: &str, id: i64) -> Result<(), ProfileError> {
        if id == DEFAULT_PROFILE {
            return Ok(());
        }
        let exists = sql::query_first(
            connection,
            Query::select()
                .column(Alias::new("id"))
                .from(Alias::new("profiles"))
                .and_where(same("id", id))
                .and_where(same("cli", cli)),
            |row| row.get::<_, i64>(0),
        )
        .map_err(|_| ProfileError::Failed)?;

        exists.ok_or(ProfileError::NotFound)?;

        Ok(())
    }

    /// Environment that points `cli` at profile `id`; empty for the default profile.
    ///
    /// # Errors
    /// Fails on an unknown CLI or profile, so a wrong id never falls back to another account silently.
    pub fn environment(
        &self,
        cli: &str,
        id: i64,
    ) -> Result<Vec<(&'static str, String)>, ProfileError> {
        let variable = Self::variable(cli)?;

        if id == DEFAULT_PROFILE {
            return Ok(Vec::new());
        }

        let connection = self.lock()?;
        Self::validate_profile(&connection, cli, id)?;
        let token: Option<String> = sql::find_by_key(
            &connection,
            "credentials",
            &["value"],
            "name",
            profile_secret(cli, id),
            |row| row.get(0),
        )
        .map_err(|_| ProfileError::Failed)?;
        drop(connection);

        let folder = self.folder(cli, id);

        if cli == "antigravity" {
            // The OS keyring is shared across HOME overrides. Keep the CLI's own
            // login in this private profile directory, including for older profiles.
            return Ok(vec![
                (variable, folder.display().to_string()),
                ("AGY_CLI_FORCE_FILE_TOKEN_STORAGE", "true".to_string()),
            ]);
        }

        if let Some(source) = shared_config_source(cli) {
            link_shared_config(cli, &source, &folder);
        }

        let mut environment = vec![(variable, folder.display().to_string())];
        if let Some(token) = token {
            let key = match cli {
                "claude" if token.starts_with("sk-ant-oat") => {
                    environment.push(("ANTHROPIC_API_KEY", String::new()));
                    "CLAUDE_CODE_OAUTH_TOKEN"
                }
                "claude" => "ANTHROPIC_API_KEY",
                "gemini" => "GEMINI_API_KEY",
                "github" => "GH_TOKEN",
                _ => return Err(ProfileError::Invalid),
            };
            environment.push((key, token));
        }
        Ok(environment)
    }

    /// Environment of the active profile of `cli`; an unreadable choice gives the default profile.
    pub fn active_environment(&self, cli: &str) -> Vec<(&'static str, String)> {
        self.environment(cli, self.active_id(cli))
            .unwrap_or_default()
    }
}

/// `column = value` on a fixed column name.
fn same(column: &str, value: impl Into<Value>) -> Expr {
    Expr::col(Alias::new(column)).eq(value)
}

const CLAUDE_SHARED: &[&str] = &[
    "CLAUDE.md",
    "rules",
    "agents",
    "commands",
    "skills",
    "settings.json",
];
const CODEX_SHARED: &[&str] = &["AGENTS.md", "agents", "prompts", "skills", "rules"];

/// The user's own config folder (`~/.claude`, `~/.codex`), taken from `HOME` so a profile variable inherited by the app is never used as the source.
fn shared_config_source(cli: &str) -> Option<PathBuf> {
    let name = match cli {
        "claude" => ".claude",
        "codex" => ".codex",
        _ => return None,
    };

    std::env::var_os("HOME").map(|home| PathBuf::from(home).join(name))
}

/// Links the fixed allowlist of global rules/instructions from `source` into a profile folder so every account sees them; logins and sessions are never in the list and an existing entry is never replaced.
fn link_shared_config(cli: &str, source: &Path, profile_folder: &Path) {
    let names = match cli {
        "claude" => CLAUDE_SHARED,
        "codex" => CODEX_SHARED,
        _ => return,
    };

    if source == profile_folder || fs::create_dir_all(profile_folder).is_err() {
        return;
    }

    for name in names {
        let from = source.join(name);
        let to = profile_folder.join(name);

        if !from.exists() || fs::symlink_metadata(&to).is_ok() {
            continue;
        }

        #[cfg(unix)]
        let _ = std::os::unix::fs::symlink(&from, &to);
    }
}

fn profile_secret(cli: &str, id: i64) -> String {
    format!("profile:{cli}:{id}")
}

fn delete_token(connection: &Connection, cli: &str, id: i64) -> Result<bool, ProfileError> {
    connection
        .execute(
            "DELETE FROM credentials WHERE name = ?1",
            [profile_secret(cli, id)],
        )
        .map(|count| count != 0)
        .map_err(|_| ProfileError::Failed)
}

fn create_private_folder(path: &Path) -> std::io::Result<()> {
    fs::create_dir_all(path)?;

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;

        fs::set_permissions(path, fs::Permissions::from_mode(0o700))?;
    }

    Ok(())
}

/// Called once at start-up; profile folders live next to the database file.
///
/// # Errors
/// Fails when the tables cannot be created.
pub fn setup(app: &tauri::App, database: &Path) -> Result<(), Box<dyn std::error::Error>> {
    let connection = db::open_or_in_memory(database, "profiles");
    let root = database.parent().map_or_else(
        || PathBuf::from("profiles"),
        |parent| parent.join("profiles"),
    );

    app.manage(ProfileStore::new(connection, root)?);

    Ok(())
}

#[tauri::command]
pub fn profiles_list(store: State<ProfileStore>) -> Result<Vec<Profile>, String> {
    store.list().map_err(|error| error.to_string())
}

#[tauri::command]
pub fn profile_add(
    store: State<ProfileStore>,
    cli: String,
    name: String,
) -> Result<Vec<Profile>, String> {
    store.add(&cli, &name).map_err(|error| error.to_string())?;

    store.list().map_err(|error| error.to_string())
}

#[tauri::command]
pub fn profile_remove(
    store: State<ProfileStore>,
    cli: String,
    id: i64,
) -> Result<Vec<Profile>, String> {
    store.remove(&cli, id).map_err(|error| error.to_string())?;

    store.list().map_err(|error| error.to_string())
}

#[tauri::command]
pub fn profile_rename(
    store: State<ProfileStore>,
    cli: String,
    id: i64,
    name: String,
) -> Result<Vec<Profile>, String> {
    store
        .rename(&cli, id, &name)
        .map_err(|error| error.to_string())?;

    store.list().map_err(|error| error.to_string())
}

#[tauri::command]
pub fn profile_select(
    store: State<ProfileStore>,
    cli: String,
    id: i64,
) -> Result<Vec<Profile>, String> {
    store.select(&cli, id).map_err(|error| error.to_string())?;

    store.list().map_err(|error| error.to_string())
}
