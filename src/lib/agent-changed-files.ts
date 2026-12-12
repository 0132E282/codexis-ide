import type { ChangedFile, Step } from '@/lib/ide';

const WRITE_TOOLS = new Set(['write', 'edit', 'multiedit', 'notebookedit']);
const MEMORY_FILE = /(?:^|\/)\.claude\/projects\/[^/]+\/memory\//;

function pathKey(path: string, root?: string): string {
    const normalized = path.replace(/\\/g, '/').replace(/^\.\//, '');
    if (root === undefined) return normalized;
    const prefix = root.replace(/\\/g, '/').replace(/\/$/, '') + '/';

    return normalized.startsWith(prefix)
        ? normalized.slice(prefix.length)
        : normalized;
}

export function collectAgentChangedFiles(
    steps: Step[],
    changed: ChangedFile[] = [],
    root?: string,
): ChangedFile[] {
    const files = new Map<string, ChangedFile>();

    for (const step of steps) {
        if (
            step.kind !== 'tool' ||
            step.status !== 'ok' ||
            (step.change === undefined &&
                !WRITE_TOOLS.has(step.name.toLowerCase()))
        ) {
            continue;
        }

        for (const input of step.input.split('\n')) {
            const path = input.trim();
            if (path === '' || MEMORY_FILE.test(path)) continue;
            files.set(pathKey(path, root), {
                path,
                status: 'M',
                added: null,
                removed: null,
            });
        }
    }

    for (const file of changed) {
        if (MEMORY_FILE.test(file.path)) continue;
        const key = pathKey(file.path, root);
        const confirmed = files.get(key);
        files.set(key, { ...file, path: confirmed?.path ?? file.path });
    }

    return [...files.values()];
}
