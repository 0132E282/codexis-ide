export type LineCounts = { added: number; removed: number };

export function LineCountsLabel({ counts }: { counts: LineCounts }) {
    return (
        <span className="flex shrink-0 gap-1.5 font-mono text-xs">
            <span className="text-green-700 dark:text-green-400">
                +{counts.added}
            </span>
            <span className="text-red-700 dark:text-red-400">
                −{counts.removed}
            </span>
        </span>
    );
}
