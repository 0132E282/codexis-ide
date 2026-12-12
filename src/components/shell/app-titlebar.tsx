import type { PanelChoice } from '@/components/shell/titlebar-tabs';
import { TitlebarTabs } from '@/components/shell/titlebar-tabs';
import { t } from '@/lib/i18n';
import type { SplitDragSource } from '@/lib/split-drag';
import type { SplitChat } from '@/lib/split-layout';
import type { WorkbenchTab } from '@/lib/workbench-tabs';
import { moveTab, useProjectTabs } from '@/lib/workbench-tabs';
import { Code2, GitCompareArrows } from 'lucide-react';

type ProjectTabsState = ReturnType<typeof useProjectTabs>;
type TabGroup = NonNullable<Parameters<typeof TitlebarTabs>[0]['group']>;

export function AppTitlebar({
    isFullscreen,
    activeRoot,
    projectNameOf,
    stripTabs,
    groupMemberTabs,
    tabGroup,
    projectTabs,
    setWorkspaceTitlebarTarget,
    activateTab,
    closeWorkbenchTab,
    pinTab,
    newTerminalTab,
    startNewChat,
    openPanel,
    openGroup,
    closeGroup,
    dropOnGroup,
    dropOnTab,
    paneOfTab,
    closeSplitPane,
}: {
    isFullscreen: boolean;
    activeRoot: string | null;
    projectNameOf: (root: string) => string;
    stripTabs: WorkbenchTab[];
    groupMemberTabs: TabGroup['members'];
    tabGroup: TabGroup | null;
    projectTabs: ProjectTabsState;
    setWorkspaceTitlebarTarget: (element: HTMLDivElement | null) => void;
    activateTab: (tab: WorkbenchTab) => void;
    closeWorkbenchTab: (tab: WorkbenchTab) => void;
    pinTab: (tab: WorkbenchTab) => void;
    newTerminalTab: () => void;
    startNewChat: () => void;
    openPanel: (panel: PanelChoice) => void;
    openGroup: () => void;
    closeGroup: () => void;
    dropOnGroup: (source: SplitDragSource) => void;
    dropOnTab: (source: SplitDragSource, target: SplitChat) => void;
    paneOfTab: (tab: WorkbenchTab) => number | null;
    closeSplitPane: (conversation: number) => void;
}) {
    return (
        <header
            data-testid="app-titlebar"
            data-tauri-drag-region
            className="flex h-12 shrink-0 bg-sidebar/90 text-sidebar-foreground"
        >
            <div
                data-tauri-drag-region
                className={`flex h-full shrink-0 items-center gap-2 pr-3 select-none ${isFullscreen ? 'pl-3' : 'pl-20'}`}
            >
                <span
                    aria-hidden="true"
                    className="flex size-7 shrink-0 items-center justify-center rounded-md bg-primary/15 text-primary"
                >
                    <Code2 className="size-4" />
                </span>
                <span
                    data-tauri-drag-region
                    className="truncate text-sm font-semibold"
                >
                    Codexis IDE
                </span>
                <span
                    aria-hidden="true"
                    className="mx-1 h-5 w-px shrink-0 bg-sidebar-border"
                />
            </div>
            <div
                data-testid="titlebar-project-slot"
                className="flex h-full min-w-0 shrink items-stretch"
            >
                <TitlebarTabs
                    root={activeRoot}
                    projectNameOf={projectNameOf}
                    tabs={stripTabs.filter(
                        (tab) =>
                            !groupMemberTabs.some(
                                (member) =>
                                    member.tab.root === tab.root &&
                                    member.tab.key === tab.key,
                            ),
                    )}
                    group={tabGroup}
                    activeKey={projectTabs.active}
                    gitMarks={projectTabs.gitMarks}
                    onActivate={activateTab}
                    onClose={closeWorkbenchTab}
                    onPin={pinTab}
                    onMove={(key, before) =>
                        activeRoot !== null && moveTab(activeRoot, key, before)
                    }
                    onNewTerminal={newTerminalTab}
                    onNewChat={startNewChat}
                    onOpenPanel={openPanel}
                    onOpenGroup={openGroup}
                    onCloseGroup={closeGroup}
                    onDropOnGroup={dropOnGroup}
                    onDropOnTab={dropOnTab}
                    onUngroup={(tab) => {
                        const pane = paneOfTab(tab);

                        if (pane !== null) {
                            closeSplitPane(pane);
                        }
                    }}
                />
            </div>
            <span data-tauri-drag-region className="min-w-4 flex-1" />
            {activeRoot !== null && projectTabs.addedLines > 0 && (
                <button
                    type="button"
                    data-testid="titlebar-git-changes"
                    title={t('titlebar_tabs.git_changes', {
                        count: projectTabs.addedLines,
                    })}
                    aria-label={t('titlebar_tabs.git_changes', {
                        count: projectTabs.addedLines,
                    })}
                    onClick={() => openPanel('changes')}
                    className="mr-1 flex h-7 shrink-0 items-center gap-1 self-center rounded-md px-2 text-xs font-medium text-green-600 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none dark:text-green-400"
                >
                    <GitCompareArrows
                        aria-hidden="true"
                        className="size-3.5 text-muted-foreground"
                    />
                    +{projectTabs.addedLines}
                </button>
            )}
            <div
                ref={setWorkspaceTitlebarTarget}
                data-testid="titlebar-workspace-slot"
                className="flex h-full max-w-full min-w-0 shrink-0 items-center overflow-hidden"
            />
            <span data-tauri-drag-region className="w-2 shrink-0" />
        </header>
    );
}
