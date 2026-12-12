# Kiến trúc Codexis IDE

Tài liệu tóm tắt cấu trúc, luồng dữ liệu và cơ sở dữ liệu của Codexis IDE. Mọi sơ đồ vẽ từ mã nguồn hiện có; chỗ nào là suy luận được ghi rõ ở mục [Giả định và giới hạn](#giả-định-và-giới-hạn).

- **Trạng thái**: Đã đối chiếu lại với mã nguồn ngày 2026-11-06 (kể cả thay đổi chưa commit: `format_code`, `github_profile`, khoá lỗi i18n, cài đặt ngôn ngữ/giao diện), chưa đối chiếu bằng chạy app. Mục 4–7 là thiết kế refactor OOP **đã triển khai** và kiểm chứng bằng fmt, clippy, test ngày 2026-11-07 (7.5).
- **Nguồn**: `lib.rs`, `commands/*`, `db.rs`, `chats.rs`, `projects.rs`, `profiles.rs`, `usage.rs`, `credentials.rs`, `settings.rs`, `remote.rs`, `agent.rs`, `git.rs`, `workspace.rs`, `formatter.rs`, `tools.rs`, `window_buttons.rs`, `src/lib/*.ts`, `src/hooks/*`, `src/components/*`.
- **Nguyên tắc**: tính năng viết ở backend Rust; frontend chỉ vẽ giao diện và gọi lệnh Tauri qua `src/lib/`. Các CLI được điều khiển hiện chỉ có `claude` và `codex` (`cli::CliKind`); `gemini` mới nằm trong kế hoạch.

## 1. Tổng quan

Codexis IDE là IDE desktop độc lập (Tauri 2 + Rust, UI React 19): soạn code, xem thay đổi git, terminal thật và khung chat điều khiển các CLI AI `claude` và `codex`. Dữ liệu nằm trên máy người dùng; điện thoại chỉ điều khiển từ xa qua WebSocket.

| Lớp       | Công nghệ                                          | Vai trò                                   |
| --------- | -------------------------------------------------- | ----------------------------------------- |
| UI        | React 19, Vite 8, Tailwind 4, Monaco, xterm, Radix | Hiển thị, soạn thảo, chat                 |
| Cầu nối   | Tauri `invoke` / `emit`, lớp `src/lib/*.ts`        | Gọi lệnh Rust, nhận sự kiện               |
| Lõi       | Rust (`src-tauri/src`)                             | Workspace, git, PTY, agent, lưu trữ       |
| Lưu trữ   | SQLite (`codexis.db`, thư mục dữ liệu app)         | Dự án, chat, tài khoản, thống kê, cài đặt |
| Bên ngoài | CLI `claude`, `codex`, `git`, VS Code              | Chạy AI, git, mở trong VS Code            |

Toàn bộ hệ thống nhìn từ trên xuống, và tài liệu nào mô tả phần nào:

```mermaid
flowchart TD
    USER["Người dùng<br/>desktop · điện thoại từ xa"] --> FE
    subgraph FE["Frontend (src/) · docs/design/"]
        direction LR
        SHELL["shell · chat · code-viewer"] --> DS["Design system<br/>ui · form/field · i18n vi/en"]
    end
    FE -- "invoke / listen" --> BRIDGE["Cầu nối src/lib<br/>ide*.ts · api.ts · invoke.ts"]
    BRIDGE --> BE
    subgraph BE["Backend Rust (src-tauri/src) · mục 3–9"]
        direction LR
        CMDS["commands/*<br/>62 lệnh Tauri"] --> DOMAIN["workspace · git · agent<br/>terminal · remote · formatter"]
        DOMAIN --> STORES["projects · chats · profiles<br/>usage · settings · credentials"]
    end
    STORES --> DB[("SQLite codexis.db · mục 10")]
    DOMAIN --> EXT["CLI claude · codex · git · prettier · VS Code"]
    BE -. "Quyền và ranh giới an toàn · mục 6, 11" .- SEC["Sandbox · root đã lưu · token điện thoại · bí mật không trả ra"]
```

- **Frontend** (`src/`): chỉ vẽ giao diện và gọi lệnh; design system ở `docs/design/`.
- **Backend** (`src-tauri/src`): mọi tính năng; lỗi trả về là key cố định, frontend dịch.
- **Dữ liệu**: một file SQLite trên máy, nội dung chat tách khỏi thống kê.
- **Bên ngoài**: các CLI và công cụ được gọi như tiến trình con, không bao giờ lộ mật khẩu hay token.

## 2. Sơ đồ hệ thống

```mermaid
flowchart LR
    subgraph Desktop["Máy tính (Tauri app)"]
        direction TB
        UI["React UI<br/>sidebar · chat · editor · terminal"]
        API["src/lib/*.ts<br/>invoke · listen"]
        subgraph Core["Rust core"]
            CMD["commands/*<br/>62 lệnh Tauri"]
            WS["workspace<br/>sandbox đường dẫn"]
            FMT["formatter<br/>Prettier khi lưu"]
            GIT["git"]
            AGT["agent<br/>chạy CLI AI"]
            PTY["terminal<br/>PTY"]
            REM["remote<br/>WebSocket"]
            STORE["projects · chats · profiles<br/>usage · settings · credentials"]
        end
        DB[("rynox.db<br/>SQLite")]
        UI --> API --> CMD
        CMD --> WS & FMT & GIT & AGT & PTY & REM & STORE
        STORE --> DB
        AGT -. "agent-event" .-> UI
        REM -. "remote-send" .-> UI
    end

    CLI["claude / codex<br/>CLI"]
    PRET["prettier<br/>của dự án"]
    GITBIN["git"]
    VSC["VS Code"]
    PHONE["Điện thoại<br/>cùng Wi-Fi hoặc VPN"]

    AGT --> CLI
    FMT --> PRET
    GIT --> GITBIN
    CMD --> VSC
    PHONE <-- "ws + token" --> REM
```

## 3. Cấu trúc mã

### Backend: `src-tauri/src`

```mermaid
flowchart TD
    lib["lib.rs<br/>khai báo module · generate_handler"] --> commands
    subgraph commands["commands/ (theo nhóm việc)"]
        state["state.rs<br/>AppState · khoá dùng chung"]
        files["files.rs"]
        projects_c["projects.rs"]
        git_c["git.rs"]
        agent_c["agent.rs<br/>agent_send · TurnRegistry · worktree"]
        chat_c["chat.rs"]
        att["attachments.rs"]
        term_c["terminal.rs"]
        rem_c["remote.rs"]
        auth_c["auth.rs"]
        ask["inline_ask.rs"]
    end
    lib --> direct["Lệnh đăng ký thẳng ở lib.rs<br/>profiles · credentials · usage<br/>settings · tools · window_buttons"]
    files --> workspace["workspace.rs"] & formatter["formatter.rs"]
    git_c --> git["git.rs"]
    agent_c --> agent["agent.rs<br/>agent/claude.rs · agent/codex.rs"] & git
    ask --> agent
    git_c --> agent
    chat_c --> chats["chats.rs"]
    projects_c --> projects["projects.rs"]
    term_c --> terminal["terminal.rs"]
    rem_c --> remote["remote.rs"]
    auth_c --> auth["auth.rs<br/>auth/claude.rs · codex.rs · github.rs"]
    auth_c --> profiles["profiles.rs"]
    agent & auth & formatter --> cli["cli.rs<br/>CliKind · locate · command"]
    att --> attachments["attachments.rs"]
    workspace & direct & attachments --> permission["permission.rs<br/>PathPolicy · Sandbox"]
    profiles & chats & usage["usage.rs"] & settings["settings.rs"] --> cli
    chats & projects & auth_c --> db["db.rs"]
    direct --> profiles & credentials["credentials.rs"] & usage & settings & tools["tools.rs"] & wb["window_buttons.rs"]
    files --> vscode["vscode.rs"]
    subgraph outside["Ngoài refactor OOP (thêm sau, chưa nối đủ)"]
        context["context.rs<br/>ContextUsage"]
        background["background.rs<br/>BackgroundTasks"]
        plan["plan.rs"]
        project_data["project_data.rs"]
    end
    context --> cli
```

Trạng thái dùng chung được `lib.rs` đăng ký bằng `app.manage`: `AppState` (dự án và chat), `Terminals`, `TurnRegistry` (`commands/agent.rs`: mỗi lượt đang chạy giữ `Responder` cho câu hỏi quyền của CLI và pid để dừng lượt), `Remote`. Các store khác (`CredentialStore`, `ProfileStore`, `UsageStore`, `SettingsStore`) do `setup` của từng module đăng ký.

| Nhóm lệnh                               | Module                                                            | Lệnh                                                                                                  |
| --------------------------------------- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Workspace và file                       | `commands/files.rs`                                               | `workspace_info/tree/read/read_media/write/rename`, `local_put_file`, `format_code`, `open_in_vscode` |
| Dự án                                   | `commands/projects.rs`                                            | `projects_list/add/remove/select`                                                                     |
| Git                                     | `commands/git.rs`                                                 | `local_changes/branches/head/discard/commit/commit_message`                                           |
| Chat AI                                 | `commands/agent.rs`, `inline_ask.rs`, `chat.rs`, `attachments.rs` | `agent_send/permission/stop`, `inline_ask`, `chat_*`, `attachment_save/read`                          |
| Terminal và điện thoại                  | `commands/terminal.rs`, `remote.rs`                               | `terminal_open/write/resize/close`, `remote_start/stop`                                               |
| Đăng nhập                               | `commands/auth.rs`                                                | `auth_status`, `auth_status_profile`, `auth_login/logout`, `claude_usage_profile`, `github_profile`   |
| Hồ sơ, khoá, thống kê, cài đặt, công cụ | đăng ký thẳng ở `lib.rs`                                          | `profile*`, `credential_*`, `usage_*`, `settings_get/save`, `tools_*`, `window_buttons_visible`       |

Quy ước: tên và shape (tham số, kiểu trả về) của lệnh Tauri được giữ ổn định; đổi phía Rust thì đổi `src/lib/*.ts` tương ứng.

### Frontend: `src`

```mermaid
flowchart TD
    app["app.tsx · main.tsx"] --> hooks["hooks/<br/>use-workspace · use-auth-status<br/>use-pane-state · use-resizable-width"]
    app --> shell["components/shell<br/>sidebar · chat-panel · settings · dialogs-host"]
    shell --> chat["shell/chat<br/>use-agent-turns · turn-view · message-list"]
    shell --> viewer["components/code-viewer<br/>tab · cây file · Monaco · panel thay đổi"]
    shell --> ui["components/ui · form/field<br/>Radix · Field"]
    chat & viewer & hooks --> lib["lib/<br/>ide.ts · ide-auth/settings/usage/tools/profiles/credentials<br/>api.ts · invoke.ts"]
    lib --> tauri["Tauri invoke / listen"]
```

- `app.tsx`: ghép hook và component; `hooks/use-workspace.ts` giữ trạng thái dự án, pane, cuộc chat.
- `components/shell/`: thanh bên, khung chat, hộp thoại (cài đặt, thống kê, kết nối điện thoại, dự án mới) tải chậm qua `dialogs-host.tsx`; `chat/` chứa hook và component của khung chat; card file AI đã sửa ở `changed-files-card.tsx`.
- `components/code-viewer/`: tab, cây file, editor (Monaco), panel thay đổi.
- `components/form/field/`: bộ Field dùng cho mọi ô nhập; `components/ui/`: Radix.
- `lib/`: lớp gọi backend, nơi duy nhất nên đổi khi đổi cách gọi backend. `ide.ts` và `ide-*.ts` bọc từng nhóm lệnh; `api.ts` giả lập API cũ của web (`/ai-chat/local/*`) bằng lệnh Tauri; `invoke.ts` bọc `invoke` và dịch lỗi (backend trả key cố định, frontend dịch bằng i18n vi/en ở `lib/i18n`).
- Frontend nghe sự kiện từ backend: `agent-event` (lượt chat), `terminal-data`, `terminal-exit`, `remote-send`, `remote-connected`, `remote-disconnected`.

## 4. Thiết kế OOP (đã triển khai)

[Thiết kế OOP, design pattern, quyền và các nhóm refactor (mục 4–7)](./architecture-backend-design.md).

## 8. Luồng chính

### 8.1. Một lượt chat AI

```mermaid
sequenceDiagram
    actor U as Người dùng
    participant C as ChatPanel
    participant R as agent_send (Rust)
    participant G as git
    participant P as CLI claude/codex
    participant D as SQLite

    U->>C: gửi tin nhắn
    C->>D: chat_save_turn (lưu ngay)
    C->>R: agent_send(cli, prompt, session, root, extraRoots, worktree)
    R->>R: workspace_for(root): chỉ dự án đã lưu
    opt chế độ Worktree
        R->>G: worktree add -b codexis/c‹id› (mỗi dự án)
    end
    R->>P: chạy trong thư mục dự án, prompt qua stdin, --add-dir cho dự án thêm
    loop luồng kết quả
        P-->>R: dòng JSON
        R-->>C: sự kiện agent-event (delta, text, tool, lỗi)
    end
    R-->>C: Done
    C->>D: lưu lượt đã xong
    C->>D: usage_record (độ dài, không lưu nội dung)
```

### 8.1b. Lưu file và format

```mermaid
sequenceDiagram
    participant V as code-viewer (use-file-session)
    participant A as api.ts
    participant F as format_code (Rust)
    participant P as prettier
    participant W as local_put_file

    V->>A: POST /ai-chat/local/format
    A->>F: format_code(root, path, content)
    F->>P: prettier --stdin-filepath (ưu tiên node_modules/.bin của dự án)
    P-->>F: text đã format
    Note over F: thiếu prettier, loại file không hỗ trợ<br/>hoặc lỗi cú pháp: trả nguyên văn
    F-->>V: text
    V->>A: PUT /ai-chat/local/file
    A->>W: local_put_file(root, path, content)
```

### 8.2. Điều khiển từ điện thoại

```mermaid
sequenceDiagram
    actor U as Người dùng
    participant D as Hộp thoại QR (desktop)
    participant S as remote.rs (WebSocket)
    participant M as Điện thoại
    participant C as ChatPanel

    U->>D: mở "Kết nối điện thoại"
    D->>S: remote_start
    S-->>D: host, port, token → vẽ QR
    M->>D: quét QR
    M->>S: ws connect + {"type":"auth","token"} (trong 5 giây)
    S-->>M: {"type":"ready"}
    M->>S: {"type":"send","prompt"}
    S-->>C: sự kiện remote-send (chỉ khi chat rảnh)
    C->>C: xử lý như người dùng tự gửi
    S-->>M: mọi agent-event của chat
    U->>D: đóng hộp thoại → remote_stop, token hết hiệu lực
```

### 8.3. Đăng nhập CLI và nhiều tài khoản

Codexis không bao giờ thấy mật khẩu hay token: đăng nhập chạy luồng đăng nhập của chính CLI, rồi đọc trạng thái lại từ CLI. Mỗi tài khoản phụ là một thư mục hồ sơ riêng, CLI được trỏ tới đó bằng biến môi trường (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `GH_CONFIG_DIR`).

```mermaid
sequenceDiagram
    actor U as Người dùng
    participant UI as Cài đặt → Kết nối
    participant A as auth.rs
    participant PR as profiles.rs
    participant CLI as claude / codex / gh
    participant B as Trình duyệt

    U->>UI: Thêm mới tài khoản
    UI->>PR: profile_add(cli, tên)
    PR-->>UI: hồ sơ mới (thư mục riêng)
    U->>UI: Đăng nhập
    UI->>A: auth_login(provider, profile)
    A->>CLI: chạy lệnh login với biến môi trường của hồ sơ
    CLI->>B: mở trang đăng nhập
    opt GitHub
        CLI-->>A: mã một lần
        A-->>UI: hiện mã để nhập trên github.com/login/device
    end
    loop thăm dò trạng thái
        UI->>A: auth_status_profile
        A->>CLI: status (đọc email, đã đăng nhập chưa)
        CLI-->>UI: loggedIn, account
    end
    U->>UI: Chọn tài khoản đang dùng
    UI->>PR: profile_select → active_profiles
```

### 8.4. Terminal

Mỗi terminal là một shell thật chạy trong pseudo-terminal (PTY) tại thư mục dự án.

```mermaid
sequenceDiagram
    participant X as xterm (UI)
    participant T as terminal.rs
    participant S as Shell (PTY)

    X->>T: terminal_open(id, cột, hàng, root)
    T->>S: mở PTY, chạy shell trong thư mục dự án
    loop đọc đầu ra (khối 8 KB)
        S-->>T: byte đầu ra
        T-->>X: sự kiện terminal-data {id, data}
    end
    X->>T: terminal_write(id, phím gõ)
    T->>S: ghi vào PTY
    X->>T: terminal_resize(id, cột, hàng)
    T->>S: đổi kích thước PTY
    S-->>T: shell kết thúc
    T-->>X: sự kiện báo shell đã đóng
    X->>T: terminal_close(id)
```

### 8.5. Skill, agent, MCP, rule và hook (chỉ đọc)

`tools.rs` chỉ liệt kê cấu hình có trên máy, không ghi gì. Bí mật (giá trị env, header, token, tham số, query URL) không bao giờ được trả về.

```mermaid
flowchart LR
    subgraph Nguon["Nguồn cấu hình"]
        P["Thư mục dự án"]
        H["Thư mục home"]
    end
    subgraph Doc["tools.rs (chỉ đọc)"]
        G["Giới hạn kích thước file<br/>symlink chỉ đi trong thư mục gốc"]
        L["tools_skills · tools_agents · tools_mcp<br/>tools_rules · tools_hooks"]
    end
    P --> G
    H --> G
    G --> L
    L --> UI["Cài đặt: Skill · Agent · MCP · Rules · Hook"]
    L --> CH["Gợi ý / và @ trong khung chat"]
```

### 8.2b. Side chat ("Hỏi nhanh") và ranh giới `runId` `side-`

Side chat là khung hỏi nhanh chỉ đọc cạnh chat chính, **không thêm lệnh Tauri**: dùng lại `agent_send`/`agent_stop` và sự kiện `agent-event`. Chi tiết, tiêu chí và kết quả kiểm: [side-chat.md](./side-chat.md). Tên hiển thị là "Hỏi nhanh"/"Quick ask" (khoá i18n `side_chat.*`).

```mermaid
sequenceDiagram
    actor U as Người dùng
    participant SC as SideChatDock + use-side-chat.ts
    participant A as agent_send (Rust)
    participant P as CLI claude
    participant M as use-agent-turns (chat chính)
    participant R as remote.rs

    U->>SC: hỏi (Cmd/Ctrl+dấu chấm phẩy mở khung)
    SC->>A: agent_send(runId "side-<uuid>", cli claude, mode plan, session của tab, worktree null)
    A->>P: chạy trong thư mục dự án
    P-->>A: dòng JSON
    A-->>SC: agent-event {runId side-…}
    A-->>M: cùng sự kiện, bỏ qua (runId không thuộc runs của hook chính)
    A-->>R: cùng sự kiện, event_message trả None (không tới điện thoại)
    SC->>SC: giữ session id theo tab, không chat_save_turn, không ghi DB
```

Ranh giới `runId`:

| Tiền tố              | Chủ                                    | Ai xử lý sự kiện                                                                                                                          |
| -------------------- | -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `run-…` (chat chính) | `use-agent-turns.ts`                   | hook chính (lọc theo `runs`); `remote.rs` phát cho điện thoại                                                                             |
| `side-…` (side chat) | `use-side-chat.ts` (map `runId` → tab) | chỉ hook side chat; `remote.rs::event_message` lọc theo hằng `SIDE_RUN_PREFIX = "side-"` (khớp tiền tố chính xác trên `runId` kiểu chuỗi) |

Giữ nguyên: danh sách cuộc chat, `chat_save_turn`, `usage` không bị side chat đụng tới (trạng thái chỉ nằm trong bộ nhớ React, đóng app là mất). Hiện chỉ Claude (`--permission-mode plan`); `agent/codex.rs::turn_args` chưa có cờ chỉ đọc nên side chat không gửi `codex`.

### 8.2c. Ngăn Plan: `Event::Plan`, `plan_load` và dữ liệu theo dự án

Chi tiết, tiêu chí và trạng thái kiểm: [plan-pane.md](./plan-pane.md). Chế độ `plan` của Claude chạy `--input-format stream-json --permission-prompt-tool stdio` (có `Responder`); side chat vẫn chỉ đọc, không stdio.

```mermaid
sequenceDiagram
    participant P as CLI claude
    participant A as agent/claude.rs parse_line
    participant O as commands/agent.rs (observer)
    participant D as app_data_dir/projects/(khoá dự án)
    participant C as use-agent-turns / use-chat-session

    P-->>A: control_request can_use_tool ExitPlanMode {plan}
    A-->>O: Event::Plan (kind text, markdown) rồi Event::Permission
    O-->>C: agent-event kind=plan
    O->>D: PlanStore.record: plans/#lt;session#gt;.json, RunLog: logs/#lt;ngày#gt;.log
    C->>O: plan_load(session, root) khi mở chat cũ
    O->>D: đọc plans/#lt;session#gt;.json
```

- `Event::Plan(String)`: JSON camelCase `{"kind":"text","markdown":...}` (dạng `todos` có trong `plan.rs` nhưng không được phát, P2 hoãn); chỉ lấy từ `control_request`, không từ dòng `assistant`; không mang `planFilePath`.
- `plan_load(root, session) -> Option<String>`: lệnh Tauri trong `commands/plan.rs`, qua `workspace_for(root)`, đọc `PlanStore` của dự án.
- Lưu theo dự án: `project_data.rs` (`ProjectData::dir/read/write_atomic/append_line`) tạo `projects/<khoá-dự-án>/` trong `app_data_dir`, chặn `..` và symlink; `plans/store.rs` ghi `plans/<session>.json`; `run_log.rs` ghi `logs/<yyyy-mm-dd>.log` (chỉ `Start`, `Tool`, `Error`, `End`; 14 ngày, 5 MB mỗi tệp). Lỗi ghi bị bỏ qua, không làm hỏng lượt. Thư mục dự án của người dùng chỉ nhận plan khi bật `save_plans_to_project` (mặc định tắt).

## 9. Bộ sơ đồ bổ sung

Vẽ từ mã hiện có (không phải thiết kế đề xuất), trừ khi ghi khác. Class Diagram ở mục 4.2 và 6.4; sequence ở mục 8; ERD ở mục 10 và `database.md`; Authentication Flow ở mục 8.3.

### 9.1. Use Case Diagram

Tác nhân và chức năng, gom từ 62 lệnh Tauri trong `lib.rs` và hai sự kiện của điện thoại. Mermaid không có ký hiệu use case riêng nên dùng flowchart: hình tròn dẹt là use case. Nguồn: `lib.rs`, `commands/*`, `remote.rs`, `auth.rs`, `agent.rs`.

```mermaid
flowchart LR
    DU(("Người dùng<br/>desktop"))
    PU(("Người dùng<br/>điện thoại"))
    AI(("CLI claude / codex"))
    GH(("CLI gh"))
    subgraph IDE["Codexis IDE"]
        UC1(["Quản lý dự án<br/>projects_*"])
        UC2(["Duyệt, đọc, sửa, đổi tên file<br/>workspace_*, local_put_file"])
        UC3(["Format khi lưu<br/>format_code"])
        UC4(["Mở trong VS Code<br/>open_in_vscode"])
        UC5(["Xem thay đổi, bỏ, commit<br/>local_changes/head/discard/commit/branches"])
        UC6(["AI viết commit message<br/>local_commit_message"])
        UC7(["Chat với AI<br/>agent_send, chat_*"])
        UC8(["Trả lời câu hỏi quyền<br/>agent_permission"])
        UC9(["Dừng lượt<br/>agent_stop"])
        UC10(["Hỏi về đoạn code<br/>inline_ask"])
        UC11(["Đính kèm file<br/>attachment_save/read"])
        UC12(["Terminal<br/>terminal_*"])
        UC13(["Kết nối điện thoại<br/>remote_start/stop"])
        UC14(["Đăng nhập / đăng xuất CLI<br/>auth_*, github_profile, claude_usage_profile"])
        UC15(["Nhiều tài khoản<br/>profile_*"])
        UC16(["Khoá API<br/>credential_*"])
        UC17(["Thống kê dùng<br/>usage_*"])
        UC18(["Cài đặt<br/>settings_get/save"])
        UC19(["Xem skill, agent, MCP, rule, hook<br/>tools_*"])
        UC20(["Nút cửa sổ<br/>window_buttons_visible"])
        UC21(["Gửi prompt từ xa<br/>tin send → remote-send"])
        UC22(["Xem tiến trình chat<br/>agent-event"])
    end
    DU --- UC1 & UC2 & UC3 & UC4 & UC5 & UC6 & UC7 & UC8 & UC9 & UC10 & UC11 & UC12 & UC13 & UC14 & UC15 & UC16 & UC17 & UC18 & UC19 & UC20
    PU --- UC21 & UC22
    UC7 & UC6 & UC10 --- AI
    UC8 --- AI
    UC14 --- AI
    UC14 --- GH
```

### 9.2. DFD cấp 0 (ngữ cảnh)

Toàn bộ app là một tiến trình; mũi tên ghi dữ liệu đi qua. Nguồn: `lib.rs`, `db.rs`, `agent.rs`, `remote.rs`, `auth.rs`, `formatter.rs`, `vscode.rs`, `commands/attachments.rs`.

```mermaid
flowchart LR
    DU["Người dùng desktop"]
    PH["Điện thoại"]
    CLI["CLI claude / codex / gh"]
    GITX["git"]
    PRET["prettier"]
    VSC["VS Code"]
    GHA["avatars.githubusercontent.com"]
    SYS(("0. Codexis IDE"))
    DB[("D1 rynox.db")]
    FS[("D2 File dự án")]
    APP[("D3 Dữ liệu app<br/>profiles/, worktrees/")]
    CACHE[("D4 Cache attachments/")]
    DU -- "prompt, file, lệnh, cài đặt" --> SYS
    SYS -- "câu trả lời, sự kiện, nội dung file" --> DU
    PH -- "token, prompt" --> SYS
    SYS -- "agent-event JSON" --> PH
    SYS -- "prompt qua stdin, tham số, biến môi trường hồ sơ, khoá API" --> CLI
    CLI -- "dòng JSON, trạng thái đăng nhập, mã thiết bị" --> SYS
    SYS -- "lệnh status/diff/commit/worktree" --> GITX
    GITX -- "danh sách thay đổi, nội dung HEAD" --> SYS
    SYS -- "text file qua stdin" --> PRET
    PRET -- "text đã format" --> SYS
    SYS -- "đường dẫn, dòng" --> VSC
    SYS -- "URL avatar (curl)" --> GHA
    GHA -- "ảnh" --> SYS
    SYS <-- "dự án, chat, hồ sơ, thống kê, cài đặt, khoá" --> DB
    SYS <-- "đọc / ghi file" --> FS
    SYS <-- "thư mục hồ sơ, worktree" --> APP
    SYS <-- "byte đính kèm" --> CACHE
```

### 9.3. DFD cấp 1

Tách tiến trình 0 thành các tiến trình con theo module. Nguồn: như 9.2 và `commands/*`, `terminal.rs`, `git.rs`, `workspace.rs`.

```mermaid
flowchart TB
    DU["Người dùng"]
    PH["Điện thoại"]
    CLI["CLI claude / codex / gh"]
    GITX["git"]
    P1["1. UI React<br/>src/lib invoke · listen"]
    P2["2. commands/*<br/>kiểm tham số, root"]
    P3["3. workspace<br/>sandbox file"]
    P4["4. git"]
    P5["5. agent<br/>lượt chat"]
    P6["6. terminal<br/>PTY"]
    P7["7. remote<br/>WebSocket"]
    P8["8. auth · profiles · credentials"]
    P9["9. store<br/>chats · projects · usage · settings"]
    DB[("D1 rynox.db")]
    FS[("D2 File dự án")]
    APP[("D3 profiles/ · worktrees/")]
    DU -- "thao tác" --> P1
    P1 -- "invoke(tham số)" --> P2
    P2 -- "kết quả / key lỗi" --> P1
    P2 -- "path, content, expected hash" --> P3
    P3 <-- "byte file" --> FS
    P2 -- "workspace" --> P4
    P4 -- "lệnh git" --> GITX
    P4 <-- "worktree" --> APP
    P2 -- "cli, prompt, session, model, mode, roots" --> P5
    P8 -- "biến môi trường hồ sơ, khoá API" --> P5
    P5 -- "stdin prompt / trả lời quyền" --> CLI
    CLI -- "dòng JSON" --> P5
    P5 -- "agent-event" --> P1
    P5 -- "agent-event" --> P7
    P2 -- "id, phím gõ, kích thước" --> P6
    P6 -- "terminal-data, terminal-exit" --> P1
    PH -- "auth token, send prompt" --> P7
    P7 -- "remote-send prompt" --> P1
    P7 -- "agent-event JSON" --> PH
    P2 -- "provider, profile" --> P8
    P8 -- "status/login/logout" --> CLI
    P8 <-- "hồ sơ, khoá" --> DB
    P8 <-- "thư mục hồ sơ" --> APP
    P2 -- "lượt chat, dự án, thống kê, cài đặt" --> P9
    P9 <--> DB
```

### 9.4. Activity Diagram: lượt chat AI

Gồm hỏi quyền, worktree, dừng lượt và chuyển tài khoản/AI khi chạm giới hạn. Nguồn: `src/components/shell/chat/use-agent-turns.ts` (`startTurn`, `nextAccount`, `failover`, `stopTurns`), `commands/agent.rs`, `agent.rs` (`TurnRequest::run`), `agent/claude.rs`.

```mermaid
flowchart TD
    S([Gửi tin]) --> B{"Đang có lượt chạy?"}
    B -- có --> X([Bỏ qua])
    B -- không --> T["Tạo lượt, chat_save_turn ngay,<br/>chụp danh sách thay đổi git"]
    T --> SEND["agent_send"]
    SEND --> V{"cli, model, mode hợp lệ?<br/>root, extra_roots đã lưu?"}
    V -- không --> E1["Lỗi key → lượt lỗi,<br/>lưu, usage_record"] --> END1([Kết thúc])
    V -- có --> W{"Bật worktree?"}
    W -- có --> WT["ensure_worktree codexis/c‹id›"]
    WT --> WOK{"Tạo được?"}
    WOK -- không --> E1
    WOK -- có --> ENV
    W -- không --> ENV["Ghép môi trường: khoá API (Claude),<br/>agent team, hồ sơ đang chọn"]
    ENV --> ASKM{"Claude và mode = manual?"}
    ASKM -- có --> REG["Đăng ký responder"]
    ASKM -- không --> SP
    REG --> SP["Spawn CLI, prompt qua stdin"]
    SP --> SOK{"Tìm thấy và chạy được CLI?"}
    SOK -- không --> EV2["Event Error + Done"]
    SOK -- có --> LOOP["Đọc dòng JSON → agent-event"]
    LOOP --> K{"Loại sự kiện"}
    K -- "permission" --> Q["Hiện câu hỏi"] --> ANS{"Người dùng"}
    ANS -- "allow" --> AL["agent_permission allow + input"] --> LOOP
    ANS -- "deny" --> DE["agent_permission deny"] --> LOOP
    K -- "delta / text / tool" --> LOOP
    K -- "Ctrl+C" --> STOP["agent_stop → kill pid"] --> DONE
    K -- "CLI thoát" --> DONE["Event Done"]
    EV2 --> DONE
    DONE --> SAVE["Lưu lượt, usage_record,<br/>tính file đã đổi"]
    SAVE --> LIM{"Chạm giới hạn?"}
    LIM -- không --> END2([Kết thúc])
    LIM -- có --> ACC{"Còn tài khoản cùng AI<br/>đã đăng nhập, chưa chạm giới hạn?"}
    ACC -- có --> SEL["profile_select, bỏ session"] --> T
    ACC -- không --> FB{"Bật fallback và còn AI<br/>trong thứ tự chưa thử?"}
    FB -- có --> NEXT["Đổi CLI"] --> T
    FB -- không --> ALL["Ghi lỗi 'đã thử mọi AI'"] --> END2
```

### 9.5. Activity Diagram: lưu file có format

Nguồn: `src/components/code-viewer/use-file-session.ts`, `commands/files.rs` (`format_code`, `local_put_file`), `formatter.rs`, `workspace.rs`.

```mermaid
flowchart TD
    S([Lưu file]) --> F["format_code(root, path, content)"]
    F --> R1{"root hợp lệ?"}
    R1 -- không --> ERR["workspace.denied / unknown_root"] --> E([Báo lỗi])
    R1 -- có --> X{"Phần mở rộng hỗ trợ và<br/>đường dẫn chỉ gồm thành phần thường?"}
    X -- không --> RAW["Giữ nguyên text"]
    X -- có --> P{"Tìm thấy prettier<br/>(node_modules/.bin rồi PATH)?"}
    P -- không --> RAW
    P -- có --> RUN["prettier --stdin-filepath"]
    RUN --> OK{"Thoát thành công?"}
    OK -- không --> RAW
    OK -- có --> FMT["Text đã format"]
    RAW & FMT --> PUT["local_put_file(root, path, text)"]
    PUT --> H["current_hash_for_viewer"]
    H --> CHK{"Đường dẫn sạch, trong root,<br/>không symlink, ≤ 100 000 byte?"}
    CHK -- không --> WERR["workspace.* key"] --> E
    CHK -- có --> WR["Ghi file tạm rồi rename (giữ quyền file)"]
    WR --> DONE([Trả băm mới])
```

### 9.6. State Machine: một lượt agent

Ghép trạng thái phía backend (`commands/agent.rs`, `agent.rs`) và frontend (`Turn.running`, `permissions` trong `turn.ts`, `use-agent-turns.ts`).

```mermaid
stateDiagram-v2
    [*] --> Saved: startTurn (running = true, chat_save_turn)
    Saved --> Rejected: agent_send trả lỗi key
    Saved --> Preparing: agent_send nhận
    Preparing --> Rejected: worktree / root lỗi
    Preparing --> Spawning: thread chạy TurnRequest
    Spawning --> Finished: thiếu CLI / spawn lỗi (Error + Done)
    Spawning --> Streaming: observer spawned(pid) ghi vào TurnRegistry
    Streaming --> Streaming: delta, text, tool, subagent
    Streaming --> AwaitingPermission: Event Permission (Claude, mode manual)
    AwaitingPermission --> Streaming: agent_permission allow / deny
    Streaming --> Stopping: agent_stop (kill pid)
    AwaitingPermission --> Stopping: agent_stop
    Stopping --> Finished: CLI thoát
    Streaming --> Finished: CLI thoát, Event Done
    Finished --> Persisted: running = false, lưu lượt, usage_record
    Rejected --> Persisted
    Persisted --> Failover: chạm giới hạn
    Failover --> Saved: tài khoản khác / AI khác
    Persisted --> [*]
    Failover --> [*]: hết lựa chọn
```

Responder (chế độ hỏi quyền) có trạng thái con: `Open` từ lúc gửi prompt đến dòng `result` của CLI, sau đó `Closed`; trả lời sau khi `Closed` → `agent.turn_ended`.

### 9.7. State Machine: terminal

Nguồn: `terminal.rs` (`Terminals::open/write/resize/close`, thread đọc), `commands/terminal.rs`.

```mermaid
stateDiagram-v2
    [*] --> Opening: terminal_open(id, root, cột, hàng)
    Opening --> [*]: root không hợp lệ / lỗi PTY
    Opening --> Running: shell spawn, session vào HashMap
    Running --> Running: terminal_write, terminal_resize, terminal-data
    Running --> Exited: shell kết thúc → terminal-exit
    Exited --> Closed: terminal_close (xoá khỏi HashMap)
    Running --> Closed: terminal_close (kill shell)
    Closed --> [*]
```

Ở `Exited`, session vẫn nằm trong `HashMap` đến khi `terminal_close`; `terminal_write` vào lúc này trả lỗi ghi PTY.

### 9.8. State Machine: kết nối điện thoại

Nguồn: `remote.rs` (`Remote::start/stop`, `serve`, `phone`).

```mermaid
stateDiagram-v2
    state Server {
        [*] --> Stopped
        Stopped --> Listening: remote_start (cổng ngẫu nhiên, token mới)
        Listening --> Listening: remote_start (trả info đang chạy)
        Listening --> Stopped: remote_stop (token hết hiệu lực)
    }
    state Phone {
        [*] --> Accepted: TCP accept khi đang có < 3 máy
        Accepted --> Handshake: WebSocket ≤ 5 giây
        Handshake --> Authenticating: tin đầu ≤ 5 giây
        Authenticating --> Ready: auth đúng token, gửi ready, remote-connected
        Handshake --> Closed: quá giờ / lỗi
        Authenticating --> Closed: sai token / quá giờ
        Ready --> Ready: send → remote-send, agent-event → máy
        Ready --> Closed: máy đóng / server dừng → remote-disconnected
        Closed --> [*]
    }
```

### 9.9. Deployment Diagram

Chỉ theo repo: `tauri.conf.json` (`bundle.targets = ["app"]`, identifier `ai.geteasy.rynox-ide`), `.github/workflows/build.yml` (build trên `macos-latest`, artifact `*.app`), `db.rs`, `profiles.rs`, `commands/agent.rs`, `commands/attachments.rs`. Không có server, container hay hạ tầng đám mây.

```mermaid
flowchart TB
    subgraph Mac["Máy người dùng (macOS, bundle .app)"]
        subgraph App["Codexis IDE.app (một tiến trình Tauri)"]
            WV["WebView: frontend dist/"]
            RS["Rust core: codexis_ide_lib"]
            WSS["WebSocket server 0.0.0.0:‹cổng ngẫu nhiên›<br/>chỉ khi bật điện thoại"]
        end
        subgraph Data["Thư mục dữ liệu app (app_data_dir)"]
            DBF[("rynox.db<br/>hoặc RYNOX_DB")]
            PRO["profiles/‹cli›-‹id›/"]
            WTD["worktrees/‹băm dự án›/‹tên›/"]
        end
        CAC["app_cache_dir/attachments/"]
        PROJ["Thư mục dự án của người dùng"]
        subgraph Child["Tiến trình con"]
            C1["claude / codex / gh"]
            C2["git · prettier · curl · code"]
            C3["shell trong PTY"]
        end
    end
    PHONE["Điện thoại cùng mạng / VPN"]
    WV <--> RS
    RS --> DBF & PRO & WTD & CAC & PROJ
    RS --> C1 & C2 & C3
    PHONE <-- "ws:// + token" --> WSS
```

### 9.10. CI/CD Pipeline

Nguồn: `.github/workflows/build.yml`. Chỉ có CI build; **chưa có bước phát hành/triển khai** (không ký, không notarize, không publish).

```mermaid
flowchart LR
    TRG["push · pull_request · workflow_dispatch"] --> T
    subgraph T["job test (macos-latest, 30 phút)"]
        direction TB
        T1["checkout · pnpm 10 · node 22 · rust stable · rust-cache"] --> T2["pnpm install --frozen-lockfile"] --> T3["pnpm lint"] --> T4["cargo fmt --check"] --> T5["cargo clippy -D warnings"] --> T6["pnpm build"] --> T7["cargo test"]
    end
    T --> B
    subgraph B["job build (macos-latest, 60 phút)"]
        direction TB
        B1["checkout · toolchain"] --> B2["pnpm install"] --> B3["pnpm tauri build"] --> B4["upload-artifact codexis-ide-macos (*.app)"]
    end
```

Ghi chú: CI chạy `cargo test` đầy đủ, trong khi mục 13 ghi test terminal treo cục bộ (chưa đối chiếu kết quả CI).

### 9.11. Security Architecture (ranh giới tin cậy)

Quy tắc chi tiết ở mục 6. Nguồn: `capabilities/default.json` (`core:default`, `core:window:allow-start-dragging`, `dialog:allow-open`), `tauri.conf.json` (`csp: null`), `workspace.rs`, `remote.rs`, `credentials.rs`, `auth.rs`.

```mermaid
flowchart LR
    subgraph TB1["Vùng 1: WebView (không tin cậy hoàn toàn)"]
        UI["React UI<br/>CSP: null"]
    end
    subgraph TB2["Vùng 2: Rust core (tin cậy)"]
        CMD["62 lệnh Tauri<br/>capability: core:default, dialog:allow-open"]
        GATES["Cổng quyền mục 6<br/>root, sandbox, policy, responder"]
    end
    subgraph TB3["Vùng 3: tiến trình con (tin một phần)"]
        AI["claude / codex<br/>quyền mặc định của CLI"]
        TOOLS["git · prettier · gh · curl · shell"]
    end
    subgraph TB4["Vùng 4: hệ thống file"]
        FS["File dự án"]
        DB[("rynox.db (chủ sở hữu đọc)")]
    end
    subgraph TB5["Vùng 5: mạng LAN"]
        PH["Điện thoại"]
    end
    UI -- "invoke: tham số chưa tin" --> CMD --> GATES
    GATES --> FS & DB
    GATES -- "prompt stdin, env hồ sơ, khoá API chỉ cho Claude" --> AI
    GATES --> TOOLS
    AI -- "câu hỏi quyền" --> GATES
    PH -- "ws:// không mã hoá + token" --> GATES
    AI -. "CLI tự đọc/ghi dự án theo quyền của nó" .-> FS
```

Điểm cần lưu ý (đọc từ cấu hình, chưa đánh giá rủi ro thực tế): CSP tắt (`csp: null`); WebSocket điện thoại không mã hoá; CLI AI và shell chạy với quyền của người dùng, sandbox của app không giới hạn chúng (chỉ chế độ `manual` của Claude hỏi trước khi dùng tool).

### 9.12. API Integration Diagram

Backend gọi công cụ ngoài như tiến trình con (không HTTP API trực tiếp, trừ `curl` tải avatar GitHub). Nguồn: `agent.rs`, `auth.rs`, `git.rs`, `formatter.rs`, `vscode.rs`, `terminal.rs`, `profiles.rs`, `credentials.rs`.

```mermaid
flowchart LR
    RS["Rust core"]
    RS -- "claude -p --output-format stream-json …<br/>stdin: prompt hoặc JSON user · stdout: JSON lines<br/>env: CLAUDE_CONFIG_DIR, ANTHROPIC_API_KEY, CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS" --> CL["claude"]
    RS -- "claude auth status/login/logout · claude -p /usage" --> CL
    RS -- "codex exec --json --skip-git-repo-check -<br/>stdin: prompt · stdout: JSON lines · env: CODEX_HOME" --> CX["codex"]
    RS -- "codex login status/login/logout · đọc auth.json (chỉ email)" --> CX
    RS -- "gh auth status/login --web/logout · gh api user<br/>env: GH_CONFIG_DIR · stderr: mã thiết bị" --> GH["gh"]
    RS -- "curl -sSfL --max-time 10 (avatar)" --> AV["avatars.githubusercontent.com"]
    RS -- "git status/diff/show/add/commit/rev-parse/branch/worktree" --> GIT["git"]
    RS -- "prettier --stdin-filepath · stdin/stdout" --> PR["prettier"]
    RS -- "code --new-window ‹root› [--goto file:line]" --> VS["VS Code"]
    RS -- "shell -l trong PTY · TERM=xterm-256color" --> SH["shell"]
```

### 9.13. Sơ đồ không áp dụng

- **Network Diagram**: không áp dụng — app chạy cục bộ; mạng chỉ có một WebSocket LAN tuỳ chọn (đã ở 9.9, 9.11).
- **Infrastructure / Cloud Diagram**: không áp dụng — repo không có server, container, IaC.
- **Release/CD**: chưa có (9.10).

## 10. Cơ sở dữ liệu (ERD)

Thiết kế đầy đủ (bảng, chủ sở hữu, chỉ mục, di trú, quyền): [database.md](./database.md).

Một file SQLite `rynox.db` trong thư mục dữ liệu app (đổi bằng biến `RYNOX_DB`), quyền chỉ chủ sở hữu trên Unix. **Không khai báo `FOREIGN KEY`**: các đường nối dưới đây là quan hệ logic do mã duy trì.

```mermaid
erDiagram
    projects {
        TEXT id PK
        INTEGER position
        TEXT name
        TEXT folders "JSON, thư mục đầu là root"
        TEXT env "JSON biến môi trường"
    }
    meta {
        TEXT key PK
        TEXT value "vd. dự án đang chọn"
    }
    conversations {
        INTEGER id PK
        TEXT workspace "root của dự án"
        TEXT title
        INTEGER updated_at
    }
    chat_turns {
        TEXT workspace PK
        TEXT id PK
        INTEGER position
        TEXT cli
        TEXT prompt
        TEXT answer
        TEXT error
        INTEGER archived
        INTEGER conversation "tham chiếu conversations.id"
        TEXT steps "JSON bước AI đã làm; cột thêm bằng di trú"
    }
    conversation_sessions {
        INTEGER conversation PK
        TEXT cli PK
        TEXT session "id phiên của CLI"
    }
    chat_sessions {
        TEXT workspace PK
        TEXT cli PK
        TEXT session "bảng cũ, chỉ để di trú"
    }
    profiles {
        INTEGER id PK
        TEXT cli
        TEXT name
    }
    active_profiles {
        TEXT cli PK
        INTEGER profile_id "tham chiếu profiles.id"
    }
    usage_events {
        INTEGER id PK
        TEXT cli
        INTEGER at
        TEXT model
        INTEGER prompt_characters
        INTEGER answer_characters
        INTEGER failed
        INTEGER limited
        INTEGER profile "tài khoản đã dùng"
    }
    settings {
        TEXT key PK
        TEXT value "JSON"
    }
    credentials {
        TEXT name PK
        TEXT value "khoá API đã lưu"
    }

    projects ||--o{ conversations : "root ↔ workspace"
    conversations ||--o{ chat_turns : "chứa lượt"
    conversations ||--o{ conversation_sessions : "phiên theo CLI"
    profiles ||--o{ usage_events : "tính theo tài khoản"
    profiles ||--o| active_profiles : "đang dùng"
```

Ghi chú:

- Chỉ mục: `usage_events_cli_at (cli, at)`.
- `db.rs` tự nâng cấp file cũ bằng `add_column_if_missing` (cột `archived`, `conversation`) và gom lượt chat cũ vào một cuộc trò chuyện (`group_old_turns`). File không phải database bị chuyển thành `*.corrupt` rồi tạo mới; nếu vẫn không mở được, app chạy bằng DB trong bộ nhớ.
- Nội dung chat (`prompt`, `answer`) nằm trong `chat_turns`; thống kê (`usage_events`) chỉ lưu độ dài, không lưu nội dung.

## 11. Ranh giới an toàn

Tóm tắt; mô hình quyền đầy đủ (chủ thể, hành động, tài nguyên, quy tắc, key lỗi) ở mục 6, sơ đồ ranh giới tin cậy ở mục 9.11.

- **Workspace sandbox** (`workspace.rs`): chỉ nhận đường dẫn tương đối, làm sạch và kiểm tra trong root; chặn symlink ra ngoài, chặn file nằm trong danh sách cấm (ví dụ `.env`, khoá); giới hạn kích thước; ghi có kiểm tra băm mong đợi.
- **Ảnh trong chat** (`commands/attachments.rs`): chỉ đọc PNG/JPEG/GIF/WebP trong dự án, thư mục tạm hoặc `~/.codex/generated_images`; thư mục generated-images không được là symlink. Đường dẫn ảnh phải còn nằm trong root được phép sau canonicalize và kích thước không vượt 25 MB. Liên kết ảnh mở popup; liên kết tài liệu dự án dùng viewer và sandbox hiện có.
- **Dự án**: lệnh nhận `root` chỉ chấp nhận dự án đã lưu hoặc workspace đang mở (`workspace_for`); dự án thêm trong một lượt chat đi qua cùng cửa kiểm tra.
- **Worktree**: lượt chat chạy trên nhánh `codexis/c<id>` trong bản sao ở thư mục dữ liệu app, dự án gốc không bị sửa; tên worktree chỉ gồm chữ, số, dấu gạch.
- **Điện thoại**: WebSocket `ws://` (không mã hóa) với token ngẫu nhiên mỗi lần mở; tối đa 3 máy; chỉ tin `send` được xử lý. Chỉ dùng trên mạng tin cậy hoặc qua VPN.
- **GitHub**: hồ sơ (`github_profile`) đọc qua `gh api user`, token không bao giờ tới app; ảnh đại diện chỉ tải từ `https://avatars.githubusercontent.com/`, tối đa 200 000 byte.
- **Ngôn ngữ trả lời**: `agent_send` đọc `settings.language` (`vi`, `en` hoặc rỗng) và chèn quy tắc ngôn ngữ vào đầu prompt (`with_language`).
- **Bí mật**: file DB chứa khoá API và biến môi trường dự án nên chỉ chủ sở hữu đọc được; không đưa secret vào repo.

## 12. Lệnh phát triển

```sh
pnpm install
pnpm start            # tauri dev (app đầy đủ)
pnpm typecheck        # tsc --noEmit
pnpm lint             # eslint
pnpm build            # build frontend
cargo fmt --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml --lib <module>::
```

## 13. Giả định và giới hạn

- Quan hệ trong ERD là quan hệ logic suy ra từ tên cột và truy vấn; schema không có khoá ngoại. Cột `usage_events.profile` được thêm bằng di trú nên không có trong khối `CREATE TABLE` gốc.
- Số lệnh Tauri (62, đếm `#[tauri::command]` và danh sách `generate_handler` trong `lib.rs`) và thứ tự module lấy từ mã nguồn lúc viết; chưa có kiểm tra tự động giữ con số này đúng.
- Ba luồng ở mục 8.3 đến 8.5 (đăng nhập CLI, terminal, tools) vẽ từ phần đầu mỗi module và chữ ký hàm công khai; chưa đọc hết thân hàm nên thứ tự chi tiết (ví dụ khoảng thăm dò trạng thái) chưa được xác minh.
- Cài đặt (`settings`) có thêm `language` (`vi`/`en`), `appearance` (`system`/`light`/`dark`) và `code_colors` (`auto`, `light`, `dark`, `light-colorblind`, `dark-colorblind`); rỗng nghĩa là chưa chọn.
- Vấn đề đã biết: `cargo test --lib` đầy đủ không kết thúc vì `terminal::tests::a_shell_runs_in_a_pseudo_terminal` treo; `workspace::tests::binary_files_are_read_as_bytes_but_not_as_text` đang fail; typecheck có các lỗi có sẵn (xem `AGENTS.md`).
- Mục 4–7 (thiết kế OOP, pattern, permission, nhóm refactor) đã triển khai; chữ ký Rust trong bảng có thể lệch nhỏ về lifetime/kiểu so với mã thật, lấy mã làm chuẩn. Số liệu "≥ 8 file", "~15 nhánh", "~130 dòng" đếm tay khi đọc mã.
- Mục 9 vẽ từ mã ở thời điểm viết; các phần chưa đọc hết thân hàm: `git.rs` (`git_changes`, `submodules`), `tools.rs` (`rules`, `hooks`, `mcp_from_toml`), `chats.rs`, `projects.rs`, `use-file-session.ts` (chỉ đọc đoạn lưu/format), `use-agent-turns.ts` (chỉ đọc phần gửi, kết thúc lượt, chuyển tài khoản/AI). Trạng thái frontend ở 9.6 là gộp suy ra từ `Turn.running`/`permissions`, frontend không có enum trạng thái riêng.
- Điểm lạ về quyền ở mục 6.5 là đọc mã, chưa kiểm bằng chạy thử.
- 9.11 chỉ liệt kê cấu hình bảo mật đọc được (`csp: null`, capability, `ws://`), chưa phải đánh giá bảo mật.
