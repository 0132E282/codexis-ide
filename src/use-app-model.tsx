import { useAppNavigation } from './use-app-navigation';

import { useEffect, useRef, useState } from 'react';

import type { PanelChoice } from '@/components/shell/titlebar-tabs';

import { t } from '@/lib/i18n';

import {
    addTerminalTab,
    chatTabKey,
    ensureChatTab,
    fileTabKey,
    getProjectTabs,
    isTabPane,
    paneIdOfTab,
    removeTab,
    setActiveTab,
} from '@/lib/workbench-tabs';

import type { WorkbenchTab } from '@/lib/workbench-tabs';
import { nextRequestId } from './app-runtime';
import { usePinnedConversations } from '@/hooks/use-pinned-conversations';

export function useAppModel() {
    const pinnedChatState = usePinnedConversations();
    const {
        workspace,
        workspaceTitlebarTarget,
        setWorkspaceTitlebarTarget,
        homeVisible,
        setHomeVisible,
        gitWorkspaceOpen,
        setGitWorkspaceOpen,
        gitWorkspaceTab,
        setGitWorkspaceTab,
        onboardingOpen,
        isNarrowWindow,
        isCompactWindow,
        mobileProjectsVisible,
        setMobileProjectsVisible,
        paneStates,
        patchPane,
        rightTabs,
        rightActive,
        setRightActive,
        openRightPanel,
        closeRightPanel,
        terminalMenuRef,
        createProjectFromFolder,
        isCodeDetached,
        focusCodeWindow,
        historyPath,
        setHistoryPath,
        showFileHistory,
        isFullscreen,
        sidebarColumnRef,
        sidebarWidth,
        isResizingSidebar,
        sidebarCollapsed,
        toggleSidebar,
        projects,
        activeId,
        selected,
        panes,
        view,
        activeKey,
        activeRoot,
        refreshConversations,
        activeState,
        background,
        activePage,
        setActivePage,
        settingsTab,
        phoneOpen,
        setPhoneOpen,
        openUsagePage,
        detachedRoots,
        auth,
        grid,
        setSplitOpen,
        readGrid,
        closeOverlays,
        projectTabs,
        stripTabs,
        activeTab,
        isTerminalShown,
        tabOfMember,
        shownChat,
        singlePane,
        dropOnSplit,
        openInSplit,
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
        confirmTab,
        tabDialog,
        gridHas,
        paneOfTab,
        activateTab,
        openGroup,
        closeGroup,
        dropOnGroup,
        dropOnTab,
    } = useAppNavigation();

    const groupMemberTabs = grid.flatMap((member) => {
        if (isTabPane(member.conversation)) {
            const tab = tabOfMember(member);

            return tab === undefined ? [] : [{ tab, tile: member.tile }];
        }

        const tab: WorkbenchTab = getProjectTabs(member.workspace).chats.find(
            (chat) => chat.conversation === member.conversation,
        ) ?? {
            kind: 'chat',
            key: chatTabKey(member.conversation),
            root: member.workspace,
            conversation: member.conversation,
            title: member.title,
            cli: null,
            model: null,
        };

        return [{ tab, tile: member.tile }];
    });
    const tabGroup =
        grid.length >= 2
            ? { members: groupMemberTabs, isShown: showGrid }
            : null;
    const projectNameOf = (root: string) =>
        projects.find((project) => project.folders[0] === root)?.name ??
        root.split('/').filter(Boolean).pop() ??
        root;
    const newTerminalTab = () => {
        if (activeRoot === null) {
            return;
        }

        addTerminalTab(activeRoot);
        setSplitOpen(false);
        closeOverlays();
    };
    // * The narrow layout's Terminal button: the project's first terminal, or a new one.
    const showTerminal = () => {
        const terminal = stripTabs.find((tab) => tab.kind === 'terminal');

        if (terminal === undefined) {
            newTerminalTab();
        } else {
            activateTab(terminal);
        }
    };
    const closeWorkbenchTab = async (tab: WorkbenchTab) => {
        if (
            tab.kind === 'terminal' &&
            !(await confirmTab({
                title: t('activity_terminal.close_terminal_confirm_title'),
                description: t(
                    'activity_terminal.close_terminal_confirm_description',
                    {
                        title: t('titlebar_tabs.terminal_title', {
                            number: tab.number,
                        }),
                    },
                ),
                action: t('activity_terminal.close_terminal_confirm_action'),
            }))
        ) {
            return;
        }

        const index = stripTabs.findIndex((item) => item.key === tab.key);
        const neighbour = stripTabs[index + 1] ?? stripTabs[index - 1];
        const wasShown = projectTabs.active === tab.key && !showGrid;
        const pane = paneOfTab(tab);

        if (gridHas(pane) && pane !== null) {
            closeSplitPane(pane);
        }

        // * A file opened by hand is the editor's tab: the editor closes it (and asks about unsaved text); the strip follows.
        if (tab.kind === 'file' && !tab.isAuto) {
            patchPane(activeKey, {
                closeFile: { path: tab.path, id: nextRequestId() },
            });
        } else {
            removeTab(tab.root, tab.key);
        }

        if (wasShown) {
            if (neighbour !== undefined) {
                activateTab(neighbour);
            } else if (tab.kind !== 'file') {
                setHomeVisible(true);
            }
        }
    };
    const pinTab = (tab: WorkbenchTab) => {
        if (tab.kind !== 'file' || !tab.isPreview) {
            return;
        }

        patchPane(activeKey, {
            filesHidden: false,
            pinFile: { path: tab.path, id: nextRequestId() },
            ...(tab.isAuto
                ? {
                      openFile: {
                          path: tab.path,
                          n: (activeState.openFile?.n ?? 0) + 1,
                      },
                  }
                : {}),
        });
        setActiveTab(tab.root, tab.key);
    };
    const [gridFilesRequest, setGridFilesRequest] = useState(0);
    const [gridChangesRequest, setGridChangesRequest] = useState(0);
    const openPanel = (panel: PanelChoice) => {
        if (panel === 'mobile') {
            setPhoneOpen(true);

            return;
        }

        if (panel === 'changes' || panel === 'files') {
            if (showGrid) {
                if (panel === 'files') {
                    setGridFilesRequest((count) => count + 1);
                } else {
                    setGridChangesRequest((count) => count + 1);
                }

                return;
            }

            // * The files sit beside the chat: a terminal shown on its own gives way to it.
            if (isTerminalShown && activeRoot !== null) {
                setActiveTab(activeRoot, chatTabKey(activeState.conversation));
            }

            patchPane(
                activeKey,
                panel === 'files'
                    ? {
                          filesHidden: !(
                              activeState.filesHidden || isTerminalShown
                          ),
                      }
                    : { changesShown: activeState.changesShown + 1 },
            );

            return;
        }

        if (panel === 'side_chat') {
            leaveGrid();

            if (isTerminalShown && activeRoot !== null) {
                setActiveTab(activeRoot, chatTabKey(activeState.conversation));
            }

            // * The side chat sits under the files: they are shown with it.
            patchPane(activeKey, {
                filesHidden: false,
                sideChatShown: activeState.sideChatShown + 1,
            });

            return;
        }

        openRightPanel(panel);
    };
    const openTerminalInSplit = () => {
        if (activeRoot === null) {
            return;
        }

        const key = addTerminalTab(activeRoot);

        openInSplit(
            activeRoot,
            paneIdOfTab(activeRoot, key),
            t('titlebar_tabs.terminal_title', {
                number:
                    getProjectTabs(activeRoot).terminals.find(
                        (terminal) => terminal.key === key,
                    )?.number ?? '',
            }),
        );
    };

    useEffect(() => {
        terminalMenuRef.current = (action) =>
            action === 'split' ? openTerminalInSplit() : newTerminalTab();
    });

    // * Cmd/Ctrl+T opens a terminal tab and Cmd/Ctrl+Shift+J a chat, from anywhere: taken before the editor, the terminal or the chat see the keys.
    const shortcutsRef = useRef({ newTerminalTab, startNewChat });

    useEffect(() => {
        shortcutsRef.current = { newTerminalTab, startNewChat };
    });

    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (!(event.metaKey || event.ctrlKey) || event.altKey) {
                return;
            }

            const key = event.key.toLowerCase();

            if (key === 't' && !event.shiftKey) {
                event.preventDefault();
                event.stopPropagation();
                shortcutsRef.current.newTerminalTab();
            } else if (key === 'j' && event.shiftKey) {
                event.preventDefault();
                event.stopPropagation();
                shortcutsRef.current.startNewChat();
            }
        };

        window.addEventListener('keydown', onKey, true);

        return () => window.removeEventListener('keydown', onKey, true);
    }, []);

    // * Every chat on screen has its tab: the chat of the single view (while it is not covered by a terminal), and each chat of the split.
    const shownTitle = shownChat?.title ?? '';

    useEffect(() => {
        if (isSingleView && !isTerminalShown && activeRoot !== null) {
            ensureChatTab(activeRoot, activeState.conversation, shownTitle);
        }
    }, [
        isSingleView,
        isTerminalShown,
        activeRoot,
        activeState.conversation,
        shownTitle,
    ]);

    // * A chat opened (from the sidebar, the start screen, a restart) becomes the active tab; coming back to a project keeps the tab it had.
    const shownConversations = useRef(new Map<string, number | null>());

    useEffect(() => {
        if (!isSingleView || activeRoot === null) {
            return;
        }

        const seen = shownConversations.current;
        const isFirstVisit = !seen.has(activeRoot);

        if (isFirstVisit || seen.get(activeRoot) !== activeState.conversation) {
            seen.set(activeRoot, activeState.conversation);

            if (!isFirstVisit || getProjectTabs(activeRoot).active === null) {
                setActiveTab(activeRoot, chatTabKey(activeState.conversation));
            }
        }
    }, [isSingleView, activeRoot, activeState.conversation]);

    useEffect(() => {
        if (grid.length >= 2) {
            grid.forEach((member) => {
                if (!isTabPane(member.conversation)) {
                    ensureChatTab(
                        member.workspace,
                        member.conversation,
                        member.title,
                    );
                }
            });
        }
    }, [grid]);

    // * A file picked in the editor is the active tab.
    useEffect(() => {
        if (activeRoot !== null && activeState.activeFile !== null) {
            setActiveTab(activeRoot, fileTabKey(activeState.activeFile));
        }
    }, [activeRoot, activeState.activeFile]);

    // * Desktop reserves a sidebar column; narrow windows float it over the work area.
    const sidebarOverlay = isNarrowWindow;
    const isProjectSidebarHidden = activePage !== null;
    const sidebarOverlayOpen =
        sidebarOverlay && !sidebarCollapsed && !isProjectSidebarHidden;
    const isProjectsViewActive =
        activePage === null &&
        !gitWorkspaceOpen &&
        (homeVisible || (!selected && !showGrid));

    // * Escape folds the floating sidebar.
    useEffect(() => {
        if (!sidebarOverlayOpen) {
            return;
        }

        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                sidebarWidth.setTo(1);
            }
        };

        window.addEventListener('keydown', onKey);

        return () => window.removeEventListener('keydown', onKey);
    }, [sidebarOverlayOpen, sidebarWidth]);
    return {
        workspace,
        workspaceTitlebarTarget,
        setWorkspaceTitlebarTarget,
        setHomeVisible,
        gitWorkspaceOpen,
        setGitWorkspaceOpen,
        gitWorkspaceTab,
        setGitWorkspaceTab,
        onboardingOpen,
        isNarrowWindow,
        isCompactWindow,
        mobileProjectsVisible,
        setMobileProjectsVisible,
        paneStates,
        patchPane,
        rightTabs,
        rightActive,
        setRightActive,
        openRightPanel,
        closeRightPanel,
        createProjectFromFolder,
        isCodeDetached,
        focusCodeWindow,
        historyPath,
        setHistoryPath,
        showFileHistory,
        isFullscreen,
        sidebarColumnRef,
        sidebarWidth,
        isResizingSidebar,
        sidebarCollapsed,
        toggleSidebar,
        projects,
        activeId,
        selected,
        panes,
        view,
        activeKey,
        activeRoot,
        refreshConversations,
        activeState,
        background,
        activePage,
        setActivePage,
        settingsTab,
        phoneOpen,
        setPhoneOpen,
        openUsagePage,
        detachedRoots,
        auth,
        grid,
        readGrid,
        projectTabs,
        stripTabs,
        activeTab,
        singlePane,
        dropOnSplit,
        openInSplit,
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
        showTerminal,
        closeWorkbenchTab,
        pinTab,
        gridFilesRequest,
        gridChangesRequest,
        openPanel,
        sidebarOverlay,
        isProjectSidebarHidden,
        sidebarOverlayOpen,
        isProjectsViewActive,
        ...pinnedChatState,
    };
}
