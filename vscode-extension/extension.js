import * as vscode from 'vscode';
import { CodexisChatViewProvider } from './chat-session-provider.js';
import { SessionsViewProvider } from './sessions-view-provider.js';
import { restorePendingSession } from './chat-session-store.js';
import { errorMessage } from './chat-event-utils.js';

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
