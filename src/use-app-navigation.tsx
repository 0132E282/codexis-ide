import { useAppSplitLayout } from './use-app-split-layout';

import { ONBOARDING_COMPLETED_STORAGE_KEY } from '@/components/shell/app-persistence';

import { useEffect } from 'react';

import { toast } from 'sonner';

import { useConfirm } from '@/hooks/use-confirm';

import { errorText, ide } from '@/lib/ide';

import type { SplitDragSource } from '@/lib/split-drag';

import { fullPane, readingOrder } from '@/lib/split-layout';

import type { SplitChat } from '@/lib/split-layout';

import { paneIdOfTab, setActiveTab } from '@/lib/workbench-tabs';

import type { WorkbenchTab } from '@/lib/workbench-tabs';

export function useAppNavigation() {
    const {
        splitRootsRef,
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
        setOnboardingOpen,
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
        newChatRef,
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
        activePane,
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
        splitOpen,
        setSplitOpen,
        readGrid,
        saveSplit,
        closeOverlays,
        projectTabs,
        stripTabs,
        activeTab,
        isTerminalShown,
        openTabAlone,
        tabOfMember,
        openPaneAlone,
        applyDropPlan,
        chatsOfSource,
        shownChat,
        singlePane,
        planItems,
        withSavedNewChat,
        dropOnSplit,
        openInSplit,
        closeSplitPane,
    } = useAppSplitLayout();

    // * Any other pick in the sidebar leaves the split screen (it stays saved) for the project or chat picked.
    const leaveGrid = () => setSplitOpen(false);
    const openOnboarding = () => {
        setActivePage(null);
        leaveGrid();
        setHomeVisible(true);
        setOnboardingOpen(true);
        sidebarWidth.setTo(1);
    };
    const finishOnboarding = (projectId?: string) => {
        try {
            localStorage.setItem(ONBOARDING_COMPLETED_STORAGE_KEY, 'true');
        } catch (caught) {
            toast.error(errorText(caught));
        }

        setOnboardingOpen(false);
        setHomeVisible(projectId === undefined);

        if (projectId !== undefined) {
            leaveGrid();
            void workspace.selectProject(projectId);
        }
    };
    const startNewChat = () => {
        setActivePage(null);
        setGitWorkspaceOpen(false);
        leaveGrid();
        setHomeVisible(false);
        // * A new chat opens the chat pane at once, even when a file had folded it away.
        patchPane(activeKey, {
            newChat: activeState.newChat + 1,
            chatCollapsed: false,
        });
    };

    useEffect(() => {
        newChatRef.current = startNewChat;
    });
    const showGrid =
        !gitWorkspaceOpen && !homeVisible && splitOpen && grid.length >= 2;
    // * The projects of the split screen, each once: the code window takes them all (none when the split is not shown).

    useEffect(() => {
        splitRootsRef.current = showGrid
            ? [...new Set(grid.map((member) => member.workspace))]
            : undefined;
    });

    const openInVscode = (root: string | null = activeRoot) =>
        ide
            .openInVscode(
                root === activeRoot
                    ? (activeState.activeFile ?? undefined)
                    : undefined,
                undefined,
                root ?? undefined,
            )
            .catch((caught) => console.error(errorText(caught)));

    const showPanel =
        !gitWorkspaceOpen && !homeVisible && selected && activePane !== null;
    // * The single view of the project: a terminal tab on its own, or the chat with its files.
    const isSingleView = showPanel && !showGrid;
    const isTerminalAlone = isSingleView && isTerminalShown;
    const { confirm: confirmTab, dialog: tabDialog } = useConfirm();
    // * A pane of the saved split (shown now or not): its tab sits in the strip's group.
    const gridHas = (pane: number | null) =>
        grid.length >= 2 &&
        pane !== null &&
        grid.some((member) => member.conversation === pane);
    const paneOfTab = (tab: WorkbenchTab) =>
        tab.kind === 'chat' ? tab.conversation : paneIdOfTab(tab.root, tab.key);
    const activateTab = (tab: WorkbenchTab) => {
        // * A member of the split brings the split back, as it was; any other tab is shown on its own.
        if (gridHas(paneOfTab(tab))) {
            openGroup();
            setActiveTab(tab.root, tab.key);

            return;
        }

        openTabAlone(tab);
    };
    const openGroup = () => {
        closeOverlays();
        setSplitOpen(true);
    };
    // * The group's ×: the split ends (its chats stay in the sidebar); when it was on screen, its first pane is shown on its own.
    const closeGroup = () => {
        const [first] = readingOrder(grid);
        const wasShown = showGrid;

        saveSplit([]);
        setSplitOpen(false);

        if (wasShown && first !== undefined) {
            openPaneAlone(first);
        }
    };
    // * A tab dropped on the group joins the split evenly (or is refused when it is full).
    const dropOnGroup = (source: SplitDragSource) => {
        void chatsOfSource(source, grid)
            .then((chats) =>
                withSavedNewChat(planItems(grid, chats, 0, 0, true)),
            )
            .then(applyDropPlan)
            .catch((caught) => toast.error(errorText(caught)));
    };
    // * A tab dropped on another tab of the strip: the two (any kinds, terminals alone too) form a split, as a drop with Option/Alt on that tab shown alone does.
    const dropOnTab = (source: SplitDragSource, target: SplitChat) => {
        const panes = [fullPane(target)];

        void chatsOfSource(source, panes)
            .then((chats) => applyDropPlan(planItems(panes, chats, 0, 0, true)))
            .catch((caught) => toast.error(errorText(caught)));
    };
    return {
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
    };
}
