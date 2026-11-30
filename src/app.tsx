import {
    lazy,
    Suspense,
    useCallback,
    useEffect,
    useRef,
    useState,
} from 'react';
import { createPortal } from 'react-dom';
import { Code2 } from 'lucide-react';
import {
    listShellIds,
    markShellsHandedOff,
} from '@/components/ai-chat/activity-terminal';
import { FloatingFrame } from '@/components/shell/floating-frame';
import type {
    BottomTab,
    TerminalCommand,
} from '@/components/shell/bottom-panel';
import { ChatGrid } from '@/components/shell/chat-grid';
import { AppRail, HomeScreen } from '@/components/shell/home-screen';
import { GitHistoryPane } from '@/components/shell/git-history-pane';
import { OnboardingScreen } from '@/components/shell/onboarding';
import { PullRequestsScreen } from '@/components/shell/pull-requests-screen';
import { LoginScreen } from '@/components/shell/accounts';
import { OPEN_PROJECT_WINDOW_EVENT } from '@/lib/project-window';
import { t } from '@/lib/i18n';
import { toast } from 'sonner';
import { OPEN_USAGE_EVENT } from '@/components/shell/chat/builtin-commands';
import { DialogsHost } from '@/components/shell/dialogs-host';
import type { SettingsTab } from '@/components/shell/settings-dialog';
import { Sidebar } from '@/components/shell/sidebar';
import { SidebarToggle } from '@/components/shell/sidebar-toggle';
import { UpdateBanner } from '@/components/shell/update-banner';
import { WorkspacePane } from '@/components/shell/workspace-pane';
import { useFullscreen } from '@/hooks/use-fullscreen';
import { useActivityEvents } from '@/hooks/use-activity-events';
import { useFileDropGuard } from '@/hooks/use-file-drop-guard';
import { FRESH, usePaneState } from '@/hooks/use-pane-state';
import { canChat, useAuthStatus } from '@/hooks/use-auth-status';
import { usePanelPlacement } from '@/hooks/use-panel-placement';
import { useResizableWidth } from '@/hooks/use-resizable-width';
import { useBackgroundTasks } from '@/components/shell/chat/use-background-tasks';
import { useWorkspace } from '@/hooks/use-workspace';
import {
    errorText,
    ide,
    emitBottomState,
    onBottomAction,
    onFileMenu,
    onTerminalMenu,
    onCodeWindowClosed,
    onTerminalWindowClosed,
    pickFolders,
} from '@/lib/ide';
import type { GridMember, Project } from '@/lib/ide';
import { cn } from '@/lib/utils';

// * The bottom panel (terminal, history, plans, data) is closed at start-up: its code is fetched on the first open, and quietly a moment after the first screen so that open is still instant.
const loadBottomPanel = () =>
    import('@/components/shell/bottom-panel').then((module) => ({
        default: module.BottomPanel,
    }));
const BottomPanel = lazy(loadBottomPanel);
const SettingsPage = lazy(() =>
    import('@/components/shell/settings-dialog').then((module) => ({
        default: module.SettingsPage,
    })),
);
const UsagePage = lazy(() =>
    import('@/components/shell/usage-dialog').then((module) => ({
        default: module.UsagePage,
    })),
);
const BOTTOM_PANEL_PREFETCH_MILLISECONDS = 1500;
const ONBOARDING_COMPLETED_STORAGE_KEY = 'codexis.onboarding.completed';

function shouldShowOnboarding() {
    try {
        return (
            localStorage.getItem(ONBOARDING_COMPLETED_STORAGE_KEY) !== 'true'
        );
    } catch {
        return true;
    }
}

// * The sidebar is either this wide or folded away; only the edge button changes it.
const SIDEBAR_OPEN_WIDTH = 224;
const SIDEBAR_MIN_WIDTH = 120;

/** Where the active pane holds the shared bottom panel: the panel's own node is put in here, and taken along when another pane shows it. */
function BottomHostSlot({ host }: { host: HTMLElement }) {
    const attach = useCallback(
        (slot: HTMLDivElement | null) => {
            slot?.appendChild(host);
        },
        [host],
    );

    return <div ref={attach} className="h-full min-h-0" />;
}

export default function App() {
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
    // * The bottom panel: the tab shown, or null when it is closed (the toolbar's Terminal and Background tasks buttons each open it on their own tab).
    const [bottomTab, setBottomTab] = useState<BottomTab | null>(null);
    // * The Terminal menu of the menu bar: opens the Terminal tab and asks it for a new or a split terminal.
    const [terminalCommand, setTerminalCommand] =
        useState<TerminalCommand | null>(null);
    const isBottomOpen = useRef(false);

    useEffect(() => {
        isBottomOpen.current = bottomTab !== null;

        // * A command is carried out once: a panel opened again later does not repeat it.
        if (bottomTab === null) {
            setTerminalCommand(null);
        }
    }, [bottomTab]);

    // * The tab the panel was detached on: while it is set, the whole panel lives in the separate window and the main window shows none.
    const [detachedTab, setDetachedTab] = useState<BottomTab | null>(null);
    const detachedTabRef = useRef<BottomTab | null>(null);

    useEffect(() => {
        detachedTabRef.current = detachedTab;
    }, [detachedTab]);

    // * Shows a tab of the panel: in the separate window when it holds the panel (brought to the front), otherwise in the main window.
    const showBottomTab = useCallback((tab: BottomTab, root?: string) => {
        if (detachedTabRef.current === null) {
            setBottomTab(tab);

            return;
        }

        void ide.terminalWindowOpen(root, tab).catch(() => undefined);
    }, []);
    const activeRootRef = useRef<string | undefined>(undefined);

    useEffect(() => {
        const stop = onTerminalMenu((action) => {
            if (detachedTabRef.current === null) {
                setTerminalCommand({ action, isFresh: !isBottomOpen.current });
            }

            showBottomTab('terminal', activeRootRef.current);
        });

        return () => {
            void stop.then((unlisten) => unlisten());
        };
    }, [showBottomTab]);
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
    // * A window shared by a group is brought forward under the whole group, not as a new window of that one project.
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
    const toggleBottomTab = (tab: BottomTab) =>
        tab === 'terminal' && isCodeDetached(activeRoot)
            ? focusCodeWindow(activeRoot)
            : detachedTab === null
              ? setBottomTab((current) => (current === tab ? null : tab))
              : showBottomTab(tab, activeRoot ?? undefined);
    // * The file whose history the Lịch sử tab shows (null: the whole project).
    const [historyPath, setHistoryPath] = useState<string | null>(null);
    const showFileHistory = (path: string | null = null) => {
        setHistoryPath(path);
        showBottomTab('history', activeRoot ?? undefined);
    };
    // * Where the bottom panel sits: under the work area, filling it, or floating over it.
    const bottomPlacement = usePanelPlacement('bottom-panel', 'bottom');

    useEffect(() => {
        const timer = window.setTimeout(
            () => void loadBottomPanel(),
            BOTTOM_PANEL_PREFETCH_MILLISECONDS,
        );

        return () => window.clearTimeout(timer);
    }, []);

    useFileDropGuard();
    useActivityEvents();
    const isFullscreen = useFullscreen();

    useEffect(() => {
        const updateWindowSize = () => setWindowWidth(window.innerWidth);

        window.addEventListener('resize', updateWindowSize);

        return () => window.removeEventListener('resize', updateWindowSize);
    }, []);

    // * Open (320) or folded (1) state of the sidebar, kept between visits; the hook only stores it.
    const sidebarWidth = useResizableWidth(
        'ide.width.sidebar',
        SIDEBAR_OPEN_WIDTH,
        0,
        360,
        'x',
        'trailing',
    );
    const setSidebarWidth = sidebarWidth.setTo;
    const sidebarColumnWidth = isCompactWindow
        ? Math.min(
              sidebarWidth.width,
              Math.max(180, Math.round(windowWidth * 0.28)),
          )
        : sidebarWidth.width;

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

    // * The separate window holding the panel: what it needs from the chats and the editor comes back here (acting on the pane active now), it is told the prompts running, and closing it brings the panel back on the tab it was detached on.
    const windowBridge = useRef({ patchPane, activeKey, paneStates, panes });

    useEffect(() => {
        windowBridge.current = { patchPane, activeKey, paneStates, panes };
    });
    const runningPromptsKey = JSON.stringify(activeState.runningPrompts);

    useEffect(() => {
        if (detachedTab !== null) {
            void emitBottomState(JSON.parse(runningPromptsKey) as string[]);
        }
    }, [detachedTab, runningPromptsKey]);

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
        const stopClosed = onTerminalWindowClosed(() => {
            setBottomTab(detachedTabRef.current ?? 'terminal');
            setDetachedTab(null);
        });

        return () => {
            void stopAction.then((unlisten) => unlisten());
            void stopClosed.then((unlisten) => unlisten());
        };
    }, [runningPromptsKey]);
    // * Chat settings (the open tab) and the AI statistics, both opened from the sidebar's ⋮ menu.
    const [settingsTab, setSettingsTab] = useState<SettingsTab | null>(null);
    const [usageOpen, setUsageOpen] = useState(false);
    const [phoneOpen, setPhoneOpen] = useState(false);
    const openUsagePage = useCallback(() => {
        setSettingsTab(null);
        setUsageOpen(true);
    }, []);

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
            // * In a group of chats, every project of the group goes to the one window.
            const groupRoots = groupRootsRef.current;
            const openRoot = groupRoots?.length === 1 ? groupRoots[0] : root;
            const targets =
                groupRoots !== undefined
                    ? groupRoots.flatMap((groupRoot) => {
                          const pane = allPanes.find(
                              (candidate) => candidate.root === groupRoot,
                          );

                          return pane === undefined
                              ? []
                              : [{ key: pane.key, root: groupRoot }];
                      })
                    : [{ key, root }];

            void ide
                .projectCodeWindowOpen(openRoot, groupRoots)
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

                    setBottomTab(null);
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
    }, []);
    // * Sign-in of the AI CLIs and GitHub: the app stays behind the login screen until one AI CLI is signed in.
    const auth = useAuthStatus(false);

    // * The chat grids span projects, so they are one list for the whole app, kept in the backend: read at start, read again after each change (it brings the titles). Each chat has its group; a group is shown from two chats on.
    const [grid, setGrid] = useState<GridMember[]>([]);
    const [openGroup, setOpenGroup] = useState<number | null>(null);
    const [focus, setFocus] = useState<{ root: string; n: number } | null>(
        null,
    );
    // * The group the next chat added goes to.
    const [targetGroup, setTargetGroup] = useState(1);
    const targetChosen = useRef(false);
    // * The latest grid, so two quick changes build on each other and not on a stale render; the request counter drops a read that a newer change or read has passed.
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
            .then((members) => {
                if (request !== gridRequest.current) {
                    return;
                }

                applyGrid(members);

                // * At start the next chat goes to the last saved group, not to a group 1 that no longer exists.
                if (!targetChosen.current && members.length > 0) {
                    targetChosen.current = true;
                    setTargetGroup(members[members.length - 1].group);
                }
            })
            .catch(() => undefined);
    }, [applyGrid]);
    useEffect(readGrid, [readGrid]);
    const countIn = (members: GridMember[], group: number) =>
        members.filter((member) => member.group === group).length;
    const saveGrid = (picks: GridMember[], open: number | null) => {
        setOpenGroup(open);
        gridRequest.current += 1;
        applyGrid(picks);
        void ide
            .chatGridSave(
                picks.map((member) => ({
                    group: member.group,
                    root: member.workspace,
                    conversation: member.conversation,
                })),
            )
            .then(readGrid)
            .catch(readGrid);
    };
    // * The group stays open while it still has two chats.
    const stillOpen = (members: GridMember[]) =>
        openGroup !== null && countIn(members, openGroup) >= 2
            ? openGroup
            : null;
    const toggleGrid = (root: string, conversation: number, group: number) => {
        const grid = gridRef.current;

        if (grid.some((member) => member.conversation === conversation)) {
            const rest = grid.filter(
                (member) => member.conversation !== conversation,
            );

            saveGrid(rest, stillOpen(rest));
        } else {
            setTargetGroup(group);

            const next = [
                ...grid,
                {
                    group,
                    workspace: root,
                    conversation,
                    title: '',
                },
            ];

            // * The second chat of a group shows it at once.
            saveGrid(next, countIn(next, group) >= 2 ? group : stillOpen(next));
        }
    };
    const removeGridProject = (root: string, group: number) => {
        const rest = gridRef.current.filter(
            (member) => !(member.workspace === root && member.group === group),
        );

        saveGrid(rest, stillOpen(rest));
    };
    const showGroup = (group: number, root?: string) => {
        // * A project row of the group also picks that project's chat, so the file tree follows it.
        setHomeVisible(false);
        setFocus(root === undefined ? null : { root, n: (focus?.n ?? 0) + 1 });
        setOpenGroup(group);
        setTargetGroup(group);
    };
    const newGroup = () =>
        setTargetGroup(
            Math.max(targetGroup, ...grid.map((member) => member.group)) + 1,
        );
    // * Any other pick in the sidebar leaves the grid for the project or chat picked.
    const leaveGrid = () => setOpenGroup(null);
    const openOnboarding = () => {
        setSettingsTab(null);
        setUsageOpen(false);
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
        setSettingsTab(null);
        setUsageOpen(false);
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
    const openMembers = grid.filter((member) => member.group === openGroup);
    const showGrid =
        !gitWorkspaceOpen &&
        !homeVisible &&
        openGroup !== null &&
        openMembers.length >= 2;
    // * The projects of the open group of chats, each once: the code window takes them all (none when no group is shown).
    const groupRootsRef = useRef<string[] | undefined>(undefined);

    useEffect(() => {
        groupRootsRef.current = showGrid
            ? [...new Set(openMembers.map((member) => member.workspace))]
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
    // * The bottom panel is one for the whole app, drawn into a node of its own that the active pane takes in under its editor (never under the chat): switching project moves the node, so the terminals are not closed.
    const [bottomHost] = useState(() => {
        const host = document.createElement('div');

        host.className = 'h-full min-h-0';

        return host;
    });
    const isBottomDocked = bottomPlacement.placement === 'bottom';
    const bottomPanel =
        bottomTab !== null && activePane !== null ? (
            <Suspense fallback={null}>
                <BottomPanel
                    tab={bottomTab}
                    root={activePane.root}
                    background={background}
                    placement={bottomPlacement.placement}
                    dockedPlacement={bottomPlacement.dockedPlacement}
                    onPlacementChange={bottomPlacement.setPlacement}
                    historyPath={historyPath}
                    onClearHistoryPath={() => setHistoryPath(null)}
                    onTabChange={setBottomTab}
                    onClose={() => setBottomTab(null)}
                    onDetach={() => {
                        const tab = bottomTab;

                        // * The running shells move to the window with the panel: closing the panel here must not end them.
                        const shellIds = listShellIds();

                        void ide
                            .terminalWindowOpen(activePane.root, tab, shellIds)
                            .then(() => {
                                markShellsHandedOff(shellIds);
                                setDetachedTab(tab);
                                setBottomTab(null);
                            })
                            .catch((caught) =>
                                console.error(errorText(caught)),
                            );
                    }}
                    terminalCommand={terminalCommand}
                    onOpenFile={(path) =>
                        patchPane(activeKey, {
                            filesHidden: false,
                            openFile: {
                                path,
                                n:
                                    (paneStates[activeKey]?.openFile?.n ?? 0) +
                                    1,
                            },
                        })
                    }
                    runningPrompts={activeState.runningPrompts}
                    onSendPrompt={(text) =>
                        patchPane(activeKey, {
                            sendPrompt: {
                                text,
                                n:
                                    (paneStates[activeKey]?.sendPrompt?.n ??
                                        0) + 1,
                            },
                        })
                    }
                    onOpenSubagent={(id) =>
                        patchPane(activeKey, {
                            viewSubagent: id,
                        })
                    }
                />
            </Suspense>
        ) : null;
    // * Desktop reserves a sidebar column; narrow windows float it over the work area.
    const sidebarOverlay = isNarrowWindow;
    const sidebarOverlayOpen =
        sidebarOverlay && !sidebarCollapsed && !usageOpen;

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

    if (auth.statuses === null || !canChat(auth.statuses)) {
        return (
            <LoginScreen
                statuses={auth.statuses}
                error={auth.error}
                onChanged={() => void auth.refresh()}
            />
        );
    }

    const sidebarToggle = (
        <SidebarToggle collapsed={sidebarCollapsed} onToggle={toggleSidebar} />
    );
    const appTitlebar = (
        <header
            data-testid="app-titlebar"
            data-tauri-drag-region
            className="flex h-12 shrink-0 bg-sidebar/90 text-sidebar-foreground"
        >
            <div
                data-tauri-drag-region
                className={cn(
                    'flex h-full shrink-0 items-center gap-2 pr-3 select-none',
                    isFullscreen ? 'pl-3' : 'pl-20',
                )}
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
                {sidebarToggle}
            </div>
            <div
                ref={setWorkspaceTitlebarTarget}
                data-testid="titlebar-workspace-slot"
                className="flex h-full min-w-0 flex-1 items-center overflow-hidden"
            />
            <span data-tauri-drag-region className="w-2 shrink-0" />
        </header>
    );
    // * Folded, the toggle heads the first header bar, so it starts after the three native window buttons (hidden in fullscreen).
    const foldedSidebarToggle = (
        <span className={cn('flex', !isFullscreen && 'pl-16')}>
            {sidebarToggle}
        </span>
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
                    isProjectsActive={
                        settingsTab === null &&
                        !usageOpen &&
                        !gitWorkspaceOpen &&
                        (homeVisible || (!selected && !showGrid))
                    }
                    isProjectsOpen={
                        isNarrowWindow
                            ? mobileProjectsVisible
                            : sidebarOverlayOpen
                    }
                    isGitOpen={
                        settingsTab === null &&
                        !usageOpen &&
                        (gitWorkspaceOpen || bottomTab === 'history')
                    }
                    isUsageOpen={settingsTab === null && usageOpen}
                    github={auth.statuses?.find(
                        (status) => status.provider === 'github',
                    )}
                    onOpenProjects={() => {
                        setSettingsTab(null);
                        setUsageOpen(false);
                        setGitWorkspaceOpen(false);
                        setHomeVisible(true);
                        leaveGrid();
                        setMobileProjectsVisible(isNarrowWindow);

                        if (!isNarrowWindow) {
                            sidebarWidth.setTo(SIDEBAR_OPEN_WIDTH);
                        }
                    }}
                    onOpenGit={() => {
                        setSettingsTab(null);
                        setUsageOpen(false);
                        setBottomTab(null);
                        setGitWorkspaceOpen(true);
                        setGitWorkspaceTab('pull_requests');
                        setHomeVisible(false);
                        setMobileProjectsVisible(false);
                        leaveGrid();
                    }}
                    onOpenSettings={(tab) => {
                        setUsageOpen(false);
                        setSettingsTab(tab);
                    }}
                    onOpenUsage={openUsagePage}
                />
                <div
                    data-testid="workspace-frame"
                    className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden rounded-xl border border-border bg-background"
                >
                    {/* * The sidebar stays mounted at the width the user dragged it to; `inert` keeps the folded one out of focus. */}
                    <div
                        style={{
                            width:
                                usageOpen || sidebarCollapsed || sidebarOverlay
                                    ? 0
                                    : sidebarColumnWidth,
                        }}
                        className={cn(
                            // * Folding or unfolding slides the sidebar: the room it takes grows or shrinks, and the sidebar itself stays at its full width, so its content is revealed and not squeezed. Floating over the editor, it slides in from the edge instead.
                            'group relative flex shrink-0 transition-[width] duration-200 ease-out motion-reduce:transition-none',
                            !sidebarOverlay && 'overflow-hidden',
                        )}
                    >
                        {/* * Click outside the floating sidebar closes it; the backdrop fades in and out with the slide. */}
                        {sidebarOverlay && (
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
                            inert={usageOpen || sidebarCollapsed}
                            style={{
                                width: sidebarColumnWidth,
                                visibility: usageOpen ? 'hidden' : undefined,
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
                                    setSettingsTab(null);
                                    setUsageOpen(false);
                                    setHomeVisible(false);
                                    leaveGrid();
                                    void workspace.selectProject(id);
                                }}
                                onSelectStartup={() => {
                                    setSettingsTab(null);
                                    setUsageOpen(false);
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
                                currentConversation={activeState.conversation}
                                onOpenConversation={(id) => {
                                    setSettingsTab(null);
                                    setUsageOpen(false);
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
                                grid={grid}
                                openGroup={showGrid ? openGroup : null}
                                targetGroup={targetGroup}
                                onToggleGrid={toggleGrid}
                                onOpenGroup={showGroup}
                                onNewGroup={newGroup}
                                onRemoveGridProject={removeGridProject}
                                onDeleteConversation={(id) =>
                                    void ide
                                        .chatDelete(id, activeRoot ?? undefined)
                                        .then(() => {
                                            if (activeRoot !== null) {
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
                    </div>
                    <main className="flex min-w-0 flex-1 flex-col overflow-clip">
                        {settingsTab !== null ? (
                            <Suspense fallback={null}>
                                <SettingsPage
                                    tab={settingsTab}
                                    onTabChange={setSettingsTab}
                                    onClose={() => setSettingsTab(null)}
                                    onOpenOnboarding={openOnboarding}
                                />
                            </Suspense>
                        ) : usageOpen ? (
                            <Suspense fallback={null}>
                                <UsagePage
                                    onClose={() => setUsageOpen(false)}
                                />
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
                                                        label: t(
                                                            'github_pr.title',
                                                        ),
                                                    },
                                                    {
                                                        id: 'history',
                                                        label: t(
                                                            'history.title',
                                                        ),
                                                    },
                                                ] as const
                                            ).map((tab) => (
                                                <button
                                                    key={tab.id}
                                                    type="button"
                                                    role="tab"
                                                    aria-selected={
                                                        gitWorkspaceTab ===
                                                        tab.id
                                                    }
                                                    onClick={() => {
                                                        setGitWorkspaceTab(
                                                            tab.id,
                                                        );

                                                        if (
                                                            tab.id === 'history'
                                                        ) {
                                                            setHistoryPath(
                                                                null,
                                                            );
                                                        }
                                                    }}
                                                    className={cn(
                                                        'h-full border-b-2 px-3 text-sm text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                                                        gitWorkspaceTab ===
                                                            tab.id &&
                                                            'border-primary font-medium text-foreground',
                                                        gitWorkspaceTab !==
                                                            tab.id &&
                                                            'border-transparent',
                                                    )}
                                                >
                                                    {tab.label}
                                                </button>
                                            ))}
                                        </div>
                                        <div className="flex min-h-0 min-w-0 flex-1">
                                            {gitWorkspaceTab ===
                                            'pull_requests' ? (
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
                                                    onClearFile={() =>
                                                        setHistoryPath(null)
                                                    }
                                                />
                                            )}
                                        </div>
                                    </section>
                                )}
                                {showGrid && (
                                    <ChatGrid
                                        key={openGroup}
                                        members={openMembers}
                                        focus={focus}
                                        codeDetachedRoots={detachedRoots}
                                        onOpenInVscode={(root) =>
                                            void openInVscode(root)
                                        }
                                        onFocusCodeWindow={focusCodeWindow}
                                        terminalOpen={bottomTab === 'terminal'}
                                        backgroundOpen={
                                            bottomTab === 'background'
                                        }
                                        plansOpen={bottomTab === 'plans'}
                                        onToggleTerminal={() =>
                                            toggleBottomTab('terminal')
                                        }
                                        onToggleBackground={() =>
                                            toggleBottomTab('background')
                                        }
                                        onTogglePlans={() =>
                                            toggleBottomTab('plans')
                                        }
                                        onOpenSettings={() =>
                                            setSettingsTab('advanced')
                                        }
                                        onShowHistory={() => showFileHistory()}
                                        projects={chatProjects}
                                        headerStart={
                                            sidebarCollapsed
                                                ? foldedSidebarToggle
                                                : undefined
                                        }
                                        onChanged={refreshConversations}
                                    />
                                )}
                                {/* * The grid has no pane to hold the bottom panel, so it is taken in here, under the grid. */}
                                {showGrid &&
                                    isBottomDocked &&
                                    bottomPanel !== null && (
                                        <div className="h-72 shrink-0 border-t">
                                            <BottomHostSlot host={bottomHost} />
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
                                            onOpenFolder={
                                                createProjectFromFolder
                                            }
                                            onOpenSettings={() =>
                                                setSettingsTab('agent')
                                            }
                                            onOpenRemote={() =>
                                                setPhoneOpen(true)
                                            }
                                            onFinish={finishOnboarding}
                                        />
                                    ) : (
                                        <HomeScreen
                                            projects={projects}
                                            activeProjectId={workspace.activeId}
                                            conversations={
                                                workspace.conversations
                                            }
                                            onNewChat={startNewChat}
                                            isProjectsView={
                                                isNarrowWindow &&
                                                mobileProjectsVisible
                                            }
                                            onOpenProjects={() => {
                                                setSettingsTab(null);
                                                setUsageOpen(false);
                                                setGitWorkspaceOpen(false);
                                                setHomeVisible(true);

                                                if (isNarrowWindow) {
                                                    setMobileProjectsVisible(
                                                        true,
                                                    );
                                                    void createProjectFromFolder().catch(
                                                        (caught) =>
                                                            toast.error(
                                                                errorText(
                                                                    caught,
                                                                ),
                                                            ),
                                                    );
                                                } else {
                                                    sidebarWidth.setTo(
                                                        SIDEBAR_OPEN_WIDTH,
                                                    );
                                                }
                                            }}
                                            onOpenProject={(id) => {
                                                setSettingsTab(null);
                                                setUsageOpen(false);
                                                setHomeVisible(false);
                                                setMobileProjectsVisible(false);
                                                leaveGrid();
                                                void workspace.selectProject(
                                                    id,
                                                );
                                            }}
                                            onOpenConversation={(id) => {
                                                setSettingsTab(null);
                                                setUsageOpen(false);
                                                setGitWorkspaceOpen(false);
                                                setHomeVisible(false);
                                                setMobileProjectsVisible(false);
                                                leaveGrid();
                                                patchPane(activeKey, {
                                                    picked: {
                                                        id,
                                                        n:
                                                            (activeState.picked
                                                                ?.n ?? 0) + 1,
                                                    },
                                                    chatCollapsed: false,
                                                });
                                            }}
                                        />
                                    ))}
                                {panes.length > 0 && (
                                    <div
                                        className={
                                            showPanel && !showGrid
                                                ? 'relative flex min-h-0 min-w-0 flex-1 flex-col'
                                                : 'hidden'
                                        }
                                    >
                                        <div
                                            className={cn(
                                                'min-h-0 min-w-0 flex-1',
                                                bottomTab !== null &&
                                                    bottomPlacement.placement ===
                                                        'fill'
                                                    ? 'hidden'
                                                    : 'flex',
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
                                                            paneStates[
                                                                pane.key
                                                            ] ?? FRESH
                                                        }
                                                        active={
                                                            pane.key ===
                                                            activeKey
                                                        }
                                                        titlebarTarget={
                                                            !showGrid &&
                                                            pane.key ===
                                                                activeKey
                                                                ? (workspaceTitlebarTarget ??
                                                                  undefined)
                                                                : undefined
                                                        }
                                                        projects={chatProjects}
                                                        terminalOpen={
                                                            bottomTab ===
                                                            'terminal'
                                                        }
                                                        backgroundOpen={
                                                            bottomTab ===
                                                            'background'
                                                        }
                                                        plansOpen={
                                                            bottomTab ===
                                                            'plans'
                                                        }
                                                        phoneOpen={phoneOpen}
                                                        sidebarCollapsed={
                                                            sidebarCollapsed
                                                        }
                                                        sidebarToggle={
                                                            sidebarToggle
                                                        }
                                                        hasWindowButtons={false}
                                                        bottomPanel={
                                                            pane.key ===
                                                                activeKey &&
                                                            !showGrid &&
                                                            bottomPanel !==
                                                                null &&
                                                            isBottomDocked ? (
                                                                <BottomHostSlot
                                                                    host={
                                                                        bottomHost
                                                                    }
                                                                />
                                                            ) : null
                                                        }
                                                        codeDetached={isCodeDetached(
                                                            pane.root,
                                                        )}
                                                        onFocusCodeWindow={() =>
                                                            focusCodeWindow(
                                                                pane.root,
                                                            )
                                                        }
                                                        onToggleTerminal={() =>
                                                            toggleBottomTab(
                                                                'terminal',
                                                            )
                                                        }
                                                        onToggleBackground={() =>
                                                            toggleBottomTab(
                                                                'background',
                                                            )
                                                        }
                                                        onTogglePlans={() =>
                                                            toggleBottomTab(
                                                                'plans',
                                                            )
                                                        }
                                                        onOpenSettings={() =>
                                                            setSettingsTab(
                                                                'advanced',
                                                            )
                                                        }
                                                        onOpenPhone={() =>
                                                            setPhoneOpen(true)
                                                        }
                                                        onOpenInVscode={() =>
                                                            void openInVscode()
                                                        }
                                                        onPatch={patchPane}
                                                        onShowHistory={
                                                            showFileHistory
                                                        }
                                                        onRefreshConversations={
                                                            refreshConversations
                                                        }
                                                    />
                                                </div>
                                            ))}
                                        </div>
                                        {bottomTab !== null &&
                                            activePane !== null &&
                                            !isBottomDocked && (
                                                <FloatingFrame
                                                    storageKey="ide.float.bottom"
                                                    enabled={
                                                        bottomPlacement.placement ===
                                                        'float'
                                                    }
                                                    className={cn(
                                                        'relative',
                                                        bottomPlacement.placement ===
                                                            'float' &&
                                                            'absolute right-3 bottom-3 z-30 h-80 max-h-[80%] w-[min(48rem,calc(100%-1.5rem))] overflow-hidden rounded-lg border shadow-xl',
                                                        bottomPlacement.placement ===
                                                            'fill' &&
                                                            'min-h-0 flex-1',
                                                    )}
                                                >
                                                    {bottomPanel}
                                                </FloatingFrame>
                                            )}
                                    </div>
                                )}
                            </>
                        )}
                    </main>
                </div>
                {isBottomDocked &&
                    bottomPanel !== null &&
                    createPortal(bottomPanel, bottomHost)}
                <DialogsHost
                    phoneOpen={phoneOpen}
                    onPhoneClose={() => setPhoneOpen(false)}
                />
            </div>
            <UpdateBanner />
        </div>
    );
}
