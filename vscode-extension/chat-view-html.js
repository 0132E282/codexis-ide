import * as crypto from 'node:crypto';
import * as vscode from 'vscode';
import { addWebviewCacheToken } from './webview-utils.js';

export function createChatHtml(context, webview) {
    const nonce = crypto.randomBytes(16).toString('base64');
    const cacheToken = crypto.randomUUID();
    const mediaRoot = vscode.Uri.joinPath(context.extensionUri, 'media');
    const stylesheet = addWebviewCacheToken(
        webview.asWebviewUri(vscode.Uri.joinPath(mediaRoot, 'chat.css')),
        cacheToken,
    );
    const controlsStylesheet = addWebviewCacheToken(
        webview.asWebviewUri(
            vscode.Uri.joinPath(mediaRoot, 'chat-controls.css'),
        ),
        cacheToken,
    );
    const script = addWebviewCacheToken(
        webview.asWebviewUri(vscode.Uri.joinPath(mediaRoot, 'chat.js')),
        cacheToken,
    );
    const codexIcon = webview.asWebviewUri(
        vscode.Uri.joinPath(mediaRoot, 'codex.png'),
    );
    const claudeIcon = webview.asWebviewUri(
        vscode.Uri.joinPath(mediaRoot, 'claude.svg'),
    );

    return `<!DOCTYPE html>
<html lang="vi">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource}; style-src ${webview.cspSource}; script-src ${webview.cspSource} 'nonce-${nonce}';">
    <link rel="stylesheet" href="${stylesheet}">
    <link rel="stylesheet" href="${controlsStylesheet}">
    <title>Codexis Chat</title>
</head>
<body data-codex-icon="${codexIcon}" data-claude-icon="${claudeIcon}">
    <header class="session-header" aria-label="Các phiên chat">
        <div id="session-tabs" class="session-tabs" role="tablist" aria-label="Phiên chat"></div>
        <div class="session-header-actions">
            <button id="show-sessions" class="session-header-button" type="button" aria-label="Lịch sử phiên chat" title="Lịch sử phiên chat"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5a7 7 0 1 1-6.32 4H3.5l3.1-3.1L9.7 9H7.84A5 5 0 1 0 12 7h-.5V5h.5zM11 8h2v4.2l2.6 1.55-1 1.72-3.6-2.2V8z"/></svg></button>
            <button id="new-chat" class="session-header-button" type="button" aria-label="Chat mới" title="Chat mới"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 3h2v8h8v2h-8v8h-2v-8H3v-2h8z"/></svg></button>
        </div>
    </header>
    <main>
        <div id="messages" class="messages" role="log" aria-live="polite" aria-relevant="additions text"></div>
        <p id="empty-state" class="empty-state">Hỏi về mã nguồn trong workspace đang chọn.</p>
    </main>
    <p id="status" class="status" role="status" aria-live="polite">Đang khởi tạo khung chat…</p>
    <form id="composer" class="composer">
        <div id="attachments" class="attachments" hidden></div>
        <textarea id="prompt" rows="3" aria-label="Tin nhắn" placeholder="Hỏi Codexis về workspace…"></textarea>
        <div class="composer-options">
            <div class="toolbar-row">
                <label class="control">
                    <span>AI</span>
                    <select id="provider" aria-label="Chọn AI">
                        <option value="codex">Codex</option>
                        <option value="claude">Claude</option>
                    </select>
                </label>
                <label class="control workspace-control">
                    <span>Project</span>
                    <select id="workspace" aria-label="Chọn workspace"></select>
                </label>
                <button id="new-session" class="icon-button" type="button" title="Bắt đầu phiên mới" aria-label="Bắt đầu phiên mới">＋</button>
            </div>
            <div class="toolbar-row options-row">
                <label class="control" title="Auto dùng permission mode của CLI. Read-only giới hạn lượt chat ở chế độ chỉ đọc/lập kế hoạch.">
                    <span>Permission</span>
                    <select id="permission-mode" aria-label="Chế độ quyền">
                        <option value="auto">Auto</option>
                        <option value="read-only">Read-only</option>
                        <option value="skip-permissions">Skip permissions</option>
                    </select>
                </label>
                <label class="check-control" title="Tạo Git worktree từ HEAD. Thay đổi chưa commit không được sao chép vào đó.">
                    <input id="worktree" type="checkbox">
                    <span>Worktree</span>
                </label>
                <label id="agent-team-control" class="check-control" title="Bật cờ thử nghiệm Agent Teams của Claude Code. Extension không quản lý thành viên team." hidden>
                    <input id="agent-team" type="checkbox">
                    <span>Agent team</span>
                </label>
                <button id="open-worktree" class="text-button" type="button" hidden>Mở worktree</button>
                <button id="open-codexis-ide" class="text-button" type="button" title="Mở workspace trong Codexis IDE">Mở Codexis IDE</button>
            </div>
        </div>
        <div class="composer-actions">
            <div id="left-actions" class="left-actions">
                <button id="add-file" class="icon-button" type="button" title="Thêm tệp làm ngữ cảnh" aria-label="Thêm tệp">＋</button>
                <button id="mode-icon" class="icon-button mode-icon" type="button" aria-label="Chọn chế độ quyền" title="Chọn chế độ quyền" aria-haspopup="menu" aria-expanded="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 4 5v6c0 5.2 3.4 9.8 8 11 4.6-1.2 8-5.8 8-11V5l-8-3zm0 2.1 6 2.2V11c0 4.1-2.5 7.9-6 9-3.5-1.1-6-4.9-6-9V6.3l6-2.2z"/><path d="m10.8 14.8-2.3-2.3 1.1-1.1 1.2 1.2 3.6-3.6 1.1 1.1-4.7 4.7z"/></svg></button>
                <span id="safety-note" class="safety-note">Auto</span>
            </div>
            <div class="action-buttons">
                <div class="model-picker">
                    <button id="model-picker-trigger" class="model-picker-trigger" type="button" aria-haspopup="dialog" aria-expanded="false" aria-label="Chọn AI và model" disabled>
                        <span id="selected-provider-icon" class="provider-icon-wrap" aria-hidden="true"></span>
                        <span id="selected-model-label">Mặc định</span>
                    </button>
                    <section id="model-picker" class="model-picker-popover" role="dialog" aria-label="Chọn AI và model" hidden>
                        <label class="model-search-wrap"><span aria-hidden="true">⌕</span><input id="model-search" type="search" placeholder="Tìm model" aria-label="Tìm model"></label>
                        <div id="provider-tabs" class="provider-tabs" role="tablist" aria-label="Nhà cung cấp"></div>
                        <div id="model-list" class="model-list" role="tabpanel"></div>
                    </section>
                </div>
                <button id="voice-reply" class="icon-button" type="button" aria-label="Đọc câu trả lời bằng giọng nói" aria-pressed="false" title="Tự đọc câu trả lời; nhấp chuột phải để đọc câu trả lời gần nhất"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10v4h4l5 4V6l-5 4H4zm13.5 2a5.5 5.5 0 0 0-3-4.93v9.86a5.5 5.5 0 0 0 3-4.93zm-3-9.5v2.06a8 8 0 0 1 0 14.88v2.06a10 10 0 0 0 0-19z"/></svg></button>
                <button id="microphone" class="icon-button" type="button" aria-label="Nhập tin nhắn bằng giọng nói" title="Nhập tin nhắn bằng giọng nói"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.93V21h2v-3.07A7 7 0 0 0 19 11h-2z"/></svg></button>
                <button id="cancel" class="secondary-button" type="button" hidden>Hủy</button>
                <div class="mode-picker">
                    <button id="mode-menu-trigger" class="mode-menu-trigger" type="button" aria-haspopup="menu" aria-expanded="false"><span id="mode-menu-label">Auto</span><span aria-hidden="true">⌄</span></button>
                    <div id="mode-menu" class="mode-menu" role="menu" aria-label="Chế độ quyền" hidden>
                        <button type="button" role="menuitemradio" data-mode="auto" aria-checked="true">Auto <span>CLI tự áp dụng quyền</span></button>
                        <button type="button" role="menuitemradio" data-mode="read-only" aria-checked="false">Plan <span>Read-only · Không sửa tệp</span></button>
                        <button type="button" role="menuitemradio" data-mode="skip-permissions" aria-checked="false" title="Bỏ qua xác nhận và sandbox. Chỉ dùng trong môi trường bạn tin cậy.">Skip permissions <span>Bỏ qua xác nhận và sandbox</span></button>
                    </div>
                </div>
                <button id="send" class="send-button" type="submit" aria-label="Gửi tin nhắn" disabled>Gửi</button>
            </div>
        </div>
    </form>
    <script nonce="${nonce}" type="module" src="${script}"></script>
</body>
</html>`;
}
