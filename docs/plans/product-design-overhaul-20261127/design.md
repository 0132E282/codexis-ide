# Thiết kế tổng thể Codexis IDE

Trạng thái: **bản thiết kế chi tiết, chờ duyệt**. Đối tượng: người dùng solo và nhóm nhỏ dùng CLI AI trên máy cá nhân. Nền tảng chính: desktop macOS hiện tại; thiết kế co giãn cho Windows/Linux về sau và mobile companion ở giai đoạn riêng. Tham chiếu UX: [Paradev Remote Access](https://docs.paradev.com/remote-access), [Paradev Mobile App](https://docs.paradev.com/mobile), ảnh Paradev do người dùng cung cấp. Căn cứ Codexis: README, `docs/system/architecture.md`, các tài liệu về Session rail, Side chat, Plans, Background tasks, Pane placement và cấu trúc component hiện có. Chưa có phiên đánh giá trực tiếp app đang chạy; thông số dưới đây là đặc tả đề xuất để tạo wireframe/prototype.

## 1. Tầm nhìn và nguyên tắc

Codexis là **bàn làm việc cho dự án có AI agent**. Người dùng chọn một dự án, giao việc cho agent, quan sát phiên chạy, kiểm tra thay đổi trong editor/diff, rồi tiếp tục bằng terminal/Git. Workspace là ngữ cảnh bao quanh các công cụ này; app vẫn là desktop-first, file và CLI vẫn chạy trên máy người dùng.

Nguyên tắc thiết kế:

1. **Một màn hình làm việc, nhiều panel theo nhu cầu.** Chat, file, diff, terminal, plan và context có vị trí thống nhất; tránh mỗi tính năng có một cách mở riêng.
2. **Thấy việc cần làm ngay.** Trạng thái agent, cần cấp quyền, lỗi và thay đổi chờ review xuất hiện trong danh sách và tiêu đề panel.
3. **Mặc định gọn, mở rộng khi cần.** Prompt là điểm bắt đầu; model, quyền, nhánh và tùy chọn chuyên sâu không chiếm toàn bộ màn hình.
4. **Dữ liệu thật, trạng thái thật.** Không hiển thị tiến độ, chi phí, PR, host hay quyền nếu nguồn hiện tại không cung cấp.
5. **Hành động có hậu quả phải dễ hiểu.** Trước khi hủy lượt, xóa dữ liệu, mở truy cập mạng hay sửa Git, nêu rõ phạm vi và kết quả.
6. **Desktop và mobile có vai trò khác nhau.** Desktop tạo/sửa code; mobile theo dõi, gửi chỉ dẫn, phản hồi quyền và review nhanh.

Paradev là tham chiếu về mô hình workspace, trạng thái dễ quét, review thay đổi và điều khiển từ điện thoại; không phải yêu cầu sao chép cloud, tổ chức, thanh toán hay plugin marketplace.

## 2. Kiến trúc thông tin

### Cấp điều hướng

- **Workspace**: danh sách dự án/phiên, tìm kiếm, tạo chat mới, quick switcher.
- **Work area**: chat/agent là vùng chính; Files & Editor, Changes, Terminal, Plans, Background tasks và Session info là các panel cùng ngữ cảnh workspace.
- **Global actions**: command palette, mở project/folder, settings, usage, keyboard shortcuts.
- **Settings**: trang riêng trong cửa sổ/modal rộng, có tìm kiếm và nhóm cố định.
- **Mobile companion (đề xuất)**: Home → Workspace → Session/Review → Settings tối thiểu.

### Quy ước tên

| Khái niệm                   | Nhãn đề xuất                    | Ý nghĩa                                          |
| --------------------------- | ------------------------------- | ------------------------------------------------ |
| Thư mục/repository đã thêm  | Project / Dự án                 | Tài nguyên gốc trên máy                          |
| Phiên làm việc theo project | Workspace / Không gian làm việc | Ngữ cảnh chạy gồm chat, terminal, nhánh và panel |
| Hội thoại với CLI AI        | Session / Phiên AI              | Một lịch sử hội thoại/agent                      |
| Thay đổi chưa commit        | Changes / Thay đổi              | Diff của workspace/project                       |
| Quick ask hiện tại          | Hỏi nhanh                       | Hội thoại phụ, chỉ đọc                           |

Không đổi model dữ liệu hoặc tên API chỉ vì đổi nhãn UI; trước khi triển khai cần đối chiếu các trường persisted hiện có.

## 3. Bố cục Desktop

### Khung chuẩn

```text
┌─────────────────────────────────────────────────────────────────────┐
│ Native titlebar / cửa sổ                         status · menu       │
├─────────────┬──────────────────┬────────────────────────────────────┤
│ App rail    │ Workspace sidebar│ Work area                          │
│ 48 px       │ 280–320 px       │ Chat + panels                       │
│             │ project/session  │                                    │
│ Home        │ search           │ Workspace header                   │
│ Projects    │ + New session    │ ┌──────────────────┬─────────────┐ │
│ Changes*    │ project tree     │ │ Chat / timeline  │ Editor/file │ │
│ Usage*      │                  │ │                  │ hoặc diff  │ │
│ More        │                  │ └──────────────────┴─────────────┘ │
│             │ account/footer   │ composer · bottom tools             │
└─────────────┴──────────────────┴────────────────────────────────────┘
```

- **App rail**: biểu tượng Home/Projects, Changes/Review, Usage (nếu có dữ liệu hữu ích), More. Các mục chưa triển khai không xuất hiện như điều hướng chết.
- **Workspace sidebar**: nút “Mở hoặc thêm dự án”, tìm kiếm, danh sách project có thể thu gọn, session bên dưới project. Footer chứa account/CLI readiness, remote status và Settings.
- **Work area header**: tên project, đường dẫn rút gọn, branch và git status; nút panel Files, Changes, Terminal, Plans/Background, Session info; menu `…` cho tùy chọn ít dùng.
- **Main canvas**: chat chiếm khoảng 45–60% chiều ngang mặc định; file/diff panel khoảng 40–55% khi mở. Tỷ lệ lưu riêng theo workspace, nhưng co theo kích thước cửa sổ và giữ giới hạn tối thiểu.
- **Bottom panel**: Terminal, Git history, Plans, Background tasks và Data là tab trong cùng một panel. Mở một tab không tạo thêm thanh điều khiển thứ hai.
- **Session rail**: chuyển từ popup đa khối khó tìm thành panel thông tin workspace có thể mở bằng header. Nội dung theo ngữ cảnh: Environment, Context, Connectors, Outputs, Usage, GitHub khi nguồn dữ liệu có thật.

### Hành vi kích thước cửa sổ

- Trên 1280 px: sidebar và 2 cột chat/editor cùng hiển thị.
- 900–1279 px: sidebar có thể thu về 56 px; panel phụ mở dạng tab/overlay trong work area.
- Dưới 900 px: ưu tiên chat hoặc editor toàn vùng; chuyển bằng segmented tabs `Chat | Files | Changes | Terminal`.
- Dưới 600 px: dùng mobile layout riêng; không ép desktop sidebar, Monaco và terminal cùng tồn tại.
- Không để panel tùy chỉnh đẩy chat hoặc editor xuống dưới kích thước tối thiểu; khi thiếu chỗ, chuyển panel phụ thành overlay và báo nhãn panel đang mở.

## 4. Thiết kế màn hình

### 4.1 Home / Chọn workspace

**Mục tiêu:** chọn nhanh project hoặc quay lại phiên gần nhất; thấy việc đang chạy và việc cần review.

```text
┌ Home ──────────────────────────────────────────────────────────────┐
│ Chào buổi làm việc                                  + New session  │
│ [ Mở dự án ] [ Clone từ URL ]                                      │
│ Search projects, sessions, files...                     Filter     │
│ ĐANG CẦN CHÚ Ý                                                     │
│ ● Agent cần quyền  · project / session              [Mở phiên]     │
│ ● Agent lỗi        · project / session              [Xem lỗi]      │
│ ✓ Hoàn tất, chờ review · +12 −3                   [Review changes]│
│ GẦN ĐÂY                                                            │
│ Project card/list: tên · branch · cập nhật · agent/terminal đang chạy│
└─────────────────────────────────────────────────────────────────────┘
```

- Empty state: một CTA “Mở thư mục dự án”, hướng dẫn cài/đăng nhập CLI nếu agent chưa sẵn sàng và link tới Settings.
- Mỗi row project hiển thị tên, thư mục rút gọn, branch, lần mở gần nhất, session đang hoạt động và badge thay đổi.
- Bộ lọc/sắp xếp: gần đây, tên, đang chạy, cần chú ý; tìm kiếm không phân biệt dấu tiếng Việt.
- Menu project: mở, đổi tên hiển thị, ghim, xóa khỏi danh sách. “Xóa khỏi danh sách” luôn phân biệt với xóa thư mục trên đĩa.
- Quick switcher (`⌘/Ctrl+K`): tìm project, session, action; nhóm kết quả theo loại và hiển thị phím tắt.

### 4.2 Tạo session / gửi việc mới

Composer ở Home và trong workspace dùng chung cấu trúc:

1. Prompt đa dòng là vùng chính.
2. Dòng context bên trên: project → branch → Local/Worktree → agent/model.
3. Dòng công cụ bên dưới: đính kèm file/ảnh, voice, mode/quyền, model/effort, nút gửi.
4. Các lựa chọn mặc định được thu gọn thành chip; nhấn chip mở menu có mô tả ngắn.
5. Gửi từ project cụ thể sẽ giữ project đó; gửi từ Home cần chọn project hoặc chọn “Không gắn project” nếu tính năng cho phép.

Trước khi gửi, hiển thị rõ project root và nhánh đích. Worktree/local là lựa chọn độc lập, không ẩn trong menu agent. Khi agent chưa sẵn sàng, nút gửi có giải thích và đường tới bước sửa.

### 4.3 Workspace đang làm việc

- **Header**: breadcrumb project / workspace, branch, trạng thái git, trạng thái remote, nút menu panel.
- **Chat timeline**: nhóm theo lượt; user prompt, trả lời, công cụ và kết quả. Activity/tool steps mặc định gọn, mở rộng theo yêu cầu. Tệp sửa được gom thành summary có số lượng và nút mở Changes.
- **Trạng thái phiên** đặt gần tên agent và composer; không chỉ dùng animation.
- **Composer đang chạy** vẫn cho phép gửi follow-up nếu CLI/session cho phép; nút Stop luôn ổn định ở cùng vị trí gửi.
- **Quick ask** mở tab phụ trong panel cạnh chat; nhãn “chỉ đọc” và nguồn context được hiển thị.
- **Group chat** hiển thị tên project/session trên từng ô; khi hẹp, chuyển sang tab/stack thay vì ép nhiều cột nhỏ.

### 4.4 Files & Editor

- File tree có search, collapse/expand, trạng thái file thay đổi, menu chuột phải; nhóm file bị loại/chặn không giả thành file có thể đọc.
- Editor header: tab file, dirty indicator, language, line/column, format/language-server status. Tab overflow có danh sách đầy đủ.
- Monaco giữ nguyên là editor; các thao tác tập trung ở toolbar gọn và command palette.
- Khi mở file từ chat, plan hoặc Changes, tab active được làm nổi bật và breadcrumb chỉ vị trí.
- Empty state khi chưa chọn file: gợi ý Quick Open, mở file, tìm trong workspace.
- Conflict khi lưu: hiển thị bản trên đĩa và bản đang sửa; cho phép so sánh trước khi ghi.

### 4.5 Changes / Review

```text
┌ Changes · branch feature/... · +24 −8 · [Review] [Refresh] ──────┐
│ [All] [Modified] [Added] [Deleted] [Search files...]              │
├──────────────────────┬────────────────────────────────────────────┤
│ file list            │ diff một file                               │
│ M src/...            │ - old line                                  │
│ A tests/...          │ + new line     [comment] [revert hunk]       │
└──────────────────────┴────────────────────────────────────────────┘
```

- Trên desktop, danh sách file trái, diff phải; trên mobile, một file mỗi màn với nút quay lại danh sách.
- Summary nêu số file và dòng thêm/xóa, không dùng như trạng thái review đã hoàn tất.
- Hỗ trợ filter/search, next/previous file, copy path, mở editor, xem diff unified/side-by-side nếu hiện có.
- Review comment là ghi chú gửi lại agent trong session; phân biệt với GitHub PR comment. Đánh dấu rõ nếu hành động chỉ tạo prompt nội bộ.
- Revert hunk/file cần confirm và có undo nếu khả thi; không gộp hành động với commit.
- File nhị phân, quá lớn hoặc bị chặn có row giải thích, không để panel trắng.

### 4.6 Terminal, Plans và Background

- Terminal tab: thanh tab terminal có tên, shell, thư mục, exit/running state; toolbar New, Split, Search, Clear, Close. Đóng terminal đang chạy hỏi xác nhận.
- Plans tab: danh sách theo project, status/tiến độ, mở chi tiết và evidence. Tách plan app-local và plan trong project theo nguồn lưu hiện hành.
- Background tab: danh sách task/sub-agent với trạng thái, nguồn session, thời gian và hành động dừng nếu backend hỗ trợ.
- Cảnh báo trạng thái hiển thị khi panel đóng: badge có số hoặc trạng thái cần chú ý; không gửi notification lặp lại.

### 4.7 Git & Project

- Branch selector nằm ở header, hiện branch hiện tại và trạng thái dirty; đổi branch khi có thay đổi chưa lưu sẽ báo hậu quả.
- Git history ở bottom panel: commit, author/date, message, file list; bấm commit xem diff.
- Commit composer có summary sinh từ diff nhưng luôn cho người dùng sửa; staging/commit là thao tác riêng nếu backend hỗ trợ.
- Không dùng “Push” như hành động cốt lõi nếu app hiện không hỗ trợ; mọi thao tác ngoài contract hiện có phải là tính năng riêng.
- Project settings (env vars, setup scripts nếu có) nằm dưới menu project, tách khỏi global Settings.

### 4.8 Settings

Trang Settings có sidebar nhóm trái, search phía trên và form content bên phải; màn nhỏ chuyển thành danh sách nhóm → trang chi tiết.

1. **General**: ngôn ngữ, mở lúc khởi động, mặc định workspace.
2. **Appearance**: theme, density, accent/status colors, preview.
3. **Editor**: font, size, line-height, autosave, tabs, formatting, language servers.
4. **AI & Agents**: CLI readiness, model defaults, effort, permission modes, relay behavior.
5. **Terminal**: shell, typography, scripts, background terminal behavior.
6. **Git & Workspaces**: branch/worktree behavior, default locations, safety confirmation.
7. **Remote & Mobile**: listener status, pair/unpair, connected clients, scope, how to disconnect.
8. **Connections**: đăng nhập CLI/GitHub và tình trạng credential; không hiện secret.
9. **Storage & Data**: dung lượng, attachment, export/cleanup với xác nhận.
10. **Usage & Diagnostics**: số liệu có nguồn, log an toàn, kiểm tra bản cập nhật.

Không chuyển các mục account/team/billing thành UI trong Codexis nếu chưa có backend tương ứng.

### 4.9 Remote Control và mobile companion

**Remote hiện tại của Codexis:** desktop mở WebSocket trên mạng cục bộ, QR chứa host/port/token tạm, điện thoại gửi prompt và nhận sự kiện chat; hộp thoại đóng thì server dừng. Đây không phải relay Internet, host registry hay app mobile Codexis đã hoàn thiện.

**Desktop pairing dialog đề xuất:**

- Title “Kết nối điện thoại”, subtitle nêu cùng Wi-Fi/VPN và giới hạn chức năng hiện có.
- QR trung tâm; bên cạnh có trạng thái `Đang chờ kết nối`, `Đã kết nối (n thiết bị)`, `Mất kết nối`.
- CTA “Dừng chia sẻ” nổi bật; link “Tạo mã mới” thu hồi token cũ.
- Hiện phạm vi: “Thiết bị đã ghép đôi có thể gửi prompt và nhận sự kiện phiên chat đang mở”. Có cảnh báo không chia sẻ QR công khai.
- Nếu không tìm thấy interface mạng, giải thích cách dùng IP/VPN thay vì hiện QR không thể kết nối.

**Mobile companion (đề xuất, chưa tồn tại):**

- Home: chọn máy (khi có nhiều host ở giai đoạn sau), danh sách project/workspace, sort/search; trạng thái online/offline và cần chú ý.
- Workspace: session tabs, timeline sự kiện, prompt composer với nhập giọng nói và ảnh, nút stop, hỏi quyền.
- Review: thay đổi theo file, diff syntax highlight, chọn dòng/hunk và gửi nhận xét về session.
- Mobile không mở terminal tương tác hoặc chỉnh sửa code dài ở đợt đầu; các thao tác này tiếp tục trên desktop.
- Offline state giữ nội dung draft tại máy; không gửi prompt cho tới khi kết nối được khôi phục, không báo “đã gửi” trước ACK từ host.

**Relay Internet/multi-host:** thiết kế riêng sau discovery gồm threat model, TLS, auth/session lifetime, device revocation, host scope, permission prompt, reconnect, port-forward scope, audit không chứa prompt/secret, trạng thái máy ngủ. QR pairing LAN không đủ làm cơ chế Internet.

### 4.10 Onboarding

Onboarding có thể bỏ qua và mở lại trong Settings:

1. Chào mừng + chọn ngôn ngữ/theme.
2. Mở project hoặc clone repository.
3. Kiểm tra Git và các CLI đã có (Claude, Codex, Ollama); cho biết “đã cài/chưa tìm thấy/chưa đăng nhập”.
4. Chọn agent mặc định và mode quyền; giải thích quyền bằng ngôn ngữ dễ hiểu.
5. Tạo session thử hoặc bỏ qua.
6. Kết nối điện thoại là bước tùy chọn, chỉ hiện sau khi người dùng chọn.

Mỗi bước có `Tiếp tục`, `Bỏ qua`, `Quay lại`; không giữ người dùng ở onboarding nếu thiếu một CLI.

## 5. State model và copy

| State                  | Icon/color           | Nhãn                  | Hành động chính                  |
| ---------------------- | -------------------- | --------------------- | -------------------------------- |
| Idle                   | chấm trung tính      | Sẵn sàng              | Gửi yêu cầu                      |
| Running                | spinner + xanh dương | Đang chạy             | Dừng                             |
| Permission needed      | khiên + vàng         | Cần bạn cho phép      | Xem yêu cầu / cho phép / từ chối |
| Failed                 | dấu chấm than + đỏ   | Có lỗi                | Xem lỗi / thử lại                |
| Completed, no changes  | check + xanh lá      | Đã hoàn tất           | Xem câu trả lời                  |
| Completed with changes | check + xanh lá      | Hoàn tất · chờ review | Xem thay đổi                     |
| Stopped                | stop + trung tính    | Đã dừng               | Tiếp tục hoặc gửi việc mới       |
| Remote offline         | biểu tượng máy + xám | Mất kết nối           | Thử kết nối lại                  |

Nguyên tắc copy: tiêu đề ngắn nói trạng thái; dòng phụ nêu nguyên nhân/điều kiện; nút nói hành động. Error luôn có nội dung kỹ thuật có thể copy nhưng không đưa secret, prompt hay đường dẫn nhạy cảm vào log.

## 6. Design system đề xuất

Đây là token khởi điểm để tạo prototype, không phải kết quả đo từ giao diện hiện tại:

### Màu

- `background`: `#171514`; `surface`: `#201E1D`; `surface-raised`: `#292624`.
- `border`: `#373330`; `text-primary`: `#F1EFED`; `text-secondary`: `#AAA5A1`; `text-muted`: `#817B77`.
- `accent`: cam ấm `#E77B4D`; dùng cho hành động AI/primary action, không tô mọi control.
- `info`: `#68A9F7`; `success`: `#45C79A`; `warning`: `#E6B54A`; `danger`: `#EF6A6A`.
- Light theme dùng cặp semantic tương ứng, không đảo màu bằng filter.

### Kích thước và kiểu chữ

- Spacing scale: 4, 8, 12, 16, 20, 24, 32 px.
- App rail: 48 px; project sidebar: 280 px mặc định, giới hạn 240–360 px; row điều hướng 36 px; toolbar 40 px.
- Control height: 32 px compact, 40 px standard, 44 px touch; radius 8 px control, 12 px dialog, 16 px composer.
- UI font: system sans; editor/terminal font: user setting monospace. Body 13–14 px dense desktop, 15–16 px touch/mobile; headings 18/24/32 px.
- Focus ring 2 px có contrast cao; vùng chạm mobile tối thiểu 44×44 px.

### Component set

`AppRail`, `WorkspaceSidebar`, `ProjectRow`, `SessionRow`, `WorkspaceHeader`, `StatusBadge`, `AgentComposer`, `SessionTimeline`, `ActivityDisclosure`, `FileTree`, `EditorTabs`, `ChangesList`, `DiffPane`, `BottomPanelTabs`, `ConnectionStatus`, `EmptyState`, `ErrorState`, `ConfirmActionDialog`, `SettingsNavigation`, `CommandPalette`.

Mọi component dùng token semantic; không hardcode màu theo feature. Icon-only button cần accessible name, tooltip desktop và hit target đủ lớn trên touch.

## 7. Luồng chính và tiêu chí nghiệm thu UX

### Luồng A: bắt đầu làm việc

Home → mở project → chọn branch/worktree → chọn agent/mode → nhập prompt → gửi → theo dõi session.

- Người dùng luôn biết project/branch đích trước khi gửi.
- Thiếu CLI hoặc đăng nhập hiện đúng hướng dẫn sửa, không làm mất prompt.
- Running/permission/failed/completed có nhãn và hành động riêng.

### Luồng B: review thay đổi

Completed with changes → mở Changes → chọn file → xem diff → mở editor hoặc gửi nhận xét agent → kiểm tra lại.

- Mỗi file thay đổi đều tới được diff hoặc giải thích vì sao không preview được.
- Gửi nhận xét nội bộ không bị nhầm với comment trên PR.
- Revert không tự commit và luôn nêu phạm vi.

### Luồng C: tiếp tục từ điện thoại

Desktop bật remote → pair QR → mobile mở workspace/session → theo dõi event → gửi prompt/ảnh → nhận ACK → desktop tiếp tục xử lý.

- UI desktop nói rõ remote đang chạy và cách dừng.
- Mobile phân biệt gửi thành công, đang gửi, mất kết nối và gửi thất bại.
- Bản hiện tại chỉ cam kết cùng mạng/VPN và chat; các màn host picker, permission remote, diff review trên mobile phụ thuộc protocol/mobile app mới.

### Luồng D: sửa cài đặt

Command palette hoặc menu → Settings → tìm setting → thay đổi → preview/feedback → quay lại workspace.

- Settings search đưa người dùng tới đúng nhóm và trường.
- Thay đổi nguy hiểm có cảnh báo trước; các thay đổi thông thường áp dụng ngay hoặc có trạng thái lưu rõ.

## 8. Lộ trình thiết kế và triển khai

1. **P0 — Prototype IA & visual foundation:** app rail/sidebar/header, Home, workspace empty state, token set, status badge. Đầu ra: wireframe desktop rộng/hẹp và prototype clickable.
2. **P1 — Agent work loop:** composer, timeline/state, permission/error, Changes/diff review, terminal panel. Đầu ra: spec component và luồng keyboard.
3. **P1 — Remote LAN refinement:** pairing dialog, trạng thái kết nối và copy; không mở rộng protocol ở đợt UI này.
4. **P2 — Settings/onboarding/responsive:** IA Settings, onboarding, mobile web prototype, accessibility/empty/error/loading.
5. **P3 — Remote relay/multi-host discovery:** threat model, protocol, lifecycle, deployment/operability; sau quyết định sản phẩm mới lập plan thực thi.

Sau khi duyệt thiết kế, tách thành plan code theo vùng UI/backend, giữ nguyên contract Tauri trừ khi plan riêng phê duyệt thay đổi. Thử nghiệm UX trên prototype trước; không dùng “redesign toàn app” làm một PR duy nhất.

## 9. Ngoài phạm vi và rủi ro

- Không đề xuất cloud workspace, organization/team, billing, plugin marketplace, automation server hay PR merge như tính năng đã có.
- Remote hiện tại của Codexis là WebSocket cùng mạng, token ngẫu nhiên tạm thời, tối đa ba phone; chỉ nhận `send` prompt, chuyển sự kiện chat đi ra và server dừng khi hộp thoại đóng. Remote Access Paradev dùng relay và host registration, là một phạm vi kiến trúc khác.
- Tính năng điều khiển mobile nâng cao cần thay đổi protocol và authorization; QR token hiện tại không đủ cho quyền granular hoặc truy cập Internet.
- Một số số liệu context, usage, trạng thái PR hoặc agent có thể chỉ là ước tính/không có nguồn; UI phải ghi nhãn nguồn và giới hạn.
- Cần khảo sát UI thật và các kích thước cửa sổ hiện dùng để hiệu chỉnh wireframe trước khi duyệt visual cuối.

## 10. Nguồn đối chiếu

- Paradev mô tả Home mobile nhóm workspace theo máy/project, status dots cho permission/error/review, composer chọn project/branch/agent/model và luồng review diff trên điện thoại: [Mobile App](https://docs.paradev.com/mobile).
- Paradev mô tả remote qua relay, host/member access, chọn host và giới hạn port forwarding: [Remote Access](https://docs.paradev.com/remote-access).
- Ảnh UI Paradev do người dùng gửi trong yêu cầu.
- Codexis: `README.md`, `docs/system/architecture.md`, `docs/system/session-rail.md`, `docs/system/side-chat.md`, `docs/system/plan-pane.md`, `docs/system/background-tasks.md`, `docs/system/pane-placement.md`, `src/app.tsx`, `src/components/shell/sidebar.tsx`, `src/components/shell/workspace-pane.tsx`, `src-tauri/src/remote.rs`, `src/components/shell/connect-phone-dialog.tsx`.
