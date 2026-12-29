use super::{ConnectionError, McpEndpoint};
use crate::agent::{claude_mcp_entry, codex_mcp_flags};
use crate::cli::{self, CliKind};
use portable_pty::{native_pty_system, CommandBuilder, PtySize};
use std::io::Read;
use std::path::Path;
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

const SIGN_IN_TIMEOUT: Duration = Duration::from_secs(300);
const COMMAND_TIMEOUT: Duration = Duration::from_secs(60);
const POLL_INTERVAL: Duration = Duration::from_millis(200);

#[derive(Default)]
pub struct SignInGate {
    running: AtomicBool,
    cancelled: AtomicBool,
}

impl SignInGate {
    pub fn enter(&self) -> Result<SignInPass<'_>, ConnectionError> {
        if self.running.swap(true, Ordering::SeqCst) {
            return Err(ConnectionError::SignInBusy);
        }

        self.cancelled.store(false, Ordering::SeqCst);

        Ok(SignInPass(self))
    }

    pub fn cancel(&self) {
        self.cancelled.store(true, Ordering::SeqCst);
    }
}

pub struct SignInPass<'a>(&'a SignInGate);

impl SignInPass<'_> {
    pub fn cancelled(&self) -> &AtomicBool {
        &self.0.cancelled
    }
}

impl Drop for SignInPass<'_> {
    fn drop(&mut self) {
        self.0.running.store(false, Ordering::SeqCst);
    }
}

pub struct Session<'a> {
    pub cli: CliKind,
    pub environment: &'a [(&'static str, String)],
    pub folder: &'a Path,
}

impl Session<'_> {
    pub fn sign_in(
        &self,
        endpoint: &McpEndpoint,
        client_secret: Option<&str>,
        cancelled: &AtomicBool,
    ) -> Result<(), ConnectionError> {
        match self.cli {
            CliKind::Claude => {
                self.configure_claude(endpoint, client_secret, cancelled)?;
                self.claude_on_terminal("login", &endpoint.name, cancelled)
            }
            CliKind::Codex => self.codex("login", endpoint, SIGN_IN_TIMEOUT, cancelled),
            _ => Err(ConnectionError::Unsupported),
        }
    }

    pub fn sign_out(&self, endpoint: &McpEndpoint) -> Result<(), ConnectionError> {
        let cancelled = AtomicBool::new(false);

        match self.cli {
            CliKind::Claude => {
                self.write_claude_config(endpoint)?;

                let signed_out = self.claude_on_terminal("logout", &endpoint.name, &cancelled);

                if endpoint.client_id.is_some() {
                    self.claude(
                        &["mcp", "remove", &endpoint.name, "--scope", "project"],
                        None,
                        &cancelled,
                    )?;
                }

                signed_out
            }
            CliKind::Codex => self.codex("logout", endpoint, COMMAND_TIMEOUT, &cancelled),
            _ => Err(ConnectionError::Unsupported),
        }
    }

    fn program(&self) -> Result<std::path::PathBuf, ConnectionError> {
        cli::locate(self.cli.program()).ok_or(ConnectionError::CliMissing)
    }

    fn config_file(&self) -> std::path::PathBuf {
        self.folder.join(".mcp.json")
    }

    fn write_claude_config(&self, endpoint: &McpEndpoint) -> Result<(), ConnectionError> {
        let mut servers = serde_json::Map::new();

        servers.insert(endpoint.name.clone(), claude_mcp_entry(endpoint));

        std::fs::create_dir_all(self.folder)
            .and_then(|()| {
                std::fs::write(
                    self.config_file(),
                    serde_json::json!({ "mcpServers": servers }).to_string(),
                )
            })
            .map_err(|_| ConnectionError::Failed)
    }

    fn configure_claude(
        &self,
        endpoint: &McpEndpoint,
        client_secret: Option<&str>,
        cancelled: &AtomicBool,
    ) -> Result<(), ConnectionError> {
        let Some(secret) = client_secret else {
            return self.write_claude_config(endpoint);
        };

        std::fs::create_dir_all(self.folder).map_err(|_| ConnectionError::Failed)?;

        match std::fs::remove_file(self.config_file()) {
            Ok(()) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(_) => return Err(ConnectionError::Failed),
        }

        let entry = claude_mcp_entry(endpoint).to_string();

        self.claude(
            &[
                "mcp",
                "add-json",
                &endpoint.name,
                &entry,
                "--client-secret",
                "--scope",
                "project",
            ],
            Some(secret),
            cancelled,
        )
    }

    fn claude(
        &self,
        args: &[&str],
        client_secret: Option<&str>,
        cancelled: &AtomicBool,
    ) -> Result<(), ConnectionError> {
        let mut command = cli::command(&self.program()?, self.environment);

        command
            .args(args)
            .current_dir(self.folder)
            .stdout(Stdio::null())
            .stderr(Stdio::null());

        if let Some(secret) = client_secret {
            command.env("MCP_CLIENT_SECRET", secret);
        }

        wait(command, COMMAND_TIMEOUT, cancelled)
    }

    fn codex(
        &self,
        action: &str,
        endpoint: &McpEndpoint,
        timeout: Duration,
        cancelled: &AtomicBool,
    ) -> Result<(), ConnectionError> {
        let mut command = cli::command(&self.program()?, self.environment);

        command
            .args(["mcp", action, &endpoint.name])
            .args(codex_mcp_flags(endpoint))
            .stdout(Stdio::null())
            .stderr(Stdio::null());

        wait(command, timeout, cancelled)
    }

    fn claude_on_terminal(
        &self,
        action: &str,
        name: &str,
        cancelled: &AtomicBool,
    ) -> Result<(), ConnectionError> {
        let failed = |_| ConnectionError::SignInFailed;
        let pair = native_pty_system()
            .openpty(PtySize {
                rows: 24,
                cols: 500,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(failed)?;
        let mut command = CommandBuilder::new(self.program()?);
        let approval = serde_json::json!({ "enabledMcpjsonServers": [name] }).to_string();

        command.args(["--settings", &approval, "mcp", action, name]);
        command.cwd(self.folder);
        command.env("TERM", "xterm-256color");

        for (variable, value) in self.environment {
            command.env(variable, value);
        }

        let mut child = pair
            .slave
            .spawn_command(command)
            .map_err(|_| ConnectionError::SignInFailed)?;
        let mut reader = pair.master.try_clone_reader().map_err(failed)?;

        drop(pair.slave);
        std::thread::spawn(move || {
            let mut buffer = [0_u8; 4096];

            while matches!(reader.read(&mut buffer), Ok(read) if read > 0) {}
        });

        let started = Instant::now();

        loop {
            if let Some(status) = child
                .try_wait()
                .map_err(|_| ConnectionError::SignInFailed)?
            {
                return if status.success() {
                    Ok(())
                } else {
                    Err(ConnectionError::SignInFailed)
                };
            }

            let is_cancelled = cancelled.load(Ordering::SeqCst);

            if is_cancelled || started.elapsed() > SIGN_IN_TIMEOUT {
                if let Err(error) = child.kill() {
                    tracing::warn!(%error, "MCP sign-in process not stopped");
                }

                return Err(if is_cancelled {
                    ConnectionError::SignInCancelled
                } else {
                    ConnectionError::SignInFailed
                });
            }

            std::thread::sleep(POLL_INTERVAL);
        }
    }
}

fn wait(
    mut command: std::process::Command,
    timeout: Duration,
    cancelled: &AtomicBool,
) -> Result<(), ConnectionError> {
    let mut child = command.spawn().map_err(|_| ConnectionError::SignInFailed)?;
    let started = Instant::now();

    loop {
        if let Some(status) = child
            .try_wait()
            .map_err(|_| ConnectionError::SignInFailed)?
        {
            return if status.success() {
                Ok(())
            } else {
                Err(ConnectionError::SignInFailed)
            };
        }

        let is_cancelled = cancelled.load(Ordering::SeqCst);

        if is_cancelled || started.elapsed() > timeout {
            if let Err(error) = child.kill().and_then(|()| child.wait().map(drop)) {
                tracing::warn!(%error, "MCP command not stopped");
            }

            return Err(if is_cancelled {
                ConnectionError::SignInCancelled
            } else {
                ConnectionError::SignInFailed
            });
        }

        std::thread::sleep(POLL_INTERVAL);
    }
}
