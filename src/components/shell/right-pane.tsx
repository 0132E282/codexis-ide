import { RotateCw, X } from 'lucide-react';
import { useState } from 'react';
import { ResizeHandle } from '@/components/ai-chat/resize-handle';
import { PullRequestsScreen } from '@/components/shell/pull-requests-screen';
import { Button } from '@/components/ui/button';
import { useResizableWidth } from '@/hooks/use-resizable-width';
import { t } from '@/lib/i18n';

export function RightPane({
    root,
    onClose,
}: {
    root: string | undefined;
    onClose: () => void;
}) {
    const width = useResizableWidth('ide.width.right-pane', 420, 280, () =>
        Math.max(320, window.innerWidth * 0.6),
    );
    const [pullRequestsRefresh, setPullRequestsRefresh] = useState(0);

    return (
        <aside
            data-testid="right-pane"
            aria-label={t('right_pane.label')}
            style={{ width: width.width }}
            className="relative flex min-h-0 shrink-0 flex-col border-l bg-background"
        >
            <ResizeHandle
                label={t('right_pane.label')}
                {...width.handleProps}
            />
            <header className="flex h-9 shrink-0 items-center border-b border-sidebar-border bg-sidebar/40">
                <div
                    role="tablist"
                    aria-label={t('right_pane.label')}
                    className="flex h-full min-w-0 items-center border-r border-sidebar-border border-t-2 border-t-primary bg-background px-2 text-xs text-foreground"
                >
                    <span className="truncate">{t('github_pr.title')}</span>
                    <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t('right_pane.close_tab', {
                            title: t('github_pr.title'),
                        })}
                        title={t('right_pane.close_tab', {
                            title: t('github_pr.title'),
                        })}
                        onClick={onClose}
                        className="ml-1 size-5 shrink-0 text-muted-foreground"
                    >
                        <X aria-hidden="true" className="size-3" />
                    </Button>
                </div>
                <span className="flex-1" />
                <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    title={t('github_pr.refresh')}
                    aria-label={t('github_pr.refresh')}
                    disabled={!root}
                    onClick={() => setPullRequestsRefresh((count) => count + 1)}
                    className="mr-1 text-muted-foreground"
                >
                    <RotateCw aria-hidden="true" />
                </Button>
            </header>
            <div className="min-h-0 flex-1 animate-in overflow-hidden duration-150 ease-out fade-in-0 motion-reduce:animate-none">
                <PullRequestsScreen
                    root={root ?? null}
                    refreshSequence={pullRequestsRefresh}
                />
            </div>
        </aside>
    );
}
