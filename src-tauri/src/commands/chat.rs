use super::state::AppState;
use crate::activity::ActivityStore;
use crate::attachments;
use crate::chats::{ChatHistory, ChatTurn, Conversation, GridMember, GridTile};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};

/// What the chat panel restores when a workspace opens: its turns, its CLI session ids, and the key (`workspace`) to hand back when saving, so a late save never lands in another workspace.
#[derive(Debug, Serialize)]
pub struct ChatReply {
    workspace: String,
    #[serde(flatten)]
    history: ChatHistory,
}

#[tauri::command]
pub async fn chat_load(
    state: State<'_, AppState>,
    root: Option<String>,
    conversation: Option<i64>,
) -> Result<ChatReply, String> {
    let workspace = state.workspace_key(root.as_deref())?;
    let history = state
        .lock_chats()
        .load(&workspace, conversation)
        .map_err(|error| error.to_string())?;

    Ok(ChatReply { workspace, history })
}

/// The conversations of the open workspace, the most recently used first.
#[tauri::command]
pub fn chat_list(
    state: State<AppState>,
    root: Option<String>,
) -> Result<Vec<Conversation>, String> {
    let workspace = state.workspace_key(root.as_deref())?;

    state
        .lock_chats()
        .list(&workspace)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn chat_save_turn(
    state: State<AppState>,
    workspace: String,
    conversation: i64,
    turn: ChatTurn,
) -> Result<(), String> {
    let workspace = state.workspace_key(Some(&workspace))?;

    state
        .lock_chats()
        .save_turn(&workspace, conversation, &turn)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn chat_save_session(
    state: State<AppState>,
    workspace: String,
    conversation: i64,
    cli: String,
    session: String,
) -> Result<(), String> {
    let workspace = state.workspace_key(Some(&workspace))?;

    state
        .lock_chats()
        .save_session(&workspace, conversation, &cli, &session)
        .map_err(|error| error.to_string())
}

/// Starts a new conversation and returns its id.
#[tauri::command]
pub fn chat_new(state: State<AppState>, workspace: String) -> Result<i64, String> {
    let workspace = state.workspace_key(Some(&workspace))?;

    state
        .lock_chats()
        .new_conversation(&workspace)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn chat_delete(
    app: AppHandle,
    state: State<AppState>,
    root: Option<String>,
    conversation: i64,
) -> Result<(), String> {
    let workspace = state.workspace_key(root.as_deref())?;

    state
        .lock_chats()
        .delete_conversation(&workspace, conversation)
        .map_err(|error| error.to_string())?;

    // * The pictures of the chat go too: their rows and the copies in the attachments cache. A failure here never undoes the delete.
    if let (Some(store), Ok(dir)) = (
        app.try_state::<ActivityStore>(),
        super::attachments::attachments_dir(&app),
    ) {
        for hash in store
            .delete_conversation_images(conversation)
            .unwrap_or_default()
        {
            attachments::remove_by_hash(&dir, &hash);
        }
    }

    Ok(())
}

/// A chat of the split screen as the interface sends it: its project folder, conversation and tile.
#[derive(Debug, Deserialize)]
pub struct GridPick {
    root: String,
    conversation: i64,
    tile: GridTile,
}

/// The chats of the split screen with their tiles, across projects (the interface shows it from two on).
#[tauri::command]
pub fn chat_grid_get(state: State<AppState>) -> Result<Vec<GridMember>, String> {
    state.lock_chats().grid().map_err(|error| error.to_string())
}

/// Saves the split screen: up to four chats, each in its project, whose tiles cover the screen; an empty list clears it.
#[tauri::command]
pub fn chat_grid_save(state: State<AppState>, picks: Vec<GridPick>) -> Result<(), String> {
    let members = picks
        .into_iter()
        .map(|pick| {
            Ok(GridMember {
                workspace: state.workspace_key(Some(&pick.root))?,
                conversation: pick.conversation,
                title: String::new(),
                tile: pick.tile,
            })
        })
        .collect::<Result<Vec<_>, String>>()?;

    state
        .lock_chats()
        .save_grid(&members)
        .map_err(|error| error.to_string())
}
