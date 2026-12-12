import type { RailGithubPullRequestDiscussionItem } from '@/lib/ide-session-rail';

export type DiffRow = {
    id: number;
    kind: 'context' | 'change' | 'hunk';
    oldLine: number | null;
    oldText: string;
    newLine: number | null;
    newText: string;
};

export function parseDiffPatch(patch: string): DiffRow[] {
    const rows: DiffRow[] = [];
    let oldLine = 0;
    let newLine = 0;
    let rowId = 0;
    let removed: { line: number; text: string }[] = [];
    let added: { line: number; text: string }[] = [];

    const flushChanges = () => {
        const changedRows = Math.max(removed.length, added.length);
        for (let index = 0; index < changedRows; index += 1) {
            const old = removed[index];
            const next = added[index];
            rows.push({
                id: rowId++,
                kind: 'change',
                oldLine: old?.line ?? null,
                oldText: old?.text ?? '',
                newLine: next?.line ?? null,
                newText: next?.text ?? '',
            });
        }
        removed = [];
        added = [];
    };

    for (const line of patch.split('\n')) {
        if (line.startsWith('@@')) {
            flushChanges();
            const range = line.match(/@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
            if (range) {
                oldLine = Number(range[1]);
                newLine = Number(range[2]);
            }
            rows.push({
                id: rowId++,
                kind: 'hunk',
                oldLine: null,
                oldText: line,
                newLine: null,
                newText: line,
            });
            continue;
        }

        if (line.startsWith('+')) {
            added.push({ line: newLine, text: line.slice(1) });
            newLine += 1;
            continue;
        }

        if (line.startsWith('-')) {
            removed.push({ line: oldLine, text: line.slice(1) });
            oldLine += 1;
            continue;
        }

        if (line.startsWith(' ')) {
            flushChanges();
            const text = line.slice(1);
            rows.push({
                id: rowId++,
                kind: 'context',
                oldLine,
                oldText: text,
                newLine,
                newText: text,
            });
            oldLine += 1;
            newLine += 1;
        }
    }

    flushChanges();
    return rows;
}

export function groupDiffComments(
    rows: DiffRow[],
    comments: RailGithubPullRequestDiscussionItem[],
) {
    const indicesByLine = new Map<number, number[]>();

    comments.forEach((item, index) => {
        if (item.line === null) return;
        const indices = indicesByLine.get(item.line);

        if (indices === undefined) {
            indicesByLine.set(item.line, [index]);
        } else {
            indices.push(index);
        }
    });

    const byRow = new Map<number, RailGithubPullRequestDiscussionItem[]>();
    const shownLines = new Set<number>();

    for (const row of rows) {
        const indices = new Set<number>();

        for (const line of [row.oldLine, row.newLine]) {
            if (line === null) continue;
            shownLines.add(line);
            indicesByLine.get(line)?.forEach((index) => indices.add(index));
        }

        if (indices.size > 0) {
            byRow.set(
                row.id,
                [...indices]
                    .sort((first, second) => first - second)
                    .map((index) => comments[index]),
            );
        }
    }

    return {
        byRow,
        withoutLine: comments.filter(
            (item) => item.line === null || !shownLines.has(item.line),
        ),
    };
}
