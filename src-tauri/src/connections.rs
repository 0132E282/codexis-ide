pub mod catalog;
pub mod sign_in;

use crate::cli::{CliKind, Environment};
use crate::credentials::CredentialStore;
use crate::{db, migrations, sql, validation};
use catalog::{Auth, Service};
use rusqlite::{params, Connection};
use sea_query::{Alias, Condition, Expr, ExprTrait, Value};
use serde::{Deserialize, Serialize};
use std::fmt;
use std::path::Path;
use std::sync::{Mutex, MutexGuard};
use tauri::Manager;

pub const CALLBACK_PORT: u16 = 3118;
const MAX_CONNECTIONS: usize = 20;
const MAX_LABEL_CHARS: usize = 40;
const MAX_ACCOUNT_CHARS: usize = 100;
const SECRET_VARIABLES: [&str; MAX_CONNECTIONS] = [
    "CODEXIS_MCP_SECRET_0",
    "CODEXIS_MCP_SECRET_1",
    "CODEXIS_MCP_SECRET_2",
    "CODEXIS_MCP_SECRET_3",
    "CODEXIS_MCP_SECRET_4",
    "CODEXIS_MCP_SECRET_5",
    "CODEXIS_MCP_SECRET_6",
    "CODEXIS_MCP_SECRET_7",
    "CODEXIS_MCP_SECRET_8",
    "CODEXIS_MCP_SECRET_9",
    "CODEXIS_MCP_SECRET_10",
    "CODEXIS_MCP_SECRET_11",
    "CODEXIS_MCP_SECRET_12",
    "CODEXIS_MCP_SECRET_13",
    "CODEXIS_MCP_SECRET_14",
    "CODEXIS_MCP_SECRET_15",
    "CODEXIS_MCP_SECRET_16",
    "CODEXIS_MCP_SECRET_17",
    "CODEXIS_MCP_SECRET_18",
    "CODEXIS_MCP_SECRET_19",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ConnectionError {
    Invalid,
    TooMany,
    NotFound,
    Failed,
    Unsupported,
    CliMissing,
    SignInBusy,
    SignInFailed,
    SignInCancelled,
}

impl ConnectionError {
    pub fn message(self) -> &'static str {
        match self {
            Self::Invalid => "connections.invalid",
            Self::TooMany => "connections.too_many",
            Self::NotFound => "connections.not_found",
            Self::Failed => "connections.failed",
            Self::Unsupported => "connections.unsupported",
            Self::CliMissing => "connections.cli_missing",
            Self::SignInBusy => "connections.sign_in_busy",
            Self::SignInFailed => "connections.sign_in_failed",
            Self::SignInCancelled => "connections.sign_in_cancelled",
        }
    }
}

impl fmt::Display for ConnectionError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(self.message())
    }
}

impl std::error::Error for ConnectionError {}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct McpEndpoint {
    pub name: String,
    pub url: &'static str,
    pub secret_variable: Option<&'static str>,
    pub client_id: Option<String>,
}

#[derive(Debug, Default)]
pub struct TurnConnections {
    pub endpoints: Vec<McpEndpoint>,
    pub environment: Environment,
}

#[derive(Debug, Clone)]
pub struct Record {
    pub id: i64,
    pub service: &'static Service,
    pub label: String,
    pub account: String,
    pub client_id: String,
    pub products: Vec<String>,
    pub targets: Vec<String>,
}

impl Record {
    pub fn endpoints(&self, secret_variable: Option<&'static str>) -> Vec<McpEndpoint> {
        self.service
            .servers
            .iter()
            .filter(|server| {
                server.product.is_empty()
                    || self
                        .products
                        .iter()
                        .any(|product| product == server.product)
            })
            .map(|server| {
                let mut name = format!("codexis_{}_{}", self.service.id, self.id);

                if !server.product.is_empty() {
                    name.push('_');
                    name.push_str(server.product);
                }

                McpEndpoint {
                    name,
                    url: server.url,
                    secret_variable,
                    client_id: (self.service.auth == Auth::OwnClient)
                        .then(|| self.client_id.clone()),
                }
            })
            .collect()
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewConnection {
    pub service: String,
    pub label: String,
    #[serde(default)]
    pub account: String,
    #[serde(default)]
    pub client_id: String,
    #[serde(default)]
    pub secret: String,
    #[serde(default)]
    pub products: Vec<String>,
    #[serde(default)]
    pub targets: Vec<String>,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Duplicate {
    pub label: String,
    pub reason: &'static str,
}

pub struct ConnectionStore {
    connection: Mutex<Connection>,
}

impl ConnectionStore {
    fn new(connection: Connection) -> Result<Self, rusqlite::Error> {
        connection.execute_batch(migrations::CREATE_MCP_CONNECTIONS_TABLES)?;

        Ok(Self {
            connection: Mutex::new(connection),
        })
    }

    fn lock(&self) -> Result<MutexGuard<'_, Connection>, ConnectionError> {
        self.connection.lock().map_err(|_| ConnectionError::Failed)
    }

    pub fn list(&self) -> Result<Vec<Record>, ConnectionError> {
        let rows = sql::list_ordered(
            &*self.lock()?,
            "mcp_connections",
            &[
                "id",
                "service",
                "label",
                "account",
                "client_id",
                "products",
                "targets",
            ],
            Condition::all(),
            "id",
            |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, String>(4)?,
                    row.get::<_, String>(5)?,
                    row.get::<_, String>(6)?,
                ))
            },
        )
        .map_err(|_| ConnectionError::Failed)?;

        Ok(rows
            .into_iter()
            .filter_map(
                |(id, service, label, account, client_id, products, targets)| {
                    Some(Record {
                        id,
                        service: catalog::find(&service)?,
                        label,
                        account,
                        client_id,
                        products: split(&products),
                        targets: split(&targets),
                    })
                },
            )
            .collect())
    }

    pub fn find(&self, id: i64) -> Result<Record, ConnectionError> {
        self.list()?
            .into_iter()
            .find(|record| record.id == id)
            .ok_or(ConnectionError::NotFound)
    }

    pub fn add(
        &self,
        credentials: &CredentialStore,
        new: &NewConnection,
        allow_duplicate: bool,
    ) -> Result<Vec<Duplicate>, ConnectionError> {
        let service = catalog::find(&new.service).ok_or(ConnectionError::Invalid)?;
        let label = new.label.trim();
        let account = new.account.trim();
        let client_id = new.client_id.trim();
        let secret = new.secret.trim();

        if label.chars().count() > MAX_LABEL_CHARS
            || validation::display_name(label).is_err()
            || account.chars().count() > MAX_ACCOUNT_CHARS
            || account.chars().any(char::is_control)
        {
            return Err(ConnectionError::Invalid);
        }

        let secret_allowed = match service.auth {
            Auth::Browser => secret.is_empty(),
            Auth::Token | Auth::OwnClient => !secret.is_empty(),
            Auth::TokenOptional | Auth::BrowserOrToken => true,
        };
        let client_allowed = if service.auth == Auth::OwnClient {
            validation::api_key(client_id).is_ok()
        } else {
            client_id.is_empty()
        };

        if !secret_allowed
            || !client_allowed
            || (!secret.is_empty() && validation::api_key(secret).is_err())
        {
            return Err(ConnectionError::Invalid);
        }

        let products = service.selected_products(&new.products)?;
        let targets = service.selected_targets(&new.targets)?;
        let existing = self.list()?;

        if existing.len() >= MAX_CONNECTIONS {
            return Err(ConnectionError::TooMany);
        }

        if !allow_duplicate {
            let mut duplicates = Vec::new();

            for record in existing
                .iter()
                .filter(|record| record.service.id == service.id)
            {
                let same_secret = service.auth != Auth::OwnClient
                    && !secret.is_empty()
                    && credentials
                        .connection_secret(record.id)
                        .map_err(|_| ConnectionError::Failed)?
                        .is_some_and(|saved| saved == secret);
                let reason = if same_secret {
                    Some("secret")
                } else if !account.is_empty()
                    && record.account.to_lowercase() == account.to_lowercase()
                {
                    Some("account")
                } else if record.label.to_lowercase() == label.to_lowercase() {
                    Some("label")
                } else {
                    None
                };

                if let Some(reason) = reason {
                    duplicates.push(Duplicate {
                        label: record.label.clone(),
                        reason,
                    });
                }
            }

            if !duplicates.is_empty() {
                return Ok(duplicates);
            }
        }

        let id = {
            let connection = self.lock()?;

            connection
                .execute(
                    "INSERT INTO mcp_connections (service, label, account, client_id, products, targets)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                    params![
                        service.id,
                        label,
                        account,
                        client_id,
                        products.join(","),
                        targets.join(",")
                    ],
                )
                .map_err(|_| ConnectionError::Failed)?;

            connection.last_insert_rowid()
        };

        if !secret.is_empty() && credentials.save_connection_secret(id, secret).is_err() {
            self.remove(credentials, id)?;

            return Err(ConnectionError::Failed);
        }

        Ok(Vec::new())
    }

    pub fn set_targets(&self, id: i64, targets: &[String]) -> Result<(), ConnectionError> {
        let targets = self.find(id)?.service.selected_targets(targets)?.join(",");

        self.lock()?
            .execute(
                "UPDATE mcp_connections SET targets = ?1 WHERE id = ?2",
                params![targets, id],
            )
            .map_err(|_| ConnectionError::Failed)?;

        Ok(())
    }

    pub fn remove(&self, credentials: &CredentialStore, id: i64) -> Result<(), ConnectionError> {
        credentials
            .remove_connection_secret(id)
            .map_err(|_| ConnectionError::Failed)?;

        let connection = self.lock()?;

        for (table, column) in [("mcp_sign_ins", "connection_id"), ("mcp_connections", "id")] {
            sql::delete_where(
                &connection,
                table,
                Condition::all().add(Expr::col(Alias::new(column)).eq(id)),
            )
            .map_err(|_| ConnectionError::Failed)?;
        }

        Ok(())
    }

    pub fn record_sign_in(&self, id: i64, cli: &str, profile: i64) -> Result<(), ConnectionError> {
        sql::upsert(
            &*self.lock()?,
            "mcp_sign_ins",
            &["connection_id", "cli", "profile_id"],
            vec![
                ("connection_id", Value::from(id)),
                ("cli", Value::from(cli)),
                ("profile_id", Value::from(profile)),
            ],
        )
        .map_err(|_| ConnectionError::Failed)?;

        Ok(())
    }

    pub fn sign_ins(&self, id: i64) -> Result<Vec<(String, i64)>, ConnectionError> {
        sql::list_ordered(
            &*self.lock()?,
            "mcp_sign_ins",
            &["cli", "profile_id"],
            Condition::all().add(Expr::col(Alias::new("connection_id")).eq(id)),
            "cli",
            |row| Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?)),
        )
        .map_err(|_| ConnectionError::Failed)
    }

    pub fn for_turn(&self, credentials: &CredentialStore, cli: CliKind) -> TurnConnections {
        let mut turn = TurnConnections::default();
        let records = self.list().unwrap_or_else(|error| {
            tracing::warn!(%error, "MCP connections not loaded");

            Vec::new()
        });
        let mut variables = SECRET_VARIABLES.into_iter();

        for record in records
            .iter()
            .filter(|record| record.targets.iter().any(|target| target == cli.name()))
        {
            let secret = if record.service.auth == Auth::OwnClient {
                None
            } else {
                match credentials.connection_secret(record.id) {
                    Ok(secret) => secret,
                    Err(error) => {
                        tracing::warn!(%error, id = record.id, "MCP connection skipped");

                        continue;
                    }
                }
            };

            if secret.is_none() && record.service.auth == Auth::Token {
                continue;
            }

            let variable = secret.and_then(|secret| {
                let variable = variables.next()?;

                turn.environment.push((variable, secret));

                Some(variable)
            });

            turn.endpoints.extend(record.endpoints(variable));
        }

        turn
    }
}

fn split(list: &str) -> Vec<String> {
    list.split(',')
        .filter(|item| !item.is_empty())
        .map(str::to_string)
        .collect()
}

pub fn setup(app: &tauri::App, database: &Path) -> Result<(), Box<dyn std::error::Error>> {
    let connection = db::open_or_in_memory(database, "connections");

    app.manage(ConnectionStore::new(connection)?);
    app.manage(sign_in::SignInGate::default());

    Ok(())
}
