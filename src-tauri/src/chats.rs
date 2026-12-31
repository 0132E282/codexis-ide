//! Chat history of the AI panel, kept in the SQLite file next to the saved projects (see `db`).
//!
//! History belongs to a workspace (its root path) and is split into conversations, as the Claude CLI splits its sessions: each conversation has a title taken from its first message, a last-used time, its turns and the session id of each CLI, so opening it again continues the same `claude` / `codex` conversation.

use crate::cli::CliKind;
use crate::{db, sql, validation};
use rusqlite::{params, Connection, OptionalExtension};
use sea_query::{Alias, Condition, Expr, ExprTrait, Query, Value};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fmt;
use std::path::PathBuf;

fn native_turns(
    messages: Vec<crate::cli_transcript::TranscriptMessage>,
    cli: &str,
) -> Vec<ChatTurn> {
    let mut turns: Vec<ChatTurn> = Vec::new();
    for message in messages {
        if message.role == "user" {
            turns.push(ChatTurn {
                id: format!("native-{}", turns.len()),
                cli: cli.to_owned(),
                prompt: message.text,
                answer: String::new(),
                error: None,
                steps: None,
                context: None,
            });
        } else if let Some(turn) = turns.last_mut() {
            if !turn.answer.is_empty() {
                turn.answer.push('\n');
            }
            turn.answer.push_str(&message.text);
        }
    }
    turns
}

/// Oldest turns beyond this many per workspace are dropped.
pub const MAX_TURNS: i64 = 500;
const MAX_ANSWER_BYTES: usize = 2_000_000;

/// Sizes of the saved turns of one conversation (see `ChatStore::size_of`).
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct ConversationSize {
    pub turns: i64,
    pub failed_turns: i64,
    pub prompt_characters: i64,
    pub answer_characters: i64,
    /// CLI of the newest saved turn (None: no turn yet).
    pub last_cli: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ChatError {
    Invalid,
    /// Refused by `validation`; holds its `validation.*` key.
    Rejected(&'static str),
    SaveFailed,
    LoadFailed,
}

impl ChatError {
    /// Fixed user-facing text.
    pub fn message(self) -> &'static str {
        match self {
            Self::Invalid => "chats.invalid",
            Self::Rejected(key) => key,
            Self::SaveFailed => "chats.save_failed",
            Self::LoadFailed => "chats.load_failed",
        }
    }
}

impl fmt::Display for ChatError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.message())
    }
}

impl std::error::Error for ChatError {}

impl From<validation::ValidationError> for ChatError {
    fn from(error: validation::ValidationError) -> Self {
        [
            validation::KEY_EMPTY,
            validation::KEY_TOO_LONG,
            validation::KEY_CONTROL_CHAR,
            validation::KEY_BAD_RUN_ID,
            validation::KEY_BAD_SESSION,
            validation::KEY_BAD_STEPS,
        ]
        .into_iter()
        .find(|key| *key == error.key())
        .map_or(Self::Invalid, Self::Rejected)
    }
}

pub type Result<T> = std::result::Result<T, ChatError>;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ChatTurn {
    pub id: String,
    /// `claude` or `codex`: the CLI that answered.
    pub cli: String,
    pub prompt: String,
    pub answer: String,
    pub error: Option<String>,
    /// What the AI did during the turn, as the JSON the UI made; stored as is.
    #[serde(default)]
    pub steps: Option<String>,
    /// Context usage after the turn, as the JSON the UI got from the agent; stored as is.
    #[serde(default)]
    pub context: Option<String>,
}

const MAX_TITLE_CHARS: usize = 60;

/// Title of a conversation: the first line of its first message, cut to a short length.
pub fn title_of(prompt: &str) -> String {
    let line = prompt
        .lines()
        .map(str::trim)
        .find(|line| !line.is_empty() && !line.starts_with('@') && !line.starts_with("!["))
        .unwrap_or_else(|| prompt.trim().lines().next().unwrap_or_default());
    let line = if let Some(path) = line.strip_prefix('@') {
        path.rsplit(['/', '\\'])
            .find(|part| !part.is_empty())
            .unwrap_or(line)
    } else {
        line.strip_prefix("![")
            .and_then(|image| image.split_once("]("))
            .map_or(line, |(name, _)| name)
    };
    let mut chars = line.chars();
    let mut title: String = chars.by_ref().take(MAX_TITLE_CHARS).collect();

    if chars.next().is_some() {
        title.push('…');
    }

    title
}

#[derive(Debug, Default, PartialEq, Eq, Serialize)]
pub struct ChatHistory {
    /// Id of the conversation these turns belong to.
    pub conversation: i64,
    pub turns: Vec<ChatTurn>,
    /// CLI name → session id to pass back so the next turn continues that CLI's conversation.
    pub sessions: HashMap<String, String>,
}

/// One entry of the conversation list.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Conversation {
    pub id: i64,
    pub title: String,
    /// Unix seconds of the last saved turn.
    pub updated_at: i64,
    pub turns: i64,
}

/// Most chats the split screen holds.
pub const SPLIT_MAX_PANES: usize = 12;
/// Rows of the split screen are saved under this group; groups from 1 up are the chat groups of older versions.
const SPLIT_GROUP: i64 = 0;

/// The cell of the split screen one chat covers: the split is a row of full-height columns, so only `column` varies.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GridTile {
    pub column: i64,
    pub row: i64,
    pub column_span: i64,
    pub row_span: i64,
}

impl GridTile {
    /// The tile as the `position` of its row: ordering by position keeps the columns left to right. Rows saved by older versions (a six by two grid) never end in `11`, so they are laid out again.
    fn encode(self) -> i64 {
        self.column * 100 + self.column_span * 10 + self.row_span
    }

    fn decode(position: i64) -> Self {
        Self {
            column: position / 100,
            row: 0,
            column_span: position / 10 % 10,
            row_span: position % 10,
        }
    }

    fn fits(self) -> bool {
        self.column >= 0 && self.row == 0 && self.column_span == 1 && self.row_span == 1
    }
}

/// Tiles of an even split for `count` chats: one column each.
pub fn even_tiles(count: usize) -> Vec<GridTile> {
    (0..count.min(SPLIT_MAX_PANES))
        .map(|column| GridTile {
            column: column as i64,
            row: 0,
            column_span: 1,
            row_span: 1,
        })
        .collect()
}

/// True when the tiles are columns 0, 1, 2… once each (an empty layout too), with at most `SPLIT_MAX_PANES` chats.
pub fn is_full_layout(tiles: &[GridTile]) -> bool {
    tiles.len() <= SPLIT_MAX_PANES
        && tiles.iter().all(|tile| tile.fits())
        && (0..tiles.len() as i64)
            .all(|column| tiles.iter().filter(|tile| tile.column == column).count() == 1)
}

/// One saved row of `chat_grid_members` with its conversation's title.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GridRow {
    pub group: i64,
    pub position: i64,
    pub workspace: String,
    pub conversation: i64,
    pub title: String,
}

/// The split screen from the saved rows, without writing anything back.
///
/// Rows of the split (group 0) keep their tiles; when a deleted chat left a hole they are laid out evenly again. Rows saved by older versions (chat groups from 1 up) become the split of the group that was the target at start-up, the last one, up to twelve chats laid out evenly.
pub fn split_from_rows(rows: &[GridRow]) -> Vec<GridMember> {
    let member = |row: &GridRow, tile: GridTile| GridMember {
        workspace: row.workspace.clone(),
        conversation: row.conversation,
        title: row.title.clone(),
        tile,
    };
    let split: Vec<&GridRow> = rows.iter().filter(|row| row.group == SPLIT_GROUP).collect();
    let picked: Vec<&GridRow> = if split.is_empty() {
        let Some(last) = rows.iter().map(|row| row.group).max() else {
            return Vec::new();
        };

        rows.iter().filter(|row| row.group == last).collect()
    } else {
        let tiles: Vec<GridTile> = split
            .iter()
            .map(|row| GridTile::decode(row.position))
            .collect();

        if is_full_layout(&tiles) {
            return split
                .iter()
                .zip(tiles)
                .map(|(row, tile)| member(row, tile))
                .collect();
        }

        split
    };
    let picked = &picked[..picked.len().min(SPLIT_MAX_PANES)];

    picked
        .iter()
        .zip(even_tiles(picked.len()))
        .map(|(row, tile)| member(row, tile))
        .collect()
}

/// One chat of the split screen: a conversation, the workspace (project folder) it belongs to and the tile it covers.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GridMember {
    pub workspace: String,
    pub conversation: i64,
    /// Title of the conversation, for the pane header; only read: saving the split ignores it.
    pub title: String,
    pub tile: GridTile,
}

#[derive(Debug)]
pub struct ChatStore {
    connection: Connection,
}

impl ChatStore {
    /// Opens the database; when it cannot be opened the history lives in memory only.
    pub fn open(path: PathBuf) -> Self {
        let connection = db::open_or_in_memory(&path, "chats");

        Self { connection }
    }

    fn owns(&self, workspace: &str, conversation: i64) -> bool {
        sql::query_first(
            &self.connection,
            Query::select()
                .expr(Expr::val(1_i64))
                .from(Alias::new("conversations"))
                .and_where(Expr::col(Alias::new("id")).eq(conversation))
                .and_where(Expr::col(Alias::new("workspace")).eq(workspace)),
            |_| Ok(()),
        )
        .ok()
        .flatten()
        .is_some()
    }

    // Only older installs have local turn history. New ones resume via CLI sessions.
    fn history_condition(&self) -> rusqlite::Result<&'static str> {
        if self.connection.table_exists(None, "chat_turns")? {
            Ok(
                "(EXISTS (SELECT 1 FROM conversation_sessions s WHERE s.conversation = c.id)
              OR EXISTS (SELECT 1 FROM chat_turns t WHERE t.conversation = c.id))",
            )
        } else {
            Ok("EXISTS (SELECT 1 FROM conversation_sessions s WHERE s.conversation = c.id)")
        }
    }

    /// Conversations with a CLI session or saved turns, the most recently used first.
    ///
    /// # Errors
    /// Fails when the database cannot be read.
    pub fn list(&self, workspace: &str) -> Result<Vec<Conversation>> {
        let read = || -> rusqlite::Result<Vec<Conversation>> {
            let mut statement = self.connection.prepare(&format!(
                "SELECT c.id, c.title, c.updated_at, 0
                 FROM conversations c
                 WHERE c.workspace = ?1 AND {}
                 ORDER BY c.updated_at DESC, c.id DESC",
                self.history_condition()?
            ))?;

            let rows = statement
                .query_map([workspace], |row| {
                    Ok(Conversation {
                        id: row.get(0)?,
                        title: row.get(1)?,
                        updated_at: row.get(2)?,
                        turns: row.get(3)?,
                    })
                })?
                .collect::<rusqlite::Result<Vec<_>>>();

            rows
        };

        read().map_err(|_| ChatError::LoadFailed)
    }

    /// Turns (oldest first) and CLI session ids of `conversation`, or of the most recent conversation of `workspace` when none is named; an empty one is made when the workspace has none yet.
    ///
    /// # Errors
    /// Fails on a conversation of another workspace or when the database cannot be read.
    pub fn load(&mut self, workspace: &str, conversation: Option<i64>) -> Result<ChatHistory> {
        validation::workspace_key(workspace)?;

        let id = match conversation {
            Some(id) if self.owns(workspace, id) => id,
            Some(_) => return Err(ChatError::Invalid),
            None => match self.list(workspace)?.first() {
                Some(latest) => latest.id,
                None => self.new_conversation(workspace)?,
            },
        };
        let read = || -> rusqlite::Result<ChatHistory> {
            let turns = if self.connection.table_exists(None, "chat_turns")? {
                sql::list_ordered(
                    &self.connection,
                    "chat_turns",
                    &["id", "cli", "prompt", "answer", "error", "steps", "context"],
                    Condition::all().add(Expr::col(Alias::new("conversation")).eq(id)),
                    "position",
                    |row| {
                        Ok(ChatTurn {
                            id: row.get(0)?,
                            cli: row.get(1)?,
                            prompt: row.get(2)?,
                            answer: row.get(3)?,
                            error: row.get(4)?,
                            steps: row.get(5)?,
                            context: row.get(6)?,
                        })
                    },
                )?
            } else {
                Vec::new()
            };
            let sessions = sql::query_all(
                &self.connection,
                Query::select()
                    .columns([Alias::new("cli"), Alias::new("session")])
                    .from(Alias::new("conversation_sessions"))
                    .and_where(Expr::col(Alias::new("conversation")).eq(id)),
                |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?)),
            )?
            .into_iter()
            // * A session that is not valid (a row written before the checks) never goes back to a CLI.
            .filter(|(_, session)| validation::valid_session(session).is_ok())
            .collect::<HashMap<String, String>>();

            Ok(ChatHistory {
                conversation: id,
                turns,
                sessions,
            })
        };

        let mut history = read().map_err(|_| ChatError::LoadFailed)?;
        // Preserve the richer persisted history when it exists. Native history is
        // used only for a single mapped session, where ordering is unambiguous.
        if history.turns.is_empty() && history.sessions.len() == 1 {
            let (cli, session) = history.sessions.iter().next().unwrap();
            let (variable, default_dir, subdir, format) = match cli.as_str() {
                "claude" => (
                    "CLAUDE_CONFIG_DIR",
                    ".claude",
                    "projects",
                    crate::cli_transcript::TranscriptFormat::Claude,
                ),
                "codex" => (
                    "CODEX_HOME",
                    ".codex",
                    "sessions",
                    crate::cli_transcript::TranscriptFormat::Codex,
                ),
                _ => return Ok(history),
            };
            let home = std::env::var_os(variable)
                .filter(|v| !v.is_empty())
                .map(PathBuf::from)
                .or_else(|| {
                    std::env::var_os("HOME").map(|home| PathBuf::from(home).join(default_dir))
                });
            if let Some(root) = home
                .map(|home| home.join(subdir))
                .filter(|root| root.is_dir())
            {
                let messages = crate::cli_transcript::read_session_transcript(
                    &root,
                    std::path::Path::new(workspace),
                    session,
                    format,
                )
                .map_err(|_| ChatError::LoadFailed)?;
                if let Some(messages) = messages {
                    history.turns = native_turns(messages, cli);
                }
            }
        }
        Ok(history)
    }

    /// The saved steps (JSON) of every turn of `conversation`, oldest first; turns with no steps are left out.
    ///
    /// # Errors
    /// Fails on a conversation of another workspace or when the database cannot be read.
    pub fn steps_of(&self, workspace: &str, conversation: i64) -> Result<Vec<String>> {
        validation::workspace_key(workspace)?;

        if !self.owns(workspace, conversation) {
            return Err(ChatError::Invalid);
        }

        sql::list_ordered(
            &self.connection,
            "chat_turns",
            &["steps"],
            Condition::all().add(Expr::col(Alias::new("conversation")).eq(conversation)),
            "position",
            |row| row.get::<_, Option<String>>(0),
        )
        .map(|steps| steps.into_iter().flatten().collect())
        .map_err(|_| ChatError::LoadFailed)
    }

    /// Sizes of the saved turns of `conversation`: how many, how many ended in an error and the characters of what was asked and answered. Sizes only, never the text.
    ///
    /// # Errors
    /// Fails on a conversation of another workspace or when the database cannot be read.
    pub fn size_of(&self, workspace: &str, conversation: i64) -> Result<ConversationSize> {
        validation::workspace_key(workspace)?;

        if !self.owns(workspace, conversation) {
            return Err(ChatError::Invalid);
        }

        self.connection
            .query_row(
                "SELECT COUNT(*),
                        COALESCE(SUM(error IS NOT NULL), 0),
                        COALESCE(SUM(LENGTH(prompt)), 0),
                        COALESCE(SUM(LENGTH(answer)), 0),
                        (SELECT cli FROM chat_turns WHERE conversation = ?1 ORDER BY position DESC LIMIT 1)
                 FROM chat_turns WHERE conversation = ?1",
                params![conversation],
                |row| {
                    Ok(ConversationSize {
                        turns: row.get(0)?,
                        failed_turns: row.get(1)?,
                        prompt_characters: row.get(2)?,
                        answer_characters: row.get(3)?,
                        last_cli: row.get(4)?,
                    })
                },
            )
            .map_err(|_| ChatError::LoadFailed)
    }

    /// Updates conversation metadata from the user prompt. Turn content stays with the CLI.
    ///
    /// # Errors
    /// Fails on an unknown CLI or conversation, an empty or oversized field, or when the database cannot be written.
    pub fn save_turn(&mut self, workspace: &str, conversation: i64, turn: &ChatTurn) -> Result<()> {
        validation::workspace_key(workspace)?;
        validation::run_id(&turn.id, "")?;
        validation::prompt(&turn.prompt)?;

        if let Some(error) = &turn.error {
            validation::turn_error(error)?;
        }

        if let Some(steps) = &turn.steps {
            validation::steps_json(steps)?;
        }

        if let Some(context) = &turn.context {
            validation::steps_json(context)?;
        }

        if CliKind::parse_agent(&turn.cli).is_none()
            || turn.answer.len() > MAX_ANSWER_BYTES
            || !self.owns(workspace, conversation)
        {
            return Err(ChatError::Invalid);
        }

        self.connection
            .execute(
                "UPDATE conversations
                 SET title = CASE WHEN title = '' THEN ?1 ELSE title END,
                     updated_at = CAST(strftime('%s', 'now') AS INTEGER)
                 WHERE id = ?2 AND workspace = ?3",
                params![title_of(&turn.prompt), conversation, workspace],
            )
            .map(|_| ())
            .map_err(|_| ChatError::SaveFailed)
    }

    /// Starts a new conversation in `workspace` and returns its id; the previous ones stay in the list. A conversation that has no turn yet is reused instead of piling up empty ones.
    ///
    /// # Errors
    /// Fails on an empty workspace key or when the database cannot be written.
    pub fn new_conversation(&mut self, workspace: &str) -> Result<i64> {
        validation::workspace_key(workspace)?;

        let empty: Option<i64> = self
            .connection
            .query_row(
                &format!(
                    "SELECT c.id FROM conversations c
                 WHERE c.workspace = ?1 AND c.title = '' AND NOT {}
                 ORDER BY c.id DESC LIMIT 1",
                    self.history_condition()
                        .map_err(|_| ChatError::SaveFailed)?
                ),
                [workspace],
                |row| row.get(0),
            )
            .optional()
            .map_err(|_| ChatError::SaveFailed)?;

        if let Some(id) = empty {
            return Ok(id);
        }

        self.connection
            .execute(
                "INSERT INTO conversations (workspace, title, updated_at) VALUES (?1, '', CAST(strftime('%s', 'now') AS INTEGER))",
                [workspace],
            )
            .map_err(|_| ChatError::SaveFailed)?;

        Ok(self.connection.last_insert_rowid())
    }

    /// The chats of the split screen with their tiles, in reading order (see `split_from_rows`); reading never rewrites the saved rows.
    ///
    /// # Errors
    /// Fails when the database cannot be read.
    pub fn grid(&self) -> Result<Vec<GridMember>> {
        let read = || -> rusqlite::Result<Vec<GridRow>> {
            self.connection
                .prepare(
                    "SELECT g.grp, g.position, g.workspace, g.conversation, c.title
                     FROM chat_grid_members g JOIN conversations c ON c.id = g.conversation
                     ORDER BY g.grp, g.position",
                )?
                .query_map([], |row| {
                    Ok(GridRow {
                        group: row.get(0)?,
                        position: row.get(1)?,
                        workspace: row.get(2)?,
                        conversation: row.get(3)?,
                        title: row.get(4)?,
                    })
                })?
                .collect()
        };

        read()
            .map(|rows| split_from_rows(&rows))
            .map_err(|_| ChatError::LoadFailed)
    }

    /// Replaces the saved split screen (and any chat groups of older versions) with `members`; an empty list clears it.
    ///
    /// # Errors
    /// Fails on a repeated conversation, a conversation that is not in its workspace, tiles that are not columns 0, 1, 2… once each (or more than twelve chats), or when the database cannot be written.
    pub fn save_grid(&mut self, members: &[GridMember]) -> Result<()> {
        let repeated = members.iter().enumerate().any(|(index, member)| {
            members[..index]
                .iter()
                .any(|seen| seen.conversation == member.conversation)
        });
        let tiles: Vec<GridTile> = members.iter().map(|member| member.tile).collect();

        if repeated
            || !is_full_layout(&tiles)
            || !members
                .iter()
                .all(|member| self.owns(&member.workspace, member.conversation))
        {
            return Err(ChatError::Invalid);
        }

        let write = |connection: &mut Connection| -> rusqlite::Result<()> {
            let transaction = connection.transaction()?;

            transaction.execute("DELETE FROM chat_grid_members", [])?;

            for member in members {
                transaction.execute(
                    "INSERT INTO chat_grid_members (grp, position, workspace, conversation) VALUES (?1, ?2, ?3, ?4)",
                    params![
                        SPLIT_GROUP,
                        member.tile.encode(),
                        member.workspace,
                        member.conversation
                    ],
                )?;
            }

            transaction.commit()
        };

        write(&mut self.connection).map_err(|_| ChatError::SaveFailed)
    }

    /// Deletes a conversation with its turns and session ids.
    ///
    /// # Errors
    /// Fails on a conversation of another workspace or when the database cannot be written.
    pub fn delete_conversation(&mut self, workspace: &str, conversation: i64) -> Result<()> {
        if !self.owns(workspace, conversation) {
            return Err(ChatError::Invalid);
        }

        let write = |connection: &mut Connection| -> rusqlite::Result<()> {
            let transaction = connection.transaction()?;

            for (table, column) in [
                ("chat_turns", "conversation"),
                ("conversation_sessions", "conversation"),
                ("chat_grid_members", "conversation"),
                ("conversations", "id"),
            ] {
                if table == "chat_turns" && !transaction.table_exists(None, table)? {
                    continue;
                }
                sql::delete_where(
                    &transaction,
                    table,
                    Condition::all().add(Expr::col(Alias::new(column)).eq(conversation)),
                )?;
            }

            transaction.commit()
        };

        write(&mut self.connection).map_err(|_| ChatError::SaveFailed)
    }

    /// Remembers the id `cli` gave for `conversation`.
    ///
    /// # Errors
    /// Fails on an unknown CLI or conversation, an empty or oversized id, or when the database cannot be written.
    pub fn save_session(
        &self,
        workspace: &str,
        conversation: i64,
        cli: &str,
        session: &str,
    ) -> Result<()> {
        validation::valid_session(session)?;

        if CliKind::parse_agent(cli).is_none() || !self.owns(workspace, conversation) {
            return Err(ChatError::Invalid);
        }

        sql::upsert(
            &self.connection,
            "conversation_sessions",
            &["conversation", "cli"],
            vec![
                ("conversation", Value::from(conversation)),
                ("cli", Value::from(cli)),
                ("session", Value::from(session)),
            ],
        )
        .map(|_| ())
        .map_err(|_| ChatError::SaveFailed)
    }

    /// Every CLI session id a saved chat can still resume (any workspace, any CLI), so session cleanup never suggests one of them.
    ///
    /// # Errors
    /// Fails when the database cannot be read.
    pub fn session_ids(&self) -> Result<HashSet<String>> {
        let read = |table: &str| {
            sql::query_all(
                &self.connection,
                Query::select()
                    .column(Alias::new("session"))
                    .from(Alias::new(table)),
                |row| row.get::<_, String>(0),
            )
        };
        let mut ids = HashSet::new();

        for table in ["conversation_sessions", "chat_sessions"] {
            ids.extend(read(table).map_err(|_| ChatError::LoadFailed)?);
        }

        Ok(ids)
    }

    /// Prompts of every saved turn (any workspace) that contain `fragment`, so attachment cleanup can tell which pasted files a chat still shows.
    ///
    /// # Errors
    /// Fails when the database cannot be read.
    pub fn prompts_containing(&self, fragment: &str) -> Result<Vec<String>> {
        let read = || -> rusqlite::Result<Vec<String>> {
            let mut statement = self
                .connection
                .prepare("SELECT prompt FROM chat_turns WHERE instr(prompt, ?1) > 0")?;
            let rows = statement.query_map([fragment], |row| row.get::<_, String>(0))?;

            rows.collect()
        };

        read().map_err(|_| ChatError::LoadFailed)
    }
}
