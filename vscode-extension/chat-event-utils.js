import { MAX_TOOL_DETAIL_CHARS, PROVIDERS, SUPPORTED_MODES } from './shared.js';

export function safeEventText(value) {
    if (typeof value === 'string') return value.slice(0, MAX_TOOL_DETAIL_CHARS);
    if (value === undefined || value === null) return '';
    try {
        return JSON.stringify(value).slice(0, MAX_TOOL_DETAIL_CHARS);
    } catch {
        return '';
    }
}

export function claudeToolEvent(part) {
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

export function claudeToolOutput(content) {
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

export function isRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isProvider(value) {
    return typeof value === 'string' && PROVIDERS.has(value);
}

export function isRequestId(value) {
    return typeof value === 'string' && /^[a-zA-Z0-9-]{1,100}$/.test(value);
}

export function isMode(value) {
    return typeof value === 'string' && SUPPORTED_MODES.has(value);
}

export function isModel(value) {
    return (
        typeof value === 'string' &&
        (value === '' || /^[A-Za-z0-9._:-]{1,128}$/.test(value))
    );
}

export function isValidSessionId(value) {
    return typeof value === 'string' && /^[a-zA-Z0-9._-]{1,128}$/.test(value);
}

export function errorMessage(error) {
    return error instanceof Error ? error.message : String(error);
}
