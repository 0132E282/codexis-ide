import * as path from 'node:path';
import * as fs from 'node:fs';
import * as crypto from 'node:crypto';
import process from 'node:process';
import { spawn } from 'node:child_process';
import * as vscode from 'vscode';
import { createChatHtml } from './chat-view-html.js';
import * as C from './shared.js';
import * as cli from './chat-cli.js';
import * as store from './chat-session-store.js';
import * as events from './chat-event-utils.js';

export class ChatViewProvider {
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
        return createChatHtml(this.context, webview);
    }

    async handleMessage(message) {
        if (!events.isRecord(message) || typeof message.type !== 'string') {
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
                    events.isProvider(message.provider) &&
                    typeof message.workspaceId === 'string'
                ) {
                    this.selectedProvider = message.provider;
                    this.selectedWorkspaceId = message.workspaceId;
                    const selectedFolder = store.findWorkspaceFolder(
                        message.workspaceId,
                    );
                    const selectedRecord = selectedFolder
                        ? store.readSessionRecord(
                              this.context.workspaceState.get(
                                  store.sessionKey(
                                      message.provider,
                                      selectedFolder,
                                  ),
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
                if (events.isRequestId(message.entryId)) {
                    await this.selectSession(message.entryId);
                }
                break;
            case 'select-chat-tab':
                if (events.isRequestId(message.entryId)) {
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
        const entries = store.readSessionEntries(
            this.context.globalState.get(C.SESSION_LIST_KEY, []),
        );
        const folder = store.findWorkspaceFolder(this.selectedWorkspaceId);
        const activeRecord = folder
            ? store.readSessionRecord(
                  this.context.workspaceState.get(
                      store.sessionKey(this.selectedProvider, folder),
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
        if (!events.isProvider(provider) || typeof workspaceId !== 'string') {
            return;
        }
        const folder = store.findWorkspaceFolder(workspaceId);
        if (!folder) {
            return;
        }
        const record = store.readSessionRecord(
            this.context.workspaceState.get(store.sessionKey(provider, folder)),
        );
        const storedMode = this.context.workspaceState.get(
            store.optionKey('mode', provider, folder),
        );
        const savedWorktree = this.context.workspaceState.get(
            store.worktreeSettingKey(provider, folder),
            false,
        );
        const savedModel = this.context.workspaceState.get(
            store.optionKey('model', provider, folder),
            '',
        );
        const agentTeam =
            provider === 'claude'
                ? this.context.workspaceState.get(
                      store.optionKey('agentTeam', provider, folder),
                      false,
                  )
                : false;
        await this.postMessage({
            type: 'selection-state',
            provider,
            workspaceId,
            hasSession: events.isValidSessionId(record.sessionId),
            mode: events.isMode(storedMode) ? storedMode : C.DEFAULT_MODE,
            model: typeof savedModel === 'string' ? savedModel : '',
            agentTeam: agentTeam === true,
            worktree: record.sessionId
                ? record.worktree !== null
                : savedWorktree === true,
            worktreeLocked: events.isValidSessionId(record.sessionId),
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
        if (!events.isProvider(provider)) {
            return;
        }
        let request = this.modelRequests.get(provider);
        if (!request) {
            request = cli
                .loadModels(provider)
                .catch(() => cli.fallbackModels(provider));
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
        if (!events.isProvider(provider) || typeof workspaceId !== 'string') {
            return;
        }
        const folder = store.findWorkspaceFolder(workspaceId);
        if (!folder || this.activeRun) {
            return;
        }

        if (name === 'mode' && events.isMode(value)) {
            await this.context.workspaceState.update(
                store.optionKey('mode', provider, folder),
                value,
            );
        } else if (name === 'model' && events.isModel(value)) {
            await this.context.workspaceState.update(
                store.optionKey('model', provider, folder),
                value,
            );
        } else if (
            name === 'agentTeam' &&
            provider === 'claude' &&
            typeof value === 'boolean'
        ) {
            await this.context.workspaceState.update(
                store.optionKey('agentTeam', provider, folder),
                value,
            );
        } else if (name === 'worktree' && typeof value === 'boolean') {
            const record = store.readSessionRecord(
                this.context.workspaceState.get(
                    store.sessionKey(provider, folder),
                ),
            );
            if (events.isValidSessionId(record.sessionId)) {
                await this.postSelectionState(provider, workspaceId);
                await this.postMessage({
                    type: 'notice',
                    message:
                        'Chế độ Worktree của phiên hiện tại đã cố định. Bắt đầu phiên mới để đổi chế độ.',
                });
                return;
            }
            await this.context.workspaceState.update(
                store.worktreeSettingKey(provider, folder),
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
        const folder = store.findWorkspaceFolder(workspaceId);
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
            for (const uri of selected.slice(0, C.MAX_ATTACHMENTS)) {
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
            if (selected.length > C.MAX_ATTACHMENTS) {
                await this.postMessage({
                    type: 'notice',
                    message: `Đã thêm tối đa ${C.MAX_ATTACHMENTS} tệp.`,
                });
            }
        } catch (error) {
            await this.postMessage({
                type: 'notice',
                message: events.errorMessage(error),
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
        if (!events.isProvider(provider) || typeof workspaceId !== 'string') {
            return;
        }
        const folder = store.findWorkspaceFolder(workspaceId);
        if (!folder) {
            return;
        }
        const record = store.readSessionRecord(
            this.context.workspaceState.get(store.sessionKey(provider, folder)),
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
        const folder = store.findWorkspaceFolder(workspaceId);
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
                `Không mở được workspace trong Codexis IDE: ${events.errorMessage(error)}`,
            );
            return;
        }

        const executable = cli.findCodexisIde();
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
                    `Không mở được Codexis IDE: ${events.errorMessage(error)}`,
                );
            });
            child.unref();
        } catch (error) {
            void vscode.window.showErrorMessage(
                `Không mở được Codexis IDE: ${events.errorMessage(error)}`,
            );
        }
    }
}
