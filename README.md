<h1 align="center">
  <img src="src-tauri/icons/128x128.png" alt="Codexis IDE" width="64" height="64" align="absmiddle" />
  Codexis IDE
</h1>

<p align="center">
  <strong>Trình soạn code desktop có AI agent tích hợp.</strong><br />
  Viết code cùng Claude, Codex hoặc Ollama, xem thay đổi và commit ngay trong một cửa sổ.
</p>

<p align="center">
  <a href="https://github.com/0132E282/codexis-ide/actions/workflows/build.yml"><img src="https://github.com/0132E282/codexis-ide/actions/workflows/build.yml/badge.svg" alt="CI" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-All%20rights%20reserved-red.svg" alt="Bản quyền độc quyền" /></a>
  <img src="https://img.shields.io/badge/platform-macOS%20%7C%20Windows-lightgrey.svg" alt="Nền tảng macOS và Windows" />
  <img src="https://img.shields.io/badge/Tauri-2-24C8DB.svg" alt="Tauri 2" />
</p>

## Giới thiệu

Codexis IDE là trình soạn code desktop cho macOS, đặt AI agent ngay cạnh code của bạn. Mở một dự án, nhờ Claude, Codex hoặc Ollama viết, sửa và giải thích code, xem từng thay đổi rồi commit, tất cả trong một cửa sổ. Không cần chuyển qua lại giữa editor, terminal và các công cụ chat.

## Tính năng nổi bật

- **Chat với AI ngay trong dự án**: dùng Claude, Codex hoặc Ollama (model chạy trên máy bạn). Đính kèm ảnh và tệp, chọn mức quyền cho agent, tiếp tục hội thoại cũ bất cứ lúc nào. Agent sửa tệp nào, bạn mở xem thay đổi đó chỉ với một cú bấm.
- **Làm việc song song**: đặt tối đa 4 chat cạnh nhau, hoặc đưa chat, vùng tệp và các panel thành khung nổi. Bố cục tuỳ chỉnh và lưu làm mặc định.
- **Soạn code thoải mái**: trình soạn Monaco quen thuộc, cây thư mục, nhiều tab, so sánh thay đổi, gợi ý và báo lỗi theo ngôn ngữ nhờ tận dụng extension VS Code (VS Code, Insiders, Cursor, VSCodium) bạn đã cài.
- **Git gọn trong tầm tay**: xem tệp thay đổi, commit, hoàn tác, đổi nhánh, so sánh, merge và pull.
- **Terminal thật**: dùng shell của bạn ngay trong app.
- **Đọc câu trả lời thành tiếng**: nghe AI trả lời bằng giọng đọc chạy cục bộ.
- **Tiện dụng hằng ngày**: giao diện tiếng Việt và tiếng Anh, tự cập nhật phiên bản mới, điều khiển từ điện thoại.

## An toàn và riêng tư

- **Dữ liệu ở lại máy bạn**: lịch sử chat và dự án lưu cục bộ; nhật ký chỉ ghi tên công cụ và mã lỗi, không ghi nội dung hội thoại hay khoá API.
- **Agent chỉ làm việc trong dự án đang mở**: không truy cập được tệp ngoài thư mục dự án, các tệp nhạy cảm bị ẩn và không bao giờ bị commit.
- **Bạn giữ quyền quyết định**: IDE không tự push code, và mọi thao tác xoá đều cần bạn xác nhận.

## Yêu cầu và tải về

**Yêu cầu**

- [Node.js](https://nodejs.org) và [pnpm](https://pnpm.io).
- [Rust](https://rustup.rs) (toolchain stable) và các thành phần hệ thống của Tauri 2: xem [tauri.app/start/prerequisites](https://tauri.app/start/prerequisites/). Trên macOS cần Xcode Command Line Tools (`xcode-select --install`).
- Để chat với AI: cài ít nhất một CLI. `claude`/`codex` cần đăng nhập sẵn; Ollama cần service đang chạy và ít nhất một model local. App tìm thêm trong `/opt/homebrew/bin`, `/usr/local/bin` và `~/.local/bin`.

**Tải về (macOS)**

Tải tệp `.dmg` mới nhất tại [trang Releases](https://github.com/0132E282/codexis-ide/releases/latest), mở tệp và kéo app vào thư mục `Applications`.

- Bản hiện tại chỉ chạy trên Mac chip Apple Silicon (arm64).
- App chưa được ký số và notarize nên macOS có thể chặn lần mở đầu tiên. Bấm chuột phải vào app, chọn **Open**, hoặc chạy `xattr -cr "/Applications/Codexis IDE.app"`.
  **Tải về (Windows)**

Tải tệp `.exe` (hoặc `.msi`) mới nhất tại [trang Releases](https://github.com/0132E282/codexis-ide/releases/latest) và chạy để cài.

- Bản Windows 64-bit (x64). Windows có thể hiện cảnh báo SmartScreen vì app chưa được ký số: bấm **More info** rồi **Run anyway**.
- Bản Windows chưa được kiểm trên máy thật; một số tính năng (language server, quản lý tài khoản phụ) có thể chưa đầy đủ như trên macOS.

**Cập nhật tự động**

- Từ các bản sau, app tự kiểm tra bản mới trên GitHub Releases: khi có bản mới sẽ hiện thông báo ở góc dưới bên phải, bấm **Cập nhật** để tự tải, cài và khởi động lại (không cần tải `.dmg` lại). Chức năng này chưa được kiểm với một bản phát hành thật.

## Cài đặt và chạy

```sh
pnpm install
pnpm start        # chạy app đầy đủ (tauri dev)
```

Các lệnh khác:

```sh
pnpm dev          # chỉ Vite (không có backend Tauri)
pnpm build        # chỉ build frontend
pnpm tauri build --bundles app,dmg  # đóng gói .app và .dmg
pnpm typecheck    # tsc --noEmit
pnpm lint         # eslint (lint:fix để tự sửa)
pnpm format       # prettier --write (format:check để kiểm tra)

cargo fmt --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings
```

## Codexis Chat cho VS Code

Extension đưa khung chat Codex và Claude vào VS Code: danh sách phiên ở Activity Bar bên trái, khung **Codexis Chat** ở thanh bên phải. Chọn nhà cung cấp, dự án, model và chế độ quyền rồi chat; nút `+` đính kèm tối đa 20 tệp làm ngữ cảnh.

- **Chế độ quyền**: `Auto` (mặc định) hoặc `Read-only` cho việc chỉ hỏi, đọc và lập kế hoạch.
- **Worktree**: chạy phiên trong một Git worktree riêng, không đụng vào thư mục làm việc chính.
- **Giọng nói**: đọc câu trả lời và nhập bằng micro khi VS Code hỗ trợ.

Cần CLI `codex` hoặc `claude` đã cài và đăng nhập, và workspace đã được tin cậy. Chạy thử bằng Extension Development Host từ thư mục dự án:

```sh
"/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code" \
  --extensionDevelopmentPath="$PWD/vscode-extension" "$PWD"
```

## Cấu hình bằng biến môi trường

| Biến              | Tác dụng                                        | Mặc định                                              |
| ----------------- | ----------------------------------------------- | ----------------------------------------------------- |
| `RYNOX_WORKSPACE` | Thư mục mở khi khởi động                        | Dự án mở lần trước, nếu không có thì thư mục hiện tại |
| `RYNOX_DB`        | Đường dẫn file SQLite lưu dự án và lịch sử chat | `codexis.db` trong thư mục dữ liệu của app            |

Ví dụ:

```sh
RYNOX_WORKSPACE=~/code/my-app RYNOX_DB=~/rynox-dev.db pnpm start
```

`.env.example` là file mẫu (`DB_CONNECTION=sqlite` và các biến `DB_*`); chép thành `.env` để dùng riêng, `.env` đã được git bỏ qua. App chưa tự đọc `.env`, hiện chỉ các biến trong bảng trên có tác dụng.

## Phát hành (cho developers)

App tự cập nhật đọc `https://github.com/0132E282/codexis-ide/releases/latest/download/latest.json`.

**Cấu hình một lần:** thêm secret `TAURI_SIGNING_PRIVATE_KEY` (nội dung khoá riêng `~/.tauri/codexis-ide-updater.key`, dán một dòng, không kèm dòng mới) ở Settings → Secrets and variables → Actions. Khoá không có mật khẩu nên không cần `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Không có secret thì release chỉ có `.dmg`/`.app`, không có `latest.json`, app không tự cập nhật. Mất khoá thì phải đổi `plugins.updater.pubkey` và cài tay lại một lần.

**Mỗi lần phát hành:**

1. Push code frontend hoặc backend lên nhánh chính. [`tag.yml`](.github/workflows/tag.yml) tự tạo tag `v<PATCH kế tiếp>` (0.1.1 → v0.1.2) rồi build, ký và tạo GitHub Release (`latest.json`, `*.app.tar.gz`, `.sig`, `.dmg`). Push chỉ đổi tài liệu, CI hoặc README thì bỏ qua.
2. Tag đã có mà chưa có release: chạy tay workflow **Tag** với ô `release_tag` (ví dụ `v0.1.2`).
3. Tăng minor/major: sửa version nền trong `tauri.conf.json` và `Cargo.toml` cho khớp.

[`build.yml`](.github/workflows/build.yml) chỉ kiểm tra build và upload artifact `.app`, không tạo release. Chi tiết và giới hạn: [`docs/system/app-update.md`](docs/system/app-update.md).

## Dữ liệu được lưu ở đâu

Trên macOS:

- `~/Library/Application Support/ai.geteasy.rynox-ide/codexis.db` (file `rynox.db` của bản cũ được đổi tên thành `codexis.db` ở lần mở đầu): dự án, lịch sử chat, mã phiên CLI. File chỉ chủ sở hữu đọc được vì có thể chứa biến môi trường của dự án.
- `~/Library/Caches/ai.geteasy.rynox-ide/attachments/`: ảnh và tệp đã dán vào chat. Thư mục này là cache, xoá được.

Nếu có file `projects.json` cũ trong thư mục dữ liệu, các dự án trong đó được nhập vào `codexis.db` một lần; file cũ không bị xoá.

## Đóng góp

Tất cả mọi người đều có thể đóng góp vào dự án.

**Quy trình**

1. Fork repo, tạo nhánh riêng từ `main` (ví dụ `fix/ten-loi`, `feat/ten-tinh-nang`).
2. Đọc [AGENTS.md](AGENTS.md) trước: lệnh, quy ước và các vấn đề đã biết.
3. Giữ thay đổi nhỏ, đúng một mục đích; không thêm dependency hay tính năng ngoài phạm vi khi chưa trao đổi.
4. Chạy kiểm tra trước khi gửi (xem bên dưới), rồi mở Pull Request vào `main` và mô tả rõ vấn đề đã giải quyết.

**Kiểm tra trước khi gửi**

```sh
pnpm lint && pnpm format:check
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings
```

`pnpm typecheck` hiện còn một số lỗi có sẵn (xem AGENTS.md); chỉ cần không thêm lỗi mới.

**Quy tắc**

- Commit theo Conventional Commits (`feat:`, `fix:`, `docs:`...), tiêu đề tối đa 75 ký tự.
- Đặt tên: biến camelCase, lệnh Tauri snake_case, tệp TS/TSX kebab-case.
- Đổi lệnh Tauri phía Rust thì đổi `src/lib/api.ts` hoặc `src/lib/ide*.ts` tương ứng.
- Không đưa secret, tệp tạm hay mã debug vào repo.

## Giấy phép

Bản quyền độc quyền, giữ mọi quyền ([LICENSE](LICENSE)): không được sao chép, sửa đổi hay phân phối khi chưa có sự đồng ý bằng văn bản.
