import { nextRequestId } from '@/app-runtime';
import {
    NO_PANES,
    SIDEBAR_OPEN_WIDTH,
} from '@/components/shell/app-persistence';

import { ChatGrid } from '@/components/shell/chat-grid';

import { GitHistoryPane } from '@/components/shell/git-history-pane';

import { HomeScreen } from '@/components/shell/home-screen';

import { OnboardingScreen } from '@/components/shell/onboarding';

import { PullRequestsScreen } from '@/components/shell/pull-requests-screen';

import { SplitDropTarget } from '@/components/shell/split-drop-target';

import { FileBreadcrumb, FilePane } from '@/components/shell/tab-pane';

import { TerminalSlot } from '@/components/shell/terminal-tabs-host';

import { WorkspacePane } from '@/components/shell/workspace-pane';

import { FRESH } from '@/hooks/use-pane-state';

import { t } from '@/lib/i18n';

import { errorText } from '@/lib/ide';

import { fullPane } from '@/lib/split-layout';

import { cn } from '@/lib/utils';

import { tabOfPane } from '@/lib/workbench-tabs';

import { Suspense } from 'react';

import { toast } from 'sonner';

import { ExtensionsPage, SettingsPage, UsagePage } from '@/app-runtime';
import type { useAppModel } from '@/use-app-model';

export function AppMainContent({
    model,
    chatProjects,
}: {
    model: ReturnType<typeof useAppModel>;
    chatProjects: { root: string; name: string }[];
}) {
    const {
        workspace,
        workspaceTitlebarTarget,
        setHomeVisible,
        gitWorkspaceOpen,
        setGitWorkspaceOpen,
        gitWorkspaceTab,
        setGitWorkspaceTab,
        onboardingOpen,
        isNarrowWindow,
        mobileProjectsVisible,
        setMobileProjectsVisible,
        paneStates,
        patchPane,
        createProjectFromFolder,
        isCodeDetached,
        focusCodeWindow,
        historyPath,
        setHistoryPath,
        showFileHistory,
        sidebarWidth,
        projects,
        panes,
        view,
        activeKey,
        activeRoot,
        refreshConversations,
        activeState,
        activePage,
        setActivePage,
        settingsTab,
        phoneOpen,
        setPhoneOpen,
        detachedRoots,
        auth,
        grid,
        activeTab,
        singlePane,
        dropOnSplit,
        closeSplitPane,
        leaveGrid,
        openOnboarding,
        finishOnboarding,
        startNewChat,
        showGrid,
        openInVscode,
        showPanel,
        isSingleView,
        isTerminalAlone,
        newTerminalTab,
        showTerminal,
        gridFilesRequest,
        gridChangesRequest,
        pinnedConversations,
        togglePinnedConversation,
    } = model;
    if (auth.statuses === null) return null;

    return (
        <main className="flex min-w-0 flex-1 flex-col overflow-clip">
            {settingsTab !== null ? (
                <Suspense fallback={null}>
                    <SettingsPage
                        tab={settingsTab}
                        onTabChange={setActivePage}
                        onClose={() => setActivePage(null)}
                        onOpenOnboarding={openOnboarding}
                    />
                </Suspense>
            ) : activePage === 'extensions' ? (
                <Suspense fallback={null}>
                    <ExtensionsPage />
                </Suspense>
            ) : activePage === 'usage' ? (
                <Suspense fallback={null}>
                    <UsagePage />
                </Suspense>
            ) : (
                <>
                    {gitWorkspaceOpen && (
                        <section className="flex min-h-0 min-w-0 flex-1 flex-col">
                            <div
                                role="tablist"
                                aria-label={t('app.git')}
                                className="flex h-10 shrink-0 items-center gap-1 border-b bg-sidebar/40 px-2"
                            >
                                {(
                                    [
                                        {
                                            id: 'pull_requests',
                                            label: t('github_pr.title'),
                                        },
                                        {
                                            id: 'history',
                                            label: t('history.title'),
                                        },
                                    ] as const
                                ).map((tab) => (
                                    <button
                                        key={tab.id}
                                        type="button"
                                        role="tab"
                                        aria-selected={
                                            gitWorkspaceTab === tab.id
                                        }
                                        onClick={() => {
                                            setGitWorkspaceTab(tab.id);

                                            if (tab.id === 'history') {
                                                setHistoryPath(null);
                                            }
                                        }}
                                        className={cn(
                                            'h-full border-b-2 px-3 text-sm text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                                            gitWorkspaceTab === tab.id &&
                                                'border-primary font-medium text-foreground',
                                            gitWorkspaceTab !== tab.id &&
                                                'border-transparent',
                                        )}
                                    >
                                        {tab.label}
                                    </button>
                                ))}
                            </div>
                            <div className="flex min-h-0 min-w-0 flex-1">
                                {gitWorkspaceTab === 'pull_requests' ? (
                                    <PullRequestsScreen
                                        root={activeRoot}
                                        refreshSequence={0}
                                    />
                                ) : activeRoot === null ? (
                                    <p className="m-auto px-6 text-center text-sm text-muted-foreground">
                                        {t('app.pick_aproject_to')}
                                    </p>
                                ) : (
                                    <GitHistoryPane
                                        root={activeRoot}
                                        filePath={historyPath}
                                        fullWorkspace
                                        onClearFile={() => setHistoryPath(null)}
                                    />
                                )}
                            </div>
                        </section>
                    )}
                    {/* * The split stays mounted while another tab is shown: coming back to its group finds every pane as it was (scroll, drafts, terminals). */}
                    {grid.length >= 2 && (
                        <div
                            className={
                                showGrid
                                    ? 'flex min-h-0 min-w-0 flex-1 flex-col'
                                    : 'hidden'
                            }
                        >
                            <ChatGrid
                                members={grid}
                                codeDetachedRoots={detachedRoots}
                                onOpenInVscode={(root) =>
                                    void openInVscode(root)
                                }
                                onNewTerminal={newTerminalTab}
                                filesRequest={gridFilesRequest}
                                changesShown={gridChangesRequest}
                                renderTabPane={(member) => {
                                    const owner = tabOfPane(
                                        member.conversation,
                                    );

                                    if (owner === null) {
                                        return null;
                                    }

                                    return owner.key.startsWith('file:') ? (
                                        <FilePane
                                            root={owner.root}
                                            path={owner.key.slice(
                                                'file:'.length,
                                            )}
                                        />
                                    ) : (
                                        <TerminalSlot
                                            root={owner.root}
                                            tabKey={owner.key}
                                            isShown={showGrid}
                                        />
                                    );
                                }}
                                onOpenSettings={() => setActivePage('chat')}
                                onShowHistory={() => showFileHistory()}
                                projects={chatProjects}
                                onChanged={refreshConversations}
                                pinnedConversations={pinnedConversations}
                                onTogglePinConversation={
                                    togglePinnedConversation
                                }
                                onDropChat={dropOnSplit}
                                onClosePane={closeSplitPane}
                            />
                        </div>
                    )}
                    {!gitWorkspaceOpen &&
                        !showPanel &&
                        !showGrid &&
                        (onboardingOpen ? (
                            <OnboardingScreen
                                projects={projects}
                                authStatuses={auth.statuses}
                                authError={auth.error}
                                onOpenFolder={createProjectFromFolder}
                                onOpenSettings={() => setActivePage('agent')}
                                onOpenRemote={() => setPhoneOpen(true)}
                                onFinish={finishOnboarding}
                            />
                        ) : (
                            // * A chat or project dropped on the start screen opens it (two drops in a row split the screen).
                            <SplitDropTarget
                                testId="home-drop-area"
                                panes={NO_PANES}
                                onDrop={dropOnSplit}
                                className="flex min-h-0 min-w-0 flex-1 flex-col"
                            >
                                <HomeScreen
                                    projects={projects}
                                    activeProjectId={workspace.activeId}
                                    conversations={workspace.conversations}
                                    onNewChat={startNewChat}
                                    onAddProject={() =>
                                        void createProjectFromFolder().catch(
                                            (caught) =>
                                                toast.error(errorText(caught)),
                                        )
                                    }
                                    isProjectsView={
                                        isNarrowWindow && mobileProjectsVisible
                                    }
                                    onOpenProjects={() => {
                                        setActivePage(null);
                                        setGitWorkspaceOpen(false);
                                        setHomeVisible(true);

                                        if (isNarrowWindow) {
                                            setMobileProjectsVisible(true);
                                            void createProjectFromFolder().catch(
                                                (caught) =>
                                                    toast.error(
                                                        errorText(caught),
                                                    ),
                                            );
                                        } else {
                                            sidebarWidth.setTo(
                                                SIDEBAR_OPEN_WIDTH,
                                            );
                                        }
                                    }}
                                    onOpenProject={(id) => {
                                        setActivePage(null);
                                        setHomeVisible(false);
                                        setMobileProjectsVisible(false);
                                        leaveGrid();
                                        void workspace.selectProject(id);
                                    }}
                                    onOpenConversation={(id) => {
                                        setActivePage(null);
                                        setGitWorkspaceOpen(false);
                                        setHomeVisible(false);
                                        setMobileProjectsVisible(false);
                                        leaveGrid();
                                        patchPane(activeKey, {
                                            picked: {
                                                id,
                                                n:
                                                    (activeState.picked?.n ??
                                                        0) + 1,
                                            },
                                            chatCollapsed: false,
                                        });
                                    }}
                                />
                            </SplitDropTarget>
                        ))}
                    {panes.length > 0 && (
                        // * A chat or project dropped here splits the screen with the chat shown.
                        <SplitDropTarget
                            testId="single-chat-drop-area"
                            panes={
                                singlePane === null
                                    ? []
                                    : [fullPane(singlePane)]
                            }
                            onDrop={dropOnSplit}
                            className={
                                showPanel && !showGrid
                                    ? 'flex min-h-0 min-w-0 flex-1 flex-col'
                                    : 'hidden'
                            }
                        >
                            {isSingleView && activeTab?.kind === 'file' && (
                                <FileBreadcrumb
                                    path={activeTab.path}
                                    onRevealFolder={(path) =>
                                        patchPane(activeKey, {
                                            filesHidden: false,
                                            revealFolder: {
                                                path,
                                                id: nextRequestId(),
                                            },
                                        })
                                    }
                                />
                            )}
                            {/* * A terminal tab shown on its own covers the chat; the chat and its files stay mounted under it. */}
                            {isTerminalAlone &&
                                activeTab?.kind === 'terminal' && (
                                    <TerminalSlot
                                        key={activeTab.key}
                                        root={activeTab.root}
                                        tabKey={activeTab.key}
                                    />
                                )}
                            <div
                                className={cn(
                                    'min-h-0 min-w-0 flex-1',
                                    isTerminalAlone ? 'hidden' : 'flex',
                                )}
                            >
                                {panes.map((pane) => (
                                    <div
                                        key={pane.key}
                                        className={
                                            view.includes(pane.key)
                                                ? 'flex min-h-0 min-w-0 flex-1'
                                                : 'hidden'
                                        }
                                    >
                                        <WorkspacePane
                                            pane={pane}
                                            state={
                                                paneStates[pane.key] ?? FRESH
                                            }
                                            active={pane.key === activeKey}
                                            titlebarTarget={
                                                !showGrid &&
                                                pane.key === activeKey
                                                    ? (workspaceTitlebarTarget ??
                                                      undefined)
                                                    : undefined
                                            }
                                            projects={chatProjects}
                                            pinnedConversationIds={
                                                pinnedConversations[
                                                    pane.root
                                                ] ?? []
                                            }
                                            onTogglePinConversation={(id) =>
                                                togglePinnedConversation(
                                                    pane.root,
                                                    id,
                                                )
                                            }
                                            phoneOpen={phoneOpen}
                                            codeDetached={isCodeDetached(
                                                pane.root,
                                            )}
                                            onFocusCodeWindow={() =>
                                                focusCodeWindow(pane.root)
                                            }
                                            onNewTerminal={newTerminalTab}
                                            onShowTerminal={showTerminal}
                                            onOpenSettings={() =>
                                                setActivePage('chat')
                                            }
                                            onOpenPhone={() =>
                                                setPhoneOpen(true)
                                            }
                                            onOpenInVscode={() =>
                                                void openInVscode()
                                            }
                                            onPatch={patchPane}
                                            onShowHistory={showFileHistory}
                                            onRefreshConversations={
                                                refreshConversations
                                            }
                                        />
                                    </div>
                                ))}
                            </div>
                        </SplitDropTarget>
                    )}
                </>
            )}
        </main>
    );
}
