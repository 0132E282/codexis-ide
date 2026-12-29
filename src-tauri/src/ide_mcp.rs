use crate::git::{Change, GitRepo, MAX_CHANGES};
use crate::workspace::Workspace;
use rmcp::model::{
    CallToolRequestParams, CallToolResponse, CallToolResult, ContentBlock, Implementation,
    ListToolsResult, PaginatedRequestParams, ServerCapabilities, ServerConfig, Tool,
    ToolAnnotations,
};
use rmcp::service::RequestContext;
use rmcp::{ErrorData, RoleServer, ServerHandler, ServiceExt};
use serde::Serialize;
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::sync::Arc;

const SERVER_FLAG: &str = "--mcp-server";
pub const SERVER_NAME: &str = "codexis";
const PROJECT_OVERVIEW: &str = "project_overview";
const CHANGED_FILES: &str = "changed_files";

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ProjectOverview {
    name: String,
    root: String,
    is_git: bool,
    current_branch: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ChangedFiles {
    is_git: bool,
    truncated: bool,
    files: Vec<Change>,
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

fn tools() -> Vec<Tool> {
    let no_arguments = Arc::new(
        [
            ("type".to_string(), "object".into()),
            ("additionalProperties".to_string(), false.into()),
        ]
        .into_iter()
        .collect::<serde_json::Map<_, _>>(),
    );

    [
        (
            PROJECT_OVERVIEW,
            "Name, folder and current git branch of the project open in Codexis IDE.",
        ),
        (
            CHANGED_FILES,
            "Files of the open project that differ from HEAD, with added and removed line counts.",
        ),
    ]
    .into_iter()
    .map(|(name, description)| {
        Tool::new(name, description, no_arguments.clone())
            .with_annotations(ToolAnnotations::new().read_only(true))
    })
    .collect()
}

fn answer(root: &Path, tool: &str) -> Option<Result<String, String>> {
    if tool != PROJECT_OVERVIEW && tool != CHANGED_FILES {
        return None;
    }

    Some(describe(root, tool))
}

fn describe(root: &Path, tool: &str) -> Result<String, String> {
    let workspace = Workspace::open(root).map_err(|error| error.message().to_string())?;
    let repository = GitRepo::new(&workspace);
    let text = if tool == PROJECT_OVERVIEW {
        let branches = repository.branches();

        serde_json::to_string(&ProjectOverview {
            name: workspace
                .root()
                .file_name()
                .map(|name| name.to_string_lossy().into_owned())
                .unwrap_or_default(),
            root: workspace.root().to_string_lossy().into_owned(),
            is_git: branches.git,
            current_branch: branches.current,
        })
    } else {
        let changes = repository.changes();
        let is_git = changes.is_some();
        let files = changes.unwrap_or_default();

        serde_json::to_string(&ChangedFiles {
            is_git,
            truncated: files.len() >= MAX_CHANGES,
            files,
        })
    };

    text.map_err(|_| "ide_mcp.answer_failed".to_string())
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
        let answered = tauri::async_runtime::spawn_blocking(move || answer(&root, &tool))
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
