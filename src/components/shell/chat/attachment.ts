export type Attachment = {
    id: string;
    name: string;
    path: string;
    preview: string | null;
    selected?: boolean;
    lines?: { start: number; end: number };
};

export function formatLines(lines: { start: number; end: number }): string {
    return lines.end > lines.start
        ? `${lines.start}-${lines.end}`
        : `${lines.start}`;
}

const PATH_START = /^\/(Users|Volumes|home|private|tmp|opt|var|Applications)\//;

export function pastedPaths(text: string): string[] {
    const lines = text
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line !== '');
    const paths = lines.map((line) =>
        line.startsWith('file://')
            ? decodeURIComponent(line.slice('file://'.length))
            : line,
    );

    return paths.length > 0 && paths.every((path) => PATH_START.test(path))
        ? paths
        : [];
}

export function pastedFiles(clipboardData: DataTransfer): File[] {
    // * Some webviews list a pasted file only under `items`, not `files`.
    return clipboardData.files.length > 0
        ? Array.from(clipboardData.files)
        : Array.from(clipboardData.items)
              .filter((item) => item.kind === 'file')
              .map((item) => item.getAsFile())
              .filter((file) => file !== null);
}
