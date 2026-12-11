import * as crypto from 'node:crypto';
import * as vscode from 'vscode';
import { ChatEventProvider } from './chat-event-provider.js';
import * as C from './shared.js';
import * as store from './chat-session-store.js';
import * as events from './chat-event-utils.js';

export class CodexisChatViewProvider extends ChatEventProvider {
    async startNewSession(provider, workspaceId) {
        if (!events.isProvider(provider) || typeof workspaceId !== 'string') {
            return;
        }
        const folder = store.findWorkspaceFolder(workspaceId);
        if (!folder) {
            return;
        }
        await this.context.workspaceState.update(
            store.sessionKey(provider, folder),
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
        const entries = store.readSessionEntries(
            this.context.globalState.get(C.SESSION_LIST_KEY, []),
        );
        const index = entries.findIndex((item) => item.id === entry.id);
        if (index === -1) {
            entries.unshift(entry);
        } else {
            entries[index] = { ...entries[index], ...entry };
        }
        await this.context.globalState.update(
            C.SESSION_LIST_KEY,
            entries.slice(0, 100),
        );
        this.sessionsTree?.refresh();
        await this.postSessionHeader();
    }

    async selectSession(entryId) {
        const entry = store
            .readSessionEntries(
                this.context.globalState.get(C.SESSION_LIST_KEY, []),
            )
            .find((item) => item.id === entryId);
        if (!entry || !entry.sessionId) {
            return;
        }
        if (this.activeRun) {
            void vscode.window.showInformationMessage(
                'Hãy chờ hoặc hủy lượt chat đang chạy trước khi đổi phiên.',
            );
            return;
        }
        const folder = store.findWorkspaceFolder(entry.workspaceId);
        if (!folder) {
            const uri = await store.sessionFolderUri(entry.workspaceId);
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
                expiresAt: Date.now() + C.PENDING_SESSION_TTL_MS,
            };
            await this.context.globalState.update(
                C.PENDING_SESSION_KEY,
                pendingSession,
            );
            try {
                const opened = await vscode.commands.executeCommand(
                    'vscode.openFolder',
                    uri,
                    true,
                );
                if (opened === false) {
                    await store.clearPendingSession(
                        this.context.globalState,
                        pendingSession.requestId,
                    );
                    void vscode.window.showInformationMessage(
                        `Mở project “${entry.workspaceName}” đã bị hủy.`,
                    );
                }
            } catch (error) {
                await store.clearPendingSession(
                    this.context.globalState,
                    pendingSession.requestId,
                );
                void vscode.window.showErrorMessage(
                    `Không mở được project “${entry.workspaceName}”: ${events.errorMessage(error)}`,
                );
            }
            return;
        }
        const history = await store.readSessionHistory(entry);
        this.displayedSessionEntryId = entry.id;
        this.readOnlySessionTab = false;
        await this.context.workspaceState.update(
            store.sessionKey(entry.provider, folder),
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
        const entry = store
            .readSessionEntries(
                this.context.globalState.get(C.SESSION_LIST_KEY, []),
            )
            .find((item) => item.id === entryId);
        if (!entry || !entry.sessionId) return;
        if (this.activeRun) {
            void vscode.window.showInformationMessage(
                'Hãy chờ hoặc hủy lượt chat đang chạy trước khi đổi phiên.',
            );
            return;
        }

        if (
            entry.workspaceId === this.selectedWorkspaceId &&
            store.findWorkspaceFolder(entry.workspaceId)
        ) {
            await this.selectSession(entry.id);
            return;
        }

        const history = await store.readSessionHistory(entry);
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
