use super::blocking;
use crate::cli::{CliKind, Environment};
use crate::connections::catalog::{self, Auth};
use crate::connections::sign_in::{Session, SignInGate};
use crate::connections::{
    ConnectionError, ConnectionStore, Duplicate, NewConnection, Record, CALLBACK_PORT,
};
use crate::credentials::CredentialStore;
use crate::profiles::{ProfileStore, DEFAULT_PROFILE};
use serde::Serialize;
use std::path::PathBuf;
use tauri::{AppHandle, Manager, State};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServiceInfo {
    id: &'static str,
    name: &'static str,
    auth: Auth,
    targets: &'static [&'static str],
    products: Vec<&'static str>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionInfo {
    id: i64,
    service: &'static str,
    label: String,
    account: String,
    products: Vec<String>,
    targets: Vec<String>,
    has_secret: bool,
    needs_sign_in: bool,
    signed_in: Vec<&'static str>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Overview {
    services: Vec<ServiceInfo>,
    connections: Vec<ConnectionInfo>,
    callback_port: u16,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Added {
    duplicates: Vec<Duplicate>,
    overview: Overview,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Removed {
    sign_out_failed: bool,
    overview: Overview,
}

fn profile_for(app: &AppHandle, target: &str) -> (CliKind, i64) {
    let profiles = app.state::<ProfileStore>();

    match target {
        "codex" => (CliKind::Codex, profiles.active_id("codex")),
        "ollama" => (CliKind::Claude, DEFAULT_PROFILE),
        _ => (CliKind::Claude, profiles.active_id("claude")),
    }
}

fn overview(app: &AppHandle) -> Result<Overview, String> {
    let store = app.state::<ConnectionStore>();
    let credentials = app.state::<CredentialStore>();
    let connections = store
        .list()
        .map_err(|error| error.to_string())?
        .into_iter()
        .map(|record| {
            let has_secret = credentials
                .connection_secret(record.id)
                .map_err(|error| error.to_string())?
                .is_some();
            let needs_sign_in = needs_sign_in(&record, has_secret);
            let sign_ins = store
                .sign_ins(record.id)
                .map_err(|error| error.to_string())?;
            let signed_in = record
                .service
                .targets()
                .iter()
                .copied()
                .filter(|target| {
                    let (cli, profile) = profile_for(app, target);

                    sign_ins
                        .iter()
                        .any(|(name, id)| name == cli.name() && *id == profile)
                })
                .collect();

            Ok(ConnectionInfo {
                id: record.id,
                service: record.service.id,
                label: record.label,
                account: record.account,
                products: record.products,
                targets: record.targets,
                has_secret,
                needs_sign_in,
                signed_in,
            })
        })
        .collect::<Result<Vec<_>, String>>()?;

    Ok(Overview {
        services: catalog::SERVICES
            .iter()
            .map(|service| ServiceInfo {
                id: service.id,
                name: service.name,
                auth: service.auth,
                targets: service.targets(),
                products: service.products(),
            })
            .collect(),
        connections,
        callback_port: CALLBACK_PORT,
    })
}

fn needs_sign_in(record: &Record, has_secret: bool) -> bool {
    match record.service.auth {
        Auth::Browser | Auth::OwnClient => true,
        Auth::BrowserOrToken => !has_secret,
        Auth::Token | Auth::TokenOptional => false,
    }
}

fn folder(app: &AppHandle, name: &str) -> Result<PathBuf, ConnectionError> {
    app.path()
        .app_data_dir()
        .map(|data| data.join("connections").join(name))
        .map_err(|_| ConnectionError::Failed)
}

fn environment(app: &AppHandle, cli: CliKind, profile: i64) -> Result<Environment, String> {
    app.state::<ProfileStore>()
        .environment(cli.name(), profile)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn mcp_connections_list(app: AppHandle) -> Result<Overview, String> {
    blocking("connections.failed", move || overview(&app)).await
}

#[tauri::command]
pub async fn mcp_connection_add(
    app: AppHandle,
    connection: NewConnection,
    allow_duplicate: bool,
) -> Result<Added, String> {
    blocking("connections.failed", move || {
        let duplicates = app
            .state::<ConnectionStore>()
            .add(
                &app.state::<CredentialStore>(),
                &connection,
                allow_duplicate,
            )
            .map_err(|error| error.to_string())?;

        Ok(Added {
            duplicates,
            overview: overview(&app)?,
        })
    })
    .await
}

#[tauri::command]
pub async fn mcp_connection_set_targets(
    app: AppHandle,
    id: i64,
    targets: Vec<String>,
) -> Result<Overview, String> {
    blocking("connections.failed", move || {
        app.state::<ConnectionStore>()
            .set_targets(id, &targets)
            .map_err(|error| error.to_string())?;

        overview(&app)
    })
    .await
}

#[tauri::command]
pub async fn mcp_connection_sign_in(
    app: AppHandle,
    id: i64,
    target: String,
) -> Result<Overview, String> {
    blocking("connections.sign_in_failed", move || {
        let store = app.state::<ConnectionStore>();
        let record = store.find(id).map_err(|error| error.to_string())?;

        if !record.service.targets().contains(&target.as_str()) {
            return Err(ConnectionError::Unsupported.to_string());
        }

        let secret = app
            .state::<CredentialStore>()
            .connection_secret(id)
            .map_err(|error| error.to_string())?;

        if !needs_sign_in(&record, secret.is_some()) {
            return Err(ConnectionError::Unsupported.to_string());
        }

        let (cli, profile) = profile_for(&app, &target);
        let environment = environment(&app, cli, profile)?;
        let gate = app.state::<SignInGate>();
        let pass = gate.enter().map_err(|error| error.to_string())?;

        for endpoint in record.endpoints(None) {
            let folder = folder(&app, &endpoint.name).map_err(|error| error.to_string())?;

            Session {
                cli,
                environment: &environment,
                folder: &folder,
            }
            .sign_in(&endpoint, secret.as_deref(), pass.cancelled())
            .map_err(|error| error.to_string())?;
        }

        store
            .record_sign_in(id, cli.name(), profile)
            .map_err(|error| error.to_string())?;

        overview(&app)
    })
    .await
}

#[tauri::command]
pub fn mcp_connection_cancel_sign_in(gate: State<SignInGate>) {
    gate.cancel();
}

#[tauri::command]
pub async fn mcp_connection_remove(app: AppHandle, id: i64) -> Result<Removed, String> {
    blocking("connections.failed", move || {
        let store = app.state::<ConnectionStore>();
        let record = store.find(id).map_err(|error| error.to_string())?;
        let mut sign_out_failed = false;

        for (name, profile) in store.sign_ins(id).map_err(|error| error.to_string())? {
            let Some(cli) = CliKind::parse(&name) else {
                continue;
            };
            let Ok(environment) = environment(&app, cli, profile) else {
                continue;
            };

            for endpoint in record.endpoints(None) {
                let folder = folder(&app, &endpoint.name).map_err(|error| error.to_string())?;
                let session = Session {
                    cli,
                    environment: &environment,
                    folder: &folder,
                };

                if let Err(error) = session.sign_out(&endpoint) {
                    tracing::warn!(%error, id, cli = cli.name(), "MCP connection not signed out");
                    sign_out_failed = true;
                }
            }
        }

        for endpoint in record.endpoints(None) {
            let folder = folder(&app, &endpoint.name).map_err(|error| error.to_string())?;

            if let Err(error) = std::fs::remove_dir_all(folder) {
                if error.kind() != std::io::ErrorKind::NotFound {
                    tracing::warn!(%error, id, "MCP connection folder not deleted");
                }
            }
        }

        store
            .remove(&app.state::<CredentialStore>(), id)
            .map_err(|error| error.to_string())?;

        Ok(Removed {
            sign_out_failed,
            overview: overview(&app)?,
        })
    })
    .await
}
