import { FileDiff, GitBranch } from 'lucide-react';
import { LocalBranchPopover } from '@/components/ai-chat/branch-popover';
import type { ProjectContext } from '@/components/shell/developer/use-project-context';
import { t } from '@/lib/i18n';

export function ProjectStatus({
    root,
    context,
    onOpenChanges,
}: {
    root: string;
    context: ProjectContext;
    onOpenChanges?: () => void;
}) {
    const { branch, isGit, files, error } = context;

    if (error !== null) {
        return (
            <p className="text-xs text-muted-foreground" title={error}>
                {t('developer.changes_failed')}
            </p>
        );
    }

    if (!isGit) {
        return (
            <p className="text-xs text-muted-foreground">
                {t('developer.not_git')}
            </p>
        );
    }

    const summary =
        files === null ? null : (
            <>
                <FileDiff aria-hidden="true" className="size-3.5 shrink-0" />
                {files.length === 0
                    ? t('developer.no_changes')
                    : t('developer.changes_count', { count: files.length })}
            </>
        );

    return (
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {branch !== null && (
                <span className="flex max-w-full min-w-0 items-center gap-1">
                    <GitBranch
                        aria-hidden="true"
                        className="size-3.5 shrink-0"
                    />
                    <LocalBranchPopover root={root} inRow />
                </span>
            )}
            {summary !== null &&
                (onOpenChanges ? (
                    <button
                        type="button"
                        onClick={onOpenChanges}
                        className="flex h-6 items-center gap-1 rounded-[0.25rem] px-1 hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    >
                        {summary}
                    </button>
                ) : (
                    <span className="flex h-6 items-center gap-1">
                        {summary}
                    </span>
                ))}
        </div>
    );
}
