import { useCallback, useEffect, useRef, useState } from 'react';

import type { RightPanel } from '@/components/shell/right-pane';

import {
    shouldShowOnboarding,
    SIDEBAR_MIN_WIDTH,
    SIDEBAR_OPEN_WIDTH,
} from '@/components/shell/app-persistence';

import { OPEN_PROJECT_WINDOW_EVENT } from '@/lib/project-window';

import { toast } from 'sonner';

import { OPEN_USAGE_EVENT } from '@/components/shell/chat/builtin-commands';

import type { SettingsTab } from '@/components/shell/settings-dialog';

import { useFullscreen } from '@/hooks/use-fullscreen';

import { useActivityEvents } from '@/hooks/use-activity-events';

import { useFileDropGuard } from '@/hooks/use-file-drop-guard';

import { FRESH, usePaneState } from '@/hooks/use-pane-state';

import { useAuthStatus } from '@/hooks/use-auth-status';

import { useResizableWidth } from '@/hooks/use-resizable-width';

import { useBackgroundTasks } from '@/components/shell/chat/use-background-tasks';

import { useWorkspace } from '@/hooks/use-workspace';

import {
    emitBottomState,
    errorText,
    ide,
    onBottomAction,
    onCodeWindowClosed,
    onFileMenu,
    onTerminalMenu,
    pickFolders,
} from '@/lib/ide';

import type { Project } from '@/lib/ide';

export function useAppWorkspace() {
    const splitRootsRef = useRef<string[] | undefined>(undefined);
    const workspace = useWorkspace();
    const [workspaceTitlebarTarget, setWorkspaceTitlebarTarget] =
        useState<HTMLDivElement | null>(null);
    const [initialOnboardingOpen] = useState(shouldShowOnboarding);
    const [homeVisible, setHomeVisible] = useState(initialOnboardingOpen);
    const [gitWorkspaceOpen, setGitWorkspaceOpen] = useState(false);
    const [gitWorkspaceTab, setGitWorkspaceTab] = useState<
        'pull_requests' | 'history'
    >('pull_requests');
    const [onboardingOpen, setOnboardingOpen] = useState(initialOnboardingOpen);
    const [windowWidth, setWindowWidth] = useState(() => window.innerWidth);
    const isNarrowWindow = windowWidth <= 600;
    const isCompactWindow = windowWidth <= 900;
    const [mobileProjectsVisible, setMobileProjectsVisible] = useState(false);
    const { paneStates, patchPane } = usePaneState();
    // * The right pane: the panels open in it as tabs (they lived in the bottom panel before), and the one shown.
    const [rightTabs, setRightTabs] = useState<RightPanel[]>([]);
    const [rightActive, setRightActive] = useState<RightPanel>('plans');
    const openRightPanel = useCallback((panel: RightPanel) => {
        setRightTabs((current) =>
            current.includes(panel) ? current : [...current, panel],
        );
        setRightActive(panel);
    }, []);
    const closeRightPanel = (panel: RightPanel) => {
        const rest = rightTabs.filter((item) => item !== panel);

        setRightTabs(rest);

        if (rightActive === panel && rest.length > 0) {
            setRightActive(rest[Math.max(0, rightTabs.indexOf(panel) - 1)]);
        }
    };
    const activeRootRef = useRef<string | undefined>(undefined);

    // * The Terminal menu of the menu bar: a new terminal tab, or (Split Terminal) one added to the split screen; set after the tab helpers exist, so the one-time listener never holds old state.
    const terminalMenuRef = useRef<(action: 'new' | 'split') => void>(
        () => undefined,
    );

    useEffect(() => {
        const stop = onTerminalMenu((action) =>
            terminalMenuRef.current(action),
        );

        return () => {
            void stop.then((unlisten) => unlisten());
        };
    }, []);
    // * File > New Project… / Open Folder… (and New Chat): pick folders and add them as a project (the sidebar's "Thêm mới dự án" does the same through its dialog).
    const createdProjectRef = useRef(workspace.createdProject);
    // * File > New Chat does what the sidebar's new chat button does; set after leaveGrid exists, so the one-time listener never holds old state.
    const newChatRef = useRef<() => void>(() => undefined);

    useEffect(() => {
        createdProjectRef.current = workspace.createdProject;
    });

    const createProjectFromFolder =
        useCallback(async (): Promise<Project | null> => {
            const folders = await pickFolders();

            if (folders.length === 0) {
                return null;
            }

            const project = await ide.addProject({
                name:
                    folders[0].split(/[\\/]/).filter(Boolean).pop() ??
                    folders[0],
                folders,
                env: [],
            });

            createdProjectRef.current(project);

            return project;
        }, []);

    useEffect(() => {
        const stop = onFileMenu((action) => {
            if (action === 'new-chat') {
                newChatRef.current();

                return;
            }

            void (async () => {
                try {
                    await createProjectFromFolder();
                } catch (caught) {
                    console.error(errorText(caught));
                }
            })();
        });

        return () => {
            void stop.then((unlisten) => unlisten());
        };
    }, [createProjectFromFolder]);
    // * The code side of a folder is in a window of its own: the terminal and files buttons bring that window forward instead of opening them here.
    const isCodeDetached = (root: string | null) =>
        root !== null && detachedRoots.includes(root);
    // * A window shared by the split screen is brought forward under all its projects, not as a new window of that one project.
    const focusCodeWindow = (root: string | null) => {
        const shared = [...detachedPanes.current.values()].find(
            (targets) =>
                targets.length > 1 &&
                targets.some((target) => target.root === root),
        );

        void ide
            .projectCodeWindowOpen(
                root ?? undefined,
                shared?.flatMap((target) =>
                    target.root === undefined ? [] : [target.root],
                ),
            )
            .catch((caught) => toast.error(errorText(caught)));
    };
    // * The file whose history the Lịch sử tab shows (null: the whole project).
    const [historyPath, setHistoryPath] = useState<string | null>(null);
    const showFileHistory = (path: string | null = null) => {
        setHistoryPath(path);
        openRightPanel('history');
    };

    useFileDropGuard();
    useActivityEvents();
    const isFullscreen = useFullscreen();

    useEffect(() => {
        const updateWindowSize = () => setWindowWidth(window.innerWidth);

        window.addEventListener('resize', updateWindowSize);

        return () => window.removeEventListener('resize', updateWindowSize);
    }, []);

    const sidebarColumnRef = useRef<HTMLDivElement>(null);
    const sidebarWidth = useResizableWidth(
        'ide.width.sidebar',
        SIDEBAR_OPEN_WIDTH,
        0,
        isCompactWindow ? Math.max(180, Math.round(windowWidth * 0.28)) : 360,
        'x',
        'trailing',
        sidebarColumnRef,
        SIDEBAR_MIN_WIDTH,
    );
    const setSidebarWidth = sidebarWidth.setTo;
    const isResizingSidebar = sidebarWidth.handleProps['data-dragging'];

    useEffect(() => {
        if (initialOnboardingOpen) {
            setSidebarWidth(1);
        }
    }, [initialOnboardingOpen, setSidebarWidth]);

    const sidebarCollapsed =
        isNarrowWindow || sidebarWidth.width < SIDEBAR_MIN_WIDTH;
    // * 1, not 0: a stored 0 reads as "never set" and would bring the sidebar back open on the next start.
    const toggleSidebar = () => {
        if (isNarrowWindow) {
            setHomeVisible(true);
            setMobileProjectsVisible(true);

            return;
        }

        sidebarWidth.setTo(sidebarCollapsed ? SIDEBAR_OPEN_WIDTH : 1);
    };

    const {
        projects,
        activeId,
        selected,
        panes,
        view,
        activeKey,
        activePane,
        activeRoot,
        refreshConversations,
    } = workspace;
    const activeState = paneStates[activeKey] ?? FRESH;
    // * One table of background tasks for the open project: the bottom panel lists it (shell commands and sub-agents in their own tabs).
    const background = useBackgroundTasks(activePane?.root);

    useEffect(() => {
        activeRootRef.current = activeRoot ?? undefined;
    }, [activeRoot]);

    // * The code window (its own panel of terminals, plans and data): what it needs from the chats and the editor comes back here, acting on the pane active now, and it is told the prompts running.
    const windowBridge = useRef({ patchPane, activeKey, paneStates, panes });

    useEffect(() => {
        windowBridge.current = { patchPane, activeKey, paneStates, panes };
    });
    const runningPromptsKey = JSON.stringify(activeState.runningPrompts);

    useEffect(() => {
        const stopAction = onBottomAction((action) => {
            const {
                patchPane: patch,
                activeKey: key,
                paneStates: states,
            } = windowBridge.current;

            if (action.kind === 'ready') {
                void emitBottomState(JSON.parse(runningPromptsKey) as string[]);
            } else if (action.kind === 'open-file') {
                patch(key, {
                    filesHidden: false,
                    openFile: {
                        path: action.path,
                        n: (states[key]?.openFile?.n ?? 0) + 1,
                    },
                });
            } else if (action.kind === 'send-prompt') {
                patch(key, {
                    sendPrompt: {
                        text: action.text,
                        n: (states[key]?.sendPrompt?.n ?? 0) + 1,
                    },
                });
            } else {
                patch(key, { viewSubagent: action.id });
            }
        });
        return () => {
            void stopAction.then((unlisten) => unlisten());
        };
    }, [runningPromptsKey]);
    const [activePage, setActivePage] = useState<
        SettingsTab | 'usage' | 'extensions' | null
    >(null);
    const settingsTab =
        activePage === 'usage' || activePage === 'extensions'
            ? null
            : activePage;
    const [phoneOpen, setPhoneOpen] = useState(false);
    const openUsagePage = useCallback(() => {
        setActivePage('usage');
    }, [setActivePage]);

    // * The file tree's menu asks for the open folder in a window of its own (a project or the startup folder alike). The pane then hides its code side until that window is closed; `detachedPanes` remembers which panes were hidden this way, so one the person hid with the Files button stays as it was.
    const detachedPanes = useRef(
        new Map<string, { key: string; root: string | undefined }[]>(),
    );
    // * The same folders as state, so the chat grid draws again without their files.
    const [detachedRoots, setDetachedRoots] = useState<string[]>([]);

    useEffect(() => {
        const open = () => {
            const root = activeRootRef.current;
            const {
                patchPane: patch,
                activeKey: key,
                panes: allPanes,
            } = windowBridge.current;
            // * On the split screen, every project of the split goes to the one window.
            const splitRoots = splitRootsRef.current;
            const openRoot = splitRoots?.length === 1 ? splitRoots[0] : root;
            const targets =
                splitRoots !== undefined
                    ? splitRoots.flatMap((splitRoot) => {
                          const pane = allPanes.find(
                              (candidate) => candidate.root === splitRoot,
                          );

                          return pane === undefined
                              ? []
                              : [{ key: pane.key, root: splitRoot }];
                      })
                    : [{ key, root }];

            void ide
                .projectCodeWindowOpen(openRoot, splitRoots)
                .then((folder) => {
                    // * Keyed by the folders the backend answers with: the closing event carries that same text (the path the pane holds may be written differently).
                    if (detachedPanes.current.has(folder)) {
                        return;
                    }
                    detachedPanes.current.set(folder, targets);
                    // * The grid compares with the pane's own folder text.
                    setDetachedRoots((roots) => [
                        ...roots,
                        ...targets.flatMap((target) =>
                            target.root === undefined ? [] : [target.root],
                        ),
                    ]);

                    for (const target of targets) {
                        patch(target.key, {
                            filesHidden: true,
                            chatCollapsed: false,
                        });
                    }
                })
                .catch((caught) => toast.error(errorText(caught)));
        };
        const stopClosed = onCodeWindowClosed((folder) => {
            const detached = detachedPanes.current.get(folder);

            if (detached !== undefined) {
                detachedPanes.current.delete(folder);
                setDetachedRoots((roots) =>
                    roots.filter(
                        (root) =>
                            !detached.some((target) => target.root === root),
                    ),
                );

                for (const target of detached) {
                    windowBridge.current.patchPane(target.key, {
                        filesHidden: false,
                    });
                }
            }
        });

        window.addEventListener(OPEN_PROJECT_WINDOW_EVENT, open);

        return () => {
            window.removeEventListener(OPEN_PROJECT_WINDOW_EVENT, open);
            void stopClosed.then((unlisten) => unlisten());
        };
    }, []);

    // * `/cost` in a chat asks for the Usage page.
    useEffect(() => {
        const open = openUsagePage;

        window.addEventListener(OPEN_USAGE_EVENT, open);

        return () => window.removeEventListener(OPEN_USAGE_EVENT, open);
    }, [openUsagePage]);
    // * Sign-in of the AI CLIs and GitHub: the app stays behind the login screen until one AI CLI is signed in.
    const auth = useAuthStatus(false);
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
    };
}
