import * as path from 'node:path';
import { Buffer } from 'node:buffer';
import process from 'node:process';
import { spawn } from 'node:child_process';
import * as vscode from 'vscode';
import { ChatViewProvider } from './chat-view-provider.js';
import * as C from './shared.js';
import * as cli from './chat-cli.js';
import * as store from './chat-session-store.js';
import * as events from './chat-event-utils.js';

export class ChatTurnProvider extends ChatViewProvider {
    async sendMessage(message) {
        const { id, provider, workspaceId, prompt } = message;
        if (
            !events.isRequestId(id) ||
            !events.isProvider(provider) ||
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

        const folder = store.findWorkspaceFolder(workspaceId);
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
            executable = cli.findCli(provider);
        } catch (error) {
            await this.postMessage({
                type: 'turn-error',
                id,
                error: events.errorMessage(error),
            });
            return;
        }

        const sessionKeyValue = store.sessionKey(provider, folder);
        const record = store.readSessionRecord(
            this.context.workspaceState.get(sessionKeyValue),
        );
        const sessionId = events.isValidSessionId(record.sessionId)
            ? record.sessionId
            : undefined;
        let worktree = record.worktree;
        const worktreeEnabled =
            this.context.workspaceState.get(
                store.worktreeSettingKey(provider, folder),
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
                worktree = await cli.ensureWorktree(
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
                    error: `Không tạo được Worktree: ${events.errorMessage(error)}`,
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
            ? message.attachments
                  .filter(events.isRequestId)
                  .slice(0, C.MAX_ATTACHMENTS)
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
            Buffer.byteLength(fullPrompt, 'utf8') > C.MAX_PROMPT_BYTES ||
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
            store.optionKey('mode', provider, folder),
        );
        const mode = events.isMode(savedMode) ? savedMode : C.DEFAULT_MODE;
        const savedModel = this.context.workspaceState.get(
            store.optionKey('model', provider, folder),
            '',
        );
        const model =
            events.isModel(savedModel) && savedModel !== ''
                ? savedModel
                : undefined;
        const agentTeam =
            provider === 'claude' &&
            this.context.workspaceState.get(
                store.optionKey('agentTeam', provider, folder),
                false,
            ) === true;
        const args = cli.turnArguments(provider, sessionId, mode, model);
        const environment = {
            ...process.env,
            PATH: cli.searchPath(),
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
                error: `Không khởi chạy được ${provider}: ${events.errorMessage(error)}`,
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
            resumed: events.isValidSessionId(sessionId),
            worktreePath: worktree?.folderPath ?? '',
            mode,
            model: model ?? '',
            agentTeam,
        });

        child.stdout.setEncoding('utf8');
        child.stdout.on('data', (chunk) => this.consumeOutput(run, chunk));
        child.stderr.setEncoding('utf8');
        child.stderr.on('data', (chunk) => {
            run.stderr = (run.stderr + chunk).slice(-C.MAX_STDERR_CHARS);
        });
        child.on('error', (error) => {
            this.finishRun(
                run,
                null,
                `Không chạy được ${provider}: ${events.errorMessage(error)}`,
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
                run.error = `Không gửi được tin nhắn cho ${provider}: ${events.errorMessage(error)}`;
            }
        });
        child.stdin.end(fullPrompt);
    }
}
