# Hợp đồng API của language server

Tài liệu chính: [Thiết kế: language server (LSP) dùng chung extension VS Code](./language-servers.md).

## 8. Giao diện backend ↔ frontend (hợp đồng chung cho agent Rust và agent UI)

Quy ước `[đã kiểm AGENTS.md]`: tên lệnh snake_case; tham số phía JS camelCase (Tauri tự đổi sang snake_case Rust); trường JSON payload camelCase (`#[serde(rename_all = "camelCase")]`); giá trị enum là chữ thường một từ hoặc snake_case như bảng dưới; sự kiện kebab-case. Mọi lệnh có `root?: string | null` như các lệnh hiện có (`None` = workspace đang mở, kiểm qua `AppState::workspace_for`). Lỗi là chuỗi khoá cố định `language_server.*` (hoặc `workspace.*` từ sandbox), đã dịch qua `invoke.ts` → `translateError`.

**Giai đoạn 1 có đúng 11 lệnh và 2 sự kiện dưới đây.** Lệnh tải về (mục 12) thuộc G-download, không đăng ký ở giai đoạn 1.

### 8.1. Kiểu dùng chung (TypeScript, `src/lib/ide-language-server.ts`)

```ts
export type LanguageServerId = 'rust-analyzer' | 'intelephense' | 'csharp-ls';
export type ServerSourceSetting = 'auto' | 'vscode' | 'path' | 'download';
export type ExtensionRoot = 'vscode' | 'insiders' | 'cursor' | 'vscodium';
export type CandidateOrigin = ExtensionRoot | 'path' | 'download';
export type ServerState =
    'missing' | 'stopped' | 'starting' | 'running' | 'error';

/** Monaco coordinates: 1-based lines and UTF-16 columns. */
export type EditorPosition = { lineNumber: number; column: number };
export type EditorRange = {
    startLineNumber: number;
    startColumn: number;
    endLineNumber: number;
    endColumn: number;
};
export type TextEdit = { range: EditorRange; text: string };

export type ServerCandidate = {
    origin: CandidateOrigin;
    /** Extension display name, or the binary name for PATH. */
    label: string;
    extensionId: string | null;
    version: string | null;
    /** Absolute path of the server file, shown in the tab only. */
    path: string;
    /** `language_server.*` key; null = usable. */
    problem: string | null;
};

export type InstallHint = {
    /** Extension to install in VS Code; null for csharp-ls. */
    extensionId: string | null;
    displayName: string;
    /** i18n key of the instruction (e.g. `language_server.hint_install_extension`). */
    messageKey: string;
};

export type ServerFeatures = {
    completion: boolean;
    completionResolve: boolean;
    completionTriggerCharacters: string[];
    hover: boolean;
    signatureHelp: boolean;
    signatureTriggerCharacters: string[];
    signatureRetriggerCharacters: string[];
    definition: boolean;
    rename: boolean;
    prepareRename: boolean;
    formatting: boolean;
};

export type LanguageServerInfo = {
    id: LanguageServerId;
    name: string;
    /** Monaco language ids: `rust`, `php`, `csharp`. */
    languages: string[];
    fileExtensions: string[];
    enabled: boolean;
    source: ServerSourceSetting;
    extensionRoot: ExtensionRoot | null;
    candidates: ServerCandidate[];
    /** Index in `candidates` of the one used now (or next start); null = none usable. */
    selected: number | null;
    /** State for the given root. */
    state: ServerState;
    lastError: string | null;
    installHint: InstallHint | null;
    /** Always false in phase 1 (G-download). */
    canDownload: boolean;
};

export type DocumentOpened = {
    /** Canonical root: the key events carry; the registry stores this, not the folder string sent. */
    root: string;
    serverId: LanguageServerId;
    state: ServerState;
    /** null until the server is running. */
    features: ServerFeatures | null;
};

/** One Monaco content change, as Monaco reports it (range in the text before this change). */
export type DocumentChange = { range: EditorRange | null; text: string };

export type RequestKind =
    | 'completion'
    | 'completion_resolve'
    | 'hover'
    | 'signature_help'
    | 'definition'
    | 'prepare_rename'
    | 'rename'
    | 'formatting';
```

`DocumentChange.range = null` nghĩa là thay toàn văn bằng `text`.

### 8.2. 11 lệnh Tauri

Mọi lệnh có thể chờ tiến trình con chạy `async` + `commands::blocking("language_server.unavailable", …)` `[đã kiểm commands/mod.rs]`. Rust: `commands/language_server.rs`; TS: `ideLanguageServer.<tên>` trong `ide-language-server.ts`.

| #   | Lệnh (Rust)                       | Tham số JS (camelCase)                                                                                                      | Trả về                   | Hành vi / lỗi chính                                                                                                                                                                                                                                                                                                                             |
| --- | --------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `language_server_list`            | `root?: string \| null`                                                                                                     | `LanguageServerInfo[]`   | Quét lại nguồn, đọc cấu hình, ghép trạng thái slot của root. Luôn đủ 3 server theo thứ tự danh mục. Lỗi: `language_server.load_failed`, `workspace.*`                                                                                                                                                                                           |
| 2   | `language_server_configure`       | `id: LanguageServerId, enabled: boolean, source: ServerSourceSetting, extensionRoot: ExtensionRoot \| null`                 | `LanguageServerInfo`     | Lưu cấu hình; áp ngay theo mục 6 (tắt → dừng mọi root; đổi nguồn → spawn lại slot đang có tài liệu). Phát `language-server-status` cho mỗi slot đổi và một lần với `root = null` cho đổi `enabled`. Lỗi: `language_server.unknown_server`, `language_server.invalid`, `language_server.save_failed`                                             |
| 3   | `language_server_restart`         | `root?: string \| null, id: LanguageServerId`                                                                               | `void`                   | Xoá `stopped_by_user` và bộ đếm restart; dừng phiên nếu có, spawn lại, didOpen lại tài liệu. Chưa bật → `language_server.disabled`; không nguồn → `language_server.not_installed`                                                                                                                                                               |
| 4   | `language_server_stop`            | `root?: string \| null, id: LanguageServerId`                                                                               | `void`                   | Dừng phiên của (root, id), đặt `stopped_by_user`. Không có phiên: không lỗi                                                                                                                                                                                                                                                                     |
| 5   | `language_server_log`             | `root?: string \| null, id: LanguageServerId`                                                                               | `string[]`               | ≤ 500 dòng mới nhất (stderr, `window/logMessage`, sự kiện vòng đời do app ghi). Không có slot → `[]`                                                                                                                                                                                                                                            |
| 6   | `language_server_document_open`   | `root?: string \| null, path: string, text: string`                                                                         | `DocumentOpened \| null` | `null` khi: không server cho đuôi file, `.blade.php`, server tắt, `stopped_by_user`, không nguồn (state hiện ở tab). Đã mở → thay mirror bằng `text` (didChange toàn văn). Lỗi: `workspace.bad_path`, `workspace.not_found`, `language_server.too_large`, `language_server.too_many`, `language_server.start_failed`, `language_server.timeout` |
| 7   | `language_server_document_change` | `root?: string \| null, path: string, changes: DocumentChange[]`                                                            | `void`                   | Áp tuần tự vào mirror, version + 1, didChange. Lỗi: `language_server.not_open`, `language_server.out_of_sync`, `language_server.too_large`. `changes` rỗng → không làm gì; tổng `text` > 100 000 byte → `too_large`                                                                                                                             |
| 8   | `language_server_document_save`   | `root?: string \| null, path: string, text: string`                                                                         | `void`                   | `text` ≠ mirror → didChange toàn văn; rồi didSave. Lỗi: `language_server.not_open`, `language_server.too_large`                                                                                                                                                                                                                                 |
| 9   | `language_server_document_close`  | `root?: string \| null, path: string`                                                                                       | `void`                   | didClose, xoá mirror, phát diagnostics rỗng cho path. Chưa mở: không lỗi                                                                                                                                                                                                                                                                        |
| 10  | `language_server_request`         | `root?: string \| null, path: string, kind: RequestKind, position: EditorPosition \| null, options: RequestOptions \| null` | theo `kind` (bảng dưới)  | Tài liệu phải đã mở và phiên `running`. Lỗi: `language_server.not_open`, `language_server.not_running`, `language_server.unsupported` (server không có capability), `language_server.bad_request`, `language_server.timeout`, `language_server.cancelled`, `language_server.request_failed`                                                     |
| 11  | `language_server_apply_edit`      | `root?: string \| null, files: FileEdits[]`                                                                                 | `ApplyEditResult`        | Chỉ cho file **đang đóng** sau xác nhận rename. Mỗi file: `Guarded` read → áp edits → `write(path, text, expectedHash)`. Lỗi từng file nằm trong `failed`, không làm hỏng file khác. ≤ 500 file mỗi lần, mỗi file ≤ 10 000 edit (`language_server.too_large`) `[giả định]`                                                                      |

Chữ ký Rust (gợi ý, theo mẫu `commands/terminal.rs` và `commands/files.rs::format_code` `[đã kiểm]`):

```rust
#[tauri::command]
pub async fn language_server_list(
    app: AppHandle, state: State<'_, AppState>, servers: State<'_, LanguageServers>,
    config: State<'_, LanguageServerConfigStore>, root: Option<String>,
) -> Result<Vec<LanguageServerInfo>, String>;

#[tauri::command]
pub async fn language_server_configure(/* states */, id: String, enabled: bool,
    source: String, extension_root: Option<String>) -> Result<LanguageServerInfo, String>;

#[tauri::command] pub async fn language_server_restart(/* states */, root: Option<String>, id: String) -> Result<(), String>;
#[tauri::command] pub async fn language_server_stop(/* states */, root: Option<String>, id: String) -> Result<(), String>;
#[tauri::command] pub fn language_server_log(/* states */, root: Option<String>, id: String) -> Result<Vec<String>, String>;
#[tauri::command] pub async fn language_server_document_open(/* states */, root: Option<String>, path: String, text: String) -> Result<Option<DocumentOpened>, String>;
#[tauri::command] pub async fn language_server_document_change(/* states */, root: Option<String>, path: String, changes: Vec<DocumentChange>) -> Result<(), String>;
#[tauri::command] pub async fn language_server_document_save(/* states */, root: Option<String>, path: String, text: String) -> Result<(), String>;
#[tauri::command] pub async fn language_server_document_close(/* states */, root: Option<String>, path: String) -> Result<(), String>;
#[tauri::command] pub async fn language_server_request(/* states */, root: Option<String>, path: String, kind: String,
    position: Option<EditorPosition>, options: Option<serde_json::Value>) -> Result<serde_json::Value, String>;
#[tauri::command] pub async fn language_server_apply_edit(/* states */, root: Option<String>, files: Vec<FileEdits>) -> Result<ApplyEditResult, String>;
```

`id`, `source`, `extension_root`, `kind` nhận `String` rồi parse sang enum ở Rust (giá trị lạ → `language_server.unknown_server` / `language_server.invalid` / `language_server.bad_request`), để lỗi là khoá cố định thay cho lỗi deserialize của Tauri. `options` của `request` parse theo `kind` (dưới).

**`language_server_request` theo `kind`** (`RequestOptions` là union theo `kind`; phần dư bị bỏ qua):

| `kind`               | `position` | `options`                                                                                   | Kết quả (camelCase)                                                                                                                                                                                                | Capability cần               |
| -------------------- | ---------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------- |
| `completion`         | bắt buộc   | `{ triggerKind: 1 \| 2 \| 3, triggerCharacter?: string }` (LSP `CompletionTriggerKind`)     | `{ isIncomplete: boolean, items: CompletionItem[] }`                                                                                                                                                               | `completionProvider`         |
| `completion_resolve` | `null`     | `{ resolveKey: string }`                                                                    | `CompletionItem`                                                                                                                                                                                                   | `resolveProvider`            |
| `hover`              | bắt buộc   | `null`                                                                                      | `{ contents: string /* markdown */, range: EditorRange \| null } \| null`                                                                                                                                          | `hoverProvider`              |
| `signature_help`     | bắt buộc   | `{ triggerKind: 1 \| 2 \| 3, triggerCharacter?: string, isRetrigger: boolean }`             | `{ signatures: { label: string, documentation: string \| null, parameters: { label: string \| [number, number], documentation: string \| null }[] }[], activeSignature: number, activeParameter: number } \| null` | `signatureHelpProvider`      |
| `definition`         | bắt buộc   | `null`                                                                                      | `DefinitionTarget[]` = `{ path: string \| null, external: string \| null, range: EditorRange }[]` (`path` tương đối trong root; ngoài root → `path = null`, `external` = đường hiển thị, `~` thay HOME)            | `definitionProvider`         |
| `prepare_rename`     | bắt buộc   | `null`                                                                                      | `{ range: EditorRange, placeholder: string } \| null` (`null` = không đổi tên được ở đây). Server không có `prepareProvider` → Rust trả range của từ tại vị trí (tính từ mirror) + placeholder là từ đó            | `renameProvider`             |
| `rename`             | bắt buộc   | `{ newName: string }` (1..256 ký tự, không ký tự điều khiển, `language_server.bad_request`) | `RenamePlan` (định nghĩa dưới)                                                                                                                                                                                     | `renameProvider`             |
| `formatting`         | `null`     | `{ tabSize: number, insertSpaces: boolean }`                                                | `TextEdit[]`                                                                                                                                                                                                       | `documentFormattingProvider` |

```ts
export type CompletionItem = {
    label: string;
    /** LSP CompletionItemKind (1..25); the bridge maps it to Monaco's enum. */
    kind: number | null;
    detail: string | null;
    /** Markdown. */
    documentation: string | null;
    insertText: string;
    isSnippet: boolean;
    range: EditorRange | null;
    additionalTextEdits: TextEdit[];
    sortText: string | null;
    filterText: string | null;
    commitCharacters: string[];
    preselect: boolean;
    /** Opaque; null when the server cannot resolve. Valid until the next completion on the same document. */
    resolveKey: string | null;
};

export type FileEdits = {
    /** Relative to the root. */
    path: string;
    edits: TextEdit[];
    /** Hash of the file on disk when the plan was made (`workspace::hash`); null = file not readable. */
    expectedHash: string | null;
};

export type RenamePlan = {
    /** Files inside the root that may be written; `editCount` = edits.length, shown in the confirmation. */
    files: (FileEdits & { editCount: number })[];
    /** Outside the root or denied: never written, listed in the confirmation. `reason` is a `language_server.*` / `workspace.*` key. */
    skipped: { display: string; reason: string }[];
};

export type ApplyEditResult = {
    written: string[];
    failed: { path: string; error: string }[];
};
```

Ghi chú chuyển đổi (Rust làm, frontend không xử lý LSP thô):

- `MarkupContent`/`MarkedString`/`string` → một chuỗi markdown (plaintext được bọc thành đoạn văn, `MarkedString` có `language` thành khối code).
- `InsertReplaceEdit` không được khai (client không bật `insertReplaceSupport`); có thì lấy `insert`.
- `CompletionList` hoặc mảng → `{ isIncomplete, items }`; `textEdit` → `insertText` + `range`; `insertTextFormat = 2` → `isSnippet = true`.
- `WorkspaceEdit.documentChanges` (`TextDocumentEdit`) ưu tiên hơn `changes`; có thao tác tài nguyên → `language_server.unsupported`.
- `resolveKey` = `"<generation>:<index>"`; bản gốc giữ trong `Document.last_completion`, bị thay ở completion kế tiếp.

### 8.3. Hai sự kiện

| Sự kiện                       | Payload (camelCase)                                                                                                                                       | Phát khi                                                                                                                       |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `language-server-diagnostics` | `{ root: string, serverId: LanguageServerId, path: string, version: number \| null, diagnostics: Diagnostic[] }`                                          | Server gửi `publishDiagnostics` cho URI trong root; `document_close`; phiên dừng/chết (mỗi tài liệu một sự kiện với mảng rỗng) |
| `language-server-status`      | `{ root: string \| null, serverId: LanguageServerId, state: ServerState, enabled: boolean, lastError: string \| null, features: ServerFeatures \| null }` | Mỗi lần state của slot đổi; `configure` (khi `enabled` đổi: `root = null`, `state` là `stopped`/`missing`)                     |

```ts
export type Diagnostic = {
    range: EditorRange;
    /** LSP DiagnosticSeverity: 1 error, 2 warning, 3 information, 4 hint. */
    severity: 1 | 2 | 3 | 4;
    message: string;
    source: string | null;
    /** LSP code as text (number or string). */
    code: string | null;
};

export const ideLanguageServer = {
    list: (root?: string | null) =>
        invoke<LanguageServerInfo[]>('language_server_list', { root }),
    configure: (
        id: LanguageServerId,
        enabled: boolean,
        source: ServerSourceSetting,
        extensionRoot: ExtensionRoot | null,
    ) =>
        invoke<LanguageServerInfo>('language_server_configure', {
            id,
            enabled,
            source,
            extensionRoot,
        }),
    restart: (root: string | null, id: LanguageServerId) =>
        invoke<void>('language_server_restart', { root, id }),
    stop: (root: string | null, id: LanguageServerId) =>
        invoke<void>('language_server_stop', { root, id }),
    log: (root: string | null, id: LanguageServerId) =>
        invoke<string[]>('language_server_log', { root, id }),
    documentOpen: (root: string | null, path: string, text: string) =>
        invoke<DocumentOpened | null>('language_server_document_open', {
            root,
            path,
            text,
        }),
    documentChange: (
        root: string | null,
        path: string,
        changes: DocumentChange[],
    ) =>
        invoke<void>('language_server_document_change', {
            root,
            path,
            changes,
        }),
    documentSave: (root: string | null, path: string, text: string) =>
        invoke<void>('language_server_document_save', { root, path, text }),
    documentClose: (root: string | null, path: string) =>
        invoke<void>('language_server_document_close', { root, path }),
    request: <T>(
        root: string | null,
        path: string,
        kind: RequestKind,
        position: EditorPosition | null,
        options: object | null,
    ) =>
        invoke<T>('language_server_request', {
            root,
            path,
            kind,
            position,
            options,
        }),
    applyEdit: (root: string | null, files: FileEdits[]) =>
        invoke<ApplyEditResult>('language_server_apply_edit', { root, files }),
    onDiagnostics: (handler: (event: DiagnosticsEvent) => void) =>
        listen<DiagnosticsEvent>('language-server-diagnostics', ({ payload }) =>
            handler(payload),
        ),
    onStatus: (handler: (event: StatusEvent) => void) =>
        listen<StatusEvent>('language-server-status', ({ payload }) =>
            handler(payload),
        ),
};
```

(Đoạn trên là shape; định dạng theo `.prettierrc` khi viết thật.)

### 8.4. Khoá lỗi `language_server.*`

| Khoá                                                                                                                                               | Nghĩa                                                             | Nơi phát                    |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | --------------------------- |
| `language_server.unknown_server`                                                                                                                   | `id` không có trong danh mục                                      | lệnh                        |
| `language_server.invalid`                                                                                                                          | `source`/`extensionRoot` không hợp lệ                             | configure                   |
| `language_server.load_failed` / `save_failed`                                                                                                      | Đọc/ghi cấu hình lỗi                                              | config store                |
| `language_server.disabled`                                                                                                                         | Server chưa bật                                                   | restart                     |
| `language_server.not_installed`                                                                                                                    | Không có nguồn hợp lệ                                             | restart, `lastError`        |
| `language_server.node_missing`                                                                                                                     | Không tìm thấy Node cho Intelephense                              | `problem`, `lastError`      |
| `language_server.start_failed`                                                                                                                     | Spawn lỗi                                                         | open/restart, `lastError`   |
| `language_server.too_many`                                                                                                                         | Đã đủ 8 phiên                                                     | open/restart                |
| `language_server.not_running`                                                                                                                      | Phiên không chạy / đã dừng giữa chừng                             | request                     |
| `language_server.not_open`                                                                                                                         | Tài liệu chưa `document_open`                                     | change/save/request         |
| `language_server.out_of_sync`                                                                                                                      | Range ngoài mirror                                                | change                      |
| `language_server.too_large`                                                                                                                        | Tài liệu/payload vượt trần                                        | open/change/save/apply_edit |
| `language_server.timeout`                                                                                                                          | Quá hạn request / initialize                                      | request, open               |
| `language_server.cancelled`                                                                                                                        | Bị request mới thay / server huỷ                                  | request                     |
| `language_server.request_failed`                                                                                                                   | Server trả lỗi JSON-RPC                                           | request                     |
| `language_server.unsupported`                                                                                                                      | Server không có capability / WorkspaceEdit có thao tác tài nguyên | request                     |
| `language_server.bad_request`                                                                                                                      | `kind`/`position`/`options` sai                                   | request                     |
| `language_server.bad_message`                                                                                                                      | Framing sai / quá 16 MiB                                          | log, `lastError`            |
| `language_server.encoding_unsupported`                                                                                                             | Server không dùng UTF-16                                          | `lastError`                 |
| `language_server.crashed`                                                                                                                          | Chết quá 3 lần / 3 phút                                           | `lastError`                 |
| `language_server.extension_changed`                                                                                                                | File server biến mất (extension vừa cập nhật)                     | `lastError`                 |
| `language_server.unavailable`                                                                                                                      | Khoá bị nhiễm / task blocking chết                                | mọi lệnh                    |
| `language_server.obsolete`, `platform_mismatch`, `symlink_outside`, `bad_manifest`, `not_executable`, `version_check_failed`, `path_name_rejected` | Lý do bỏ ứng viên                                                 | `ServerCandidate.problem`   |

stderr, message server, đường dẫn máy không bao giờ nằm trong khoá lỗi (BR-08); chỉ hiện trong màn log.
