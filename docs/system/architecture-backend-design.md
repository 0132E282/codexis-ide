# Thiết kế backend Codexis IDE

Tài liệu chính: [Kiến trúc Codexis IDE](./architecture.md).

## 4. Thiết kế OOP (đã triển khai)

Mục 4 đến 7 mô tả thiết kế OOP **đã triển khai** (TASK-001 đến TASK-011: `agent::Cli`, shim `ask_once`, re-export `locate`, `Provider::`, `CLIS`, `CLI_NAMES` đã xoá; `commands/git.rs` và `inline_ask.rs` dùng `ClaudeAgent::ask_once` và `CliKind::Claude.name()`), để chuyển `src-tauri/src` sang phong cách OOP của Rust: struct + `impl` đóng gói trạng thái và hành vi, trait cho đa hình, composition thay kế thừa. Các mục còn lại mô tả mã **hiện có**. Phần "Vấn đề hiện tại" ở 4.1 là hiện trạng **trước** refactor, giữ lại làm lý do thiết kế. Đã kiểm chứng ngày 2026-11-07 ở 7.5.

Ràng buộc cứng: không đổi tên, tham số, kiểu trả về, key lỗi của lệnh Tauri (`generate_handler!` trong `lib.rs` giữ nguyên đường dẫn); không đổi `src/` (frontend); không thêm dependency (`Cargo.toml` giữ nguyên); không đổi hành vi (thứ tự tham số CLI, sự kiện `agent-event`, quy tắc quyền ở mục 6). Chỉ thêm pattern khi giải quyết vấn đề đang có (KISS/YAGNI).

### 4.1. Vấn đề trước refactor và kết quả

Trước refactor, danh tính "CLI nào" có **hai enum và ba bảng chuỗi**, mỗi nơi tự `match`:

| Nơi                                         | Biểu diễn                                                             | Rẽ nhánh theo CLI                                                                                                                                                       |
| ------------------------------------------- | --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auth.rs`                                   | `enum Provider { Claude, Codex, Github }`                             | 6 `match self` (`cli`, `name`, `program`, `status_args`, `logout_args`, `login_args`), `match provider` trong `status()`, `if provider != Github` trong `start_login()` |
| `agent.rs`                                  | `enum Cli { Claude, Codex }`                                          | `args()` (4 nhánh `match (self, session)`, `match self` cho model, nhánh mode), `with_add_dirs()`, `parse_line()` (~15 nhánh `match (cli, type)`)                       |
| `profiles.rs`                               | `const CLIS` (tên → `CLAUDE_CONFIG_DIR`/`CODEX_HOME`/`GH_CONFIG_DIR`) | `variable(cli)`                                                                                                                                                         |
| `usage.rs`                                  | `const CLI_NAMES` + `agent::Cli::parse`                               | `record()`, `usage_stats_profile()`                                                                                                                                     |
| `settings.rs`                               | literal `"claude" \| "codex"`                                         | `validate()` 2 chỗ                                                                                                                                                      |
| `chats.rs`                                  | `agent::Cli::parse`                                                   | 2 chỗ                                                                                                                                                                   |
| `commands/agent.rs`                         | `cli == Cli::Claude`                                                  | 3 chỗ (khoá API, agent team, chế độ hỏi quyền)                                                                                                                          |
| `commands/git.rs`, `commands/inline_ask.rs` | literal `"claude"`                                                    | `active_environment("claude")`                                                                                                                                          |

Sau refactor, thêm một CLI chỉ cần một biến thể `CliKind`, hai struct impl và hai nhánh factory (mục 5). Trước đó, thêm một CLI (ví dụ `gemini`) phải sửa ≥ 8 file. Codex dựng tham số bằng `insert(1 + offset * 2, …)` nên thứ tự cờ phụ thuộc thứ tự gọi `args()` rồi `with_add_dirs()`.

Vấn đề phụ trước refactor: `agent::run_turn` có 12 tham số (`#[allow(clippy::too_many_arguments)]`); `Responder = Arc<Mutex<Option<ChildStdin>>>` bị khoá/`take()` ở 4 chỗ rời; `commands/agent.rs` có hai registry `Approvals` và `Running` cùng khoá `run_id`; `auth.rs` lặp 6 lần `Command::new(p).envs(…).stdin(Stdio::null())`; `git.rs` và `tools.rs` có nhóm hàm tự do cùng nhận một trạng thái (`&Workspace`, `&[Base]`); `locate()` nằm trong `agent.rs` nhưng `auth.rs`, `formatter.rs` dùng chung; kiểm "đường dẫn thật nằm trong thư mục" được viết 3 lần (`workspace.rs`, `tools.rs`, `attachments.rs`).

| ID  | Yêu cầu                              | Tiêu chí chấp nhận                                                                                       | Đáp ứng                                       |
| --- | ------------------------------------ | -------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| R1  | Một nguồn chuẩn cho danh tính CLI    | Không còn `Provider`, `agent::Cli`, `CLIS`, `CLI_NAMES`, literal tên CLI dùng để rẽ nhánh ngoài `cli.rs` | `cli::CliKind`                                |
| R2  | Đa hình thay `match` rải rác         | Hành vi riêng từng CLI nằm trong `impl Trait for …`; `match` theo CLI chỉ còn ở factory và bảng dữ liệu  | `AgentCli`, `AuthTool`, `CliKind::agent/auth` |
| R3  | Thêm CLI = 1 struct + impl + 1 nhánh | Không sửa store (`profiles`, `usage`, `settings`, `chats`) ngoài bảng `CliKind`                          | như R2                                        |
| R4  | Giữ contract Tauri                   | `git diff -- src/` rỗng; chữ ký mọi `#[tauri::command]` không đổi                                        | lớp `commands/*`                              |
| R5  | Giữ hành vi                          | Test qua như baseline (mục 7.5); thứ tự tham số CLI và key lỗi giống hệt (mục 7.3)                       | toàn bộ                                       |
| R6  | Không thêm dependency                | `Cargo.toml` không đổi                                                                                   | chỉ `std` + crate sẵn có                      |
| R7  | Nhiều coder làm song song            | Mỗi nhóm sở hữu file riêng (mục 7.2)                                                                     | Phase 0 tạo nền chung                         |

### 4.2. Sơ đồ lớp (Class Diagram)

Các struct/trait chính; nguồn: `cli.rs`, `agent.rs`, `agent/*`, `auth.rs`, `auth/*`, `commands/agent.rs`, `git.rs`, `tools.rs`. Lớp quyền (`PathPolicy`, `Sandbox`, `Access`, `PhoneGate`) vẽ riêng ở mục 6.4.

```mermaid
classDiagram
    direction LR
    class CliKind {
        <<enumeration>>
        Claude
        Codex
        Github
        +parse(name) Option~CliKind~
        +parse_agent(name) Option~CliKind~
        +name() str
        +program() str
        +config_variable() str
        +agent() Option~AgentCli~
        +auth() AuthTool
    }
    class AgentCli {
        <<interface>>
        +kind() CliKind
        +turn_args(options) Vec~String~
        +parse_line(line) Vec~Event~
        +supports_ask_mode() bool
        +turn_environment(api_keys, agent_team) Environment
    }
    class AuthTool {
        <<interface>>
        +kind() CliKind
        +status_args() list
        +login_args() list
        +logout_args() list
        +read_sign_in(output, environment) SignIn
        +status(environment) ProviderStatus
        +start_login(environment) Result
        +logout(environment) Result
    }
    class ClaudeAgent {
        +ask_once(root, prompt, environment) Result
    }
    class CodexAgent
    class ClaudeAuth {
        +usage(environment) Option
    }
    class CodexAuth
    class GithubAuth {
        +profile(environment) Result
    }
    class TurnOptions {
        session
        model
        mode
        add_dirs
        +validate() Result
    }
    class TurnRequest {
        cli
        root
        prompt
        options
        language
        environment
        responder
        +run(observer)
    }
    class TurnObserver {
        <<interface>>
        +spawned(pid)
        +event(event)
    }
    class TauriTurnObserver {
        -app
        -run_id
    }
    class Responder {
        +new() Responder
        +answer(request_id, decision) Result
    }
    class Decision {
        <<enumeration>>
        Allow(input)
        Deny
    }
    class TurnRegistry {
        -start(run_id, responder)
        -set_pid(run_id, pid)
        -finish(run_id)
        -responder(run_id) Result
        -pid(run_id) Result
    }
    class GitRepo {
        +changes() Option
        +head_content(path) Result
        +discard(path) Result
        +diff_text() Result
        +commit(message) Result
        +branches() Branches
    }
    class ToolScanner {
        +skills() Listing
        +agents() Listing
        +rules() Listing
        +mcp() Listing
        +hooks() Listing
    }
    CliKind ..> AgentCli : factory agent()
    CliKind ..> AuthTool : factory auth()
    AgentCli <|.. ClaudeAgent
    AgentCli <|.. CodexAgent
    AuthTool <|.. ClaudeAuth
    AuthTool <|.. CodexAuth
    AuthTool <|.. GithubAuth
    TurnRequest o-- AgentCli
    TurnRequest *-- TurnOptions
    TurnRequest o-- Responder
    TurnRequest ..> TurnObserver : notifies
    TurnObserver <|.. TauriTurnObserver
    TauriTurnObserver ..> TurnRegistry : set_pid
    TurnRegistry o-- Responder
    Responder ..> Decision
    GitRepo ..> Workspace
    ToolScanner *-- Base
```

- `cli.rs` là nguồn chuẩn duy nhất về danh tính CLI (`CliKind`) cùng `locate` và `command` dùng chung. Hành vi chia theo mối quan tâm: `AgentCli` (chạy lượt chat, `agent/`) và `AuthTool` (đăng nhập, `auth/`). Hai trait tách nhau vì GitHub chỉ có đăng nhập, không chat: composition thay một "siêu trait".
- Factory `CliKind::agent()` khai báo trong `agent.rs`, `CliKind::auth()` trong `auth.rs` (Rust cho phép `impl CliKind` ở module khác cùng crate); thêm CLI chỉ sửa file của mình và hai factory. `TauriTurnObserver` và `RunHandle` là kiểu riêng của `commands/agent.rs`.
- Struct cụ thể là unit struct; factory trả `&'static dyn Trait`; trait có bound `Sync` để dùng qua thread.

### 4.3. Định nghĩa hàm và method

Ký hiệu: `Env` = `&[(&'static str, String)]` (môi trường trỏ CLI vào hồ sơ); `Environment` = `Vec<(&'static str, String)>`. Key lỗi giữ nguyên chuỗi đang có trong mã.

#### `cli.rs`

| Mục               | Chữ ký                                                                                          | Trách nhiệm                                                                    |
| ----------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `CliKind`         | `#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)] pub enum CliKind { Claude, Codex, Github }` | Danh tính CLI                                                                  |
| `CliKind::ALL`    | `pub const ALL: [CliKind; 3]`                                                                   | Claude, Codex, Github — giữ thứ tự của `Provider::ALL` và `CLIS`               |
| `CliKind::AGENTS` | `pub const AGENTS: [CliKind; 2]`                                                                | Claude, Codex — giữ thứ tự `CLI_NAMES`                                         |
| `parse`           | `pub fn parse(name: &str) -> Option<CliKind>`                                                   | `"claude"`, `"codex"`, `"github"`                                              |
| `parse_agent`     | `pub fn parse_agent(name: &str) -> Option<CliKind>`                                             | Chỉ CLI chat được; thay `agent::Cli::parse` (không nhận `github`)              |
| `name`            | `pub fn name(self) -> &'static str`                                                             | Tên trong DB, hồ sơ, `ProviderStatus.provider`                                 |
| `program`         | `pub fn program(self) -> &'static str`                                                          | Tệp chạy: `claude`, `codex`, `gh`                                              |
| `config_variable` | `pub fn config_variable(self) -> &'static str`                                                  | `CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `GH_CONFIG_DIR`                             |
| `Environment`     | `pub type Environment = Vec<(&'static str, String)>`                                            | Kiểu môi trường dùng chung (trước ở `auth.rs`)                                 |
| `locate`          | `pub fn locate(program: &str) -> Option<PathBuf>`                                               | PATH rồi `EXTRA_BIN_DIRS` (trước ở `agent.rs`; `auth`, `formatter` dùng chung) |
| `command`         | `pub fn command(program: &Path, environment: &[(&str, String)]) -> Command`                     | `Command::new` + `envs` + `stdin(null)`; nơi gọi tự đổi stdin/stdout nếu cần   |

#### `agent.rs` + `agent/claude.rs` + `agent/codex.rs`

| Mục                                | Chữ ký                                                                                                                                                                                                                    | Trách nhiệm                                                                                |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| trait `AgentCli: Sync`             | —                                                                                                                                                                                                                         | Adapter cho một CLI chat                                                                   |
| `kind`                             | `fn kind(&self) -> CliKind`                                                                                                                                                                                               | Danh tính                                                                                  |
| `turn_args`                        | `fn turn_args(&self, options: &TurnOptions<'_>) -> Vec<String>`                                                                                                                                                           | Đủ tham số một lượt, thay `Cli::args` + `with_add_dirs`; thứ tự ở mục 7.3                  |
| `parse_line`                       | `fn parse_line(&self, line: &str) -> Vec<Event>`                                                                                                                                                                          | Chuyển một dòng JSON của CLI sang `Event` chung                                            |
| `supports_ask_mode`                | `fn supports_ask_mode(&self) -> bool { false }`                                                                                                                                                                           | Claude trả `true`: chế độ `ASK_MODE` mở responder                                          |
| `turn_environment`                 | `fn turn_environment(&self, api_keys: Environment, agent_team: bool) -> Environment { Vec::new() }`                                                                                                                       | Claude: khoá API + `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1` khi bật; Codex: rỗng           |
| `CliKind::agent`                   | `pub fn agent(self) -> Option<&'static dyn AgentCli>`                                                                                                                                                                     | Factory; `Github` → `None`                                                                 |
| `TurnOptions<'a>`                  | `pub struct TurnOptions<'a> { pub session: Option<&'a str>, pub model: Option<&'a str>, pub mode: Option<&'a str>, pub add_dirs: &'a [String] }`                                                                          | Tuỳ chọn một lượt (Parameter Object)                                                       |
| `TurnOptions::validate`            | `pub fn validate(&self) -> Result<(), &'static str>`                                                                                                                                                                      | `agent.model_invalid` rồi `agent.mode_invalid` (thứ tự kiểm như hiện tại)                  |
| `TurnRequest<'a>`                  | `pub struct TurnRequest<'a> { pub cli: &'static dyn AgentCli, pub root: &'a Path, pub prompt: &'a str, pub options: TurnOptions<'a>, pub language: &'a str, pub environment: Env, pub responder: Option<&'a Responder> }` | Thay 12 tham số của `run_turn`                                                             |
| `TurnRequest::run`                 | `pub fn run(&self, observer: &dyn TurnObserver)`                                                                                                                                                                          | Chạy lượt; sự kiện cuối luôn là `Event::Done`                                              |
| `TurnRequest::spawn` (riêng)       | `fn spawn(&self) -> Result<Child, String>`                                                                                                                                                                                | `agent.command_missing\|<program>`, `agent.command_failed\|<program>`                      |
| `TurnRequest::send_prompt` (riêng) | `fn send_prompt(&self, stdin: ChildStdin)`                                                                                                                                                                                | Có responder: gửi JSON `user` rồi giao stdin cho responder; không: ghi prompt thô rồi đóng |
| `TurnRequest::stream` (riêng)      | `fn stream(&self, stdout: ChildStdout, observer: &dyn TurnObserver)`                                                                                                                                                      | Đọc dòng; dòng `result` → `responder.close()`; lọc qua `EventFilter`                       |
| trait `TurnObserver`               | `fn spawned(&self, pid: u32);` `fn event(&self, event: Event);`                                                                                                                                                           | Observer thay hai closure `on_spawn`, `emit`                                               |
| `EventFilter` (riêng)              | `#[derive(Default)] struct EventFilter { streamed: bool, subagents: HashSet<String> }`; `fn admit(&mut self, event: &Event) -> bool`                                                                                      | Bỏ `Text` trùng sau `Delta`; bỏ `SubagentDone` của sub-agent không mở trong lượt           |
| `Responder`                        | `#[derive(Clone, Default)] pub struct Responder(Arc<Mutex<Option<ChildStdin>>>)`; `pub fn new() -> Self`                                                                                                                  | Cổng ghi câu trả lời quyền vào stdin của CLI                                               |
| `Responder::attach` / `close`      | `fn attach(&self, stdin: ChildStdin)`; `fn close(&self)`                                                                                                                                                                  | Giữ stdin mở / đóng để CLI thoát                                                           |
| `Responder::answer`                | `pub fn answer(&self, request_id: &str, decision: &Decision) -> Result<(), String>`                                                                                                                                       | Ghi `control_response`; `agent.reply_failed`, `agent.turn_ended`                           |
| `Decision`                         | `pub enum Decision { Allow { input: serde_json::Value }, Deny }`                                                                                                                                                          | Quyết định của người dùng (value object); `agent_permission` dựng từ `allow` + `input`     |
| `ClaudeAgent::ask_once`            | `pub fn ask_once(&self, root: &Path, prompt: &str, environment: Env) -> Result<String, String>`                                                                                                                           | Hỏi một câu (`claude -p`); key `agent.claude_*` như hiện có                                |
| giữ hàm thuần                      | `with_language`, `split_message`, `valid_model`, `valid_mode`, `ASK_MODE`                                                                                                                                                 | Không trạng thái → giữ hàm tự do (test đang dùng)                                          |
| shim tạm (đã xoá ở Phase 3)        | `agent::Cli`, `agent::ask_once(root, prompt, env)`, `pub(crate) use crate::cli::locate`                                                                                                                                   | Đã xoá; không còn trong mã                                                                 |

Helper chỉ Claude dùng (`tool_started`, `file_change`, `tool_finished`, `cut`, `is_subagent_call`, `subagent_started`) chuyển vào `agent/claude.rs` làm hàm riêng.

#### `commands/agent.rs`

| Mục                       | Chữ ký                                                                            | Trách nhiệm                                                                                                                                                                                                                              |
| ------------------------- | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TurnRegistry`            | `#[derive(Default)] pub struct TurnRegistry(Mutex<HashMap<String, RunHandle>>)`   | Thay `Approvals` + `Running`; `lib.rs` `manage` một kiểu thay hai                                                                                                                                                                        |
| `RunHandle` (riêng)       | `struct RunHandle { responder: Option<Responder>, pid: Option<u32> }`             | Trạng thái một lượt đang chạy                                                                                                                                                                                                            |
| `start`                   | `fn start(&self, run_id: &str, responder: Option<Responder>)`                     | Ghi lượt trước khi tạo thread                                                                                                                                                                                                            |
| `set_pid`                 | `fn set_pid(&self, run_id: &str, pid: u32)`                                       | Ghi pid khi CLI đã chạy                                                                                                                                                                                                                  |
| `finish`                  | `fn finish(&self, run_id: &str)`                                                  | Xoá lượt khi xong                                                                                                                                                                                                                        |
| `responder`               | `fn responder(&self, run_id: &str) -> Result<Responder, String>`                  | Khoá lỗi → `agent.reply_failed`; không có lượt/responder → `agent.turn_ended`                                                                                                                                                            |
| `pid`                     | `fn pid(&self, run_id: &str) -> Result<u32, String>`                              | Khoá lỗi → `agent.stop_failed`; chưa có pid → `agent.turn_ended` (như hiện tại)                                                                                                                                                          |
| `kill` (riêng)            | `fn kill(pid: u32) -> Result<(), String>`                                         | `taskkill` / `kill`; `agent.stop_failed`                                                                                                                                                                                                 |
| `TauriTurnObserver`       | `struct TauriTurnObserver { app: AppHandle, run_id: String }` impl `TurnObserver` | `spawned` → `TurnRegistry::set_pid`; `event` → `emit("agent-event", AgentPayload)`                                                                                                                                                       |
| `agent_send` (giữ chữ ký) | 12 tham số như cũ                                                                 | `CliKind::parse_agent` + `.agent()` (`agent.cli_unsupported`) → `TurnOptions::validate` → `workspace_for` → worktree → `cli.turn_environment(..)` + hồ sơ → responder khi `supports_ask_mode() && mode == ASK_MODE` → `TurnRequest::run` |

#### `auth.rs` + `auth/claude.rs` + `auth/codex.rs` + `auth/github.rs`

| Mục                                          | Chữ ký                                                                                                                                                                | Trách nhiệm                                                                                                                       |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| trait `AuthTool: Sync`                       | —                                                                                                                                                                     | Một công cụ có đăng nhập                                                                                                          |
| `kind`                                       | `fn kind(&self) -> CliKind`                                                                                                                                           | Danh tính                                                                                                                         |
| `status_args` / `login_args` / `logout_args` | `fn …(&self) -> &'static [&'static str]`                                                                                                                              | Tham số lệnh của từng tool (giá trị như hiện có)                                                                                  |
| `read_sign_in` (hook)                        | `fn read_sign_in(&self, output: &std::process::Output, environment: Env) -> SignIn`                                                                                   | Đọc trạng thái từ output lệnh status                                                                                              |
| `status` (khung)                             | `fn status(&self, environment: Env) -> ProviderStatus`                                                                                                                | Template: locate → `--version` → lệnh status → `read_sign_in` → thêm `auth.detail.version`, `auth.detail.path`. Impl không ghi đè |
| `start_login`                                | `fn start_login(&self, environment: Env) -> Result<Option<String>, String>`                                                                                           | Mặc định chạy lệnh login rồi trả `Ok(None)`; `auth.command_missing\|<program>`, `auth.command_failed\|<program>`                  |
| `logout`                                     | `fn logout(&self, environment: Env) -> Result<(), String>`                                                                                                            | `auth.command_missing\|…`, `auth.command_failed\|…`, `auth.logout_failed`                                                         |
| `CliKind::auth`                              | `pub fn auth(self) -> &'static dyn AuthTool`                                                                                                                          | Factory                                                                                                                           |
| `SignIn`                                     | `pub struct SignIn { pub logged_in: bool, pub account: Option<String>, pub details: Vec<Detail> }`                                                                    | Kết quả hook                                                                                                                      |
| `status_all` (giữ hàm)                       | `pub fn status_all(environment_of: impl Fn(CliKind) -> Environment) -> Vec<ProviderStatus>`                                                                           | Đọc song song mọi tool (`std::thread::scope`)                                                                                     |
| `ClaudeAuth`                                 | hook: `claude_state` + `claude_details` trên stdout; `pub fn usage(&self, environment: Env) -> Option<Vec<LimitUsage>>`                                               | Thay `claude_usage`; `parse_limits` chuyển vào đây                                                                                |
| `CodexAuth`                                  | hook: exit code + `codex_account` + dòng `auth.detail.status`                                                                                                         | `id_token_email`, `decode_base64_url` chuyển vào đây                                                                              |
| `GithubAuth`                                 | hook: exit code + `github_account` + `github_details`; ghi đè `start_login` (mã thiết bị); `pub fn profile(&self, environment: Env) -> Result<GithubProfile, String>` | Thay `github_profile`; `avatar_data_url`, `image_mime`, `base64_encode`, `device_code` chuyển vào đây                             |

`commands/auth.rs`: `parse_provider` → `CliKind::parse(name).ok_or("auth.unsupported")`; `profile_environment(app, kind, profile)` gọi `ProfileStore::environment(kind.name(), profile)` (nhánh `cli() == None` là mã chết trước refactor, đã bỏ).

#### Store, git, tools

| Mục                                         | Chữ ký                                                                                                                                                                                                                                                                                                                                                                                    | Trách nhiệm                                              |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| `ProfileStore` (giữ mọi chữ ký `cli: &str`) | `variable` = `CliKind::parse(cli).map(CliKind::config_variable).ok_or(ProfileError::Invalid)`; `list` duyệt `CliKind::ALL`                                                                                                                                                                                                                                                                | Bỏ `CLIS`                                                |
| `UsageStore`                                | `record`: `CliKind::parse_agent` (`usage.invalid`); `stats`: duyệt `CliKind::AGENTS`; `usage_stats_profile` dùng `parse_agent`                                                                                                                                                                                                                                                            | Bỏ `CLI_NAMES`                                           |
| `ChatSettings::validate`                    | `default_cli` rỗng hoặc `parse_agent`; `fallback_order` dùng `parse_agent`                                                                                                                                                                                                                                                                                                                | `CLAUDE_PLANS`/`CODEX_PLANS` giữ (gắn field serde)       |
| `ChatStore`                                 | `CliKind::parse_agent` thay `Cli::parse` (2 chỗ)                                                                                                                                                                                                                                                                                                                                          | —                                                        |
| `GitRepo<'a>`                               | `pub struct GitRepo<'a> { workspace: &'a Workspace }`; `pub fn new(workspace: &'a Workspace) -> Self`                                                                                                                                                                                                                                                                                     | Facade trên CLI `git` cho một workspace                  |
| `GitRepo` methods                           | `changes(&self) -> Option<Vec<Change>>`; `head_content(&self, path: &str) -> Result<Option<String>, WorkspaceError>`; `discard(&self, path: &str) -> Result<(), WorkspaceError>`; `diff_text(&self) -> Result<String, GitError>`; `commit(&self, message: &str) -> Result<Committed, GitError>`; `branches(&self) -> Branches`; riêng `own_paths(&self) -> Result<Vec<String>, GitError>` | Thay hàm tự do cùng tên                                  |
| `ensure_worktree` (giữ hàm tự do)           | `pub fn ensure_worktree(root: &Path, base: &Path, name: &str) -> Result<PathBuf, GitError>`; riêng `fn valid_worktree_name(name: &str) -> bool`                                                                                                                                                                                                                                           | Không cần workspace; chữ ký giữ cho `commands/agent.rs`  |
| `ToolScanner`                               | `pub struct ToolScanner { bases: Vec<Base> }`; `pub fn new(project_root: Option<&str>, home: Option<&Path>) -> Self`; `pub fn skills(&self) -> Listing<ToolEntry>`; `pub fn agents(&self) -> Listing<ToolEntry>`; `pub fn rules(&self) -> Listing<RuleFile>`; `pub fn mcp(&self) -> Listing<McpServer>`; `pub fn hooks(&self) -> Listing<HookEntry>`                                      | Gom 5 hàm cùng nhận `&[Base]`; lệnh `tools_*` giữ chữ ký |
| `Base`                                      | `struct Base { scope: Scope, sandbox: Sandbox }`; giữ `display`, `relative`, `read`, `children`; `contained` → `sandbox.resolve`                                                                                                                                                                                                                                                          | Dùng `permission::Sandbox` (mục 6.4)                     |

### 4.4. Vì sao `&'static dyn Trait` thay vì giữ enum + `match`

| Phương án                                                       | Lợi ích                                                                                             | Chi phí / rủi ro                                                                    | Kết luận |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | -------- |
| A. Giữ enum, gom `match` vào một `impl`                         | Ít đổi nhất                                                                                         | CLI mới vẫn sửa mọi `match`; `parse_line` vẫn một khối ~130 dòng trộn hai giao thức | Không    |
| B. `CliKind` + trait theo mối quan tâm + factory `&'static dyn` | Hành vi mỗi CLI ở file riêng; thêm CLI không sửa mã cũ ngoài factory; tách file cho coder song song | Một lần gián tiếp vtable (không đáng kể so với spawn process); cần bound `Sync`     | **Chọn** |
| C. Generic `run<C: AgentCli>()`                                 | Static dispatch                                                                                     | CLI chọn lúc chạy từ chuỗi Tauri → vẫn `match` ở mọi điểm gọi                       | Không    |

Xem lại nếu chỉ còn một CLI, hoặc trait phải thành `async` (cần `async-trait` = thêm dependency); hiện mọi thao tác chạy trên blocking pool nên trait đồng bộ là đủ.

## 5. Design pattern (đã áp dụng)

Chọn theo skill `design-patterns` (GoF, Refactoring.Guru): chỉ áp khi có vấn đề lặp lại ở mục 4.1; module ổn ghi "không áp dụng" kèm lý do.

| Module                                                                                         | Pattern                                              | Áp ở                                                           | Vì sao                                                                                                                                                                                        |
| ---------------------------------------------------------------------------------------------- | ---------------------------------------------------- | -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `agent.rs`, `agent/*`                                                                          | **Adapter**                                          | `AgentCli`, `ClaudeAgent`, `CodexAgent`                        | Giao thức ngoài (stream-json của Claude, `--json` của Codex) không tương thích với `Event` nội bộ; mỗi adapter chuyển đổi riêng, nơi dùng chỉ biết `Event`                                    |
| `agent.rs`, `auth.rs`                                                                          | **Factory Method**                                   | `CliKind::agent()`, `CliKind::auth()`                          | CLI chọn lúc chạy từ chuỗi Tauri; `match` chỉ còn ở factory                                                                                                                                   |
| `auth.rs`, `auth/*`                                                                            | **Template Method**                                  | `AuthTool::status()` (khung) + `read_sign_in()` (hook)         | Khung đọc trạng thái giống nhau cho 3 tool, chỉ bước đọc output khác                                                                                                                          |
| `auth.rs`                                                                                      | **Strategy**                                         | `&'static dyn AuthTool` truyền vào `status_all`, lệnh `auth_*` | Cùng nhiệm vụ (đăng nhập/đăng xuất/trạng thái), thuật toán theo tool, chọn lúc chạy                                                                                                           |
| `agent.rs`, `commands/agent.rs`                                                                | **Observer**                                         | `TurnObserver`, `TauriTurnObserver`                            | Lượt chạy phát sự kiện; bên nhận (Tauri `emit`, registry pid, test) thay được mà không sửa `TurnRequest`. Phía `remote.rs` đã là Observer qua `app.listen("agent-event")` + `broadcast` — giữ |
| `commands/*`                                                                                   | **Facade** (giữ)                                     | các hàm `#[tauri::command]`, `AppState`                        | Một cửa vào gọn cho frontend trên các subsystem; giữ mỏng, không thêm nghiệp vụ                                                                                                               |
| `git.rs`                                                                                       | **Facade** (ưu tiên thấp)                            | `GitRepo`                                                      | Gom thao tác trên CLI `git` cho một workspace; lợi ích vừa phải                                                                                                                               |
| `workspace.rs`, `permission.rs`                                                                | **Strategy**                                         | `PathPolicy` (`Guarded`, `Unguarded`)                          | Hai chính sách đường dẫn cho cùng thao tác đọc/ghi; trước refactor là `fn(&str) -> bool` truyền tay                                                                                           |
| `workspace.rs`                                                                                 | **Proxy** (protection)                               | `Access`, các method của `Workspace`                           | Kiểm quyền trước mọi thao tác file thật                                                                                                                                                       |
| `remote.rs`                                                                                    | **Proxy** (protection)                               | `PhoneGate`                                                    | Cổng duy nhất giữa điện thoại và app: token, giới hạn số máy, chỉ nhận `send`                                                                                                                 |
| `agent.rs`                                                                                     | **Proxy** (protection)                               | `Responder`                                                    | Chỉ cho ghi vào stdin CLI khi lượt còn mở                                                                                                                                                     |
| `agent.rs`                                                                                     | Parameter Object (refactoring, không phải GoF)       | `TurnOptions`, `TurnRequest`                                   | Thay 12 tham số của `run_turn`                                                                                                                                                                |
| `cli.rs`                                                                                       | Không áp dụng GoF                                    | `CliKind`, `command()`                                         | Bảng dữ liệu + hàm tạo; `std::process::Command` đã là **Builder** nên không viết Builder riêng                                                                                                |
| `tools.rs`                                                                                     | Không áp dụng                                        | `ToolScanner` (struct + impl)                                  | 5 loại danh sách không bao giờ thay nhau lúc chạy; md/toml chỉ là 2 nhánh theo phần mở rộng                                                                                                   |
| `profiles.rs`, `usage.rs`, `settings.rs`, `chats.rs`, `credentials.rs`, `projects.rs`, `db.rs` | Không áp dụng                                        | —                                                              | Đã là store struct + impl; chỉ thay bảng tên CLI bằng `CliKind`                                                                                                                               |
| `terminal.rs`                                                                                  | **State: không áp dụng**                             | —                                                              | Vòng đời PTY (mục 9.7) chỉ là có/không trong `HashMap`; không có hành vi khác nhau theo trạng thái                                                                                            |
| `agent.rs` (vòng đời lượt)                                                                     | **State: không áp dụng**                             | —                                                              | Vòng đời tuyến tính spawn → stream → done trong một hàm (mục 9.6); `Option` của `Responder` đủ biểu diễn mở/đóng                                                                              |
| kiểm tra đường dẫn                                                                             | **Chain of Responsibility: không áp dụng dạng động** | —                                                              | Chuỗi kiểm cố định 5 bước, thứ tự quyết định key lỗi; chuỗi động (`Vec<Box<dyn Handler>>`) che mất thứ tự. Giữ một method tuần tự (mục 6.5)                                                   |
| mọi module                                                                                     | **Decorator: không áp dụng**                         | —                                                              | Không có nhu cầu chồng hành vi tuỳ biến                                                                                                                                                       |
| enum lỗi `*Error` (9 module)                                                                   | **Không áp dụng đợt này**                            | —                                                              | Blanket `impl<T: Trait> Display for T` bị orphan rule chặn → phải dùng `macro_rules!`; ngoài phạm vi đợt này; enum lỗi giữ nguyên                                                             |
| `formatter.rs`, `vscode.rs`, `attachments.rs`, `window_buttons.rs`, `commands/state.rs`        | Không áp dụng                                        | —                                                              | Hàm thuần nhỏ hoặc đã là struct; `attachments.rs` chỉ dùng chung `Sandbox`                                                                                                                    |

Cách thêm một CLI chat mới (ví dụ `gemini`, chưa làm vì YAGNI): (1) thêm biến thể vào `CliKind` + giá trị `name/program/config_variable`; (2) `agent/gemini.rs` impl `AgentCli`; (3) `auth/gemini.rs` impl `AuthTool`; (4) một nhánh ở mỗi factory. Store tự nhận qua `CliKind::ALL`/`AGENTS`. Frontend và cột serde riêng theo CLI (`claude_plan`, `claude_model`…) nằm ngoài phạm vi.

## 6. Permission: mô hình quyền thống nhất

### 6.1. Mô hình

Mọi quyền trong app được mô tả bằng cùng năm thuộc tính: **chủ thể** (ai yêu cầu), **hành động**, **tài nguyên**, **quy tắc** cho/chặn, **lỗi** trả về (luôn là key i18n cố định, không câu chữ tiếng Việt; frontend dịch). Mục này gom các cơ chế quyền đang rải rác (mục 11 tóm tắt) vào một mô hình.

Thiết kế không ép một trait chung `Permission` cho mọi quyền: các quyền khác nhau về đồng bộ/bất đồng bộ (WebSocket), kiểu lỗi (`WorkspaceError`, `GitError`, `String`) và thời điểm kiểm; một trait chung sẽ là trừu tượng giả. Phần dùng chung thật (chính sách đường dẫn, sandbox thư mục) nằm trong `permission.rs`; các cổng còn lại là struct trong module của chúng.

```mermaid
flowchart LR
    subgraph Subjects["Chủ thể"]
        U["Người dùng desktop<br/>(UI qua invoke)"]
        AI["CLI AI<br/>claude / codex"]
        PH["Điện thoại"]
    end
    subgraph Gates["Cổng kiểm quyền (backend)"]
        ROOT["workspace_for<br/>root đã lưu"]
        POL["PathPolicy<br/>Guarded / Unguarded"]
        ACC["Access + Sandbox<br/>đường dẫn trong root"]
        ASK["Responder + TurnRegistry<br/>allow / deny"]
        ARG["TurnOptions::validate<br/>model, mode"]
        WT["valid_worktree_name"]
        GATE["PhoneGate<br/>token, tối đa 3, chỉ send"]
        RED["Lọc bí mật<br/>credentials, auth, tools"]
    end
    subgraph Resources["Tài nguyên"]
        FS["File dự án"]
        GITR["Repo git, worktree"]
        PROC["Tiến trình CLI"]
        DB[("rynox.db")]
        CACHE["Cache attachments"]
    end
    U --> ROOT --> POL --> ACC --> FS
    U --> ARG --> PROC
    AI -- "câu hỏi quyền" --> ASK
    U -- "trả lời" --> ASK --> PROC
    U --> WT --> GITR
    PH --> GATE -- "remote-send" --> U
    DB --> RED --> U
    U --> CACHE
```

### 6.2. Ma trận quyền (hành vi hiện có, phải giữ)

| #   | Quyền                       | Chủ thể                                                                                                    | Hành động                         | Tài nguyên                                     | Quy tắc cho / chặn                                                                                                                                                                                                                                                                                                           | Lỗi (key)                                                                                                                                                    | Thành phần · pattern                            |
| --- | --------------------------- | ---------------------------------------------------------------------------------------------------------- | --------------------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------- |
| P1  | Truy cập file có bảo vệ     | Luồng AI và tự động: `workspace_write`, `workspace_read_media`, `inline_ask`, git `head/discard`, `vscode` | đọc, ghi, xoá, băm                | File trong root                                | Đường dẫn tương đối sạch (`normalise`: không rỗng, ≤ 300 byte, không `..`, `\`, ký tự điều khiển, tuyệt đối, ổ đĩa); chặn `DENIED_DIRECTORIES` và `DENIED_NAMES` (`.env`, khoá, `credentials*`…); đường thật trong root; ghi không qua symlink; ghi phải khớp băm mong đợi; giới hạn đọc 1 MB, media 20 MB, ghi 100 000 byte | `workspace.bad_path`, `workspace.denied`, `workspace.not_found`, `workspace.not_text`, `workspace.too_large`, `workspace.conflict`, `workspace.write_failed` | `Access` + `Guarded` · Strategy + Proxy         |
| P2  | Truy cập file của trình xem | Người dùng qua code-viewer: `workspace_read`, `local_put_file`, `workspace_rename`                         | đọc, ghi đè, đổi tên              | File trong root                                | Như P1 nhưng không chặn danh sách cấm; `local_put_file` lấy băm hiện tại rồi ghi (ghi đè, không báo xung đột); đổi tên: tên mới không rỗng, không `/`, `\`, `.`, `..`, không đè file có sẵn                                                                                                                                  | như P1                                                                                                                                                       | `Access` + `Unguarded` · Strategy + Proxy       |
| P3  | Liệt kê cây file            | Người dùng: `workspace_tree`                                                                               | liệt kê                           | Cây thư mục root                               | Ẩn `DENIED_DIRECTORIES`, `HIDDEN_FROM_TREE`, symlink; tối đa 2000 mục, sâu 12                                                                                                                                                                                                                                                | (cắt bớt, `truncated`)                                                                                                                                       | `Workspace::tree` · không đổi                   |
| P4  | Chọn root                   | Mọi lệnh có tham số `root`, `extra_roots` của `agent_send`                                                 | mở workspace                      | Thư mục dự án                                  | `None` → workspace đang mở; bằng root đang mở; hoặc là thư mục đầu của một dự án đã lưu; còn lại chặn                                                                                                                                                                                                                        | `workspace.denied`, `workspace.unknown_root`                                                                                                                 | `AppState::workspace_for` · Facade, không đổi   |
| P5  | Tham số lượt chat           | Người dùng: `agent_send`                                                                                   | chạy CLI                          | Tiến trình CLI                                 | CLI ∈ {claude, codex}; model: chữ, số, `. _ : -`, ≤ 100 ký tự, không bắt đầu bằng `-`; mode ∈ {plan, auto, acceptEdits, manual, bypassPermissions} (`bypassPermissions` do plan permission-modes thêm, chưa commit, không thuộc refactor); prompt chỉ qua stdin (không thành cờ)                                             | `agent.cli_unsupported`, `agent.model_invalid`, `agent.mode_invalid`, `agent.workdir_failed`                                                                 | `CliKind::parse_agent`, `TurnOptions::validate` |
| P6  | Câu hỏi quyền của CLI       | CLI Claude hỏi, người dùng quyết: `agent_permission`                                                       | dùng một tool                     | Tool của CLI (Bash, Edit…)                     | Chỉ Claude ở mode `manual`; câu hỏi gửi lên `Event::Permission`; trả lời allow (kèm `input`, có thể đã sửa) hoặc deny; sau dòng `result` stdin đóng, trả lời bị từ chối                                                                                                                                                      | `agent.reply_failed`, `agent.turn_ended`                                                                                                                     | `Responder`, `Decision`, `TurnRegistry` · Proxy |
| P7  | Dừng lượt                   | Người dùng (Ctrl+C): `agent_stop`                                                                          | kết thúc tiến trình               | Tiến trình CLI của `run_id`                    | Chỉ lượt đã có pid trong registry                                                                                                                                                                                                                                                                                            | `agent.turn_ended`, `agent.stop_failed`                                                                                                                      | `TurnRegistry::pid` + `kill`                    |
| P8  | Worktree                    | `agent_send` khi bật worktree                                                                              | tạo / dùng lại worktree           | Repo git, thư mục `worktrees/` dữ liệu app     | Tên `[A-Za-z0-9-]{1,64}`; thư mục `worktrees/<sha256(root)[..12]>/<name>`; nhánh `codexis/<name>`; dự án gốc không bị sửa; danh sách nhánh chỉ hiện tên thư mục worktree                                                                                                                                                     | `git.worktree_failed`                                                                                                                                        | `valid_worktree_name`                           |
| P9  | Git commit / thay đổi       | Người dùng: `local_*`                                                                                      | xem, bỏ thay đổi, commit          | Repo git                                       | Danh sách thay đổi bỏ file bị cấm (`denied`); commit chỉ đúng các file đang hiện (không file staged khác), không push; bỏ thay đổi đi qua P1                                                                                                                                                                                 | `git.nothing_to_commit`, `git.commit_failed`, `workspace.*`                                                                                                  | `GitRepo` · Facade                              |
| P10 | Điện thoại                  | Điện thoại trong mạng                                                                                      | kết nối, gửi prompt, nhận sự kiện | Khung chat                                     | Token 32 hex từ RNG hệ điều hành, so sánh thời gian hằng; bắt tay và tin đầu ≤ 5 giây; tối đa 3 máy; chỉ tin `send`, prompt 1..20 000 ký tự → sự kiện `remote-send`; chiều về chỉ là `agent-event`; `remote_stop` vô hiệu token                                                                                              | `remote.port_failed`, `remote.pairing_code_failed`; phía điện thoại: đóng kết nối, không key                                                                 | `PhoneGate` · Proxy                             |
| P11 | Bí mật không trả ra         | Người dùng (UI)                                                                                            | đọc trạng thái                    | Khoá API, token CLI, cấu hình MCP/hook         | Khoá API: chỉ trả 4 ký tự cuối, ≤ 500 ký tự, chỉ đưa vào môi trường CLI Claude; trạng thái đăng nhập chỉ trường trong whitelist; Codex chỉ đọc email trong `id_token`; MCP: bỏ `user:pass@`, query, fragment; TOML chỉ `command`/`url`; `EnvVar` ẩn giá trị khi `Debug`                                                      | `credentials.invalid`, `credentials.save_failed`, `credentials.load_failed`                                                                                  | giữ hàm hiện có · không áp dụng pattern         |
| P12 | Đọc cấu hình tool           | Người dùng: `tools_*`                                                                                      | đọc                               | `~/.claude*`, `.codex`, `.agents`, `.mcp.json` | Symlink phải nằm trong base; file ≤ 256 KB (`~/.claude.json` ≤ 8 MB); ≤ 500 mục mỗi thư mục                                                                                                                                                                                                                                  | `tools.link_outside\|<path>`, `tools.file_too_large\|<path>`, `tools.invalid_json\|<path>`                                                                   | `Base` + `Sandbox`                              |
| P13 | Đính kèm                    | Người dùng: `attachment_save/read`                                                                         | ghi, đọc                          | Cache `attachments/`                           | Tên = 8 hex băm + tên an toàn (`[A-Za-z0-9._-]`); ≤ 25 MB; chỉ đọc file nằm trong thư mục cache                                                                                                                                                                                                                              | `attachments.empty`, `attachments.too_large`, `attachments.save_failed`                                                                                      | `Sandbox`                                       |
| P14 | Format khi lưu              | Người dùng: `format_code`                                                                                  | chạy prettier                     | Text trong bộ nhớ                              | Chỉ phần mở rộng trong `EXTENSIONS`; đường dẫn chỉ gồm thành phần thường; lỗi → trả nguyên văn                                                                                                                                                                                                                               | `files.format_failed` (chỉ khi task chết)                                                                                                                    | không đổi                                       |

Kiểm TASK-M3 (2026-11-08, ảnh ở `.agents/storage/evidence/permission-modes-m3/`, Playwright trên vite với `invoke` giả; thư mục tạm rỗng):

- Đạt: backend nhận `bypassPermissions` (`cargo test agent`: 53 đạt); chọn Bypass hiện hộp thoại xác nhận, huỷ giữ nguyên chế độ, xác nhận mới đổi; một lượt `claude -p --permission-mode bypassPermissions` (cờ như `claude.rs`, không qua app Tauri) tạo được `hello.txt`, sự kiện khởi tạo báo `permissionMode: bypassPermissions`.
- Đã sửa và kiểm lại (2026-11-08, ảnh `04`–`07` cùng thư mục): `ProjectRow` dựng danh sách chế độ một chỗ (`modeItems`) dùng chung cho menu Cài đặt (compact) và menu Mode (không-compact): 5 mục đúng thứ tự, mô tả ngắn, nhãn Khuyên dùng/Recommended cho Auto, phím 1–5 chọn mục (menu đóng trước, Bypass vẫn qua hộp thoại xác nhận), dấu ✓ ở mục đang chọn. Playwright (mock `invoke`): phím 3 đổi sang Tự sửa file; phím 5 hiện hộp thoại, Hủy giữ nguyên; bấm mục 5 rồi xác nhận mới đổi sang Bỏ qua quyền.
- Chưa chạy: lượt Bypass qua app Tauri thật (không có GUI trong phiên này).

### 6.3. Sơ đồ kiểm đường dẫn (P1, P2)

Nguồn: `workspace.rs` (`existing_file_with`, `parent_directory`, `write_with`). Thứ tự bước quyết định key lỗi (ví dụ `../.env` → `bad_path`, không phải `denied`).

```mermaid
flowchart TD
    IN["path từ lệnh Tauri"] --> N{"normalise ok?"}
    N -- không --> BP["workspace.bad_path"]
    N -- có --> P1{"policy.refuses(relative)?"}
    P1 -- có --> DN["workspace.denied"]
    P1 -- không --> C{"canonicalize ok, là file?"}
    C -- không --> NF["workspace.not_found"]
    C -- có --> I{"nằm trong root?"}
    I -- không --> BP
    I -- có --> P2{"policy.refuses(đường thật)?"}
    P2 -- có --> DN
    P2 -- không --> OP["thao tác: đọc / băm / ghi nguyên tử"]
    OP --> W{"ghi: băm hiện tại = expected?"}
    W -- không --> CF["workspace.conflict"]
    W -- có --> OK["Written { before, after }"]
```

### 6.4. Struct và trait của lớp quyền

```mermaid
classDiagram
    direction LR
    class PathPolicy {
        <<interface>>
        +refuses(relative) bool
    }
    class Guarded
    class Unguarded
    class Sandbox {
        -root PathBuf
        +open(path) Option~Sandbox~
        +root() Path
        +contains(resolved) bool
        +resolve(path) Option~PathBuf~
        +relative(resolved) String
    }
    class Workspace {
        -sandbox Sandbox
        +open(path) Result
        +access(policy) Access
        +read(path) Result
        +read_for_viewer(path) Result
        +write(path, content, expected) Result
    }
    class Access {
        -workspace Workspace
        -policy PathPolicy
        +read(path) Result
        +current_hash(path) Result
        +write(path, content, expected) Result
        +rename(path, new_name) Result
        +allowed_relative(path) Result
    }
    class PhoneGate {
        -token String
        -phones AtomicUsize
        +has_room() bool
        +admit(stream) Option
        +accepted_prompt(text) Option
    }
    PathPolicy <|.. Guarded
    PathPolicy <|.. Unguarded
    Workspace *-- Sandbox
    Workspace ..> Access : access(policy)
    Access o-- PathPolicy
    Base *-- Sandbox
```

| Mục (file)                                     | Chữ ký                                                                                                                                                                              | Trách nhiệm                                                                                                                 |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| trait `PathPolicy: Sync` (`permission.rs`)     | `fn refuses(&self, relative: &str) -> bool`                                                                                                                                         | Strategy: đường dẫn tương đối nào bị chặn                                                                                   |
| `Guarded`                                      | `pub struct Guarded;` — `refuses` = `crate::workspace::denied`                                                                                                                      | Chính sách cho AI và luồng tự động (thay `denied` truyền tay)                                                               |
| `Unguarded`                                    | `pub struct Unguarded;` — `refuses` = `false`                                                                                                                                       | Chính sách trình xem (thay `nothing_refused`)                                                                               |
| `Sandbox` (`permission.rs`)                    | `#[derive(Debug, Clone)] pub struct Sandbox { root: PathBuf }`                                                                                                                      | Thư mục gốc đã canonicalize                                                                                                 |
| `Sandbox::open`                                | `pub fn open(path: &Path) -> Option<Sandbox>`                                                                                                                                       | `canonicalize` + `is_dir`                                                                                                   |
| `Sandbox::root`                                | `pub fn root(&self) -> &Path`                                                                                                                                                       | Root thật                                                                                                                   |
| `Sandbox::contains`                            | `pub fn contains(&self, resolved: &Path) -> bool`                                                                                                                                   | `resolved.starts_with(root)`                                                                                                |
| `Sandbox::resolve`                             | `pub fn resolve(&self, path: &Path) -> Option<PathBuf>`                                                                                                                             | `canonicalize` rồi `contains`; dùng cho `tools::Base`, `attachments::read`                                                  |
| `Sandbox::relative`                            | `pub fn relative(&self, resolved: &Path) -> String`                                                                                                                                 | Đường tương đối dạng `/` (thay `relative_of`)                                                                               |
| `Workspace` (`workspace.rs`)                   | `#[derive(Debug, Clone)] pub struct Workspace { sandbox: Sandbox }`; `open`, `root`, `tree` giữ chữ ký                                                                              | Workspace = Proxy trên hệ thống file                                                                                        |
| `Workspace::access`                            | `pub fn access<'a>(&'a self, policy: &'a dyn PathPolicy) -> Access<'a>`                                                                                                             | Tạo proxy với chính sách                                                                                                    |
| method cũ giữ chữ ký                           | `read`, `read_for_viewer`, `read_bytes`, `current_hash`, `current_hash_for_viewer`, `write`, `write_for_viewer`, `rename_for_viewer`, `delete`, `existing_path`, `allowed_relative` | Một dòng uỷ quyền cho `access(&Guarded)` / `access(&Unguarded)`; `commands/files.rs`, `git.rs`, `vscode.rs`, test không đổi |
| `Access<'a>`                                   | `pub struct Access<'a> { workspace: &'a Workspace, policy: &'a dyn PathPolicy }`                                                                                                    | Một phiên truy cập theo chính sách                                                                                          |
| `Access::read`                                 | `pub fn read(&self, path: &str) -> Result<String>`                                                                                                                                  | Đọc text (≤ 1 MB, không byte 0, UTF-8)                                                                                      |
| `Access::current_hash`                         | `pub fn current_hash(&self, path: &str) -> Result<Option<String>>`                                                                                                                  | Băm SHA-256 hiện tại; `None` khi chưa có file                                                                               |
| `Access::write`                                | `pub fn write(&self, path: &str, content: &str, expected: Option<&str>) -> Result<Written>`                                                                                         | Ghi nguyên tử (file tạm + rename), giữ quyền file                                                                           |
| `Access::rename`                               | `pub fn rename(&self, path: &str, new_name: &str) -> Result<String>`                                                                                                                | Đổi tên trong cùng thư mục                                                                                                  |
| `Access::allowed_relative`                     | `pub fn allowed_relative(&self, path: &str) -> Result<String>`                                                                                                                      | `normalise` + policy                                                                                                        |
| `Access::existing_file` (riêng)                | `fn existing_file(&self, path: &str) -> Result<PathBuf>`                                                                                                                            | 5 bước của 6.3                                                                                                              |
| `Access::parent_directory` (riêng)             | `fn parent_directory(&self, relative: &str) -> Result<PathBuf>`                                                                                                                     | Thư mục cha thật trong root, qua policy; `parent_directory_with(relative, policy)` khi cần chính sách khác (6.5)            |
| `PhoneGate` (`remote.rs`, riêng)               | `struct PhoneGate { token: String, phones: AtomicUsize }`; `fn new(token: String) -> Self`                                                                                          | Cổng điện thoại, chia sẻ qua `Arc` giữa `serve` và `phone`                                                                  |
| `PhoneGate::has_room`                          | `fn has_room(&self) -> bool`                                                                                                                                                        | `< MAX_PHONES`                                                                                                              |
| `PhoneGate::admit`                             | `async fn admit(&self, stream: TcpStream) -> Option<WebSocketStream<TcpStream>>`                                                                                                    | Bắt tay + tin `auth` trong `AUTH_TIMEOUT`, `tokens_match`, gửi `ready`; sai → đóng, `None`                                  |
| `PhoneGate::joined` / `left`                   | `fn joined(&self) -> usize`; `fn left(&self) -> usize`                                                                                                                              | Đếm máy, giá trị cho `remote-connected` / `remote-disconnected`                                                             |
| `PhoneGate::accepted_prompt`                   | `fn accepted_prompt(text: &str) -> Option<String>`                                                                                                                                  | Chỉ `ClientMessage::Send`, không rỗng, ≤ `MAX_PROMPT_CHARS`                                                                 |
| giữ hàm                                        | `tokens_match`, `parse_message`, `generate_token`                                                                                                                                   | Hàm thuần, test đang dùng                                                                                                   |
| `Responder`, `Decision`, `TurnRegistry`        | xem 4.3                                                                                                                                                                             | P6, P7                                                                                                                      |
| `TurnOptions::validate`, `valid_worktree_name` | xem 4.3                                                                                                                                                                             | P5, P8                                                                                                                      |

### 6.5. Hành vi quyền hiện có phải giữ nguyên (kể cả điểm lạ)

Các điểm dưới đây đọc được từ mã; refactor **không** sửa, chỉ ghi lại. Muốn đổi phải hỏi riêng (mục 7.6).

- `current_hash_with` luôn kiểm thư mục cha bằng `denied`, bất kể chính sách → trình xem đọc được nhưng **không ghi được** file trong `.git/`, `node_modules/`, `vendor/`, `storage/` (bị `workspace.denied`). `Access::current_hash` gọi `parent_directory_with(.., &Guarded)` cố định (test `the_viewer_reads_inside_git_but_never_saves_there`).
- `read_bytes` (media) và `delete` luôn dùng `Guarded`, kể cả khi gọi từ trình xem.
- `rename_for_viewer` kiểm thư mục cha bằng `Unguarded`.
- `MAX_PHONES` được kiểm trước bắt tay nhưng bộ đếm chỉ tăng sau khi xác thực → có thể quá 3 kết nối đang bắt tay cùng lúc.
- Câu từ chối gửi cho CLI khi deny là chuỗi tiếng Việt cố định `"Người dùng từ chối."` (đi vào mô hình AI, không trả về UI).
- `local_commit_message` chỉ dùng môi trường hồ sơ Claude, không thêm khoá API; `inline_ask` thêm cả khoá API.

## 7. Thứ tự và nhóm refactor song song

### 7.1. Điều kiện bắt đầu

**Đã qua (lịch sử)**. Blocker lúc lập kế hoạch: hai việc đang sửa `src-tauri/` (clippy, đổi lỗi sang key i18n) phải xong và được commit trước; sau đó chạy baseline (7.5) trên cây sạch. Refactor không sửa nội dung enum lỗi.

### 7.2. Nhóm file (đã thực hiện)

Mỗi file chỉ thuộc **một** nhóm trong một pha. Phase 0 và Phase 3 làm tuần tự; nhóm A–G làm song song sau Phase 0.

| Pha / nhóm                 | File sở hữu                                                                                                                                                                                                                                                                       | Việc                                                                                                                                           | Phải giữ cho nhóm khác (đến Phase 3)                                                                                        |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| **Phase 0** (1 coder)      | `cli.rs` (mới), `permission.rs` (mới), `lib.rs` (thêm `pub mod cli; pub mod permission;`), `agent.rs` (chỉ thay thân `locate` bằng `pub(crate) use crate::cli::locate;`)                                                                                                          | `CliKind`, `Environment`, `locate`, `command`; `PathPolicy`, `Guarded`, `Unguarded`, `Sandbox`                                                 | —                                                                                                                           |
| **A** agent                | `agent.rs`, `agent/claude.rs` (mới), `agent/codex.rs` (mới), `commands/agent.rs`, `lib.rs` (`manage(TurnRegistry)` thay `Approvals`, `Running`)                                                                                                                                   | `AgentCli`, adapter, `TurnOptions`, `TurnRequest`, `TurnObserver`, `EventFilter`, `Responder`, `Decision`, `TurnRegistry`, `TauriTurnObserver` | `agent::Cli` (+`parse`, `name`), `agent::ask_once`, `agent::split_message`, re-export `agent::locate`, shape `agent::Event` |
| **B** auth                 | `auth.rs`, `auth/claude.rs`, `auth/codex.rs`, `auth/github.rs` (mới), `commands/auth.rs`                                                                                                                                                                                          | `AuthTool`, `SignIn`, 3 impl, `CliKind::auth`                                                                                                  | — (chỉ lệnh `auth_*` dùng)                                                                                                  |
| **C** store                | `profiles.rs`, `usage.rs`, `settings.rs`, `chats.rs` (có thể tách C1 = profiles+usage, C2 = settings+chats)                                                                                                                                                                       | Thay `CLIS`, `CLI_NAMES`, literal, `Cli::parse` bằng `CliKind`                                                                                 | `ProfileStore::{environment(&str, i64), active_environment(&str), active_id(&str)}`, `SettingsStore::get()`                 |
| **D** git                  | `git.rs`, `commands/git.rs`                                                                                                                                                                                                                                                       | `GitRepo`, `valid_worktree_name`                                                                                                               | `git::ensure_worktree(root, base, name)`                                                                                    |
| **E** tools                | `tools.rs`                                                                                                                                                                                                                                                                        | `ToolScanner`, `Base` dùng `Sandbox`                                                                                                           | lệnh `tools_*`                                                                                                              |
| **F** workspace            | `workspace.rs`                                                                                                                                                                                                                                                                    | `Workspace { sandbox }`, `Access`, method cũ uỷ quyền                                                                                          | mọi method `pub` của `Workspace`, `workspace::{denied, normalise, hash}`, hằng `MAX_*`                                      |
| **G** remote + attachments | `remote.rs`, `attachments.rs`                                                                                                                                                                                                                                                     | `PhoneGate`; `attachments::read` dùng `Sandbox`                                                                                                | `remote::Remote::{start, stop}`, `attachments::{save, read}`                                                                |
| **Phase 3** (1 coder)      | `agent.rs` (xoá `Cli`, shim `ask_once`, re-export `locate`), `formatter.rs` (`cli::locate`), `commands/git.rs` + `commands/inline_ask.rs` (`ClaudeAgent::ask_once`, `CliKind::Claude.name()` thay literal `"claude"`), `docs/system/architecture.md` (cập nhật mục 3 theo mã mới) | Dọn shim                                                                                                                                       | —                                                                                                                           |

Không thuộc nhóm nào (không đổi): `main.rs`, `db.rs`, `credentials.rs`, `projects.rs`, `terminal.rs`, `vscode.rs`, `window_buttons.rs`, `commands/{mod, state, files, projects, chat, attachments, terminal, remote}.rs`.

```mermaid
flowchart LR
    P0["Phase 0<br/>cli.rs · permission.rs"] --> A["A agent"] & B["B auth"] & C["C store"] & D["D git"] & E["E tools"] & F["F workspace"] & G["G remote + attachments"]
    A & B & C & D & E & F & G --> P3["Phase 3<br/>dọn shim"]
```

Phụ thuộc giữa nhóm song song chỉ qua API giữ nguyên ở cột cuối, nên không nhóm nào phải chờ nhóm khác. Mỗi nhóm tự biên dịch được trên nền Phase 0.

### 7.3. Bất biến hành vi

- **Thứ tự tham số CLI** (giữ đúng thứ tự cũ của `Cli::args` + `with_add_dirs`), nay do `AgentCli::turn_args` tạo:
    - Claude: `-p --output-format stream-json --verbose --include-partial-messages --append-system-prompt <CHAT_ROLE>` → `[--resume <id>]` → `[--permission-mode <mode>` `[--input-format stream-json --permission-prompt-tool stdio` khi mode = `manual`]`]` → `[--model <m>]` → `[--add-dir <d>]…`.
    - Codex: `exec` → `[--add-dir <d>]…` → `[-m <m>]` → `[resume <id>]` → `--json --skip-git-repo-check` → `-`.
- `Event` giữ nguyên biến thể và serde (`tag = "kind"`, `content = "text"`, lowercase); `Done` luôn là sự kiện cuối, kể cả khi thiếu CLI hoặc spawn lỗi.
- Mọi key lỗi giữ đúng chuỗi (kể cả hậu tố `|<program>`); thứ tự kiểm (model trước mode; `bad_path` trước `denied`…).
- Thứ tự liệt kê: profiles và `auth_status` theo Claude, Codex, Github; thống kê theo Claude, Codex.
- Ngữ nghĩa khoá: khoá registry bị poison → `agent.reply_failed` cho `agent_permission`, `agent.stop_failed` cho `agent_stop`.
- Điểm lạ ở 6.5.

### 7.4. Rủi ro và cách giảm (đã áp dụng)

| Rủi ro                                                           | Ảnh hưởng                          | Giảm thiểu                                                                                                                                                                                                 |
| ---------------------------------------------------------------- | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sai thứ tự tham số khi bỏ `insert(...)`                          | CLI hiểu sai cờ, lượt chat hỏng    | Giữ nguyên các test `resume_arguments_differ_per_cli`, `model_goes_to_the_flag_of_each_cli`, `extra_projects_become_add_dir_flags`, `permission_mode_is_a_claude_flag_only` (chỉ đổi cách gọi, giữ assert) |
| `CliKind::parse` nhận `github` ở chỗ trước chỉ nhận claude/codex | Lưu lượt/thống kê cho `github`     | Store dùng `parse_agent`; review grep                                                                                                                                                                      |
| Đổi kiểu `State<Approvals>` / `State<Running>`                   | Lệnh panic khi state chưa `manage` | Nhóm A sửa `lib.rs` cùng lượt; không đổi tham số JS                                                                                                                                                        |
| Chuyển test giữa file làm mất test                               | Giảm độ phủ                        | Giữ tên test; so số test với baseline                                                                                                                                                                      |
| `Access` đổi chính sách ở `current_hash`                         | Trình xem ghi được vào `.git/`     | 6.5 + test `state.rs`/`workspace.rs` hiện có                                                                                                                                                               |
| Xung đột với coder clippy/i18n                                   | Đè thay đổi                        | Blocker 7.1                                                                                                                                                                                                |
| `dyn Trait` không `Sync`                                         | Không biên dịch khi đưa vào thread | Bound `Sync` trên trait                                                                                                                                                                                    |

### 7.5. Kiểm chứng

Đã chạy ngày 2026-11-07 sau Phase 3 (kết quả ở cuối mục này). Lệnh:

```sh
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml --lib -- --skip terminal::tests::a_shell_runs_in_a_pseudo_terminal
git diff --stat -- src/ src-tauri/Cargo.toml   # phải rỗng
```

- Kết quả chạy lại 2026-11-07: `cargo fmt --check` sạch; `cargo clippy --all-targets -- -D warnings` sạch; `cargo test --lib` (bỏ test terminal): 179 qua, 1 rớt là `workspace::tests::binary_files_are_read_as_bytes_but_not_as_text` (rớt y hệt ở HEAD `0deadb8`, có sẵn: `../logo.png` trả `BadPath` thay vì `Denied`; không thuộc refactor). Số test lớn hơn lần chạy trước (153) vì cây làm việc còn việc khác của người dùng thêm test. Grep `Provider::`, `CLI_NAMES`, `CLIS`, `agent::Cli` trong `src-tauri/src` rỗng; `== "claude" | "codex"` chỉ còn ở `context.rs` (mã mới ngoài refactor, chưa thuộc lớp `CliKind`). `git diff --stat -- src/` không rỗng do việc frontend riêng của người dùng; `src-tauri/Cargo.toml` chỉ khác ở mục `[profile.dev]` (chưa commit, có sẵn), không có dependency mới. Số lệnh Tauri vẫn 62.
- Baseline: test terminal treo nên bỏ qua; `workspace::tests::binary_files_are_read_as_bytes_but_not_as_text` rớt sẵn (mục 13).
- Contract: `generate_handler!` trong `lib.rs` không đổi; so chữ ký các hàm `#[tauri::command]` trước/sau (`git diff` từng hàm).
- Grep chấp nhận R1/R2: không còn `Provider::`, `CLI_NAMES`, `CLIS`, `matches!(… "claude" | "codex")` ngoài `cli.rs`.
- CI (`.github/workflows/build.yml`) đã chạy fmt, clippy `-D warnings`, `cargo test` trên macOS.
- Test bổ sung đã có trong mã: `codex_arguments_follow_the_documented_order`, `the_viewer_reads_inside_git_but_never_saves_there`, `only_a_send_with_a_usable_prompt_is_accepted`, `the_gate_holds_at_most_three_phones`, `a_started_turn_has_a_responder_and_a_pid_once_spawned`.

### 7.6. Quyết định đã chốt (câu hỏi mở của bản đề xuất)

1. Blocker clippy/i18n: không chờ commit; refactor làm trên cây đang có (7.1).
2. `Approvals` + `Running` đã gộp thành `TurnRegistry` (`lib.rs` chỉ `manage` một kiểu, tham số JS các lệnh không đổi).
3. Các điểm lạ ở 6.5 giữ nguyên, chưa sửa; muốn đổi phải làm ở việc riêng.
4. `GitRepo` đã làm (ưu tiên thấp nhất).
