import { Columns2, Plus, RotateCw, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import {
    ActivityTerminal,
    listShellIds,
    useTerminalSessions,
} from '@/components/ai-chat/activity-terminal';
import { DataPane } from '@/components/shell/data-pane';
import { GitHistoryPane } from '@/components/shell/git-history-pane';
import { PanelMenu } from '@/components/shell/panel-menu';
import { PlansPane } from '@/components/shell/plans-pane';
import { PullRequestsScreen } from '@/components/shell/pull-requests-screen';
import { BackgroundTasksPane } from '@/components/shell/background-tasks-pane';
import type { useBackgroundTasks } from '@/components/shell/chat/use-background-tasks';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/hooks/use-confirm';
import type {
    DockedPlacement,
    PanelPlacement,
} from '@/hooks/use-panel-placement';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';

export type TerminalCommand = {
    action: 'new' | 'split';
    isFresh: boolean;
};

export type BottomTab =
    'background' | 'terminal' | 'history' | 'pull_requests' | 'plans' | 'data';

const ACTION_STYLE =
    'size-7 text-muted-foreground hover:bg-accent hover:text-foreground';

export function BottomPanel({
    tab,
    root,
    placement,
    dockedPlacement,
    historyPath,
    onPlacementChange,
    onClearHistoryPath,
    onTabChange,
    onClose,
    background,
    onOpenSubagent,
    onOpenFile,
    onSendPrompt,
    runningPrompts,
    terminalCommand,
    onDetach,
    terminalOnly = false,
}: {
    tab: BottomTab;
    root: string | undefined;
    background: ReturnType<typeof useBackgroundTasks>;
    placement: PanelPlacement;
    dockedPlacement: DockedPlacement;
    historyPath: string | null;
    onPlacementChange: (placement: PanelPlacement) => void;
    onClearHistoryPath: () => void;
    onTabChange: (tab: BottomTab) => void;
    onClose: () => void;
    onOpenSubagent: (id: string) => void;
    onOpenFile: (path: string) => void;
    onSendPrompt: (text: string) => void;
    runningPrompts: string[];
    terminalCommand?: TerminalCommand | null;
    onDetach?: () => void;
    terminalOnly?: boolean;
}) {
    const { confirm, dialog } = useConfirm();
    const [doneCommand, setDoneCommand] = useState<TerminalCommand | null>(
        null,
    );
    const [terminalStarted, setTerminalStarted] = useState(tab === 'terminal');
    const [pullRequestsRefreshSequence, setPullRequestsRefreshSequence] =
        useState(0);

    const closePanel = async () => {
        const activeShellCount = listShellIds().length;

        if (tab !== 'terminal' || activeShellCount === 0) {
            onClose();

            return;
        }

        if (
            await confirm({
                title: t('activity_terminal.close_panel_confirm_title'),
                description: t(
                    'activity_terminal.close_panel_confirm_description',
                    { count: activeShellCount },
                ),
                action: t('activity_terminal.close_panel_confirm_action'),
            })
        ) {
            onClose();
        }
    };

    const sessions = useTerminalSessions(closePanel, root);

    if (terminalCommand != null && terminalCommand !== doneCommand) {
        setDoneCommand(terminalCommand);

        if (terminalCommand.action === 'split') {
            sessions.divide(sessions.active);
        } else if (!terminalCommand.isFresh) {
            sessions.add();
        }
    }

    const { tasks, failed, stopTask, clearFinished } = background;
    const hasFinished = tasks.some((task) => task.state !== 'running');

    if (tab === 'terminal' && !terminalStarted) {
        setTerminalStarted(true);
    }

    const tabs: { id: BottomTab; label: string }[] = [
        { id: 'background', label: t('background_tasks.title') },
        { id: 'terminal', label: 'Terminal' },
        { id: 'history', label: t('history.title') },
        { id: 'pull_requests', label: t('github_pr.title') },
        { id: 'plans', label: t('plans.title') },
        { id: 'data', label: t('data_pane.title') },
    ];

    return (
        <section
            aria-label={t('bottom_panel.label')}
            className="flex h-full min-h-0 flex-col bg-background text-foreground"
        >
            <header
                data-float-drag
                className="@container flex h-9 shrink-0 items-center justify-between gap-1 border-b bg-sidebar/40 px-2 text-xs"
            >
                <div
                    role="tablist"
                    aria-label={t('bottom_panel.label')}
                    className="flex h-full min-w-0 flex-1 items-center gap-0.5 overflow-x-auto [scrollbar-width:none] @md:gap-1 [&::-webkit-scrollbar]:hidden"
                >
                    {tabs
                        .filter(
                            (item) => !terminalOnly || item.id === 'terminal',
                        )
                        .map((item) => (
                            <button
                                key={item.id}
                                type="button"
                                role="tab"
                                aria-selected={tab === item.id}
                                onClick={() => onTabChange(item.id)}
                                className={cn(
                                    'flex h-full min-w-0 shrink items-center truncate border-b-2 px-1.5 text-muted-foreground transition-colors duration-150 @md:px-2 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none motion-reduce:transition-none',
                                    tab === item.id
                                        ? 'border-primary font-medium text-foreground'
                                        : 'border-transparent',
                                )}
                            >
                                {item.label}
                            </button>
                        ))}
                </div>
                <span className="flex shrink-0 items-center gap-1">
                    {tab === 'terminal' ? (
                        <>
                            <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                aria-label={t('activity_terminal.add_terminal')}
                                onClick={sessions.add}
                                className={ACTION_STYLE}
                            >
                                <Plus aria-hidden="true" />
                            </Button>
                            <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                aria-label={t(
                                    'activity_terminal.split_terminal',
                                )}
                                aria-pressed={sessions.split !== null}
                                onClick={() => sessions.divide(sessions.active)}
                                className={cn(
                                    ACTION_STYLE,
                                    sessions.split !== null && 'bg-accent',
                                )}
                            >
                                <Columns2 aria-hidden="true" />
                            </Button>
                        </>
                    ) : tab === 'background' ? (
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            title={t('background_tasks.clear')}
                            aria-label={t('background_tasks.clear')}
                            disabled={!hasFinished}
                            onClick={() => void clearFinished()}
                            className={ACTION_STYLE}
                        >
                            <Trash2 aria-hidden="true" />
                        </Button>
                    ) : tab === 'pull_requests' ? (
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            title={t('github_pr.refresh')}
                            aria-label={t('github_pr.refresh')}
                            disabled={!root}
                            onClick={() =>
                                setPullRequestsRefreshSequence(
                                    (sequence) => sequence + 1,
                                )
                            }
                            className={ACTION_STYLE}
                        >
                            <RotateCw aria-hidden="true" />
                        </Button>
                    ) : null}
                    {onDetach !== undefined && (
                        <PanelMenu
                            onOpenWindow={onDetach}
                            placement={placement}
                            dockedPlacement={dockedPlacement}
                            floatable
                            edges={['bottom']}
                            onPlacementChange={onPlacementChange}
                        />
                    )}
                    <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={t('bottom_panel.close')}
                        onClick={() => void closePanel()}
                        className={ACTION_STYLE}
                    >
                        <X aria-hidden="true" />
                    </Button>
                </span>
            </header>
            <div className="min-h-0 flex-1">
                {tab === 'background' && (
                    <BackgroundTasksPane
                        tasks={tasks}
                        failed={failed}
                        onStop={(id) => void stopTask(id)}
                        onOpenSubagent={onOpenSubagent}
                    />
                )}
                {tab === 'data' && <DataPane root={root} />}
                {tab === 'history' && (
                    <GitHistoryPane
                        root={root}
                        filePath={historyPath}
                        onClearFile={onClearHistoryPath}
                    />
                )}
                {tab === 'pull_requests' && (
                    <PullRequestsScreen
                        root={root ?? null}
                        refreshSequence={pullRequestsRefreshSequence}
                    />
                )}
                {tab === 'plans' && (
                    <PlansPane
                        key={root}
                        root={root}
                        onOpenFile={onOpenFile}
                        onSendPrompt={onSendPrompt}
                        runningPrompts={runningPrompts}
                    />
                )}
                {terminalStarted && (
                    <ActivityTerminal
                        sessions={sessions}
                        visible={tab === 'terminal'}
                    />
                )}
            </div>
            {dialog}
        </section>
    );
}
