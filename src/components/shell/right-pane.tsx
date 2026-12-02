import { Plus, RotateCw, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { ResizeHandle } from '@/components/ai-chat/resize-handle';
import { BackgroundTasksPane } from '@/components/shell/background-tasks-pane';
import type { useBackgroundTasks } from '@/components/shell/chat/use-background-tasks';
import { DataPane } from '@/components/shell/data-pane';
import { GitHistoryPane } from '@/components/shell/git-history-pane';
import { PlansPane } from '@/components/shell/plans-pane';
import { PullRequestsScreen } from '@/components/shell/pull-requests-screen';
import { panelChoiceOf } from '@/components/shell/titlebar-tabs';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useResizableWidth } from '@/hooks/use-resizable-width';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';

/** The panels the right pane hosts as tabs (they lived in the bottom panel before). */
export type RightPanel =
    'plans' | 'background' | 'history' | 'pull_requests' | 'data';

export const RIGHT_PANELS: RightPanel[] = [
    'plans',
    'background',
    'history',
    'pull_requests',
    'data',
];

export const isRightPanel = (id: string): id is RightPanel =>
    RIGHT_PANELS.some((panel) => panel === id);

const ACTION_STYLE = 'text-muted-foreground';

/** The pane at the right of the work area: its own tab bar (one tab per panel opened, "+" for the others) over the panel shown. */
export function RightPane({
    root,
    tabs,
    active,
    background,
    historyPath,
    runningPrompts,
    onActivate,
    onClose,
    onAdd,
    onClearHistoryPath,
    onOpenFile,
    onSendPrompt,
    onOpenSubagent,
}: {
    root: string | undefined;
    tabs: RightPanel[];
    active: RightPanel;
    background: ReturnType<typeof useBackgroundTasks>;
    historyPath: string | null;
    runningPrompts: string[];
    onActivate: (panel: RightPanel) => void;
    onClose: (panel: RightPanel) => void;
    onAdd: (panel: RightPanel) => void;
    onClearHistoryPath: () => void;
    onOpenFile: (path: string) => void;
    onSendPrompt: (text: string) => void;
    onOpenSubagent: (id: string) => void;
}) {
    const width = useResizableWidth('ide.width.right-pane', 420, 280, () =>
        Math.max(320, window.innerWidth * 0.6),
    );
    const [pullRequestsRefresh, setPullRequestsRefresh] = useState(0);
    const closed = RIGHT_PANELS.filter((panel) => !tabs.includes(panel));
    const { tasks, failed, stopTask, clearFinished } = background;
    const hasFinished = tasks.some((task) => task.state !== 'running');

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
            <div className="flex h-9 shrink-0 items-stretch border-b border-sidebar-border bg-sidebar/40">
                <div
                    role="tablist"
                    aria-label={t('right_pane.label')}
                    className="flex min-w-0 items-stretch overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                >
                    {tabs.map((panel) => {
                        const choice = panelChoiceOf(panel);
                        const label = choice.label();
                        const isActive = panel === active;

                        return (
                            <div
                                key={panel}
                                role="tab"
                                aria-selected={isActive}
                                tabIndex={isActive ? 0 : -1}
                                data-testid="right-pane-tab"
                                data-panel={panel}
                                onClick={() => onActivate(panel)}
                                onKeyDown={(event) => {
                                    const index = tabs.indexOf(panel);
                                    const next =
                                        event.key === 'ArrowRight'
                                            ? tabs[(index + 1) % tabs.length]
                                            : event.key === 'ArrowLeft'
                                              ? tabs[
                                                    (index - 1 + tabs.length) %
                                                        tabs.length
                                                ]
                                              : undefined;

                                    if (next !== undefined) {
                                        event.preventDefault();
                                        onActivate(next);
                                    }
                                }}
                                className={cn(
                                    'group/tab relative flex shrink-0 cursor-default items-center gap-1.5 border-r border-sidebar-border pr-1 pl-3 text-xs select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset',
                                    isActive
                                        ? 'bg-background text-foreground before:absolute before:inset-x-0 before:top-0 before:h-0.5 before:bg-primary'
                                        : 'text-muted-foreground hover:bg-accent/40 hover:text-foreground',
                                )}
                            >
                                <choice.icon
                                    aria-hidden="true"
                                    className="size-3.5"
                                />
                                {label}
                                <button
                                    type="button"
                                    tabIndex={-1}
                                    aria-label={t('right_pane.close_tab', {
                                        title: label,
                                    })}
                                    title={t('right_pane.close_tab', {
                                        title: label,
                                    })}
                                    onClick={(event) => {
                                        event.stopPropagation();
                                        onClose(panel);
                                    }}
                                    className="flex size-5 items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground"
                                >
                                    <X aria-hidden="true" className="size-3" />
                                </button>
                            </div>
                        );
                    })}
                </div>
                <div className="flex shrink-0 items-center px-1">
                    {closed.length > 0 && (
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon-sm"
                                    aria-label={t('right_pane.add')}
                                    title={t('right_pane.add')}
                                    className={ACTION_STYLE}
                                >
                                    <Plus
                                        aria-hidden="true"
                                        className="size-4"
                                    />
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="start">
                                {closed.map((panel) => {
                                    const choice = panelChoiceOf(panel);

                                    return (
                                        <DropdownMenuItem
                                            key={panel}
                                            onSelect={() => onAdd(panel)}
                                        >
                                            <choice.icon aria-hidden="true" />
                                            {choice.label()}
                                        </DropdownMenuItem>
                                    );
                                })}
                            </DropdownMenuContent>
                        </DropdownMenu>
                    )}
                </div>
                <span className="flex-1" />
                <div className="flex shrink-0 items-center px-1">
                    {active === 'background' && (
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            title={t('background_tasks.clear')}
                            aria-label={t('background_tasks.clear')}
                            disabled={!hasFinished}
                            onClick={() => void clearFinished()}
                            className={ACTION_STYLE}
                        >
                            <Trash2 aria-hidden="true" />
                        </Button>
                    )}
                    {active === 'pull_requests' && (
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            title={t('github_pr.refresh')}
                            aria-label={t('github_pr.refresh')}
                            disabled={!root}
                            onClick={() =>
                                setPullRequestsRefresh((count) => count + 1)
                            }
                            className={ACTION_STYLE}
                        >
                            <RotateCw aria-hidden="true" />
                        </Button>
                    )}
                </div>
            </div>
            <div className="min-h-0 flex-1 overflow-hidden">
                {active === 'background' && (
                    <BackgroundTasksPane
                        tasks={tasks}
                        failed={failed}
                        onStop={(id) => void stopTask(id)}
                        onOpenSubagent={onOpenSubagent}
                    />
                )}
                {active === 'data' && <DataPane root={root} />}
                {active === 'history' && (
                    <GitHistoryPane
                        root={root}
                        filePath={historyPath}
                        onClearFile={onClearHistoryPath}
                    />
                )}
                {active === 'pull_requests' && (
                    <PullRequestsScreen
                        root={root ?? null}
                        refreshSequence={pullRequestsRefresh}
                    />
                )}
                {active === 'plans' && (
                    <PlansPane
                        key={root}
                        root={root}
                        onOpenFile={onOpenFile}
                        onSendPrompt={onSendPrompt}
                        runningPrompts={runningPrompts}
                    />
                )}
            </div>
        </aside>
    );
}
