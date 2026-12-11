import { useAppWorkspace } from './use-app-workspace';

import { useCallback, useEffect, useRef, useState } from 'react';

import { splitChatOfTab } from '@/components/shell/titlebar-tabs';

import type { SplitDrop } from '@/components/shell/split-drop-target';

import {
    readMixedSplit,
    saveMixedSplit,
} from '@/components/shell/app-persistence';

import { t } from '@/lib/i18n';

import { toast } from 'sonner';

import { errorText, ide } from '@/lib/ide';

import type { GridMember } from '@/lib/ide';

import type { SplitDragSource } from '@/lib/split-drag';

import { fullPane, planDrop, removePane } from '@/lib/split-layout';

import type { DropPlan, SplitChat } from '@/lib/split-layout';

import {
    getProjectTabs,
    isTabPane,
    listTabs,
    setActiveTab,
    tabOfPane,
    useProjectTabs,
} from '@/lib/workbench-tabs';

import type { WorkbenchTab } from '@/lib/workbench-tabs';

import { NEW_CHAT_PANE } from './app-runtime';

export function useAppSplitLayout() {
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
    } = useAppWorkspace();

    // * The split screen spans projects, so it is one list for the whole app, kept in the backend with each chat's tile: read at start, read again after each change (it brings the titles). It is shown from two chats on; a saved one is shown again at start.
    const [grid, setGrid] = useState<GridMember[]>([]);
    const [splitOpen, setSplitOpen] = useState(false);
    const splitRestored = useRef(false);
    // * The latest split, so two quick changes build on each other and not on a stale render; the request counter drops a read that a newer change or read has passed.
    const gridRef = useRef<GridMember[]>([]);
    const gridRequest = useRef(0);
    const applyGrid = useCallback((members: GridMember[]) => {
        gridRef.current = members;
        setGrid(members);
    }, []);
    const readGrid = useCallback(() => {
        const request = ++gridRequest.current;

        void ide
            .chatGridGet()
            .then((saved) => {
                if (request !== gridRequest.current) {
                    return;
                }

                // * The backend keeps a split of chats only; one with terminal or file tabs is kept in this window.
                const members = saved.length > 0 ? saved : readMixedSplit();

                applyGrid(members);

                if (!splitRestored.current) {
                    splitRestored.current = true;
                    setSplitOpen(members.length >= 2);
                }
            })
            .catch(() => undefined);
    }, [applyGrid]);
    useEffect(readGrid, [readGrid]);
    const saveSplit = (panes: GridMember[]) => {
        splitRestored.current = true;
        gridRequest.current += 1;
        applyGrid(panes);
        saveMixedSplit(panes);

        const hasTabPanes = panes.some((pane) => isTabPane(pane.conversation));

        void ide
            .chatGridSave(
                hasTabPanes
                    ? []
                    : panes.map((pane) => ({
                          root: pane.workspace,
                          conversation: pane.conversation,
                          tile: pane.tile,
                      })),
            )
            .then(readGrid)
            .catch((caught) => {
                toast.error(errorText(caught));
                readGrid();
            });
    };
    const closeOverlays = () => {
        setActivePage(null);
        setGitWorkspaceOpen(false);
        setHomeVisible(false);
    };
    // * One chat on its own: its project's pane shows it, as a click in the sidebar does.
    const openChatAlone = (root: string, conversation: number) => {
        setSplitOpen(false);
        closeOverlays();

        const pick = (key: string) =>
            patchPane(key, {
                picked: {
                    id: conversation,
                    n: (paneStates[key]?.picked?.n ?? 0) + 1,
                },
                chatCollapsed: false,
            });

        if (root === activeRoot) {
            pick(activeKey);

            return;
        }

        const project = projects.find(
            (candidate) => candidate.folders[0] === root,
        );

        if (project !== undefined) {
            void workspace
                .selectProject(project.id)
                .then(() => pick(project.id));
        }
    };
    // * The tabs of the open project, in strip order.
    const projectTabs = useProjectTabs(activeRoot);
    const stripTabs =
        activeRoot === null ? [] : listTabs(projectTabs, activeRoot);
    const activeTab = stripTabs.find((tab) => tab.key === projectTabs.active);
    const isTerminalShown = activeTab?.kind === 'terminal';
    // * A terminal or file tab shown on its own: the single view takes it, a file opens in the editor of its project.
    const openTabAlone = (tab: WorkbenchTab) => {
        if (tab.kind === 'chat') {
            if (tab.conversation === null) {
                setSplitOpen(false);
                closeOverlays();
            } else {
                openChatAlone(tab.root, tab.conversation);
            }
        } else {
            setSplitOpen(false);
            closeOverlays();

            if (tab.kind === 'file') {
                patchPane(activeKey, {
                    filesHidden: false,
                    openFile: {
                        path: tab.path,
                        n: (activeState.openFile?.n ?? 0) + 1,
                    },
                });
            }
        }

        setActiveTab(tab.root, tab.key);
    };
    const tabOfMember = (member: GridMember): WorkbenchTab | undefined => {
        const owner = tabOfPane(member.conversation);

        return owner === null
            ? undefined
            : listTabs(getProjectTabs(owner.root), owner.root).find(
                  (tab) => tab.key === owner.key,
              );
    };
    const openPaneAlone = (member: GridMember) => {
        if (!isTabPane(member.conversation)) {
            openChatAlone(member.workspace, member.conversation);

            return;
        }

        const tab = tabOfMember(member);

        if (tab !== undefined) {
            openTabAlone(tab);
        }
    };
    const applyDropPlan = (plan: DropPlan) => {
        if (plan.kind === 'full') {
            toast.error(t('chat_split.full'));

            return;
        }

        if (plan.kind === 'none') {
            return;
        }

        // * A drop that leaves one pane (an empty area, a fill or a replace on a single chat) just opens it.
        if (plan.panes.length < 2) {
            const [only] = plan.panes;

            if (only !== undefined) {
                openPaneAlone(only);
            }

            return;
        }

        closeOverlays();
        setSplitOpen(true);
        saveSplit(plan.panes);
    };
    // * A project brings its latest chat that is not on screen yet (the open project dropped on its own chat splits off another one), or a new chat when every one is shown or it has none. Tabs picked together bring each of them.
    const chatsOfSource = async (
        source: SplitDragSource,
        panes: GridMember[],
    ): Promise<SplitChat[]> => {
        if (source.kind === 'chat') {
            return [source.chat];
        }

        if (source.kind === 'tabs') {
            return source.chats;
        }

        const latest = (await ide.chatList(source.root)).find(
            (conversation) =>
                !panes.some((pane) => pane.conversation === conversation.id),
        );

        return [
            latest === undefined
                ? {
                      workspace: source.root,
                      conversation: await ide.chatNew(source.root),
                      title: '',
                  }
                : {
                      workspace: source.root,
                      conversation: latest.id,
                      title: latest.title,
                  },
        ];
    };
    // * The chat the single view shows, as the one pane a drop starts from (none for a new empty chat or the start-up folder); a terminal tab shown on its own is that pane instead.
    const shownChat =
        activeRoot !== null && activeState.conversation !== null
            ? {
                  workspace: activeRoot,
                  conversation: activeState.conversation,
                  title:
                      workspace.conversations.find(
                          (conversation) =>
                              conversation.id === activeState.conversation,
                      )?.title ?? '',
              }
            : null;
    const shownTerminal =
        activeTab?.kind === 'terminal'
            ? splitChatOfTab(
                  activeTab,
                  t('titlebar_tabs.terminal_title', {
                      number: activeTab.number,
                  }),
              )
            : null;
    // * A new chat that has nothing said yet is still an open pane: dropping on its edges splits it (it is saved as a conversation only then), only its center replaces it.
    const shownNewChat =
        activeRoot !== null &&
        activePane !== null &&
        activeState.conversation === null
            ? {
                  workspace: activeRoot,
                  conversation: NEW_CHAT_PANE,
                  title: t('titlebar_tabs.new_chat_title'),
              }
            : null;
    const showGrid =
        !gitWorkspaceOpen && !homeVisible && splitOpen && grid.length >= 2;
    const singlePane = shownTerminal ?? shownChat ?? shownNewChat;
    const panesOnScreen = () =>
        showGrid
            ? gridRef.current
            : singlePane === null
              ? []
              : [fullPane(singlePane)];
    /** The first item takes the zone it was dropped on; the others join the split evenly while there is room. */
    const planItems = (
        panes: GridMember[],
        chats: SplitChat[],
        x: number,
        y: number,
        append: boolean,
    ): DropPlan => {
        const [first, ...rest] = chats;

        if (first === undefined) {
            return { kind: 'none' };
        }

        const plan = planDrop(panes, first, x, y, append);

        if (rest.length === 0 || plan.kind === 'full' || plan.kind === 'none') {
            return plan;
        }

        let placed = plan.panes;

        for (const chat of rest.filter(
            (item) =>
                !placed.some((pane) => pane.conversation === item.conversation),
        )) {
            const next = planDrop(placed, chat, 0, 0, true);

            if (next.kind !== 'append') {
                break;
            }

            placed = next.panes;
        }

        // * The first item, and every other one that found room.
        const count = 1 + placed.length - plan.panes.length;

        if (count < chats.length) {
            toast.warning(t('titlebar_tabs.not_all_fit', { count }));
        }

        return { ...plan, panes: placed };
    };
    /** The new chat kept in a split becomes a saved conversation, which the split and the single view then share. */
    const withSavedNewChat = async (plan: DropPlan): Promise<DropPlan> => {
        if (
            plan.kind === 'full' ||
            plan.kind === 'none' ||
            plan.panes.length < 2
        ) {
            return plan;
        }

        const fresh = plan.panes.find(
            (pane) => pane.conversation === NEW_CHAT_PANE,
        );

        if (fresh === undefined) {
            return plan;
        }

        const conversation = await ide.chatNew(fresh.workspace);

        patchPane(activeKey, {
            picked: {
                id: conversation,
                n: (activeState.picked?.n ?? 0) + 1,
            },
        });

        return {
            ...plan,
            panes: plan.panes.map((pane) =>
                pane === fresh ? { ...pane, conversation, title: '' } : pane,
            ),
        };
    };
    // * Planned against the panes of the area it was dropped on, as its preview was: the start screen holds none, even while a project's chat waits hidden behind it.
    const dropOnSplit = (drop: SplitDrop) => {
        const { panes } = drop;

        void chatsOfSource(drop.source, panes)
            .then((chats) =>
                withSavedNewChat(
                    planItems(panes, chats, drop.x, drop.y, drop.append),
                ),
            )
            .then(applyDropPlan)
            .catch((caught) => toast.error(errorText(caught)));
    };
    // * The menu item does what a drop with Option/Alt does: the chat joins an even split with what is on screen.
    const openInSplit = (root: string, conversation: number, title: string) => {
        const plan = planDrop(
            panesOnScreen(),
            { workspace: root, conversation, title },
            0,
            0,
            true,
        );

        if (plan.kind === 'none' && !showGrid) {
            openPaneAlone(fullPane({ workspace: root, conversation, title }));

            return;
        }

        void withSavedNewChat(plan)
            .then(applyDropPlan)
            .catch((caught) => toast.error(errorText(caught)));
    };
    const closeSplitPane = (conversation: number) => {
        const rest = removePane(gridRef.current, conversation);

        if (rest.length >= 2) {
            saveSplit(rest);

            return;
        }

        // * One pane left: the split ends; when it was on screen, that pane is shown on its own.
        saveSplit([]);

        const [only] = rest;

        if (only === undefined || !showGrid) {
            setSplitOpen(false);
        } else {
            openPaneAlone(only);
        }
    };
    return {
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
    };
}
