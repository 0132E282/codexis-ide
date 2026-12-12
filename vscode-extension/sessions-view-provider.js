import * as crypto from 'node:crypto';
import * as vscode from 'vscode';
import { addWebviewCacheToken } from './webview-utils.js';
import { SESSION_LIST_KEY } from './shared.js';
import {
    findWorkspaceFolder,
    sessionKey,
    readSessionRecord,
    readSessionEntries,
} from './chat-session-store.js';
import { isRecord, isRequestId } from './chat-event-utils.js';
import { readAccountUsage } from './account-usage.js';

export class SessionsViewProvider {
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
