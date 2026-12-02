---
title: Đồng bộ extension và setting từ VS Code
description: Thiết kế đồng bộ extension VS Code/Insiders/Cursor/VSCodium vào Codexis IDE — danh sách extension tự làm mới, language server cho mọi extension có thể, theme/icon theme/snippet/grammar/language configuration áp vào Monaco, đọc settings.json của VS Code; so sánh 3 phương án (khai báo, sidecar Node chỉ cho LSP, extension host đầy đủ), lộ trình theo phase, module Rust, lệnh Tauri, payload, bảo mật và hiệu năng. Đọc trước khi làm bất cứ phần nào của tính năng extensions/VS Code sync hoặc mở rộng language server ngoài catalog cố định.
tags:
    [
        vscode,
        extensions,
        language-server,
        monaco,
        textmate,
        theme,
        settings,
        design,
    ]
---

# Đồng bộ extension và setting từ VS Code

Trạng thái: bản thiết kế, chưa triển khai. Không chia task (việc của `planner`).

Quy ước dùng trong tài liệu: **[Đã kiểm]** = sự thật đã đọc trong mã hoặc đo trên máy ngày 2026-12-02; **[Giả định]** = giả định có nhãn; **[Đề xuất]** = quyết định thiết kế; **[Hỏi]** = câu hỏi mở.

## 1. Vấn đề và phạm vi

### 1.1 Mục tiêu (người dùng đã xác nhận cả bốn)

1. Danh sách extension: mọi extension đã cài trong VS Code / Insiders / Cursor / VSCodium (tên, publisher, version, icon, trạng thái bật/tắt kể cả trạng thái "disabled" của VS Code), tự làm mới khi VS Code cài/gỡ extension.
2. Language server tự động cho mọi extension có cung cấp server — không chỉ catalog cố định.
3. Theme màu, file icon theme, snippet (kèm TextMate grammar và language configuration) từ extension VS Code áp vào Monaco.
4. Đọc `settings.json` của VS Code (font family/size, tab size, theme, format on save, ...) và áp cho editor của Codexis.

### 1.2 Hiện trạng [Đã kiểm]

- `src-tauri/src/vscode_extensions.rs`: quét chỉ-đọc bốn thư mục cố định dưới `$HOME` (`ExtensionOrigin::{Vscode, Insiders, Cursor, Vscodium}`), đọc `package.json`, `extensions.json`, `.obsolete` (mỗi tệp ≤ 1 MiB), loại folder symlink ra ngoài, chọn version mới nhất hợp nền tảng (`current_platform`, `Version`). API hiện chỉ tra **theo một extension id đã biết** (`find_in(scan, home, extension_id, platform)`), chưa có hàm liệt kê tất cả. `ExtensionScan` là snapshot lười (`OnceLock`).
- `language_server_catalog.rs`: whitelist cứng `SERVERS: [ServerSpec; 4]` (rust-analyzer, intelephense, tailwindcss, csharp-ls); server chỉ được chạy từ tệp mà catalog đã resolve (`LaunchPlan`), có `Locator::node()` tìm Node trên máy (PATH, thư mục cố định, nvm). `language_server.rs`: tối đa 8 server, không qua shell, cwd là project, từ chối `workspace/applyEdit`, giới hạn 16 MiB/tin. `language_server_config.rs`: cấu hình lưu một dòng JSON `settings.key = 'language_servers'` trong SQLite, mọi server **tắt cho tới khi người dùng bật**.
- Frontend: `src/lib/ide-language-server.ts` (wrapper `invoke`, kiểu `LanguageServerId` là union cứng 4 id), `src/lib/language-client.ts` (cầu nối provider Monaco ↔ lệnh Rust), `src/components/shell/settings-tabs/extensions-tab.tsx` (bảng server LSP trong Settings dialog, tab `extensions`).
- Monaco: `src/components/ai-chat/monaco-setup.ts` định nghĩa 4 theme `pm-*` từ `CODE_PALETTES` (token Monarch: `comment`, `keyword`, `string`, ...), nền editor trong suốt để ăn màu trang; `languageOf()` dùng bảng tĩnh `LANGUAGES`/`FILE_NAMES`. Tùy chọn editor nằm ở `ChatSettings` (`editorFontFamily` là enum 7 giá trị, `editorFontSize` 10–32, ...) và `use-editor-options.ts` (localStorage; `tabSize` chỉ 2/4/8; `wordWrap`, `autoSave`, `showWhitespace`, `indentGuides`, `scrollPastEnd`).
- Icon tệp: `src/lib/file-icons.ts` dùng gói npm `material-icon-theme` — manifest **cùng định dạng** icon theme của VS Code (`iconDefinitions`, `fileNames`, `fileExtensions`, `folderNames`, ...).
- Theme giao diện: `custom_themes.rs` + `ide-custom-themes.ts` — theme CSS variable cho UI (không phải theme Monaco).
- Wrapper frontend cho tính năng mới theo mẫu `src/lib/ide-*.ts` (đối tượng gọi `invoke`); `src/lib/api.ts` chỉ phục vụ các route `/ai-chat/local/*` cũ. [Đề xuất] tính năng này theo mẫu `ide-*.ts` (xem Hỏi Q9).
- Không có crate theo dõi tệp (`notify`) trong `Cargo.toml`; `rusqlite` (bundled) đã có. `tauri.conf.json` có `"csp": null`.

Số liệu đo trên máy người dùng bằng script chỉ-đọc [Đã kiểm, 2026-12-02]:

| Đo                                                                                                | Giá trị                                                                                                                                                                                            |
| ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Folder trong `~/.vscode/extensions`                                                               | 90                                                                                                                                                                                                 |
| Có `main`/`browser` (có mã chạy trong extension host)                                             | 80                                                                                                                                                                                                 |
| Khai `vscode-languageclient` (dependencies + devDependencies)                                     | 20                                                                                                                                                                                                 |
| `contributes.grammars` / `languages` / `snippets` / `iconThemes` / `themes`                       | 26 / 41 / 12 / 2 / **0**                                                                                                                                                                           |
| `contributes.commands` / `keybindings` / `debuggers`                                              | 63 / 24 / 10                                                                                                                                                                                       |
| Extension dựng sẵn trong `/Applications/Visual Studio Code.app/Contents/Resources/app/extensions` | 95 mục                                                                                                                                                                                             |
| `settings.json`                                                                                   | 51 khoá `editor.*`, có override theo ngôn ngữ (`[php]`, `[blade]`, `[vue]`, ...); `workbench.iconTheme = material-icon-theme`; **không đặt** `workbench.colorTheme` (dùng theme mặc định dựng sẵn) |

Hệ quả quan trọng: theme người dùng đang dùng và grammar của hầu hết ngôn ngữ phổ biến nằm trong **extension dựng sẵn** trong gói app VS Code, không nằm trong `~/.vscode/extensions`. Muốn "đồng bộ theme" thực sự thì phải đọc thêm root dựng sẵn (Hỏi Q2).

### 1.3 Ràng buộc then chốt (đánh giá thẳng)

Tính năng runtime của extension VS Code (đa số LSP client, command, provider, view, debugger) là JavaScript chạy trong **extension host** của VS Code qua API `vscode`. Đối với LSP, client (`vscode-languageclient`) tính `serverOptions`/`initializationOptions` **lúc chạy** trong `activate()`, không khai báo trong `package.json`. Vì vậy "language server cho mọi extension" không thể đạt 100% nếu không có extension host; phần khai báo (`contributes.*`) thì đọc được hoàn toàn mà không chạy mã.

Ngoài ra, một số extension độc quyền của Microsoft (ví dụ Pylance, C# Dev Kit, Remote, Live Share, Copilot) có giấy phép chỉ cho phép dùng với sản phẩm VS Code của Microsoft và tự kiểm tra môi trường; điều khoản Marketplace cũng giới hạn việc dùng gói tải từ Marketplace với sản phẩm Microsoft. [Giả định] Không phương án nào ở đây chạy hợp lệ các extension đó; Codexis chỉ **liệt kê** chúng (Hỏi Q8 về lập trường pháp lý).

### 1.4 Ngoài phạm vi

- Ghi bất cứ thứ gì vào thư mục/tệp của VS Code (extension, `settings.json`, `state.vscdb`) — chỉ đọc.
- Cài/gỡ/cập nhật extension từ Marketplace hay Open VSX.
- Command, keybinding, view, webview, debugger, task, SCM provider của extension (chỉ phương án C mới có, không thuộc phase đề xuất).
- Áp màu workbench (`colors` của theme) lên toàn bộ giao diện Codexis — đây là đổi ngôn ngữ thị giác; chỉ làm khi người dùng yêu cầu rõ (Hỏi Q5).
- Windows: `current_platform()` hiện không hỗ trợ; giữ nguyên.

### 1.5 Yêu cầu phi chức năng [Giả định có nhãn]

| Mục                                                 | Mục tiêu                                                                                                          |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Liệt kê ~100–200 extension (4 root + dựng sẵn)      | p95 < 300 ms trên luồng blocking, không chặn UI; lần sau dùng cache theo fingerprint < 5 ms                       |
| Phát hiện cài/gỡ extension hoặc sửa `settings.json` | UI cập nhật trong ≤ 5 s                                                                                           |
| Tải grammar khi mở tệp đầu tiên của ngôn ngữ        | < 200 ms cho grammar ≤ 1 MiB (cần đo)                                                                             |
| Bundle                                              | Phase 1 không thêm gói npm; Phase 2 thêm ≤ ~1.5 MB chưa nén (số `unpackedSize` npm, cần đo bundle thật), tải lười |
| An toàn                                             | Không chạy mã extension nào khi chưa có đồng ý tường minh theo từng extension                                     |

### 1.6 Bảng yêu cầu

| ID  | Yêu cầu                               | Ưu tiên      | Tiêu chí chấp nhận                                                                                                                                              | Thành phần đáp ứng                                                                   |
| --- | ------------------------------------- | ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| R1  | Liệt kê mọi extension của 4 editor    | P0           | Tab hiển thị đúng số extension đang cài (bỏ obsolete, gộp version), tên dịch từ `package.nls.json`, icon, version, origin                                       | `vscode_extensions` (mở rộng), `vscode_extension_manifest`, `vscode_extensions_list` |
| R2  | Trạng thái disabled của VS Code       | P0           | Extension tắt trong VS Code (toàn cục) hiện "Tắt trong VS Code"; đọc lỗi → hiện "Không rõ", không chặn danh sách                                                | `vscode_extension_state`                                                             |
| R3  | Tự làm mới                            | P0           | Cài/gỡ trong VS Code → danh sách đổi trong ≤ 5 s không cần mở lại tab                                                                                           | `vscode_sync` watcher + sự kiện `vscode-sync-changed`                                |
| R4  | Áp setting VS Code cho editor         | P0           | Với khoá được hỗ trợ (bảng 3.6) và chế độ "Theo VS Code", editor dùng giá trị VS Code; khoá không hỗ trợ được liệt kê rõ                                        | `vscode_settings`, `editor-settings-sync.ts`                                         |
| R5  | Theme màu từ extension cho Monaco     | P0           | Chọn một theme VS Code → editor đổi màu token và nền editor; giao diện ngoài editor không đổi                                                                   | `vscode-theme.ts`                                                                    |
| R6  | File icon theme                       | P1           | Chọn icon theme dạng `iconPath` (SVG/PNG) → cây tệp dùng icon đó; theme dạng font báo "chưa hỗ trợ" (P2)                                                        | `file-icons.ts` (tổng quát hoá), scheme `codexis-ext`                                |
| R7  | Snippet                               | P1           | Gõ prefix trong ngôn ngữ tương ứng → gợi ý snippet của extension và snippet người dùng VS Code                                                                  | `vscode-snippets.ts`                                                                 |
| R8  | Ngôn ngữ mới + language configuration | P1           | Tệp `.prisma`/`.blade.php`... nhận language id từ extension; comment toggle, auto-closing, bracket theo `language-configuration.json`                           | `vscode-languages.ts`                                                                |
| R9  | TextMate grammar                      | P1 (Phase 2) | Ngôn ngữ có grammar từ extension được tô màu bằng vscode-textmate, theme áp đúng scope; tệp/dòng quá lớn rơi về Monarch                                         | `textmate-registry.ts`                                                               |
| R10 | LSP ngoài catalog                     | P1 (Phase 2) | Recipe dữ liệu cho các extension phổ biến; extension có server Node `vscode-languageserver` được phát hiện là "chưa xác minh", chạy được sau khi người dùng bật | `language_server_recipes`, `language_server_detect`                                  |
| R11 | An toàn                               | P0           | Không mã extension nào chạy khi chưa đồng ý; tài sản chỉ đọc trong folder extension; setting nhạy cảm không rời Rust                                            | toàn bộ                                                                              |
