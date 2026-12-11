import * as crypto from 'node:crypto';
import { clearTimeout, setTimeout } from 'node:timers';
import { ChatTurnProvider } from './chat-turn-provider.js';
import * as C from './shared.js';
import * as cli from './chat-cli.js';
import * as store from './chat-session-store.js';
import * as events from './chat-event-utils.js';

export class ChatEventProvider extends ChatTurnProvider {
    consumeOutput(run, chunk) {
        run.lineBuffer += chunk;
        if (
            run.lineBuffer.length > C.MAX_EVENT_LINE_CHARS &&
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
        if (line.length > C.MAX_EVENT_LINE_CHARS) {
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
        if (!events.isRecord(event) || typeof event.type !== 'string') {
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
            events.isValidSessionId(event.thread_id)
        ) {
            void this.saveSession(run, event.thread_id);
            return;
        }
        if (
            ['item.started', 'item.updated', 'item.completed'].includes(
                event.type,
            ) &&
            events.isRecord(event.item)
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
                events.isRecord(event.error) &&
                typeof event.error.message === 'string'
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
                        ? item.aggregated_output.slice(-C.MAX_TOOL_DETAIL_CHARS)
                        : '',
                status,
            });
            return;
        }

        if (item.type === 'file_change') {
            const files = Array.isArray(item.changes)
                ? item.changes.flatMap((change) =>
                      events.isRecord(change) && typeof change.path === 'string'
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
                input: events.safeEventText(item.arguments),
                output: events
                    .safeEventText(item.result)
                    .slice(-C.MAX_TOOL_DETAIL_CHARS),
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
                output: events
                    .safeEventText(item.results)
                    .slice(-C.MAX_TOOL_DETAIL_CHARS),
                status,
            });
        }
    }

    consumeClaudeEvent(run, event) {
        if (
            event.type === 'system' &&
            event.subtype === 'init' &&
            events.isValidSessionId(event.session_id)
        ) {
            void this.saveSession(run, event.session_id);
            return;
        }
        if (event.type === 'stream_event' && events.isRecord(event.event)) {
            const delta = event.event.delta;
            if (
                event.parent_tool_use_id == null &&
                event.event.type === 'content_block_delta' &&
                events.isRecord(delta) &&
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
            events.isRecord(event.message)
        ) {
            const content = event.message.content;
            if (Array.isArray(content)) {
                for (const part of content) {
                    if (
                        !events.isRecord(part) ||
                        typeof part.type !== 'string'
                    ) {
                        continue;
                    }
                    if (part.type === 'text' && typeof part.text === 'string') {
                        run.fallbackText += part.text;
                    } else if (
                        part.type === 'tool_use' &&
                        typeof part.id === 'string' &&
                        typeof part.name === 'string'
                    ) {
                        this.postToolEvent(run, events.claudeToolEvent(part));
                    }
                }
            }
            return;
        }
        if (
            event.type === 'user' &&
            !event.parent_tool_use_id &&
            events.isRecord(event.message) &&
            Array.isArray(event.message.content)
        ) {
            for (const part of event.message.content) {
                if (
                    events.isRecord(part) &&
                    part.type === 'tool_result' &&
                    typeof part.tool_use_id === 'string'
                ) {
                    this.postToolEvent(run, {
                        id: part.tool_use_id,
                        name: 'Tool result',
                        description: '',
                        input: '',
                        output: events.claudeToolOutput(part.content),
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
            events.isRecord(event.rate_limit_info) &&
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
            const currentRecord = store.readSessionRecord(
                this.context.workspaceState.get(
                    store.sessionKey(run.provider, run.folder),
                ),
            );
            const entryId = currentRecord.entryId ?? crypto.randomUUID();
            await this.context.workspaceState.update(
                store.sessionKey(run.provider, run.folder),
                { sessionId, worktree: run.worktree, entryId },
            );
            const entries = store.readSessionEntries(
                this.context.globalState.get(C.SESSION_LIST_KEY, []),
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
            run.error = `Không lưu được phiên chat: ${events.errorMessage(error)}`;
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
            }, C.DELTA_FLUSH_INTERVAL_MS);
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
                input: String(tool.input ?? '').slice(
                    0,
                    C.MAX_TOOL_DETAIL_CHARS,
                ),
                output: String(tool.output ?? '').slice(
                    -C.MAX_TOOL_DETAIL_CHARS,
                ),
                description: String(tool.description ?? '').slice(0, 200),
                files: Array.isArray(tool.files)
                    ? tool.files.map((file) => ({
                          path: String(file.path ?? '').slice(0, 1000),
                          kind: String(file.kind ?? 'change').slice(0, 40),
                          ...(typeof file.before === 'string'
                              ? {
                                    before: file.before.slice(
                                        0,
                                        C.MAX_TOOL_DETAIL_CHARS,
                                    ),
                                }
                              : {}),
                          ...(typeof file.after === 'string'
                              ? {
                                    after: file.after.slice(
                                        0,
                                        C.MAX_TOOL_DETAIL_CHARS,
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
        cli.signalChild(run, 'SIGTERM');
        run.forceKillTimer = setTimeout(() => {
            if (!run.settled) {
                cli.signalChild(run, 'SIGKILL');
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
}
