import { ResizeHandle } from '@/components/ai-chat/resize-handle';
import { LoginScreen } from '@/components/shell/accounts';
import { AppMainContent } from '@/components/shell/app-main-content';
import { SIDEBAR_OPEN_WIDTH } from '@/components/shell/app-persistence';
import { AppTitlebar } from '@/components/shell/app-titlebar';
import { DialogsHost } from '@/components/shell/dialogs-host';
import { AppRail } from '@/components/shell/home-screen';
import { RightPane } from '@/components/shell/right-pane';
import { Sidebar } from '@/components/shell/sidebar';
import { TerminalTabsHost } from '@/components/shell/terminal-tabs-host';
import { UpdateBanner } from '@/components/shell/update-banner';
import { canChat } from '@/hooks/use-auth-status';
import { t } from '@/lib/i18n';
import { ide } from '@/lib/ide';
import { cn } from '@/lib/utils';
import { useAppModel } from './use-app-model';

export default function App() {
    const model = useAppModel();
    const {
        workspace,
        setWorkspaceTitlebarTarget,
        setHomeVisible,
        gitWorkspaceOpen,
        setGitWorkspaceOpen,
        setGitWorkspaceTab,
        isNarrowWindow,
        mobileProjectsVisible,
        setMobileProjectsVisible,
        paneStates,
        patchPane,
        rightTabs,
        rightActive,
        setRightActive,
        openRightPanel,
        closeRightPanel,
        historyPath,
        setHistoryPath,
        isFullscreen,
        sidebarColumnRef,
        sidebarWidth,
        isResizingSidebar,
        sidebarCollapsed,
        toggleSidebar,
        projects,
        activeId,
        selected,
        activeKey,
        activeRoot,
        refreshConversations,
        activeState,
        background,
        activePage,
        setActivePage,
        phoneOpen,
        setPhoneOpen,
        openUsagePage,
        auth,
        readGrid,
        projectTabs,
        stripTabs,
        openInSplit,
        closeSplitPane,
        leaveGrid,
        startNewChat,
        showGrid,
        showPanel,
        tabDialog,
        paneOfTab,
        activateTab,
        openGroup,
        closeGroup,
        dropOnGroup,
        dropOnTab,
        groupMemberTabs,
        tabGroup,
        projectNameOf,
        newTerminalTab,
        closeWorkbenchTab,
        pinTab,
        openPanel,
        sidebarOverlay,
        isProjectSidebarHidden,
        sidebarOverlayOpen,
        isProjectsViewActive,
        pinnedConversations,
        togglePinnedConversation,
    } = model;

    if (auth.statuses === null || !canChat(auth.statuses)) {
        return (
            <LoginScreen
                statuses={auth.statuses}
                error={auth.error}
                onChanged={() => void auth.refresh()}
            />
        );
    }

    const appTitlebar = (
        <AppTitlebar
            isFullscreen={isFullscreen}
            activeRoot={activeRoot}
            projectNameOf={projectNameOf}
            stripTabs={stripTabs}
            groupMemberTabs={groupMemberTabs}
            tabGroup={tabGroup}
            projectTabs={projectTabs}
            setWorkspaceTitlebarTarget={setWorkspaceTitlebarTarget}
            activateTab={activateTab}
            closeWorkbenchTab={closeWorkbenchTab}
            pinTab={pinTab}
            newTerminalTab={newTerminalTab}
            startNewChat={startNewChat}
            openPanel={openPanel}
            openGroup={openGroup}
            closeGroup={closeGroup}
            dropOnGroup={dropOnGroup}
            dropOnTab={dropOnTab}
            paneOfTab={paneOfTab}
            closeSplitPane={closeSplitPane}
        />
    );
    const chatProjects = projects.flatMap((project) =>
        project.folders[0] === undefined
            ? []
            : [{ root: project.folders[0], name: project.name }],
    );

    // * fixed inset-0, not h-screen: in native fullscreen 100vh can be taller than the visible area (the notch inset) and push the bottom of the layout off the screen.
    return (
        <div className="fixed inset-0 flex flex-col overflow-hidden bg-background text-sm text-foreground">
            {appTitlebar}
            <div className="flex min-h-0 flex-1 overflow-clip">
                <AppRail
                    isCompactWindow
                    isProjectsActive={isProjectsViewActive}
                    isProjectsOpen={
                        !isProjectSidebarHidden &&
                        (isNarrowWindow
                            ? mobileProjectsVisible
                            : !sidebarCollapsed)
                    }
                    isGitOpen={
                        activePage === null &&
                        (gitWorkspaceOpen ||
                            (rightTabs.includes('history') &&
                                rightActive === 'history'))
                    }
                    isUsageOpen={activePage === 'usage'}
                    isExtensionsOpen={activePage === 'extensions'}
                    onOpenExtensions={() => setActivePage('extensions')}
                    github={auth.statuses?.find(
                        (status) => status.provider === 'github',
                    )}
                    onOpenProjects={() => {
                        if (isProjectsViewActive) {
                            if (isNarrowWindow) {
                                setMobileProjectsVisible(
                                    (isVisible) => !isVisible,
                                );
                            } else {
                                sidebarWidth.setTo(
                                    sidebarCollapsed ? SIDEBAR_OPEN_WIDTH : 1,
                                );
                            }

                            return;
                        }

                        setActivePage(null);
                        setGitWorkspaceOpen(false);
                        setHomeVisible(true);
                        leaveGrid();
                        setMobileProjectsVisible(isNarrowWindow);

                        if (!isNarrowWindow) {
                            sidebarWidth.setTo(SIDEBAR_OPEN_WIDTH);
                        }
                    }}
                    onOpenGit={() => {
                        setActivePage(null);
                        setGitWorkspaceOpen(true);
                        setGitWorkspaceTab('pull_requests');
                        setHomeVisible(false);
                        setMobileProjectsVisible(false);
                        leaveGrid();
                    }}
                    onOpenSettings={setActivePage}
                    onOpenUsage={openUsagePage}
                />
                <div
                    data-testid="workspace-frame"
                    className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden rounded-xl border border-border bg-background"
                >
                    {/* * The sidebar stays mounted at the width the user dragged it to; `inert` keeps the folded one out of focus. */}
                    <div
                        ref={sidebarColumnRef}
                        style={{
                            width:
                                isProjectSidebarHidden ||
                                sidebarCollapsed ||
                                sidebarOverlay
                                    ? 0
                                    : sidebarWidth.width,
                        }}
                        className={cn(
                            // * Folding or unfolding slides the sidebar: the room it takes grows or shrinks, and the sidebar itself stays at its full width, so its content is revealed and not squeezed. Floating over the editor, it slides in from the edge instead.
                            'group relative flex shrink-0 transition-[width] duration-200 ease-out motion-reduce:transition-none',
                            isResizingSidebar && 'transition-none',
                            !sidebarOverlay && 'overflow-hidden',
                        )}
                    >
                        {/* * Click outside the floating sidebar closes it; the backdrop fades in and out with the slide. */}
                        {sidebarOverlay && !isProjectSidebarHidden && (
                            <div
                                aria-hidden="true"
                                data-testid="sidebar-backdrop"
                                className={cn(
                                    'fixed inset-y-0 left-12 z-[25] bg-black/30 transition-opacity duration-200 ease-out motion-reduce:transition-none',
                                    sidebarOverlayOpen
                                        ? 'opacity-100'
                                        : 'pointer-events-none opacity-0',
                                )}
                                onClick={toggleSidebar}
                            />
                        )}
                        <div
                            inert={isProjectSidebarHidden || sidebarCollapsed}
                            style={{
                                width: isResizingSidebar
                                    ? '100%'
                                    : sidebarWidth.width,
                                visibility: isProjectSidebarHidden
                                    ? 'hidden'
                                    : undefined,
                                translate:
                                    sidebarCollapsed && isNarrowWindow
                                        ? 'calc(-100% - 3rem) 0'
                                        : undefined,
                            }}
                            className={cn(
                                'flex shrink-0 overflow-hidden',
                                sidebarOverlay &&
                                    'absolute inset-y-0 left-0 z-30 border-r bg-background shadow-lg transition-[translate,box-shadow] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
                                sidebarOverlay &&
                                    sidebarCollapsed &&
                                    'pointer-events-none -translate-x-full shadow-none',
                            )}
                        >
                            <Sidebar
                                projects={projects}
                                activeId={activeId}
                                startupName={
                                    workspace.startupHidden
                                        ? null
                                        : workspace.name
                                }
                                selected={selected}
                                error={workspace.error}
                                onSelect={(id) => {
                                    setActivePage(null);
                                    setHomeVisible(false);
                                    leaveGrid();
                                    void workspace.selectProject(id);
                                }}
                                onSelectStartup={() => {
                                    setActivePage(null);
                                    setHomeVisible(false);
                                    leaveGrid();
                                    workspace.select();
                                }}
                                onCreated={workspace.createdProject}
                                onRemove={(id) =>
                                    id === null
                                        ? workspace.removeStartup()
                                        : void workspace.removeProject(id)
                                }
                                conversations={workspace.conversations}
                                pinnedConversationIds={
                                    activeRoot === null
                                        ? []
                                        : (pinnedConversations[activeRoot] ??
                                          [])
                                }
                                onTogglePinConversation={(id) => {
                                    if (activeRoot !== null) {
                                        togglePinnedConversation(
                                            activeRoot,
                                            id,
                                        );
                                    }
                                }}
                                currentConversation={activeState.conversation}
                                showConversations={!gitWorkspaceOpen}
                                onOpenConversation={(id) => {
                                    setActivePage(null);
                                    setGitWorkspaceOpen(false);
                                    setHomeVisible(false);
                                    leaveGrid();
                                    // * Picking a chat opens the chat pane too, even when a file had folded it away.
                                    patchPane(activeKey, {
                                        picked: {
                                            id,
                                            n: (activeState.picked?.n ?? 0) + 1,
                                        },
                                        chatCollapsed: false,
                                    });
                                }}
                                activeRoot={activeRoot}
                                onOpenInSplit={openInSplit}
                                onDeleteConversation={(id) =>
                                    void ide
                                        .chatDelete(id, activeRoot ?? undefined)
                                        .then(() => {
                                            if (activeRoot !== null) {
                                                if (
                                                    pinnedConversations[
                                                        activeRoot
                                                    ]?.includes(id)
                                                ) {
                                                    togglePinnedConversation(
                                                        activeRoot,
                                                        id,
                                                    );
                                                }

                                                refreshConversations(
                                                    activeRoot,
                                                );
                                                readGrid();
                                            }

                                            if (
                                                id === activeState.conversation
                                            ) {
                                                patchPane(activeKey, {
                                                    newChat:
                                                        activeState.newChat + 1,
                                                });
                                            }
                                        })
                                        .catch(() => undefined)
                                }
                                onNewChat={startNewChat}
                                toggle={null}
                                compactTitlebar
                                hasWindowButtons={false}
                            />
                        </div>
                        {!isProjectSidebarHidden && !sidebarCollapsed && (
                            <ResizeHandle
                                label={t('sidebar.resize_projects')}
                                className="right-0 left-auto w-1.5 translate-x-0"
                                {...sidebarWidth.handleProps}
                            />
                        )}
                    </div>
                    <AppMainContent model={model} chatProjects={chatProjects} />
                    {rightTabs.length > 0 &&
                        activePage === null &&
                        (showPanel || showGrid) && (
                            <RightPane
                                root={activeRoot ?? undefined}
                                tabs={rightTabs}
                                active={
                                    rightTabs.includes(rightActive)
                                        ? rightActive
                                        : rightTabs[0]
                                }
                                background={background}
                                historyPath={historyPath}
                                runningPrompts={activeState.runningPrompts}
                                onActivate={setRightActive}
                                onClose={closeRightPanel}
                                onAdd={openRightPanel}
                                onClearHistoryPath={() => setHistoryPath(null)}
                                onOpenFile={(path) =>
                                    patchPane(activeKey, {
                                        filesHidden: false,
                                        openFile: {
                                            path,
                                            n:
                                                (paneStates[activeKey]?.openFile
                                                    ?.n ?? 0) + 1,
                                        },
                                    })
                                }
                                onSendPrompt={(text) =>
                                    patchPane(activeKey, {
                                        sendPrompt: {
                                            text,
                                            n:
                                                (paneStates[activeKey]
                                                    ?.sendPrompt?.n ?? 0) + 1,
                                        },
                                    })
                                }
                                onOpenSubagent={(id) =>
                                    patchPane(activeKey, { viewSubagent: id })
                                }
                            />
                        )}
                </div>
                <TerminalTabsHost />
                {tabDialog}
                <DialogsHost
                    phoneOpen={phoneOpen}
                    onPhoneClose={() => setPhoneOpen(false)}
                />
            </div>
            <UpdateBanner />
        </div>
    );
}

export {
    ExtensionsPage,
    NEW_CHAT_PANE,
    SettingsPage,
    UsagePage,
    nextRequestId,
    requestCounter,
} from './app-runtime';
