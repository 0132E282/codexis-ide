mod code_search;
mod project_files;
mod symbol_outline;

use crate::git::{Change, ChangeStatus, GitRepo, MAX_CHANGES};
use crate::workspace::Workspace;
use rmcp::model::{
    CallToolRequestParams, CallToolResponse, CallToolResult, ContentBlock, Implementation,
    JsonObject, ListToolsResult, PaginatedRequestParams, ServerCapabilities, ServerConfig, Tool,
    ToolAnnotations,
};
use rmcp::service::RequestContext;
use rmcp::{ErrorData, RoleServer, ServerHandler, ServiceExt};
use serde::de::DeserializeOwned;
use serde::Serialize;
use serde_json::json;
use std::ffi::OsString;
use std::fmt::Write;
use std::path::{Path, PathBuf};
use std::sync::Arc;

const SERVER_FLAG: &str = "--mcp-server";
pub const SERVER_NAME: &str = "codexis";
const PROJECT_OVERVIEW: &str = "project_overview";
const CHANGED_FILES: &str = "changed_files";
const SEARCH_CODE: &str = "search_code";
const SYMBOL_OUTLINE: &str = "symbol_outline";

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ProjectOverview {
    name: String,
    root: String,
    is_git: bool,
    current_branch: Option<String>,
}

#[derive(Clone)]
struct IdeServer {
    root: PathBuf,
}

pub fn server_entry(root: &Path) -> Option<serde_json::Value> {
    let program = std::env::current_exe()
        .map_err(|error| tracing::warn!(%error, "IDE MCP server not offered"))
        .ok()?;

    Some(serde_json::json!({
        "command": program.to_str()?,
        "args": [SERVER_FLAG, root.to_str()?],
    }))
}

pub fn requested_root(mut arguments: impl Iterator<Item = OsString>) -> Option<PathBuf> {
    arguments.next();

    if arguments.next()? != SERVER_FLAG {
        return None;
    }

    Some(arguments.next().map(PathBuf::from).unwrap_or_default())
}

pub fn serve(root: PathBuf) -> Result<(), String> {
    let server = IdeServer { root };

    tauri::async_runtime::block_on(async move {
        server
            .serve(rmcp::transport::stdio())
            .await
            .map_err(|_| "ide_mcp.start_failed".to_string())?
            .waiting()
            .await
            .map_err(|_| "ide_mcp.stopped".to_string())?;

        Ok(())
    })
}

fn object_schema(properties: serde_json::Value, required: &[&str]) -> Arc<JsonObject> {
    Arc::new(
        [
            ("type".to_string(), "object".into()),
            ("properties".to_string(), properties),
            ("required".to_string(), required.into()),
            ("additionalProperties".to_string(), false.into()),
        ]
        .into_iter()
        .collect(),
    )
}

fn tools() -> Vec<Tool> {
    let no_arguments = object_schema(json!({}), &[]);

    [
        (
            PROJECT_OVERVIEW,
            "Name, folder and current git branch of the project open in Codexis IDE.",
            no_arguments.clone(),
        ),
        (
            CHANGED_FILES,
            "Files of the open project that differ from HEAD, as `status path +added -removed`.",
            no_arguments,
        ),
        (
            SEARCH_CODE,
            "Search the text of the open project's files line by line. Skips git-ignored, secret and dependency files and files over 1 MB. Matches are listed as `line:text` under their file.",
            object_schema(
                json!({
                    "query": {"type": "string", "description": "Text to find, or a regular expression when `regex` is true."},
                    "regex": {"type": "boolean", "default": false},
                    "caseSensitive": {"type": "boolean", "default": false},
                    "path": {"type": "string", "description": "Folder or file to search, relative to the project root."},
                    "maxResults": {"type": "integer", "minimum": 1, "maximum": code_search::MAX_RESULTS},
                }),
                &["query"],
            ),
        ),
        (
            SYMBOL_OUTLINE,
            "Functions, types, classes and other declarations of one Rust, TypeScript, TSX or JavaScript file, with line ranges. Use it to find your way in a file before reading it.",
            object_schema(
                json!({
                    "path": {"type": "string", "description": "File path relative to the project root."},
                }),
                &["path"],
            ),
        ),
    ]
    .into_iter()
    .map(|(name, description, schema)| {
        Tool::new(name, description, schema)
            .with_annotations(ToolAnnotations::new().read_only(true))
    })
    .collect()
}

fn answer(root: &Path, tool: &str, arguments: JsonObject) -> Option<Result<String, String>> {
    Some(match tool {
        PROJECT_OVERVIEW => overview(root),
        CHANGED_FILES => changed_files(root),
        SEARCH_CODE => parsed(arguments)
            .and_then(|arguments| code_search::search(&open(root)?, arguments))
            .map(|results| results.render()),
        SYMBOL_OUTLINE => parsed(arguments)
            .and_then(|arguments| symbol_outline::outline(&open(root)?, arguments))
            .map(|outline| outline.render()),
        _ => return None,
    })
}

fn open(root: &Path) -> Result<Workspace, String> {
    Workspace::open(root).map_err(|error| error.message().to_string())
}

fn parsed<T: DeserializeOwned>(arguments: JsonObject) -> Result<T, String> {
    serde_json::from_value(arguments.into()).map_err(|_| "ide_mcp.bad_arguments".to_string())
}

fn encoded<T: Serialize>(answer: &T) -> Result<String, String> {
    serde_json::to_string(answer).map_err(|_| "ide_mcp.answer_failed".to_string())
}

fn overview(root: &Path) -> Result<String, String> {
    let workspace = open(root)?;
    let branches = GitRepo::new(&workspace).branches();

    encoded(&ProjectOverview {
        name: workspace
            .root()
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default(),
        root: workspace.root().to_string_lossy().into_owned(),
        is_git: branches.git,
        current_branch: branches.current,
    })
}

fn changed_files(root: &Path) -> Result<String, String> {
    let workspace = open(root)?;

    Ok(GitRepo::new(&workspace).changes().map_or_else(
        || "not a git repository\n".to_string(),
        |files| listed_changes(&files),
    ))
}

fn listed_changes(files: &[Change]) -> String {
    let mut text = String::new();

    for file in files {
        let status = match file.status {
            ChangeStatus::Added => 'A',
            ChangeStatus::Deleted => 'D',
            ChangeStatus::Modified => 'M',
        };
        let _ = write!(text, "{status} {}", file.path);

        if let Some(added) = file.added {
            let _ = write!(text, " +{added}");
        }

        if let Some(removed) = file.removed {
            let _ = write!(text, " -{removed}");
        }

        if let Some(repo) = &file.repo {
            let _ = write!(text, " (submodule {repo})");
        }

        text.push('\n');
    }

    if files.is_empty() {
        text.push_str("no changes\n");
    }

    if files.len() >= MAX_CHANGES {
        text.push_str("(truncated)\n");
    }

    text
}

impl ServerHandler for IdeServer {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(ServerCapabilities::builder().enable_tools().build())
            .with_server_info(Implementation::new(SERVER_NAME, env!("CARGO_PKG_VERSION")))
    }

    async fn list_tools(
        &self,
        _request: Option<PaginatedRequestParams>,
        _context: RequestContext<RoleServer>,
    ) -> Result<ListToolsResult, ErrorData> {
        Ok(ListToolsResult::with_all_items(tools()))
    }

    async fn call_tool(
        &self,
        request: CallToolRequestParams,
        _context: RequestContext<RoleServer>,
    ) -> Result<CallToolResponse, ErrorData> {
        let root = self.root.clone();
        let tool = request.name.into_owned();
        let arguments = request.arguments.unwrap_or_default();
        let answered =
            tauri::async_runtime::spawn_blocking(move || answer(&root, &tool, arguments))
                .await
                .map_err(|_| ErrorData::internal_error("ide_mcp.answer_failed", None))?
                .ok_or_else(|| ErrorData::invalid_params("ide_mcp.unknown_tool", None))?;
        let result = match answered {
            Ok(text) => CallToolResult::success(vec![ContentBlock::text(text)]),
            Err(key) => CallToolResult::error(vec![ContentBlock::text(key)]),
        };

        Ok(result.into())
    }
}
