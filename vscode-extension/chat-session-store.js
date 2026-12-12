import * as os from 'node:os';
import * as path from 'node:path';
import * as fs from 'node:fs';
import process from 'node:process';
import * as vscode from 'vscode';
import {
    SESSION_PREFIX,
    SESSION_LIST_KEY,
    PENDING_SESSION_KEY,
    PENDING_SESSION_TTL_MS,
    MAX_EVENT_LINE_CHARS,
    MAX_SESSION_LOG_PATHS,
} from './shared.js';
import {
    isRecord,
    isRequestId,
    isProvider,
    isValidSessionId,
} from './chat-event-utils.js';

const sessionLogPathCache = new Map();

export function findWorkspaceFolder(workspaceId) {
    return (vscode.workspace.workspaceFolders ?? []).find(
        (folder) => folder.uri.toString() === workspaceId,
    );
}

export function localWorkspaceUri(workspaceId) {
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

export async function sessionFolderUri(workspaceId) {
    const uri = localWorkspaceUri(workspaceId);
    if (!uri) return undefined;
    try {
        const stat = await fs.promises.stat(uri.fsPath);
        return stat.isDirectory() ? uri : undefined;
    } catch {
        return undefined;
    }
}

export function readPendingSession(value) {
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

export async function clearPendingSession(globalState, requestId) {
    const pending = globalState.get(PENDING_SESSION_KEY);
    if (isRecord(pending) && pending.requestId === requestId) {
        await globalState.update(PENDING_SESSION_KEY, undefined);
    }
}

export async function restorePendingSession(context, provider) {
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

export function sessionKey(provider, folder) {
    return `${SESSION_PREFIX}.${provider}.${encodeURIComponent(folder.uri.toString())}`;
}

export function optionKey(name, provider, folder) {
    return `codexis.chat.${name}.${provider}.${encodeURIComponent(folder.uri.toString())}`;
}

export function worktreeSettingKey(provider, folder) {
    return optionKey('worktree', provider, folder);
}

export function readSessionRecord(value) {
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

export function readSessionEntries(value) {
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

export async function readSessionHistory(entry) {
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

export async function findSessionLogPath(entry) {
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
