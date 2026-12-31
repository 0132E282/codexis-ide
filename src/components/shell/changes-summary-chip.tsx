import { useLocalChanges } from '@/components/ai-chat/local-changes';
import { LineCountsLabel } from '@/components/shell/line-counts-label';
import { t } from '@/lib/i18n';
import { sumLineCounts } from '@/lib/unified-diff';

export function ChangesSummaryChip({
    root,
    onOpenChanges,
}: {
    root: string;
    onOpenChanges?: () => void;
}) {
    const { git, files } = useLocalChanges(root, true);

    if (!git || files === null || files.length === 0) {
        return null;
    }

    const counts = sumLineCounts(files);

    return (
        <button
            type="button"
            disabled={onOpenChanges === undefined}
            aria-label={t('changes_summary.open')}
            title={t('changes_summary.open')}
            onClick={onOpenChanges}
            className="flex h-6 items-center gap-1.5 rounded-[0.75rem] px-2 text-xs text-muted-foreground transition-colors duration-150 enabled:hover:bg-accent disabled:cursor-default"
        >
            <span>{t('changes_summary.files', { count: files.length })}</span>
            <LineCountsLabel counts={counts} />
        </button>
    );
}
