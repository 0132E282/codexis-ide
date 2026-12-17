//! Real shells for the terminal panel: each one runs in a pseudo-terminal in the project folder.

use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::thread;

use portable_pty::{native_pty_system, Child, CommandBuilder, MasterPty, PtySize};
use serde::Serialize;
use tauri::{AppHandle, Emitter};

const READ_CHUNK: usize = 8192;
const MAX_SESSIONS: usize = 16;
const MAX_ID_BYTES: usize = 64;
const MAX_WRITE_BYTES: usize = 64 * 1024;
const MAX_DIMENSION: u16 = 500;
/// How much of what a shell printed is kept, so a window that takes the shell over can show it again.
const MAX_SCROLLBACK_BYTES: usize = 256 * 1024;

/// What a shell printed, sent to the panel as the `terminal-data` event.
#[derive(Debug, Clone, Serialize)]
pub struct TerminalData {
    pub id: String,
    pub data: String,
    /// Bytes the shell had printed in all once this chunk is counted: lets a snapshot tell which chunks it already holds.
    pub end: u64,
}

/// What a shell printed lately, as text, and how many bytes it has printed in all.
#[derive(Debug, Clone, Serialize)]
pub struct TerminalSnapshot {
    pub data: String,
    pub end: u64,
}

/// The tail of what a shell printed, capped at `MAX_SCROLLBACK_BYTES`.
#[derive(Default)]
struct Scrollback {
    text: String,
    total: u64,
}

impl Scrollback {
    /// Keeps `chunk` and returns the number of bytes printed in all so far.
    fn push(&mut self, chunk: &str) -> u64 {
        self.text.push_str(chunk);
        self.total += chunk.len() as u64;
        trim_front(&mut self.text, MAX_SCROLLBACK_BYTES);

        self.total
    }

    fn snapshot(&self) -> TerminalSnapshot {
        TerminalSnapshot {
            data: self.text.clone(),
            end: self.total,
        }
    }
}

/// Drops the start of `text` until at most `limit` bytes remain, never cutting a character in two.
fn trim_front(text: &mut String, limit: usize) {
    if text.len() <= limit {
        return;
    }

    let mut cut = text.len() - limit;

    while !text.is_char_boundary(cut) {
        cut += 1;
    }

    text.drain(..cut);
}

#[derive(Debug)]
pub enum TerminalError {
    Pty(String),
    Unknown(String),
    Poisoned,
    BadId,
    Exists,
    TooMany,
    BadSize,
    TooLarge,
}

impl std::fmt::Display for TerminalError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Pty(message) => write!(f, "terminal.failed|{message}"),
            Self::Unknown(id) => write!(f, "terminal.unknown|{id}"),
            Self::Poisoned => write!(f, "terminal.unavailable"),
            Self::BadId => write!(f, "terminal.bad_id"),
            Self::Exists => write!(f, "terminal.exists"),
            Self::TooMany => write!(f, "terminal.too_many"),
            Self::BadSize => write!(f, "terminal.bad_size"),
            Self::TooLarge => write!(f, "terminal.too_large"),
        }
    }
}

impl std::error::Error for TerminalError {}

struct Session {
    master: Box<dyn MasterPty + Send>,
    writer: Arc<Mutex<Box<dyn Write + Send>>>,
    child: Box<dyn Child + Send + Sync>,
    /// Label of the window that opened the shell: its shells end with it.
    owner: String,
    /// What the shell printed lately, for a window that takes it over.
    scrollback: Arc<Mutex<Scrollback>>,
}

/// The open shells by the id the panel gave them.
#[derive(Default)]
pub struct Terminals {
    sessions: Mutex<HashMap<String, Session>>,
    /// Project folder of each separate terminal window, by window label.
    window_roots: Mutex<HashMap<String, String>>,
}

fn pty_error(error: impl std::fmt::Display) -> TerminalError {
    TerminalError::Pty(error.to_string())
}

/// An id the panel may use: 1 to 64 letters, digits, `_` or `-`.
fn check_id(id: &str) -> Result<(), TerminalError> {
    let valid = !id.is_empty()
        && id.len() <= MAX_ID_BYTES
        && id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-'));

    if valid {
        Ok(())
    } else {
        Err(TerminalError::BadId)
    }
}

fn check_size(columns: u16, rows: u16) -> Result<(), TerminalError> {
    if (1..=MAX_DIMENSION).contains(&columns) && (1..=MAX_DIMENSION).contains(&rows) {
        Ok(())
    } else {
        Err(TerminalError::BadSize)
    }
}

fn shell_program() -> String {
    #[cfg(windows)]
    {
        std::env::var("COMSPEC").unwrap_or_else(|_| "cmd.exe".to_string())
    }
    #[cfg(not(windows))]
    {
        std::env::var("SHELL")
            .ok()
            .filter(|shell| !shell.is_empty())
            .unwrap_or_else(|| "/bin/sh".to_string())
    }
}

/// Splits `bytes` into the text that is complete and the bytes of a character cut by the end of the chunk.
fn complete_text(bytes: &[u8]) -> (&str, &[u8]) {
    match std::str::from_utf8(bytes) {
        Ok(text) => (text, &[]),
        Err(error) if error.error_len().is_none() => {
            let (text, rest) = bytes.split_at(error.valid_up_to());

            (std::str::from_utf8(text).unwrap_or_default(), rest)
        }
        // * Bytes that are not text at all: shown with replacement characters, like any terminal.
        Err(_) => ("", bytes),
    }
}

/// The text of `pending` that can be shown now; what stays in `pending` is the start of a character the next chunk completes.
/// One `String` per chunk, and `pending` keeps its capacity between chunks (it used to be replaced by a new `Vec` each time).
fn take_text(pending: &mut Vec<u8>) -> String {
    let (text, rest) = complete_text(pending);
    let is_binary = text.is_empty() && rest.len() >= 4;
    let data = if is_binary {
        String::from_utf8_lossy(rest).into_owned()
    } else {
        text.to_string()
    };

    // * Nothing is kept after bytes shown as replacement characters or when nothing could be shown.
    if data.is_empty() || is_binary {
        pending.clear();
    } else {
        let shown = text.len();

        pending.drain(..shown);
    }

    data
}

impl Terminals {
    /// Starts a shell in `directory`; its output is sent as `terminal-data` events and `terminal-exit` ends it.
    pub fn open(
        &self,
        app: AppHandle,
        id: String,
        owner: String,
        directory: &Path,
        columns: u16,
        rows: u16,
    ) -> Result<(), TerminalError> {
        check_id(&id)?;
        check_size(columns, rows)?;
        self.check_free(&id)?;

        let pair = native_pty_system()
            .openpty(PtySize {
                rows,
                cols: columns,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(pty_error)?;
        let mut command = CommandBuilder::new(shell_program());

        command.cwd(directory);
        command.env("TERM", "xterm-256color");
        command.env("COLORTERM", "truecolor");

        #[cfg(not(windows))]
        command.arg("-l");

        let child = pair.slave.spawn_command(command).map_err(pty_error)?;
        let mut reader = pair.master.try_clone_reader().map_err(pty_error)?;
        let writer = pair.master.take_writer().map_err(pty_error)?;
        let reader_id = id.clone();
        let scrollback = Arc::new(Mutex::new(Scrollback::default()));
        let reader_scrollback = Arc::clone(&scrollback);

        thread::spawn(move || {
            let mut buffer = [0u8; READ_CHUNK];
            let mut pending: Vec<u8> = Vec::new();

            while let Ok(read) = reader.read(&mut buffer) {
                if read == 0 {
                    break;
                }

                pending.extend_from_slice(&buffer[..read]);

                let data = take_text(&mut pending);

                if !data.is_empty() {
                    // * Kept before it is sent, so a snapshot never lacks a chunk whose event was already delivered.
                    let end = reader_scrollback
                        .lock()
                        .map(|mut kept| kept.push(&data))
                        .unwrap_or_default();
                    let _ = app.emit(
                        "terminal-data",
                        TerminalData {
                            id: reader_id.clone(),
                            data,
                            end,
                        },
                    );
                }
            }

            let _ = app.emit("terminal-exit", reader_id);
        });

        let mut sessions = self.sessions.lock().map_err(|_| TerminalError::Poisoned)?;

        // * Checked again under the lock: another open may have taken the id or the last slot while this shell started.
        if let Err(error) = Self::check_slot(&sessions, &id) {
            let mut child = child;
            let _ = child.kill();

            return Err(error);
        }

        sessions.insert(
            id,
            Session {
                master: pair.master,
                writer: Arc::new(Mutex::new(writer)),
                child,
                owner,
                scrollback,
            },
        );

        Ok(())
    }

    fn check_free(&self, id: &str) -> Result<(), TerminalError> {
        let sessions = self.sessions.lock().map_err(|_| TerminalError::Poisoned)?;

        Self::check_slot(&sessions, id)
    }

    fn check_slot(sessions: &HashMap<String, Session>, id: &str) -> Result<(), TerminalError> {
        if sessions.contains_key(id) {
            Err(TerminalError::Exists)
        } else if sessions.len() >= MAX_SESSIONS {
            Err(TerminalError::TooMany)
        } else {
            Ok(())
        }
    }

    /// Sends what the user typed to the shell.
    pub fn write(&self, id: &str, data: &str) -> Result<(), TerminalError> {
        if data.len() > MAX_WRITE_BYTES {
            return Err(TerminalError::TooLarge);
        }

        // * Only this shell's writer is held while writing, so a shell that stops reading cannot block the other terminals.
        let writer = {
            let sessions = self.sessions.lock().map_err(|_| TerminalError::Poisoned)?;

            sessions
                .get(id)
                .ok_or_else(|| TerminalError::Unknown(id.to_string()))?
                .writer
                .clone()
        };
        let mut writer = writer.lock().map_err(|_| TerminalError::Poisoned)?;

        writer
            .write_all(data.as_bytes())
            .and_then(|()| writer.flush())
            .map_err(pty_error)
    }

    /// Tells the shell the panel changed size.
    pub fn resize(&self, id: &str, columns: u16, rows: u16) -> Result<(), TerminalError> {
        check_size(columns, rows)?;

        let sessions = self.sessions.lock().map_err(|_| TerminalError::Poisoned)?;
        let session = sessions
            .get(id)
            .ok_or_else(|| TerminalError::Unknown(id.to_string()))?;

        session
            .master
            .resize(PtySize {
                rows,
                cols: columns,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(pty_error)
    }

    /// Gives the shells `ids` to the window `owner` without ending them, so they outlive the window that opened them; ids that are not open are skipped. Returns the ids that were handed over.
    pub fn adopt(&self, ids: &[String], owner: &str) -> Result<Vec<String>, TerminalError> {
        if ids.len() > MAX_SESSIONS {
            return Err(TerminalError::TooMany);
        }

        for id in ids {
            check_id(id)?;
        }

        let mut sessions = self.sessions.lock().map_err(|_| TerminalError::Poisoned)?;
        let mut adopted: Vec<String> = Vec::new();

        for id in ids {
            if let Some(session) = sessions.get_mut(id) {
                session.owner = owner.to_string();

                if !adopted.contains(id) {
                    adopted.push(id.clone());
                }
            }
        }

        Ok(adopted)
    }

    /// What the shell printed lately, to draw again in a window that took it over.
    pub fn snapshot(&self, id: &str) -> Result<TerminalSnapshot, TerminalError> {
        let scrollback = {
            let sessions = self.sessions.lock().map_err(|_| TerminalError::Poisoned)?;

            Arc::clone(
                &sessions
                    .get(id)
                    .ok_or_else(|| TerminalError::Unknown(id.to_string()))?
                    .scrollback,
            )
        };
        let kept = scrollback.lock().map_err(|_| TerminalError::Poisoned)?;

        Ok(kept.snapshot())
    }

    /// Remembers the project folder a separate terminal window was opened for.
    pub fn register_window(&self, label: &str, root: &str) -> Result<(), TerminalError> {
        self.window_roots
            .lock()
            .map_err(|_| TerminalError::Poisoned)?
            .insert(label.to_string(), root.to_string());

        Ok(())
    }

    /// The project folder of the separate terminal window `label`.
    pub fn window_root(&self, label: &str) -> Result<Option<String>, TerminalError> {
        Ok(self
            .window_roots
            .lock()
            .map_err(|_| TerminalError::Poisoned)?
            .get(label)
            .cloned())
    }

    /// Ends every shell the window `owner` opened and forgets its folder: called when the window is destroyed, so no shell is left without a screen.
    pub fn close_owned(&self, owner: &str) {
        let Ok(mut sessions) = self.sessions.lock() else {
            return;
        };
        let ids: Vec<String> = sessions
            .iter()
            .filter(|(_, session)| session.owner == owner)
            .map(|(id, _)| id.clone())
            .collect();

        for id in ids {
            if let Some(session) = sessions.remove(&id) {
                session.end();
            }
        }

        drop(sessions);

        if let Ok(mut roots) = self.window_roots.lock() {
            roots.remove(owner);
        }
    }

    /// Ends the shell (a terminal that is already gone is not an error).
    pub fn close(&self, id: &str) -> Result<(), TerminalError> {
        let removed = self
            .sessions
            .lock()
            .map_err(|_| TerminalError::Poisoned)?
            .remove(id);

        if let Some(session) = removed {
            session.end();
        }

        Ok(())
    }

    /// Ends every shell and what runs in it: the app is quitting.
    pub fn close_all(&self) {
        let Ok(mut sessions) = self.sessions.lock() else {
            return;
        };

        for (_, session) in sessions.drain() {
            session.end();
        }
    }
}

impl Session {
    /// Kills what the shell is running in the foreground, then the shell itself, so no process outlives its terminal.
    fn end(mut self) {
        #[cfg(unix)]
        {
            if let Some(leader) = self.master.process_group_leader() {
                kill_group(leader);
            }

            if let Some(shell) = self.child.process_id() {
                kill_group(shell as i32);
            }
        }

        let _ = self.child.kill();
    }
}

/// Kills a whole process group. Best effort: the group may be gone already.
#[cfg(unix)]
fn kill_group(leader: i32) {
    use std::process::{Command, Stdio};

    if leader <= 1 {
        return;
    }

    let _ = Command::new("/bin/kill")
        .args(["-KILL", "--", &format!("-{leader}")])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status();
}

#[cfg(test)]
#[path = "../tests/unit/terminal.rs"]
mod tests;
