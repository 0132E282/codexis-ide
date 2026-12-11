import * as os from 'node:os';
import * as path from 'node:path';
import * as fs from 'node:fs';
import * as crypto from 'node:crypto';
import { Buffer } from 'node:buffer';
import process from 'node:process';
import { clearTimeout, setTimeout } from 'node:timers';
import { execFile, spawn } from 'node:child_process';
import * as vscode from 'vscode';

const SESSION_PREFIX = 'codexis.chat.session';
const SESSION_LIST_KEY = 'codexis.chat.sessions';
const PENDING_SESSION_KEY = 'codexis.chat.pending-session';
const PENDING_SESSION_TTL_MS = 5 * 60 * 1000;
const MAX_PROMPT_BYTES = 200_000;
const MAX_EVENT_LINE_CHARS = 2_000_000;
const DELTA_FLUSH_INTERVAL_MS = 30;
const MAX_STDERR_CHARS = 20_000;
const MAX_TOOL_DETAIL_CHARS = 4_000;
const MAX_ATTACHMENTS = 20;
const MAX_SESSION_LOG_PATHS = 100;
const PROVIDERS = new Set(['codex', 'claude']);
const sessionLogPathCache = new Map();
const EXTRA_BIN_DIRS = ['/opt/homebrew/bin', '/usr/local/bin'];
const DEFAULT_MODE = 'auto';
const SUPPORTED_MODES = new Set(['auto', 'read-only', 'skip-permissions']);
const CODEX_FALLBACK_MODELS = [
    { value: 'gpt-5', label: 'GPT-5' },
    { value: 'gpt-5-codex', label: 'GPT-5 Codex' },
];
const CLAUDE_FALLBACK_MODELS = [
    { value: 'claude-sonnet-5-5', label: 'Sonnet 5.5' },
    { value: 'claude-opus-5-5', label: 'Opus 5.5' },
    { value: 'claude-haiku-5-5', label: 'Haiku 5.5' },
];

function addWebviewCacheToken(uri, token) {
    return uri.with({
        query: `${uri.query}${uri.query ? '&' : ''}v=${token}`,
    });
}

class CodexisChatViewProvider {
    constructor(context) {
        this.context = context;
        this.view = undefined;
        this.activeRun = undefined;
        this.disposables = [];
        this.attachments = new Map();
        this.modelRequests = new Map();
        this.sessionsTree = undefined;
        this.selectedProvider = 'codex';
        this.selectedWorkspaceId = '';
        this.displayedSessionEntryId = '';
        this.readOnlySessionTab = false;
        this.pendingActivation = undefined;
        this.webviewReady = false;
    }

    resolveWebviewView(webviewView) {
        this.view = webviewView;
        this.webviewReady = false;
        webviewView.webview.options = {
            enableScripts: true,
            localResourceRoots: [
                vscode.Uri.joinPath(this.context.extensionUri, 'media'),
            ],
        };
        webviewView.webview.html = this.getHtml(webviewView.webview);
        this.disposables.push(
            webviewView.webview.onDidReceiveMessage((message) => {
                void this.handleMessage(message);
            }),
            vscode.workspace.onDidChangeWorkspaceFolders(() => {
                void this.postWorkspaceState();
                this.sessionsTree?.refresh();
            }),
            vscode.workspace.onDidGrantWorkspaceTrust(() => {
                void this.postWorkspaceState();
            }),
        );
        this.postWorkspaceState();
    }

    getHtml(webview) {
        const nonce = crypto.randomBytes(16).toString('base64');
        const cacheToken = crypto.randomUUID();
        const mediaRoot = vscode.Uri.joinPath(
            this.context.extensionUri,
            'media',
        );
        const stylesheet = addWebviewCacheToken(
            webview.asWebviewUri(vscode.Uri.joinPath(mediaRoot, 'chat.css')),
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
    <script nonce="${nonce}" src="${script}" defer></script>
</body>
</html>`;
    }

    async handleMessage(message) {
        if (!isRecord(message) || typeof message.type !== 'string') {
            return;
        }

        switch (message.type) {
            case 'ready':
                this.webviewReady = true;
                await this.postWorkspaceState();
                await this.postSessionHeader();
                if (this.pendingActivation) {
                    const activation = this.pendingActivation;
                    this.pendingActivation = undefined;
                    await this.postMessage({
                        type: 'activate-session',
                        ...activation,
                    });
                }
                break;
            case 'selection-changed':
                if (
                    isProvider(message.provider) &&
                    typeof message.workspaceId === 'string'
                ) {
                    this.selectedProvider = message.provider;
                    this.selectedWorkspaceId = message.workspaceId;
                    const selectedFolder = findWorkspaceFolder(
                        message.workspaceId,
                    );
                    const selectedRecord = selectedFolder
                        ? readSessionRecord(
                              this.context.workspaceState.get(
                                  sessionKey(message.provider, selectedFolder),
                              ),
                          )
                        : undefined;
                    this.displayedSessionEntryId =
                        selectedRecord?.entryId ?? '';
                    this.readOnlySessionTab = false;
                }
                await this.postSessionHeader();
                this.sessionsTree?.refresh();
                await this.postSelectionState(
                    message.provider,
                    message.workspaceId,
                );
                break;
            case 'set-option':
                await this.setOption(message);
                break;
            case 'load-models':
                await this.postModels(message.provider);
                break;
            case 'load-model-favorites':
                await this.postMessage({
                    type: 'model-favorites',
                    favorites: this.context.globalState.get(
                        'codexis.chat.model-favorites',
                        [],
                    ),
                });
                break;
            case 'set-model-favorites':
                if (
                    Array.isArray(message.favorites) &&
                    message.favorites.every((item) => typeof item === 'string')
                ) {
                    await this.context.globalState.update(
                        'codexis.chat.model-favorites',
                        message.favorites,
                    );
                }
                break;
            case 'add-file':
                await this.addFiles(message.workspaceId);
                break;
            case 'remove-attachment':
                await this.removeAttachment(message.id);
                break;
            case 'voice-reply':
                await this.setVoiceReply(message.enabled);
                break;
            case 'open-worktree':
                await this.openWorktree(message.provider, message.workspaceId);
                break;
            case 'open-codexis-ide':
                await this.openCodexisIde(message.workspaceId);
                break;
            case 'send':
                await this.sendMessage(message);
                break;
            case 'cancel':
                this.cancelMessage(message.id);
                break;
            case 'new-session':
                await this.startNewSession(
                    message.provider,
                    message.workspaceId,
                );
                break;
            case 'select-session':
                if (isRequestId(message.entryId)) {
                    await this.selectSession(message.entryId);
                }
                break;
            case 'select-chat-tab':
                if (isRequestId(message.entryId)) {
                    await this.selectChatTab(message.entryId);
                }
                break;
            case 'open-sessions':
                await vscode.commands.executeCommand(
                    'workbench.view.extension.codexis-sessions-container',
                );
                break;
        }
    }

    async postSessionHeader() {
        const entries = readSessionEntries(
            this.context.globalState.get(SESSION_LIST_KEY, []),
        );
        const folder = findWorkspaceFolder(this.selectedWorkspaceId);
        const activeRecord = folder
            ? readSessionRecord(
                  this.context.workspaceState.get(
                      sessionKey(this.selectedProvider, folder),
                  ),
              )
            : undefined;
        const activeEntry = this.displayedSessionEntryId
            ? entries.find((entry) => entry.id === this.displayedSessionEntryId)
            : activeRecord?.entryId
              ? entries.find(
                    (entry) =>
                        entry.id === activeRecord.entryId &&
                        entry.provider === this.selectedProvider &&
                        entry.workspaceId === this.selectedWorkspaceId,
                )
              : undefined;

        const sessionTabs = [...entries]
            .sort((first, second) => second.updatedAt - first.updatedAt)
            .map((entry) => ({
                id: entry.id,
                title:
                    entry.title && entry.title !== 'New session'
                        ? entry.title
                        : 'Untitled',
                tooltip: `${entry.title || 'Untitled'}\n${entry.workspaceName} · ${entry.provider === 'codex' ? 'Codex' : 'Claude'}`,
                active: entry.id === activeEntry?.id,
            }));
        if (!sessionTabs.some((entry) => entry.active)) {
            sessionTabs.unshift({ id: '', title: 'Untitled', active: true });
        }

        await this.postMessage({
            type: 'session-header',
            sessions: sessionTabs,
        });
    }

    async postWorkspaceState() {
        const folders = vscode.workspace.workspaceFolders ?? [];
        const activeFolder = vscode.window.activeTextEditor
            ? vscode.workspace.getWorkspaceFolder(
                  vscode.window.activeTextEditor.document.uri,
              )
            : undefined;

        await this.postMessage({
            type: 'workspace-state',
            folders: folders.map((folder) => ({
                id: folder.uri.toString(),
                name: folder.name,
            })),
            selectedId:
                activeFolder?.uri.toString() ??
                folders[0]?.uri.toString() ??
                '',
            trusted: vscode.workspace.isTrusted,
            voiceReply: this.context.globalState.get(
                'codexis.voiceReply',
                false,
            ),
        });
    }

    async postSelectionState(provider, workspaceId) {
        if (!isProvider(provider) || typeof workspaceId !== 'string') {
            return;
        }
        const folder = findWorkspaceFolder(workspaceId);
        if (!folder) {
            return;
        }
        const record = readSessionRecord(
            this.context.workspaceState.get(sessionKey(provider, folder)),
        );
        const storedMode = this.context.workspaceState.get(
            optionKey('mode', provider, folder),
        );
        const savedWorktree = this.context.workspaceState.get(
            worktreeSettingKey(provider, folder),
            false,
        );
        const savedModel = this.context.workspaceState.get(
            optionKey('model', provider, folder),
            '',
        );
        const agentTeam =
            provider === 'claude'
                ? this.context.workspaceState.get(
                      optionKey('agentTeam', provider, folder),
                      false,
                  )
                : false;
        await this.postMessage({
            type: 'selection-state',
            provider,
            workspaceId,
            hasSession: isValidSessionId(record.sessionId),
            mode: isMode(storedMode) ? storedMode : DEFAULT_MODE,
            model: typeof savedModel === 'string' ? savedModel : '',
            agentTeam: agentTeam === true,
            worktree: record.sessionId
                ? record.worktree !== null
                : savedWorktree === true,
            worktreeLocked: isValidSessionId(record.sessionId),
            worktreePath: record.worktree?.folderPath ?? '',
        });
        await this.postMessage({
            type: 'attachments',
            workspaceId,
            items: this.listAttachments(workspaceId),
        });
        await this.postModels(provider);
    }

    async postModels(provider) {
        if (!isProvider(provider)) {
            return;
        }
        let request = this.modelRequests.get(provider);
        if (!request) {
            request = loadModels(provider).catch(() =>
                fallbackModels(provider),
            );
            this.modelRequests.set(provider, request);
        }
        await this.postMessage({
            type: 'models',
            provider,
            models: await request,
        });
    }

    async setOption(message) {
        const { name, provider, workspaceId, value } = message;
        if (!isProvider(provider) || typeof workspaceId !== 'string') {
            return;
        }
        const folder = findWorkspaceFolder(workspaceId);
        if (!folder || this.activeRun) {
            return;
        }

        if (name === 'mode' && isMode(value)) {
            await this.context.workspaceState.update(
                optionKey('mode', provider, folder),
                value,
            );
        } else if (name === 'model' && isModel(value)) {
            await this.context.workspaceState.update(
                optionKey('model', provider, folder),
                value,
            );
        } else if (
            name === 'agentTeam' &&
            provider === 'claude' &&
            typeof value === 'boolean'
        ) {
            await this.context.workspaceState.update(
                optionKey('agentTeam', provider, folder),
                value,
            );
        } else if (name === 'worktree' && typeof value === 'boolean') {
            const record = readSessionRecord(
                this.context.workspaceState.get(sessionKey(provider, folder)),
            );
            if (isValidSessionId(record.sessionId)) {
                await this.postSelectionState(provider, workspaceId);
                await this.postMessage({
                    type: 'notice',
                    message:
                        'Chế độ Worktree của phiên hiện tại đã cố định. Bắt đầu phiên mới để đổi chế độ.',
                });
                return;
            }
            await this.context.workspaceState.update(
                worktreeSettingKey(provider, folder),
                value,
            );
        } else {
            return;
        }

        await this.postSelectionState(provider, workspaceId);
    }

    async addFiles(workspaceId) {
        if (typeof workspaceId !== 'string' || !vscode.workspace.isTrusted) {
            return;
        }
        const folder = findWorkspaceFolder(workspaceId);
        if (!folder) {
            return;
        }
        const selected = await vscode.window.showOpenDialog({
            canSelectFiles: true,
            canSelectFolders: false,
            canSelectMany: true,
            defaultUri: folder.uri,
            openLabel: 'Thêm vào chat',
            title: `Chọn tệp trong ${folder.name}`,
        });
        if (!selected || selected.length === 0) {
            return;
        }

        try {
            const root = await fs.promises.realpath(folder.uri.fsPath);
            for (const uri of selected.slice(0, MAX_ATTACHMENTS)) {
                const filePath = await fs.promises.realpath(uri.fsPath);
                const relativePath = path.relative(root, filePath);
                if (
                    relativePath === '' ||
                    relativePath.startsWith(`..${path.sep}`) ||
                    relativePath === '..' ||
                    path.isAbsolute(relativePath)
                ) {
                    throw new Error(
                        'Chỉ có thể đính kèm tệp nằm trong workspace đã chọn.',
                    );
                }
                const attachment = {
                    id: crypto.randomUUID(),
                    folderId: workspaceId,
                    filePath,
                    relativePath,
                    name: path.basename(filePath),
                };
                this.attachments.set(attachment.id, attachment);
            }
            await this.postMessage({
                type: 'attachments',
                workspaceId,
                items: this.listAttachments(workspaceId),
            });
            if (selected.length > MAX_ATTACHMENTS) {
                await this.postMessage({
                    type: 'notice',
                    message: `Đã thêm tối đa ${MAX_ATTACHMENTS} tệp.`,
                });
            }
        } catch (error) {
            await this.postMessage({
                type: 'notice',
                message: errorMessage(error),
            });
        }
    }

    listAttachments(workspaceId) {
        return [...this.attachments.values()]
            .filter((attachment) => attachment.folderId === workspaceId)
            .map(({ id, name, relativePath }) => ({ id, name, relativePath }));
    }

    async removeAttachment(id) {
        if (typeof id !== 'string') {
            return;
        }
        const attachment = this.attachments.get(id);
        if (!attachment) {
            return;
        }
        this.attachments.delete(id);
        await this.postMessage({
            type: 'attachments',
            workspaceId: attachment.folderId,
            items: this.listAttachments(attachment.folderId),
        });
    }

    async setVoiceReply(enabled) {
        if (typeof enabled !== 'boolean') {
            return;
        }
        await this.context.globalState.update('codexis.voiceReply', enabled);
        await this.postMessage({ type: 'voice-reply-state', enabled });
    }

    async openWorktree(provider, workspaceId) {
        if (!isProvider(provider) || typeof workspaceId !== 'string') {
            return;
        }
        const folder = findWorkspaceFolder(workspaceId);
        if (!folder) {
            return;
        }
        const record = readSessionRecord(
            this.context.workspaceState.get(sessionKey(provider, folder)),
        );
        if (!record.worktree?.folderPath) {
            return;
        }
        await vscode.commands.executeCommand(
            'vscode.openFolder',
            vscode.Uri.file(record.worktree.folderPath),
            true,
        );
    }

    async openCodexisIde(workspaceId) {
        if (typeof workspaceId !== 'string') {
            return;
        }
        const folder = findWorkspaceFolder(workspaceId);
        if (!folder) {
            return;
        }

        let workspacePath;
        try {
            workspacePath = await fs.promises.realpath(folder.uri.fsPath);
            if (!(await fs.promises.stat(workspacePath)).isDirectory()) {
                throw new Error('Workspace không phải là thư mục.');
            }
        } catch (error) {
            void vscode.window.showErrorMessage(
                `Không mở được workspace trong Codexis IDE: ${errorMessage(error)}`,
            );
            return;
        }

        const executable = findCodexisIde();
        if (!executable) {
            void vscode.window.showErrorMessage(
                'Không tìm thấy Codexis IDE. Hãy cài ứng dụng vào vị trí mặc định hoặc thêm codexis-ide vào PATH.',
            );
            return;
        }

        try {
            const child = spawn(executable, [], {
                detached: true,
                stdio: 'ignore',
                env: {
                    ...process.env,
                    RYNOX_WORKSPACE: workspacePath,
                },
                shell: false,
            });
            child.once('error', (error) => {
                void vscode.window.showErrorMessage(
                    `Không mở được Codexis IDE: ${errorMessage(error)}`,
                );
            });
            child.unref();
        } catch (error) {
            void vscode.window.showErrorMessage(
                `Không mở được Codexis IDE: ${errorMessage(error)}`,
            );
        }
    }

    async sendMessage(message) {
        const { id, provider, workspaceId, prompt } = message;
        if (
            !isRequestId(id) ||
            !isProvider(provider) ||
            typeof workspaceId !== 'string'
        ) {
            return;
        }
        if (this.readOnlySessionTab) {
            await this.postMessage({
                type: 'turn-error',
                id,
                error: 'Đây là lịch sử của project khác. Chọn project tương ứng hoặc bắt đầu chat mới trước khi gửi tin nhắn.',
            });
            return;
        }
        if (typeof prompt !== 'string') {
            await this.postMessage({
                type: 'turn-error',
                id,
                error: 'Tin nhắn không hợp lệ.',
            });
            return;
        }
        if (!vscode.workspace.isTrusted) {
            await this.postMessage({
                type: 'turn-error',
                id,
                error: 'Hãy tin cậy workspace trong VS Code để cho phép CLI đọc mã nguồn.',
            });
            return;
        }
        if (this.activeRun) {
            await this.postMessage({
                type: 'turn-error',
                id,
                error: 'Đang có một lượt chat chạy. Hãy chờ hoặc hủy lượt đó.',
            });
            return;
        }

        const folder = findWorkspaceFolder(workspaceId);
        if (!folder) {
            await this.postMessage({
                type: 'turn-error',
                id,
                error: 'Workspace không còn mở. Chọn lại workspace rồi gửi tin nhắn.',
            });
            return;
        }

        let executable;
        try {
            executable = findCli(provider);
        } catch (error) {
            await this.postMessage({
                type: 'turn-error',
                id,
                error: errorMessage(error),
            });
            return;
        }

        const sessionKeyValue = sessionKey(provider, folder);
        const record = readSessionRecord(
            this.context.workspaceState.get(sessionKeyValue),
        );
        const sessionId = isValidSessionId(record.sessionId)
            ? record.sessionId
            : undefined;
        let worktree = record.worktree;
        const worktreeEnabled =
            this.context.workspaceState.get(
                worktreeSettingKey(provider, folder),
                false,
            ) === true;
        if (sessionId && worktreeEnabled !== (worktree !== null)) {
            await this.postMessage({
                type: 'turn-error',
                id,
                error: 'Đổi chế độ Worktree cần bắt đầu phiên chat mới để tránh nối phiên vào sai thư mục.',
            });
            return;
        }
        if (!sessionId && worktreeEnabled && worktree === null) {
            try {
                worktree = await ensureWorktree(
                    folder,
                    this.context.globalStorageUri.fsPath,
                );
                await this.context.workspaceState.update(sessionKeyValue, {
                    sessionId: null,
                    worktree,
                });
            } catch (error) {
                await this.postMessage({
                    type: 'turn-error',
                    id,
                    error: `Không tạo được Worktree: ${errorMessage(error)}`,
                });
                return;
            }
        }
        if (!sessionId && !worktreeEnabled) {
            worktree = null;
        }
        const cwd = worktree
            ? path.join(worktree.folderPath, worktree.relativePath)
            : folder.uri.fsPath;
        const attachmentIds = Array.isArray(message.attachments)
            ? message.attachments.filter(isRequestId).slice(0, MAX_ATTACHMENTS)
            : [];
        const attachments = attachmentIds
            .map((attachmentId) => this.attachments.get(attachmentId))
            .filter(
                (attachment) =>
                    attachment !== undefined &&
                    attachment.folderId === workspaceId,
            );
        const promptParts = [prompt.trim()];
        for (const attachment of attachments) {
            promptParts.push(`@${path.resolve(cwd, attachment.relativePath)}`);
        }
        const fullPrompt = promptParts.filter(Boolean).join('\n');
        if (!fullPrompt.trim()) {
            await this.postMessage({
                type: 'turn-error',
                id,
                error: 'Nhập tin nhắn hoặc đính kèm tệp trước khi gửi.',
            });
            return;
        }
        if (
            Buffer.byteLength(fullPrompt, 'utf8') > MAX_PROMPT_BYTES ||
            fullPrompt.includes('\0')
        ) {
            await this.postMessage({
                type: 'turn-error',
                id,
                error: 'Tin nhắn quá dài hoặc không hợp lệ.',
            });
            return;
        }

        const savedMode = this.context.workspaceState.get(
            optionKey('mode', provider, folder),
        );
        const mode = isMode(savedMode) ? savedMode : DEFAULT_MODE;
        const savedModel = this.context.workspaceState.get(
            optionKey('model', provider, folder),
            '',
        );
        const model =
            isModel(savedModel) && savedModel !== '' ? savedModel : undefined;
        const agentTeam =
            provider === 'claude' &&
            this.context.workspaceState.get(
                optionKey('agentTeam', provider, folder),
                false,
            ) === true;
        const args = turnArguments(provider, sessionId, mode, model);
        const environment = {
            ...process.env,
            PATH: searchPath(),
        };
        if (agentTeam) {
            environment.CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS = '1';
        }
        let child;
        try {
            child = spawn(executable, args, {
                cwd,
                detached: process.platform !== 'win32',
                env: environment,
                shell: false,
                windowsHide: true,
                stdio: ['pipe', 'pipe', 'pipe'],
            });
        } catch (error) {
            await this.postMessage({
                type: 'turn-error',
                id,
                error: `Không khởi chạy được ${provider}: ${errorMessage(error)}`,
            });
            return;
        }

        const run = {
            id,
            provider,
            folder,
            worktree,
            title: prompt.trim().split(/\r?\n/, 1)[0].slice(0, 80),
            child,
            cancelled: false,
            stopRequested: false,
            settled: false,
            error: '',
            lineBuffer: '',
            stderr: '',
            assistantText: '',
            pendingAssistantText: '',
            deltaFlushTimer: undefined,
            fallbackText: '',
            sawClaudeDelta: false,
            forceKillTimer: undefined,
        };
        this.activeRun = run;
        await this.postMessage({
            type: 'turn-started',
            id,
            provider,
            workspaceId,
            resumed: isValidSessionId(sessionId),
            worktreePath: worktree?.folderPath ?? '',
            mode,
            model: model ?? '',
            agentTeam,
        });

        child.stdout.setEncoding('utf8');
        child.stdout.on('data', (chunk) => this.consumeOutput(run, chunk));
        child.stderr.setEncoding('utf8');
        child.stderr.on('data', (chunk) => {
            run.stderr = (run.stderr + chunk).slice(-MAX_STDERR_CHARS);
        });
        child.on('error', (error) => {
            this.finishRun(
                run,
                null,
                `Không chạy được ${provider}: ${errorMessage(error)}`,
            );
        });
        child.on('close', (code, signal) => {
            this.consumeLineBuffer(run);
            const exitDetail =
                code === null
                    ? `CLI dừng bất thường${signal ? ` (${signal})` : ''}.`
                    : `CLI kết thúc với mã ${code}.`;
            this.finishRun(
                run,
                code,
                run.error ||
                    (code === 0 ? '' : this.stderrError(run, exitDetail)),
            );
        });

        child.stdin.on('error', (error) => {
            if (!run.cancelled) {
                run.error = `Không gửi được tin nhắn cho ${provider}: ${errorMessage(error)}`;
            }
        });
        child.stdin.end(fullPrompt);
    }

    consumeOutput(run, chunk) {
        run.lineBuffer += chunk;
        if (
            run.lineBuffer.length > MAX_EVENT_LINE_CHARS &&
            !run.lineBuffer.includes('\n')
        ) {
            run.error = 'CLI trả về một sự kiện quá lớn; đã dừng lượt chat.';
            this.stopChild(run);
            return;
        }
        let newline = run.lineBuffer.indexOf('\n');
        while (newline !== -1) {
            const line = run.lineBuffer.slice(0, newline).replace(/\r$/, '');
            run.lineBuffer = run.lineBuffer.slice(newline + 1);
            this.consumeLine(run, line);
            newline = run.lineBuffer.indexOf('\n');
        }
    }

    consumeLineBuffer(run) {
        if (run.lineBuffer.trim()) {
            this.consumeLine(run, run.lineBuffer.trim());
        }
        run.lineBuffer = '';
    }

    consumeLine(run, line) {
        if (line.length > MAX_EVENT_LINE_CHARS) {
            run.error = 'CLI trả về một sự kiện quá lớn; đã dừng lượt chat.';
            this.stopChild(run);
            return;
        }

        let event;
        try {
            event = JSON.parse(line);
        } catch {
            return;
        }
        if (!isRecord(event) || typeof event.type !== 'string') {
            return;
        }

        if (run.provider === 'codex') {
            this.consumeCodexEvent(run, event);
        } else {
            this.consumeClaudeEvent(run, event);
        }
    }

    consumeCodexEvent(run, event) {
        if (
            event.type === 'thread.started' &&
            isValidSessionId(event.thread_id)
        ) {
            void this.saveSession(run, event.thread_id);
            return;
        }
        if (
            ['item.started', 'item.updated', 'item.completed'].includes(
                event.type,
            ) &&
            isRecord(event.item)
        ) {
            const item = event.item;
            if (
                event.type === 'item.completed' &&
                item.type === 'agent_message' &&
                typeof item.text === 'string'
            ) {
                this.appendAssistantText(run, item.text);
            } else {
                this.consumeCodexItem(run, item, event.type);
            }
            return;
        }
        if (event.type === 'turn.failed') {
            run.error =
                isRecord(event.error) && typeof event.error.message === 'string'
                    ? event.error.message
                    : 'Codex không hoàn thành lượt chat.';
            return;
        }
        if (/approval|permission/i.test(event.type)) {
            run.error =
                'Codex yêu cầu phê duyệt thao tác. Khung chat này không xử lý hộp thoại phê duyệt; hãy dùng Codexis IDE đầy đủ cho thao tác đó.';
            this.stopChild(run);
        }
    }

    consumeCodexItem(run, item, eventType) {
        const itemId =
            typeof item.id === 'string' ? item.id : `${item.type}-${run.id}`;
        const isCompleted = eventType === 'item.completed';
        const hasFailed =
            item.status === 'failed' ||
            (typeof item.exit_code === 'number' && item.exit_code !== 0);
        const status = hasFailed ? 'error' : isCompleted ? 'ok' : 'running';

        if (item.type === 'command_execution') {
            this.postToolEvent(run, {
                id: itemId,
                name: 'Command',
                description:
                    typeof item.command === 'string' ? item.command : '',
                input: typeof item.command === 'string' ? item.command : '',
                output:
                    typeof item.aggregated_output === 'string'
                        ? item.aggregated_output.slice(-MAX_TOOL_DETAIL_CHARS)
                        : '',
                status,
            });
            return;
        }

        if (item.type === 'file_change') {
            const files = Array.isArray(item.changes)
                ? item.changes.flatMap((change) =>
                      isRecord(change) && typeof change.path === 'string'
                          ? [
                                {
                                    path: change.path,
                                    kind:
                                        typeof change.kind === 'string'
                                            ? change.kind
                                            : 'change',
                                },
                            ]
                          : [],
                  )
                : [];
            if (files.length > 0) {
                this.postToolEvent(run, {
                    id: itemId,
                    name: 'File changes',
                    description: `${files.length} file${files.length === 1 ? '' : 's'}`,
                    input: '',
                    files,
                    status,
                });
            }
            return;
        }

        if (item.type === 'mcp_tool_call') {
            this.postToolEvent(run, {
                id: itemId,
                name:
                    [item.server, item.tool]
                        .filter(
                            (part) => typeof part === 'string' && part !== '',
                        )
                        .join(' · ') || 'MCP tool',
                description: 'MCP tool call',
                input: safeEventText(item.arguments),
                output: safeEventText(item.result).slice(
                    -MAX_TOOL_DETAIL_CHARS,
                ),
                status,
            });
            return;
        }

        if (item.type === 'web_search') {
            this.postToolEvent(run, {
                id: itemId,
                name: 'Web search',
                description:
                    typeof item.query === 'string'
                        ? item.query
                        : 'Searching the web',
                input: typeof item.query === 'string' ? item.query : '',
                output: safeEventText(item.results).slice(
                    -MAX_TOOL_DETAIL_CHARS,
                ),
                status,
            });
        }
    }

    consumeClaudeEvent(run, event) {
        if (
            event.type === 'system' &&
            event.subtype === 'init' &&
            isValidSessionId(event.session_id)
        ) {
            void this.saveSession(run, event.session_id);
            return;
        }
        if (event.type === 'stream_event' && isRecord(event.event)) {
            const delta = event.event.delta;
            if (
                event.parent_tool_use_id == null &&
                event.event.type === 'content_block_delta' &&
                isRecord(delta) &&
                delta.type === 'text_delta' &&
                typeof delta.text === 'string'
            ) {
                run.sawClaudeDelta = true;
                this.appendAssistantText(run, delta.text);
            }
            return;
        }
        if (
            event.type === 'assistant' &&
            !event.parent_tool_use_id &&
            isRecord(event.message)
        ) {
            const content = event.message.content;
            if (Array.isArray(content)) {
                for (const part of content) {
                    if (!isRecord(part) || typeof part.type !== 'string') {
                        continue;
                    }
                    if (part.type === 'text' && typeof part.text === 'string') {
                        run.fallbackText += part.text;
                    } else if (
                        part.type === 'tool_use' &&
                        typeof part.id === 'string' &&
                        typeof part.name === 'string'
                    ) {
                        this.postToolEvent(run, claudeToolEvent(part));
                    }
                }
            }
            return;
        }
        if (
            event.type === 'user' &&
            !event.parent_tool_use_id &&
            isRecord(event.message) &&
            Array.isArray(event.message.content)
        ) {
            for (const part of event.message.content) {
                if (
                    isRecord(part) &&
                    part.type === 'tool_result' &&
                    typeof part.tool_use_id === 'string'
                ) {
                    this.postToolEvent(run, {
                        id: part.tool_use_id,
                        name: 'Tool result',
                        description: '',
                        input: '',
                        output: claudeToolOutput(part.content),
                        status: part.is_error === true ? 'error' : 'ok',
                    });
                }
            }
            return;
        }
        if (event.type === 'control_request') {
            run.error =
                'Claude yêu cầu phê duyệt một thao tác. Khung chat này không xử lý hộp thoại phê duyệt; lượt chat đã dừng.';
            this.stopChild(run);
            return;
        }
        if (
            event.type === 'rate_limit_event' &&
            isRecord(event.rate_limit_info) &&
            event.rate_limit_info.status === 'rejected'
        ) {
            run.error = 'Claude đã từ chối lượt chat do giới hạn tài khoản.';
            return;
        }
        if (event.type === 'result' && event.is_error === true) {
            run.error =
                typeof event.result === 'string' && event.result
                    ? event.result
                    : 'Claude không hoàn thành lượt chat.';
        }
    }

    async saveSession(run, sessionId) {
        try {
            const currentRecord = readSessionRecord(
                this.context.workspaceState.get(
                    sessionKey(run.provider, run.folder),
                ),
            );
            const entryId = currentRecord.entryId ?? crypto.randomUUID();
            await this.context.workspaceState.update(
                sessionKey(run.provider, run.folder),
                { sessionId, worktree: run.worktree, entryId },
            );
            const entries = readSessionEntries(
                this.context.globalState.get(SESSION_LIST_KEY, []),
            );
            const existingEntry = entries.find((entry) => entry.id === entryId);
            this.displayedSessionEntryId = entryId;
            this.readOnlySessionTab = false;
            await this.saveSessionEntry({
                id: entryId,
                provider: run.provider,
                workspaceId: run.folder.uri.toString(),
                workspaceName: run.folder.name,
                title:
                    existingEntry?.title &&
                    existingEntry.title !== 'New session'
                        ? existingEntry.title
                        : run.title || 'New session',
                sessionId,
                worktree: run.worktree,
                updatedAt: Date.now(),
            });
            await this.postSelectionState(
                run.provider,
                run.folder.uri.toString(),
            );
        } catch (error) {
            run.error = `Không lưu được phiên chat: ${errorMessage(error)}`;
        }
    }

    appendAssistantText(run, text) {
        if (!text) {
            return;
        }
        run.assistantText += text;
        run.pendingAssistantText += text;
        if (!run.deltaFlushTimer) {
            run.deltaFlushTimer = setTimeout(() => {
                this.flushAssistantText(run);
            }, DELTA_FLUSH_INTERVAL_MS);
        }
    }

    flushAssistantText(run) {
        if (run.deltaFlushTimer) {
            clearTimeout(run.deltaFlushTimer);
            run.deltaFlushTimer = undefined;
        }
        if (!run.pendingAssistantText) {
            return;
        }
        const text = run.pendingAssistantText;
        run.pendingAssistantText = '';
        void this.postMessage({ type: 'delta', id: run.id, text });
    }

    postToolEvent(run, tool) {
        if (!tool.id || !tool.name) return;
        void this.postMessage({
            type: 'tool-event',
            id: run.id,
            tool: {
                ...tool,
                input: String(tool.input ?? '').slice(0, MAX_TOOL_DETAIL_CHARS),
                output: String(tool.output ?? '').slice(-MAX_TOOL_DETAIL_CHARS),
                description: String(tool.description ?? '').slice(0, 200),
                files: Array.isArray(tool.files)
                    ? tool.files.map((file) => ({
                          path: String(file.path ?? '').slice(0, 1000),
                          kind: String(file.kind ?? 'change').slice(0, 40),
                          ...(typeof file.before === 'string'
                              ? {
                                    before: file.before.slice(
                                        0,
                                        MAX_TOOL_DETAIL_CHARS,
                                    ),
                                }
                              : {}),
                          ...(typeof file.after === 'string'
                              ? {
                                    after: file.after.slice(
                                        0,
                                        MAX_TOOL_DETAIL_CHARS,
                                    ),
                                }
                              : {}),
                      }))
                    : [],
                status: ['running', 'ok', 'error'].includes(tool.status)
                    ? tool.status
                    : 'running',
            },
        });
    }

    cancelMessage(id) {
        if (!this.activeRun || this.activeRun.id !== id) {
            return;
        }
        this.activeRun.cancelled = true;
        this.stopChild(this.activeRun);
    }

    stopChild(run) {
        if (run.settled || run.stopRequested) {
            return;
        }
        run.stopRequested = true;
        signalChild(run, 'SIGTERM');
        run.forceKillTimer = setTimeout(() => {
            if (!run.settled) {
                signalChild(run, 'SIGKILL');
            }
        }, 1500);
    }

    finishRun(run, code, error) {
        if (run.settled) {
            return;
        }
        this.flushAssistantText(run);
        run.settled = true;
        if (run.forceKillTimer) {
            clearTimeout(run.forceKillTimer);
        }
        if (this.activeRun === run) {
            this.activeRun = undefined;
        }

        if (run.cancelled) {
            void this.postMessage({ type: 'turn-cancelled', id: run.id });
            return;
        }
        if (error) {
            void this.postMessage({ type: 'turn-error', id: run.id, error });
            return;
        }
        if (
            run.provider === 'claude' &&
            !run.sawClaudeDelta &&
            run.fallbackText
        ) {
            this.appendAssistantText(run, run.fallbackText);
        }
        this.flushAssistantText(run);
        if (code !== 0) {
            void this.postMessage({
                type: 'turn-error',
                id: run.id,
                error: this.stderrError(
                    run,
                    `CLI kết thúc với mã ${code ?? 'không xác định'}.`,
                ),
            });
            return;
        }
        if (!run.assistantText) {
            void this.postMessage({
                type: 'turn-error',
                id: run.id,
                error: 'CLI đã kết thúc nhưng không trả về nội dung chat.',
            });
            return;
        }
        void this.postMessage({ type: 'turn-finished', id: run.id });
    }

    stderrError(run, fallback) {
        const detail = run.stderr.trim();
        return detail ? `${fallback}\n${detail}` : fallback;
    }

    async startNewSession(provider, workspaceId) {
        if (!isProvider(provider) || typeof workspaceId !== 'string') {
            return;
        }
        const folder = findWorkspaceFolder(workspaceId);
        if (!folder) {
            return;
        }
        await this.context.workspaceState.update(
            sessionKey(provider, folder),
            undefined,
        );
        this.selectedProvider = provider;
        this.selectedWorkspaceId = workspaceId;
        this.displayedSessionEntryId = '';
        this.readOnlySessionTab = false;
        this.sessionsTree?.refresh();
        await this.postSessionHeader();
        await this.postMessage({
            type: 'notice',
            message: `Đã bắt đầu phiên ${provider} mới cho ${folder.name}.`,
        });
        await this.postSelectionState(provider, workspaceId);
    }

    async saveSessionEntry(entry) {
        const entries = readSessionEntries(
            this.context.globalState.get(SESSION_LIST_KEY, []),
        );
        const index = entries.findIndex((item) => item.id === entry.id);
        if (index === -1) {
            entries.unshift(entry);
        } else {
            entries[index] = { ...entries[index], ...entry };
        }
        await this.context.globalState.update(
            SESSION_LIST_KEY,
            entries.slice(0, 100),
        );
        this.sessionsTree?.refresh();
        await this.postSessionHeader();
    }

    async selectSession(entryId) {
        const entry = readSessionEntries(
            this.context.globalState.get(SESSION_LIST_KEY, []),
        ).find((item) => item.id === entryId);
        if (!entry || !entry.sessionId) {
            return;
        }
        if (this.activeRun) {
            void vscode.window.showInformationMessage(
                'Hãy chờ hoặc hủy lượt chat đang chạy trước khi đổi phiên.',
            );
            return;
        }
        const folder = findWorkspaceFolder(entry.workspaceId);
        if (!folder) {
            const uri = await sessionFolderUri(entry.workspaceId);
            if (!uri) {
                void vscode.window.showErrorMessage(
                    `Không tìm thấy thư mục project “${entry.workspaceName}” của phiên này.`,
                );
                return;
            }
            const pendingSession = {
                version: 1,
                requestId: crypto.randomUUID(),
                entryId: entry.id,
                provider: entry.provider,
                sessionId: entry.sessionId,
                workspaceId: entry.workspaceId,
                expiresAt: Date.now() + PENDING_SESSION_TTL_MS,
            };
            await this.context.globalState.update(
                PENDING_SESSION_KEY,
                pendingSession,
            );
            try {
                const opened = await vscode.commands.executeCommand(
                    'vscode.openFolder',
                    uri,
                    true,
                );
                if (opened === false) {
                    await clearPendingSession(
                        this.context.globalState,
                        pendingSession.requestId,
                    );
                    void vscode.window.showInformationMessage(
                        `Mở project “${entry.workspaceName}” đã bị hủy.`,
                    );
                }
            } catch (error) {
                await clearPendingSession(
                    this.context.globalState,
                    pendingSession.requestId,
                );
                void vscode.window.showErrorMessage(
                    `Không mở được project “${entry.workspaceName}”: ${errorMessage(error)}`,
                );
            }
            return;
        }
        const history = await readSessionHistory(entry);
        this.displayedSessionEntryId = entry.id;
        this.readOnlySessionTab = false;
        await this.context.workspaceState.update(
            sessionKey(entry.provider, folder),
            {
                sessionId: entry.sessionId,
                worktree: entry.worktree,
                entryId: entry.id,
            },
        );
        this.selectedProvider = entry.provider;
        this.selectedWorkspaceId = entry.workspaceId;
        await this.postSessionHeader();
        this.pendingActivation = {
            provider: entry.provider,
            workspaceId: entry.workspaceId,
            entryId: entry.id,
            history,
        };
        await vscode.commands.executeCommand(
            'workbench.views.service.openView',
            'codexis-chat',
            true,
        );
        if (this.view) this.view.show(true);
        if (this.webviewReady) {
            this.pendingActivation = undefined;
            await this.postMessage({
                type: 'activate-session',
                provider: entry.provider,
                workspaceId: entry.workspaceId,
                entryId: entry.id,
                history,
            });
        }
    }

    async selectChatTab(entryId) {
        const entry = readSessionEntries(
            this.context.globalState.get(SESSION_LIST_KEY, []),
        ).find((item) => item.id === entryId);
        if (!entry || !entry.sessionId) return;
        if (this.activeRun) {
            void vscode.window.showInformationMessage(
                'Hãy chờ hoặc hủy lượt chat đang chạy trước khi đổi phiên.',
            );
            return;
        }

        if (
            entry.workspaceId === this.selectedWorkspaceId &&
            findWorkspaceFolder(entry.workspaceId)
        ) {
            await this.selectSession(entry.id);
            return;
        }

        const history = await readSessionHistory(entry);
        this.displayedSessionEntryId = entry.id;
        this.readOnlySessionTab = true;
        this.pendingActivation = {
            provider: entry.provider,
            workspaceId: entry.workspaceId,
            entryId: entry.id,
            history,
            readOnly: true,
            workspaceName: entry.workspaceName,
        };
        await this.postSessionHeader();
        await vscode.commands.executeCommand(
            'workbench.views.service.openView',
            'codexis-chat',
            true,
        );
        if (this.view) this.view.show(true);
        if (this.webviewReady) {
            const activation = this.pendingActivation;
            this.pendingActivation = undefined;
            await this.postMessage({
                type: 'activate-session',
                ...activation,
            });
        }
    }

    async postMessage(message) {
        if (this.view) {
            await this.view.webview.postMessage(message);
        }
    }

    dispose() {
        for (const disposable of this.disposables) {
            disposable.dispose();
        }
        if (this.activeRun) {
            this.activeRun.cancelled = true;
            this.stopChild(this.activeRun);
        }
    }
}

function turnArguments(provider, sessionId, mode, model) {
    if (provider === 'codex') {
        const args = ['exec'];
        if (model) {
            args.push('-m', model);
        }
        if (mode === 'auto') {
            args.push('--approve-for-me');
        } else if (mode === 'read-only') {
            args.push('--sandbox', 'read-only');
        } else {
            args.push('--dangerously-bypass-approvals-and-sandbox');
        }
        if (isValidSessionId(sessionId)) {
            args.push('resume', sessionId);
        }
        args.push('--json', '--skip-git-repo-check', '-');
        return args;
    }

    const args = [
        '-p',
        '--output-format',
        'stream-json',
        '--verbose',
        '--include-partial-messages',
        '--strict-mcp-config',
        ...(mode === 'skip-permissions'
            ? ['--dangerously-skip-permissions']
            : ['--permission-mode', mode === 'read-only' ? 'plan' : 'auto']),
        '--append-system-prompt',
        mode === 'read-only'
            ? 'Answer questions about the current workspace. Do not modify files; use read-only tools and provide plans or explanations.'
            : 'You are a coding assistant working in the selected workspace. Follow the person’s request and report what you changed.',
    ];
    if (isValidSessionId(sessionId)) {
        args.push('--resume', sessionId);
    }
    if (model) {
        args.push('--model', model);
    }
    return args;
}

async function loadModels(provider) {
    const executable = findCli(provider);
    if (provider === 'codex') {
        const codexHome =
            process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
        try {
            const cache = JSON.parse(
                await fs.promises.readFile(
                    path.join(codexHome, 'models_cache.json'),
                    'utf8',
                ),
            );
            if (!Array.isArray(cache.models)) {
                return fallbackModels(provider);
            }
            const models = cache.models
                .filter(isCodingModel)
                .filter((model) => isModel(model.slug))
                .map((model) => ({
                    value: model.slug,
                    label:
                        typeof model.display_name === 'string'
                            ? model.display_name
                            : model.slug,
                    priority: Number.isFinite(model.priority)
                        ? model.priority
                        : Number.MAX_SAFE_INTEGER,
                }))
                .sort((first, second) => first.priority - second.priority)
                .map(({ value, label }) => ({ value, label }));
            return models.length > 0 ? models : fallbackModels(provider);
        } catch {
            return fallbackModels(provider);
        }
    }

    try {
        const output = await captureCli(executable, ['-p', '/model'], {
            cwd: os.tmpdir(),
        });
        const available = output.split('Available:')[1]?.split(/\r?\n/, 1)[0];
        const models = (available ?? '')
            .split(',')
            .map((alias) => alias.trim())
            .filter((alias) => isModel(alias) && !alias.startsWith('or '))
            .map((alias) => ({
                value: alias,
                label: claudeModelLabel(alias),
            }));
        return models.length > 0 ? models : fallbackModels(provider);
    } catch {
        return fallbackModels(provider);
    }
}

function isCodingModel(model) {
    if (!isRecord(model)) {
        return false;
    }
    const listed =
        typeof model.visibility !== 'string' || model.visibility === 'list';
    const supported = model.supported_in_api !== false;
    const modalities = Array.isArray(model.input_modalities)
        ? model.input_modalities
        : ['text'];
    const hasText = modalities.includes('text');
    const hasShell =
        typeof model.shell_type !== 'string' || model.shell_type !== 'disabled';
    return listed && supported && hasText && hasShell;
}

function fallbackModels(provider) {
    return provider === 'codex'
        ? CODEX_FALLBACK_MODELS
        : CLAUDE_FALLBACK_MODELS;
}

function claudeModelLabel(alias) {
    const versions = {
        fable: '5.1',
        opus: '5.5',
        sonnet: '5.5',
        haiku: '5.5',
    };
    const [name, window] = alias.split('[');
    const title = name.charAt(0).toUpperCase() + name.slice(1);
    const label = versions[name] ? `${title} ${versions[name]}` : title;
    return window
        ? `${label} (${window.replace(/\]$/, '').toUpperCase()})`
        : label;
}

function captureCli(executable, args, options) {
    return new Promise((resolve, reject) => {
        execFile(
            executable,
            args,
            {
                cwd: options.cwd,
                env: { ...process.env, PATH: searchPath() },
                shell: false,
                timeout: 15_000,
                maxBuffer: 1_000_000,
                encoding: 'utf8',
            },
            (error, stdout, stderr) => {
                if (error) {
                    reject(new Error(stderr.trim() || error.message));
                    return;
                }
                resolve(stdout);
            },
        );
    });
}

async function ensureWorktree(folder, storageRoot) {
    const projectRoot = await fs.promises.realpath(folder.uri.fsPath);
    const topOutput = await runGit(projectRoot, [
        'rev-parse',
        '--show-toplevel',
    ]);
    const repositoryRoot = await fs.promises.realpath(topOutput);
    const relativePath = path.relative(repositoryRoot, projectRoot);
    if (
        relativePath === '..' ||
        relativePath.startsWith(`..${path.sep}`) ||
        path.isAbsolute(relativePath)
    ) {
        throw new Error('Workspace nằm ngoài thư mục Git gốc.');
    }

    const name = `c${crypto.randomUUID().replaceAll('-', '').slice(0, 24)}`;
    const branch = `codexis/${name}`;
    const base = path.join(
        storageRoot,
        'worktrees',
        crypto
            .createHash('sha256')
            .update(repositoryRoot)
            .digest('hex')
            .slice(0, 12),
    );
    const target = path.join(base, name);
    if (!fs.existsSync(path.join(target, '.git'))) {
        await fs.promises.mkdir(base, { recursive: true });
        try {
            await runGit(repositoryRoot, [
                'worktree',
                'add',
                '-b',
                branch,
                target,
            ]);
        } catch {
            await runGit(repositoryRoot, ['worktree', 'add', target, branch]);
        }
    }
    const folderPath = await fs.promises.realpath(target);
    const basePath = await fs.promises.realpath(base);
    const fromBase = path.relative(basePath, folderPath);
    if (
        fromBase.startsWith(`..${path.sep}`) ||
        fromBase === '..' ||
        path.isAbsolute(fromBase)
    ) {
        throw new Error(
            'Đường dẫn Worktree không nằm trong vùng lưu trữ của extension.',
        );
    }
    return { folderPath, relativePath };
}

function runGit(cwd, args) {
    return new Promise((resolve, reject) => {
        execFile(
            'git',
            args,
            {
                cwd,
                env: { ...process.env, PATH: searchPath() },
                shell: false,
                timeout: 30_000,
                maxBuffer: 1_000_000,
                encoding: 'utf8',
            },
            (error, stdout, stderr) => {
                if (error) {
                    reject(new Error(stderr.trim() || error.message));
                    return;
                }
                resolve(stdout.trim());
            },
        );
    });
}

function findCli(provider) {
    const executable = provider === 'codex' ? 'codex' : 'claude';
    const directories = searchPath().split(path.delimiter).filter(Boolean);
    for (const directory of directories) {
        const candidate = path.join(directory, executable);
        try {
            fs.accessSync(candidate, fs.constants.X_OK);
            return candidate;
        } catch {
            // Continue to the next known command directory.
        }
    }
    throw new Error(
        `Không tìm thấy CLI ${executable}. Hãy cài CLI và đảm bảo VS Code có thể truy cập nó qua PATH.`,
    );
}

function findCodexisIde() {
    const candidates = [];
    if (process.platform === 'darwin') {
        candidates.push(
            '/Applications/Codexis IDE.app/Contents/MacOS/codexis-ide',
            path.join(
                os.homedir(),
                'Applications',
                'Codexis IDE.app',
                'Contents',
                'MacOS',
                'codexis-ide',
            ),
        );
    } else if (process.platform === 'win32') {
        const installDirectories = [
            process.env.LOCALAPPDATA,
            process.env.ProgramFiles,
            process.env['ProgramFiles(x86)'],
        ].filter(Boolean);
        for (const directory of installDirectories) {
            candidates.push(
                path.join(directory, 'Codexis IDE', 'Codexis IDE.exe'),
                path.join(directory, 'Codexis IDE', 'codexis-ide.exe'),
            );
        }
    }

    const executableName =
        process.platform === 'win32' ? 'codexis-ide.exe' : 'codexis-ide';
    for (const directory of searchPath()
        .split(path.delimiter)
        .filter(Boolean)) {
        candidates.push(path.join(directory, executableName));
    }

    for (const candidate of candidates) {
        try {
            fs.accessSync(
                candidate,
                process.platform === 'win32'
                    ? fs.constants.F_OK
                    : fs.constants.X_OK,
            );
            if (fs.statSync(candidate).isFile()) {
                return candidate;
            }
        } catch {
            // Continue through the conventional install paths and PATH.
        }
    }
    return undefined;
}

function signalChild(run, signal) {
    if (process.platform !== 'win32' && typeof run.child.pid === 'number') {
        try {
            process.kill(-run.child.pid, signal);
            return;
        } catch {
            // Fall back to the direct child if its process group is unavailable.
        }
    }
    run.child.kill(signal);
}

function searchPath() {
    const home = os.homedir();
    const directories = [
        ...(process.env.PATH ?? '').split(path.delimiter),
        ...EXTRA_BIN_DIRS,
        path.join(home, '.local', 'bin'),
    ].filter(Boolean);
    return [...new Set(directories)].join(path.delimiter);
}

function findWorkspaceFolder(workspaceId) {
    return (vscode.workspace.workspaceFolders ?? []).find(
        (folder) => folder.uri.toString() === workspaceId,
    );
}

function localWorkspaceUri(workspaceId) {
    if (typeof workspaceId !== 'string') return undefined;
    try {
        const uri = vscode.Uri.parse(workspaceId);
        return uri.scheme === 'file' && !uri.query && !uri.fragment
            ? uri
            : undefined;
    } catch {
        return undefined;
    }
}

async function sessionFolderUri(workspaceId) {
    const uri = localWorkspaceUri(workspaceId);
    if (!uri) return undefined;
    try {
        const stat = await fs.promises.stat(uri.fsPath);
        return stat.isDirectory() ? uri : undefined;
    } catch {
        return undefined;
    }
}

function readPendingSession(value) {
    if (
        !isRecord(value) ||
        value.version !== 1 ||
        !isRequestId(value.requestId) ||
        !isRequestId(value.entryId) ||
        !isProvider(value.provider) ||
        !isValidSessionId(value.sessionId) ||
        typeof value.workspaceId !== 'string' ||
        typeof value.expiresAt !== 'number' ||
        value.expiresAt <= Date.now() ||
        value.expiresAt > Date.now() + PENDING_SESSION_TTL_MS + 5_000 ||
        !localWorkspaceUri(value.workspaceId)
    ) {
        return undefined;
    }
    return value;
}

async function clearPendingSession(globalState, requestId) {
    const pending = globalState.get(PENDING_SESSION_KEY);
    if (isRecord(pending) && pending.requestId === requestId) {
        await globalState.update(PENDING_SESSION_KEY, undefined);
    }
}

async function restorePendingSession(context, provider) {
    const stored = context.globalState.get(PENDING_SESSION_KEY);
    const pending = readPendingSession(stored);
    if (!pending) {
        if (stored !== undefined) {
            await context.globalState.update(PENDING_SESSION_KEY, undefined);
        }
        return;
    }
    if (!findWorkspaceFolder(pending.workspaceId)) return;

    const entry = readSessionEntries(
        context.globalState.get(SESSION_LIST_KEY, []),
    ).find(
        (item) =>
            item.id === pending.entryId &&
            item.provider === pending.provider &&
            item.sessionId === pending.sessionId &&
            item.workspaceId === pending.workspaceId,
    );
    if (!entry || !(await sessionFolderUri(pending.workspaceId))) {
        await clearPendingSession(context.globalState, pending.requestId);
        return;
    }

    await clearPendingSession(context.globalState, pending.requestId);
    await provider.selectSession(entry.id);
}

function sessionKey(provider, folder) {
    return `${SESSION_PREFIX}.${provider}.${encodeURIComponent(folder.uri.toString())}`;
}

function optionKey(name, provider, folder) {
    return `codexis.chat.${name}.${provider}.${encodeURIComponent(folder.uri.toString())}`;
}

function worktreeSettingKey(provider, folder) {
    return optionKey('worktree', provider, folder);
}

function readSessionRecord(value) {
    if (isValidSessionId(value)) {
        return { sessionId: value, worktree: null, entryId: null };
    }
    if (!isRecord(value)) {
        return { sessionId: null, worktree: null, entryId: null };
    }
    const worktree =
        isRecord(value.worktree) &&
        typeof value.worktree.folderPath === 'string' &&
        typeof value.worktree.relativePath === 'string'
            ? value.worktree
            : null;
    return {
        sessionId: isValidSessionId(value.sessionId) ? value.sessionId : null,
        worktree,
        entryId: isRequestId(value.entryId) ? value.entryId : null,
    };
}

function readSessionEntries(value) {
    if (!Array.isArray(value)) {
        return [];
    }
    return value.filter(
        (entry) =>
            isRecord(entry) &&
            isRequestId(entry.id) &&
            isProvider(entry.provider) &&
            typeof entry.workspaceId === 'string' &&
            typeof entry.workspaceName === 'string' &&
            typeof entry.title === 'string' &&
            isValidSessionId(entry.sessionId),
    );
}

async function readSessionHistory(entry) {
    const logPath = await findSessionLogPath(entry);
    if (!logPath) return [];

    try {
        const stat = await fs.promises.stat(logPath);
        if (!stat.isFile() || stat.size > 20_000_000) return [];
        const lines = (await fs.promises.readFile(logPath, 'utf8')).split(
            /\r?\n/,
        );
        const history = [];
        const claudeMessages = new Map();

        for (const line of lines) {
            if (!line || line.length > MAX_EVENT_LINE_CHARS) continue;
            let event;
            try {
                event = JSON.parse(line);
            } catch {
                continue;
            }

            let role;
            let content;
            let messageId;
            if (
                entry.provider === 'claude' &&
                ['user', 'assistant'].includes(event.type) &&
                !event.parent_tool_use_id &&
                isRecord(event.message)
            ) {
                role = event.type;
                content = event.message.content;
                messageId = event.message.id;
            } else if (
                entry.provider === 'codex' &&
                event.type === 'response_item' &&
                isRecord(event.payload) &&
                event.payload.type === 'message' &&
                ['user', 'assistant'].includes(event.payload.role)
            ) {
                role = event.payload.role;
                content = event.payload.content;
            }
            if (!role || !Array.isArray(content)) continue;

            const text = content
                .map((part) => {
                    if (typeof part === 'string') return part;
                    if (
                        isRecord(part) &&
                        ['text', 'input_text', 'output_text'].includes(
                            part.type,
                        ) &&
                        typeof part.text === 'string'
                    ) {
                        return part.text;
                    }
                    return '';
                })
                .filter(Boolean)
                .join('\n');
            if (!text) continue;

            if (entry.provider === 'claude' && typeof messageId === 'string') {
                const existing = claudeMessages.get(messageId);
                if (existing) {
                    existing.text += text;
                    continue;
                }
                const message = { role, text };
                claudeMessages.set(messageId, message);
                history.push(message);
            } else {
                history.push({ role, text });
            }
        }

        return history.slice(-300).map(({ role, text }) => ({
            role,
            text: text.slice(0, 100_000),
        }));
    } catch {
        return [];
    }
}

async function findSessionLogPath(entry) {
    const cacheKey = `${entry.provider}:${entry.sessionId}`;
    const cachedPath = sessionLogPathCache.get(cacheKey);
    if (cachedPath) {
        try {
            if ((await fs.promises.stat(cachedPath)).isFile()) {
                sessionLogPathCache.delete(cacheKey);
                sessionLogPathCache.set(cacheKey, cachedPath);
                return cachedPath;
            }
        } catch {
            sessionLogPathCache.delete(cacheKey);
        }
    }

    const cachePath = (logPath) => {
        sessionLogPathCache.set(cacheKey, logPath);
        if (sessionLogPathCache.size > MAX_SESSION_LOG_PATHS) {
            const oldestKey = sessionLogPathCache.keys().next().value;
            sessionLogPathCache.delete(oldestKey);
        }
        return logPath;
    };
    const sessionFile = `${entry.sessionId}.jsonl`;
    if (entry.provider === 'claude') {
        const configDirectory = process.env.CLAUDE_CONFIG_DIR
            ? path.resolve(process.env.CLAUDE_CONFIG_DIR)
            : path.join(os.homedir(), '.claude');
        const projectsDirectory = path.join(configDirectory, 'projects');
        try {
            const projects = await fs.promises.readdir(projectsDirectory, {
                withFileTypes: true,
            });
            for (const project of projects) {
                if (!project.isDirectory()) continue;
                const candidate = path.join(
                    projectsDirectory,
                    project.name,
                    sessionFile,
                );
                try {
                    if ((await fs.promises.stat(candidate)).isFile()) {
                        return cachePath(candidate);
                    }
                } catch {
                    // Continue through project logs until the session id matches.
                }
            }
        } catch {
            return undefined;
        }
        return undefined;
    }

    const codexHome = process.env.CODEX_HOME
        ? path.resolve(process.env.CODEX_HOME)
        : path.join(os.homedir(), '.codex');
    const sessionsDirectory = path.join(codexHome, 'sessions');
    const targetName = `-${entry.sessionId}.jsonl`;
    const pendingDirectories = [{ directory: sessionsDirectory, depth: 0 }];
    let visitedDirectories = 0;
    while (pendingDirectories.length && visitedDirectories < 2_000) {
        const current = pendingDirectories.pop();
        visitedDirectories += 1;
        let entries;
        try {
            entries = await fs.promises.readdir(current.directory, {
                withFileTypes: true,
            });
        } catch {
            continue;
        }
        for (const child of entries) {
            const childPath = path.join(current.directory, child.name);
            if (child.isFile() && child.name.endsWith(targetName)) {
                return cachePath(childPath);
            }
            if (child.isDirectory() && current.depth < 5) {
                pendingDirectories.push({
                    directory: childPath,
                    depth: current.depth + 1,
                });
            }
        }
    }
    return undefined;
}

class SessionsViewProvider {
    constructor(context, chatProvider) {
        this.context = context;
        this.chatProvider = chatProvider;
        this.view = undefined;
        this.refreshVersion = 0;
        this.usageCache = new Map();
        this.usageRequests = new Map();
    }

    refresh(forceUsage = false) {
        void this.postSidebarState(forceUsage);
    }

    resolveWebviewView(view) {
        this.view = view;
        view.webview.options = {
            enableScripts: true,
            localResourceRoots: [
                vscode.Uri.joinPath(this.context.extensionUri, 'media'),
            ],
        };
        view.webview.html = this.getHtml(view.webview);
        view.webview.onDidReceiveMessage((message) => {
            if (!isRecord(message) || typeof message.type !== 'string') return;
            if (message.type === 'ready') void this.postSidebarState();
            if (message.type === 'new-session') {
                void vscode.commands.executeCommand('codexis.newSession');
            }
            if (
                message.type === 'select-session' &&
                isRequestId(message.entryId)
            ) {
                void this.chatProvider.selectSession(message.entryId);
            }
            if (message.type === 'refresh-account') this.refresh(true);
        });
    }

    getHtml(webview) {
        const nonce = crypto.randomBytes(16).toString('base64');
        const cacheToken = crypto.randomUUID();
        const mediaRoot = vscode.Uri.joinPath(
            this.context.extensionUri,
            'media',
        );
        const stylesheet = addWebviewCacheToken(
            webview.asWebviewUri(
                vscode.Uri.joinPath(mediaRoot, 'session-sidebar.css'),
            ),
            cacheToken,
        );
        const script = addWebviewCacheToken(
            webview.asWebviewUri(
                vscode.Uri.joinPath(mediaRoot, 'session-sidebar.js'),
            ),
            cacheToken,
        );
        const codexIcon = webview.asWebviewUri(
            vscode.Uri.joinPath(mediaRoot, 'codex.png'),
        );
        const claudeIcon = webview.asWebviewUri(
            vscode.Uri.joinPath(mediaRoot, 'claude.svg'),
        );

        return `<!DOCTYPE html>
<html lang="vi"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource}; style-src ${webview.cspSource}; script-src ${webview.cspSource} 'nonce-${nonce}';"><link rel="stylesheet" href="${stylesheet}"><title>Codexis Sessions</title></head>
<body data-codex-icon="${codexIcon}" data-claude-icon="${claudeIcon}">
<section class="panel-section"><div class="section-heading-wrap"><button class="section-heading" type="button" aria-expanded="true" data-toggle="account-content"><span class="chevron">⌄</span><span>ACCOUNT &amp; USAGE</span></button><button id="details" class="details-button" type="button">View details</button></div><div id="account-content" class="section-content"><div class="eyebrow">ACCOUNT</div><div class="account-row"><span id="account-label">Email</span><span id="account-value">Loading…</span></div><div class="eyebrow usage-label">USAGE</div><div id="usage-list" class="usage-list"><div class="muted">Loading usage…</div></div></div></section>
<section class="panel-section manager-section"><button class="section-heading" type="button" aria-expanded="true" data-toggle="manager-content"><span class="chevron">⌄</span><span>SESSION MANAGER</span></button><div id="manager-content" class="section-content"><button id="new-session" class="new-session" type="button"><span class="plus">＋</span>New session</button><div id="session-list" class="session-list"></div></div></section>
<script nonce="${nonce}" src="${script}" defer></script></body></html>`;
    }

    async postSidebarState(forceUsage = false) {
        if (!this.view) return;
        const version = ++this.refreshVersion;
        const provider = this.chatProvider.selectedProvider;
        const activeWorkspaceId = this.chatProvider.selectedWorkspaceId;
        const entries = readSessionEntries(
            this.context.globalState.get(SESSION_LIST_KEY, []),
        )
            .filter((entry) => entry.workspaceId === activeWorkspaceId)
            .sort((first, second) => second.updatedAt - first.updatedAt);
        const activeFolder = findWorkspaceFolder(activeWorkspaceId);
        const activeRecord = activeFolder
            ? readSessionRecord(
                  this.context.workspaceState.get(
                      sessionKey(provider, activeFolder),
                  ),
              )
            : undefined;
        const cached = this.usageCache.get(provider);
        const cachedUsage =
            cached && Date.now() - cached.updatedAt < 300_000
                ? cached.value
                : null;
        await this.view.webview.postMessage({
            type: 'sidebar-state',
            provider,
            entries,
            activeWorkspaceId,
            accountUsage: cachedUsage,
            activeEntryId: activeRecord?.entryId ?? '',
        });
        if (!forceUsage && cachedUsage) return;
        let request = this.usageRequests.get(provider);
        if (!request) {
            request = readAccountUsage(provider).then((accountUsage) => {
                this.usageCache.set(provider, {
                    updatedAt: Date.now(),
                    value: accountUsage,
                });
                return accountUsage;
            });
            this.usageRequests.set(provider, request);
        }
        const accountUsage = await request;
        if (this.usageRequests.get(provider) === request) {
            this.usageRequests.delete(provider);
        }
        if (version !== this.refreshVersion) return;
        await this.view.webview.postMessage({
            type: 'account-usage',
            accountUsage,
        });
    }
}

async function readAccountUsage(provider) {
    try {
        const executable = findCli(provider);
        if (provider === 'claude') {
            const [statusOutput, usageOutput] = await Promise.all([
                captureCli(executable, ['auth', 'status'], {
                    cwd: os.tmpdir(),
                }),
                captureCli(executable, ['-p', '/usage'], {
                    cwd: os.tmpdir(),
                }),
            ]);
            const status = JSON.parse(statusOutput);
            return {
                email:
                    status.loggedIn === true && typeof status.email === 'string'
                        ? status.email
                        : '',
                limits: parseClaudeLimits(usageOutput),
            };
        }

        const isLoggedIn = await captureCli(executable, ['login', 'status'], {
            cwd: os.tmpdir(),
        }).then(
            () => true,
            () => false,
        );
        if (!isLoggedIn) return { email: '', limits: [] };
        const [email, limits] = await Promise.all([
            readCodexEmail(),
            readCodexLimits(executable),
        ]);
        return { email, limits };
    } catch {
        return { email: '', limits: [] };
    }
}

function parseClaudeLimits(output) {
    return output.split(/\r?\n/).flatMap((line) => {
        const separator = line.indexOf(': ');
        if (separator < 0) return [];
        const label = line.slice(0, separator).trim();
        if (!label.startsWith('Current ')) return [];
        const rest = line.slice(separator + 2);
        const match = rest.match(/^(\d{1,3})% used(?:.*?resets\s+(.+))?$/);
        if (!match) return [];
        const percent = Number(match[1]);
        if (percent < 0 || percent > 100) return [];
        return [
            {
                label,
                percent,
                resets: match[2]?.trim() ?? '',
            },
        ];
    });
}

async function readCodexEmail() {
    const codexHome = process.env.CODEX_HOME
        ? path.resolve(process.env.CODEX_HOME)
        : path.join(os.homedir(), '.codex');
    try {
        const authText = await fs.promises.readFile(
            path.join(codexHome, 'auth.json'),
            'utf8',
        );
        const auth = JSON.parse(authText);
        const token = auth?.tokens?.id_token;
        if (typeof token !== 'string') return '';
        const payload = token.split('.')[1];
        if (!payload || !/^[A-Za-z0-9_-]+$/.test(payload)) return '';
        const decoded = Buffer.from(payload, 'base64url').toString('utf8');
        const claims = JSON.parse(decoded);
        return typeof claims.email === 'string' ? claims.email : '';
    } catch {
        return '';
    }
}

async function readCodexLimits(executable) {
    const child = spawn(executable, ['app-server', '--listen', 'stdio://'], {
        cwd: os.tmpdir(),
        env: { ...process.env, PATH: searchPath() },
        shell: false,
        stdio: ['pipe', 'pipe', 'ignore'],
    });
    let stdoutBuffer = '';
    let nextId = 0;
    const responses = new Map();
    const waiters = new Map();
    let processFailed = false;
    child.on('error', () => {
        processFailed = true;
        for (const waiter of waiters.values()) waiter.resolve(undefined);
        waiters.clear();
    });
    child.on('close', () => {
        processFailed = true;
        for (const waiter of waiters.values()) waiter.resolve(undefined);
        waiters.clear();
    });
    child.stdin.on('error', () => {
        processFailed = true;
        for (const waiter of waiters.values()) waiter.resolve(undefined);
        waiters.clear();
    });
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
        stdoutBuffer += chunk;
        const lines = stdoutBuffer.split(/\r?\n/);
        stdoutBuffer = lines.pop() ?? '';
        for (const line of lines) {
            try {
                const message = JSON.parse(line);
                if (typeof message.id === 'number') {
                    const waiter = waiters.get(message.id);
                    if (waiter) {
                        waiters.delete(message.id);
                        waiter.resolve(
                            message.error ? undefined : message.result,
                        );
                    } else {
                        responses.set(
                            message.id,
                            message.error ? undefined : message.result,
                        );
                    }
                }
            } catch {
                // Ignore non-JSON server notifications; only structured responses are used.
            }
        }
    });

    const readResponse = (id) => {
        if (responses.has(id)) return Promise.resolve(responses.get(id));
        if (processFailed) return Promise.resolve(undefined);
        return new Promise((resolve) => {
            const timer = setTimeout(() => {
                waiters.delete(id);
                resolve(undefined);
            }, 10_000);
            waiters.set(id, {
                resolve: (result) => {
                    clearTimeout(timer);
                    resolve(result);
                },
            });
        });
    };

    try {
        const initializeId = ++nextId;
        child.stdin.write(
            `${JSON.stringify({
                id: initializeId,
                method: 'initialize',
                params: {
                    clientInfo: { name: 'codexis-vscode', version: '0.1.0' },
                },
            })}\n`,
        );
        if (!(await readResponse(initializeId))) return [];
        const usageId = ++nextId;
        child.stdin.write(`${JSON.stringify({ method: 'initialized' })}\n`);
        child.stdin.write(
            `${JSON.stringify({
                id: usageId,
                method: 'account/rateLimits/read',
                params: {},
            })}\n`,
        );
        const result = await readResponse(usageId);
        return parseCodexLimits(result);
    } catch {
        return [];
    } finally {
        child.kill();
    }
}

function parseCodexLimits(result) {
    const rateLimits = result?.rateLimitsByLimitId?.codex ?? result?.rateLimits;
    if (!isRecord(rateLimits)) return [];
    return ['primary', 'secondary'].flatMap((key) => {
        const window = rateLimits[key];
        if (!isRecord(window) || typeof window.usedPercent !== 'number') {
            return [];
        }
        const percent = Math.round(window.usedPercent);
        if (!Number.isFinite(percent)) return [];
        const duration = window.windowDurationMins;
        const label =
            typeof duration !== 'number'
                ? key === 'primary'
                    ? 'Primary limit'
                    : 'Secondary limit'
                : duration <= 300
                  ? 'Session (5hr)'
                  : duration >= 1440
                    ? 'Weekly (7 day)'
                    : `${duration}-minute limit`;
        return [
            {
                label,
                percent: Math.max(0, Math.min(100, percent)),
                resets:
                    typeof window.resetsAt === 'number'
                        ? new Date(window.resetsAt * 1000).toLocaleString()
                        : '',
            },
        ];
    });
}

function safeEventText(value) {
    if (typeof value === 'string') return value.slice(0, MAX_TOOL_DETAIL_CHARS);
    if (value === undefined || value === null) return '';
    try {
        return JSON.stringify(value).slice(0, MAX_TOOL_DETAIL_CHARS);
    } catch {
        return '';
    }
}

function claudeToolEvent(part) {
    const input = isRecord(part.input) ? part.input : {};
    const name = part.name;
    const target = ['command', 'file_path', 'path', 'pattern', 'url', 'prompt']
        .map((key) => input[key])
        .find((value) => typeof value === 'string' && value !== '');
    const tool = {
        id: part.id,
        name,
        description:
            typeof input.description === 'string'
                ? input.description
                : typeof target === 'string'
                  ? target
                  : '',
        input: typeof target === 'string' ? target : safeEventText(input),
        output: '',
        files: [],
        status: 'running',
    };

    const filePath = typeof input.file_path === 'string' ? input.file_path : '';
    if (filePath && name === 'Edit') {
        tool.files.push({
            path: filePath,
            kind: 'edit',
            ...(typeof input.old_string === 'string'
                ? { before: input.old_string }
                : {}),
            ...(typeof input.new_string === 'string'
                ? { after: input.new_string }
                : {}),
        });
    } else if (filePath && name === 'Write') {
        tool.files.push({
            path: filePath,
            kind: 'write',
            ...(typeof input.content === 'string'
                ? { after: input.content }
                : {}),
        });
    } else if (filePath && name === 'MultiEdit' && Array.isArray(input.edits)) {
        const before = input.edits
            .filter(
                (edit) => isRecord(edit) && typeof edit.old_string === 'string',
            )
            .map((edit) => edit.old_string)
            .join('\n');
        const after = input.edits
            .filter(
                (edit) => isRecord(edit) && typeof edit.new_string === 'string',
            )
            .map((edit) => edit.new_string)
            .join('\n');
        tool.files.push({
            path: filePath,
            kind: 'edit',
            before,
            after,
        });
    }

    return tool;
}

function claudeToolOutput(content) {
    if (typeof content === 'string')
        return content.slice(0, MAX_TOOL_DETAIL_CHARS);
    if (!Array.isArray(content)) return safeEventText(content);
    return content
        .flatMap((part) =>
            isRecord(part) && typeof part.text === 'string' ? [part.text] : [],
        )
        .join('\n')
        .slice(0, MAX_TOOL_DETAIL_CHARS);
}

function isRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isProvider(value) {
    return typeof value === 'string' && PROVIDERS.has(value);
}

function isRequestId(value) {
    return typeof value === 'string' && /^[a-zA-Z0-9-]{1,100}$/.test(value);
}

function isMode(value) {
    return typeof value === 'string' && SUPPORTED_MODES.has(value);
}

function isModel(value) {
    return (
        typeof value === 'string' &&
        (value === '' || /^[A-Za-z0-9._:-]{1,128}$/.test(value))
    );
}

function isValidSessionId(value) {
    return typeof value === 'string' && /^[a-zA-Z0-9._-]{1,128}$/.test(value);
}

function errorMessage(error) {
    return error instanceof Error ? error.message : String(error);
}

export function activate(context) {
    const provider = new CodexisChatViewProvider(context);
    const sessions = new SessionsViewProvider(context, provider);
    provider.sessionsTree = sessions;
    context.subscriptions.push(
        vscode.window.registerWebviewViewProvider('codexis-chat', provider),
        vscode.window.registerWebviewViewProvider('codexis-sessions', sessions),
        vscode.commands.registerCommand('codexis.newSession', async () => {
            const workspaceId =
                provider.selectedWorkspaceId ||
                vscode.workspace.workspaceFolders?.[0]?.uri.toString() ||
                '';
            if (!workspaceId) {
                void vscode.window.showInformationMessage(
                    'Mở một workspace để bắt đầu chat.',
                );
                return;
            }
            await vscode.commands.executeCommand(
                'workbench.views.service.openView',
                'codexis-chat',
                true,
            );
            await provider.startNewSession(
                provider.selectedProvider,
                workspaceId,
            );
        }),
        vscode.commands.registerCommand('codexis.selectSession', (entryId) =>
            provider.selectSession(entryId),
        ),
        { dispose: () => provider.dispose() },
    );
    void restorePendingSession(context, provider).catch((error) => {
        void vscode.window.showErrorMessage(
            `Không khôi phục được phiên đã chọn: ${errorMessage(error)}`,
        );
    });
}
