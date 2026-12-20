import {
    lazy,
    Suspense,
    useCallback,
    useEffect,
    useRef,
    useState,
} from 'react';
import { Code2, GitCompareArrows } from 'lucide-react';
import { ChatGrid } from '@/components/shell/chat-grid';
import { RightPane } from '@/components/shell/right-pane';
import type { RightPanel } from '@/components/shell/right-pane';
import { FileBreadcrumb, FilePane } from '@/components/shell/tab-pane';
import {
    TerminalSlot,
    TerminalTabsHost,
} from '@/components/shell/terminal-tabs-host';
import { TitlebarTabs, splitChatOfTab } from '@/components/shell/titlebar-tabs';
import type { PanelChoice } from '@/components/shell/titlebar-tabs';
import { SplitDropTarget } from '@/components/shell/split-drop-target';
import type { SplitDrop } from '@/components/shell/split-drop-target';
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
import { UpdateBanner } from '@/components/shell/update-banner';
import { WorkspacePane } from '@/components/shell/workspace-pane';
import { useConfirm } from '@/hooks/use-confirm';
import { useFullscreen } from '@/hooks/use-fullscreen';
import { useActivityEvents } from '@/hooks/use-activity-events';
import { useFileDropGuard } from '@/hooks/use-file-drop-guard';
import { FRESH, usePaneState } from '@/hooks/use-pane-state';
import { canChat, useAuthStatus } from '@/hooks/use-auth-status';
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
    pickFolders,
} from '@/lib/ide';
import type { GridMember, Project } from '@/lib/ide';
import type { SplitDragSource } from '@/lib/split-drag';
import {
    fullPane,
    SPLIT_MAX_PANES,
    layOutEvenly,
    planDrop,
    planGroupDrop,
    readingOrder,
    removePane,
} from '@/lib/split-layout';
import type { DropPlan, SplitChat } from '@/lib/split-layout';
import { cn } from '@/lib/utils';
import {
    addTerminalTab,
    chatTabKey,
    ensureChatTab,
    fileTabKey,
    getProjectTabs,
    isTabPane,
    listTabs,
    moveTab,
    paneIdOfTab,
    removeTab,
    setActiveTab,
    tabOfPane,
    useProjectTabs,
} from '@/lib/workbench-tabs';
import type { WorkbenchTab } from '@/lib/workbench-tabs';

const SettingsPage = lazy(() =>
    import('@/components/shell/settings-dialog').then((module) => ({
        default: module.SettingsPage,
    })),
);
const UsagePage = lazy(() =>
    import('@/components/shell/usage-page').then((module) => ({
        default: module.UsagePage,
    })),
);
// * A split screen holding terminal or file tabs: the backend keeps chats only, so such a layout is kept here, whole.
const MIXED_SPLIT_STORAGE_KEY = 'codexis.split-layout';
const OTHER_GROUPS_STORAGE_KEY = 'codexis.split-other-groups';
// * Requests to the editor (close, keep, reveal) carry a new id each, so the same file asked twice is acted on twice.
let requestCounter = 0;
const nextRequestId = () => ++requestCounter;
// * The pane id of a new chat not saved yet (conversation ids start at 1, tab panes are negative).
const NEW_CHAT_PANE = 0;

type SavedPane = {
    root: string;
    /** A chat's conversation, or the key of a terminal or file tab. */
    conversation?: number;
    tab?: string;
    title: string;
    tile: GridMember['tile'];
};

function restorePanes(saved: SavedPane[]): GridMember[] {
    const panes = saved.flatMap((pane): GridMember[] => {
        if (typeof pane.root !== 'string') {
            return [];
        }

        if (typeof pane.conversation === 'number') {
            return [
                {
                    workspace: pane.root,
                    conversation: pane.conversation,
                    title: pane.title,
                    tile: pane.tile,
                },
            ];
        }

        const key = pane.tab ?? '';
        // * A terminal tab closed since is gone; a file pane only needs its path.
        const isLive =
            key.startsWith('file:') ||
            getProjectTabs(pane.root).terminals.some(
                (terminal) => terminal.key === key,
            );

        return isLive
            ? [
                  {
                      workspace: pane.root,
                      conversation: paneIdOfTab(pane.root, key),
                      title: pane.title,
                      tile: pane.tile,
                  },
              ]
            : [];
    });

    return panes.length === saved.length
        ? panes
        : layOutEvenly(readingOrder(panes));
}

function serializePanes(panes: GridMember[]): SavedPane[] {
    return panes.map((pane): SavedPane => {
        const tab = tabOfPane(pane.conversation);

        return tab === null
            ? {
                  root: pane.workspace,
                  conversation: pane.conversation,
                  title: pane.title,
                  tile: pane.tile,
              }
            : {
                  root: tab.root,
                  tab: tab.key,
                  title: pane.title,
                  tile: pane.tile,
              };
    });
}

function readMixedSplit(): GridMember[] {
    try {
        const saved: unknown = JSON.parse(
            localStorage.getItem(MIXED_SPLIT_STORAGE_KEY) ?? '[]',
        );

        return Array.isArray(saved) ? restorePanes(saved as SavedPane[]) : [];
    } catch {
        return [];
    }
}

function readOtherGroups(): GridMember[][] {
    try {
        const saved: unknown = JSON.parse(
            localStorage.getItem(OTHER_GROUPS_STORAGE_KEY) ?? '[]',
        );

        return Array.isArray(saved)
            ? (saved as SavedPane[][])
                  .filter(Array.isArray)
                  .map(restorePanes)
                  .filter((panes) => panes.length >= 2)
            : [];
    } catch {
        return [];
    }
}

function saveMixedSplit(panes: GridMember[], others: GridMember[][]) {
    try {
        if (panes.every((pane) => !isTabPane(pane.conversation))) {
            localStorage.removeItem(MIXED_SPLIT_STORAGE_KEY);
        } else {
            localStorage.setItem(
                MIXED_SPLIT_STORAGE_KEY,
                JSON.stringify(serializePanes(panes)),
            );
        }

        if (others.length === 0) {
            localStorage.removeItem(OTHER_GROUPS_STORAGE_KEY);
        } else {
            localStorage.setItem(
                OTHER_GROUPS_STORAGE_KEY,
                JSON.stringify(others.map(serializePanes)),
            );
        }
    } catch (caught) {
        toast.error(errorText(caught));
    }
}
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

// * The start screen shows no chat: a drop there fills the screen.
const NO_PANES: GridMember[] = [];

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
        new Map<
            string,
            {
                key: string | null;
                root: string | undefined;
                wasFilesHidden: boolean;
            }[]
        >(),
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
                paneStates: states,
            } = windowBridge.current;
            // * On the split screen, every project of the split goes to the one window.
            const splitRoots = splitRootsRef.current;
            const openRoot = splitRoots?.length === 1 ? splitRoots[0] : root;
            const targets =
                splitRoots !== undefined
                    ? splitRoots.map((splitRoot) => {
                          const pane = allPanes.find(
                              (candidate) => candidate.root === splitRoot,
                          );

                          return {
                              key: pane?.key ?? null,
                              root: splitRoot,
                              wasFilesHidden:
                                  pane === undefined
                                      ? true
                                      : (states[pane.key]?.filesHidden ?? true),
                          };
                      })
                    : [
                          {
                              key,
                              root,
                              wasFilesHidden: states[key]?.filesHidden ?? true,
                          },
                      ];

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
                        if (target.key !== null) {
                            patch(target.key, {
                                filesHidden: true,
                                chatCollapsed: false,
                            });
                        }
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
                    if (target.key !== null) {
                        windowBridge.current.patchPane(target.key, {
                            filesHidden: target.wasFilesHidden,
                        });
                    }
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

    // * The split screen spans projects, so it is one list for the whole app, kept in the backend with each chat's tile: read at start, read again after each change (it brings the titles). It is shown from two chats on; a saved one is shown again at start.
    const [groups, setGroups] = useState<GridMember[][]>([]);
    const [activeGroup, setActiveGroup] = useState(0);
    const grid = groups[activeGroup] ?? NO_PANES;
    const [splitOpen, setSplitOpen] = useState(false);
    const [pickedSplitConversation, setPickedSplitConversation] = useState<
        number | null
    >(null);
    const splitRestored = useRef(false);
    const groupsRef = useRef<GridMember[][]>([]);
    const activeGroupRef = useRef(0);
    const gridRef = useRef<GridMember[]>([]);
    const gridRequest = useRef(0);
    const applyGroups = useCallback((next: GridMember[][], active: number) => {
        groupsRef.current = next;
        activeGroupRef.current = active;
        gridRef.current = next[active] ?? NO_PANES;
        setGroups(next);
        setActiveGroup(active);
    }, []);
    const readGrid = useCallback(() => {
        const request = ++gridRequest.current;

        void ide
            .chatGridGet()
            .then((saved) => {
                if (request !== gridRequest.current) {
                    return;
                }

                const members = saved.length > 0 ? saved : readMixedSplit();

                if (!splitRestored.current) {
                    splitRestored.current = true;

                    const taken = new Set(
                        members.map((member) => member.conversation),
                    );
                    const others = readOtherGroups().filter((panes) =>
                        panes.every((pane) => !taken.has(pane.conversation)),
                    );
                    const restored = [
                        ...(members.length >= 2 ? [members] : []),
                        ...others,
                    ];

                    applyGroups(restored, 0);
                    setSplitOpen(members.length >= 2);

                    return;
                }

                const current = groupsRef.current[activeGroupRef.current];
                const isSame =
                    current !== undefined &&
                    current.length === members.length &&
                    members.every((member) =>
                        current.some(
                            (pane) => pane.conversation === member.conversation,
                        ),
                    );

                if (isSame) {
                    applyGroups(
                        groupsRef.current.map((panes, index) =>
                            index === activeGroupRef.current ? members : panes,
                        ),
                        activeGroupRef.current,
                    );
                }
            })
            .catch(() => undefined);
    }, [applyGroups]);
    useEffect(readGrid, [readGrid]);
    const persistGroups = (next: GridMember[][], active: number) => {
        const panes = next[active] ?? NO_PANES;

        splitRestored.current = true;
        gridRequest.current += 1;
        applyGroups(next, active);
        saveMixedSplit(
            panes,
            next.filter((_, index) => index !== active),
        );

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
    const saveSplit = (
        panes: GridMember[],
        target: number | 'new' = activeGroupRef.current,
        shouldActivate = true,
    ) => {
        const moved = new Set(panes.map((pane) => pane.conversation));
        const previous = groupsRef.current;
        const previousActive = activeGroupRef.current;
        const next: GridMember[][] = [];
        let active = -1;
        let previousActiveIndex = -1;

        previous.forEach((existing, index) => {
            if (index === target) {
                if (panes.length >= 2) {
                    next.push(panes);

                    if (shouldActivate) {
                        active = next.length - 1;
                    }

                    if (index === previousActive) {
                        previousActiveIndex = next.length - 1;
                    }
                }

                return;
            }

            const rest = [...moved].reduce(
                (remaining, conversation) =>
                    removePane(remaining, conversation),
                existing,
            );

            if (rest.length >= 2) {
                next.push(rest);

                if (index === previousActive) {
                    previousActiveIndex = next.length - 1;
                }
            }
        });

        if (
            (target === 'new' || target >= previous.length) &&
            panes.length >= 2
        ) {
            next.push(panes);
            active = next.length - 1;
        }

        if (active === -1) {
            active = Math.max(0, previousActiveIndex);
        }

        persistGroups(next, Math.min(active, Math.max(0, next.length - 1)));
    };
    const closeOverlays = () => {
        setSettingsTab(null);
        setUsageOpen(false);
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
            if (tab.kind === 'terminal' && tab.root !== activeRoot) {
                const project = projects.find(
                    (candidate) => candidate.folders[0] === tab.root,
                );
                if (project !== undefined) {
                    void workspace
                        .selectProject(project.id)
                        .then(() => openTabAlone(tab))
                        .catch((caught) => toast.error(errorText(caught)));
                    return;
                }
            }
            openTabAlone(tab);
        }
    };
    const applyDropPlan = (
        plan: DropPlan,
        target: number | 'new' = activeGroupRef.current,
    ) => {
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
        saveSplit(plan.panes, target);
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

        const plan = planGroupDrop(panes, first, x, y, append);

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
        const target = showGrid ? activeGroupRef.current : 'new';

        void chatsOfSource(drop.source, panes)
            .then((chats) =>
                withSavedNewChat(
                    planItems(panes, chats, drop.x, drop.y, drop.append),
                ),
            )
            .then((plan) => applyDropPlan(plan, target))
            .catch((caught) => toast.error(errorText(caught)));
    };
    // * The menu item does what a drop with Option/Alt does: the chat joins an even split with what is on screen.
    const openInSplit = (root: string, conversation: number, title: string) => {
        const target = showGrid ? activeGroupRef.current : 'new';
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
            .then((next) => applyDropPlan(next, target))
            .catch((caught) => toast.error(errorText(caught)));
    };
    const groupIndexOf = (conversation: number | null) =>
        conversation === null
            ? -1
            : groupsRef.current.findIndex((panes) =>
                  panes.some((pane) => pane.conversation === conversation),
              );
    const replaceSplitChat = (member: GridMember) => {
        const index = groupIndexOf(member.conversation);

        if (index === -1) {
            return;
        }

        void ide
            .chatNew(member.workspace)
            .then((conversation) => {
                persistGroups(
                    groupsRef.current.map((panes, position) =>
                        position === index
                            ? panes.map((pane) =>
                                  pane.conversation === member.conversation
                                      ? { ...pane, conversation, title: '' }
                                      : pane,
                              )
                            : panes,
                    ),
                    activeGroupRef.current,
                );
                refreshConversations(member.workspace);
            })
            .catch((caught) => toast.error(errorText(caught)));
    };
    const closeSplitPane = (conversation: number) => {
        const index = groupIndexOf(conversation);

        if (index === -1) {
            return;
        }

        const isActive = index === activeGroupRef.current;
        const rest = removePane(groupsRef.current[index], conversation);

        if (rest.length >= 2) {
            saveSplit(rest, index, false);

            return;
        }

        saveSplit([], index, false);

        const [only] = rest;

        if (only !== undefined && isActive && showGrid) {
            openPaneAlone(only);
        } else if (isActive) {
            setSplitOpen(false);
        }
    };
    // * Any other pick in the sidebar leaves the split screen (it stays saved) for the project or chat picked.
    const leaveGrid = () => setSplitOpen(false);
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

        if (showGrid && activeRoot !== null) {
            const root = activeRoot;
            const target =
                grid.find(
                    (member) =>
                        member.workspace === root &&
                        member.conversation === pickedSplitConversation &&
                        !isTabPane(member.conversation),
                ) ??
                grid.find(
                    (member) =>
                        member.workspace === root &&
                        !isTabPane(member.conversation),
                );

            if (target === undefined) {
                if (grid.length >= SPLIT_MAX_PANES) {
                    toast.error(t('chat_split.full'));
                    return;
                }
                void ide
                    .chatNew(root)
                    .then((conversation) => {
                        openInSplit(root, conversation, '');
                        setPickedSplitConversation(conversation);
                    })
                    .catch((caught) => toast.error(errorText(caught)));
                return;
            }
            void ide
                .chatNew(root)
                .then((conversation) => {
                    const current = gridRef.current;
                    if (!current.some((member) => member === target)) {
                        return;
                    }
                    if (
                        current.some(
                            (member) => member.conversation === conversation,
                        )
                    ) {
                        setPickedSplitConversation(conversation);
                        return;
                    }
                    saveSplit(
                        current.map((member) =>
                            member === target
                                ? { ...member, conversation, title: '' }
                                : member,
                        ),
                    );
                    setPickedSplitConversation(conversation);
                })
                .catch((caught) => toast.error(errorText(caught)));

            return;
        }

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
    const splitRootsRef = useRef<string[] | undefined>(undefined);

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
    const gridHas = (pane: number | null) => groupIndexOf(pane) !== -1;
    const paneOfTab = (tab: WorkbenchTab) =>
        tab.kind === 'chat' ? tab.conversation : paneIdOfTab(tab.root, tab.key);
    const activateTab = (tab: WorkbenchTab) => {
        const index = groupIndexOf(paneOfTab(tab));

        if (index !== -1) {
            openGroup(index);
            setActiveTab(tab.root, tab.key);

            return;
        }

        openTabAlone(tab);
    };
    const openGroup = (index = activeGroupRef.current) => {
        closeOverlays();

        if (index !== activeGroupRef.current) {
            persistGroups(groupsRef.current, index);
        }

        setSplitOpen(true);
    };
    const closeGroup = async (index = activeGroupRef.current) => {
        const members = groupsRef.current[index] ?? NO_PANES;
        if (members.length === 0) return;
        const tabs = members.map(tabOfGroupMember);
        if (tabs.some((tab) => tab.kind === 'file')) {
            toast.warning(t('titlebar_tabs.close_group_file_blocked'));
            return;
        }
        const terminals = tabs.filter((tab) => tab.kind === 'terminal');
        if (
            terminals.length > 0 &&
            !(await confirmTab({
                title: t('titlebar_tabs.close_group_confirm_title'),
                description: t(
                    'titlebar_tabs.close_group_confirm_description',
                    { count: terminals.length },
                ),
                action: t('titlebar_tabs.close_group_confirm_action'),
            }))
        )
            return;

        // * The group may have changed while its confirmation dialog was open.
        const currentIndex = groupsRef.current.findIndex(
            (candidate) =>
                candidate.length === members.length &&
                members.every((member) =>
                    candidate.some(
                        (entry) =>
                            entry.conversation === member.conversation &&
                            entry.workspace === member.workspace,
                    ),
                ),
        );
        if (currentIndex === -1) return;
        const wasShown = showGrid && currentIndex === activeGroupRef.current;
        const closedKeys = new Set(
            tabs.map((tab) => `${tab.root}\n${tab.key}`),
        );
        const fallback = stripTabs.find(
            (tab) =>
                !closedKeys.has(`${tab.root}\n${tab.key}`) &&
                groupIndexOf(paneOfTab(tab)) === -1,
        );
        saveSplit([], currentIndex, false);
        for (const tab of tabs) {
            removeTab(tab.root, tab.key);
        }
        if (wasShown) {
            setPickedSplitConversation(null);
            if (groupsRef.current.length > 0) {
                setSplitOpen(true);
            } else if (fallback !== undefined) {
                openTabAlone(fallback);
            } else {
                setSplitOpen(false);
                setHomeVisible(true);
            }
        }
    };
    const dropOnGroup = (index: number, source: SplitDragSource) => {
        const panes = groupsRef.current[index] ?? NO_PANES;

        void chatsOfSource(source, panes)
            .then((chats) =>
                withSavedNewChat(planItems(panes, chats, 0, 0, true)),
            )
            .then((plan) => applyDropPlan(plan, index))
            .catch((caught) => toast.error(errorText(caught)));
    };
    const dropOnTab = (source: SplitDragSource, target: SplitChat) => {
        const panes = [fullPane(target)];

        void chatsOfSource(source, panes)
            .then((chats) =>
                withSavedNewChat(planItems(panes, chats, 0, 0, true)),
            )
            .then((plan) => applyDropPlan(plan, 'new'))
            .catch((caught) => toast.error(errorText(caught)));
    };
    const tabOfGroupMember = (member: GridMember): WorkbenchTab => {
        if (isTabPane(member.conversation)) {
            const tab = tabOfMember(member);

            if (tab !== undefined) {
                return tab;
            }
        }

        return (
            getProjectTabs(member.workspace).chats.find(
                (chat) => chat.conversation === member.conversation,
            ) ?? {
                kind: 'chat',
                key: chatTabKey(member.conversation),
                root: member.workspace,
                conversation: member.conversation,
                title: member.title,
                cli: null,
                model: null,
            }
        );
    };
    const tabGroups = groups.flatMap((panes, index) =>
        panes.length >= 2
            ? [
                  {
                      index,
                      members: panes.flatMap((member) =>
                          isTabPane(member.conversation) &&
                          tabOfMember(member) === undefined
                              ? []
                              : [
                                    {
                                        tab: tabOfGroupMember(member),
                                        tile: member.tile,
                                    },
                                ],
                      ),
                      isShown: showGrid && index === activeGroup,
                  },
              ]
            : [],
    );
    const groupMemberTabs = tabGroups.flatMap((group) => group.members);
    const projectNameOf = (root: string) =>
        projects.find((project) => project.folders[0] === root)?.name ??
        root.split('/').filter(Boolean).pop() ??
        root;
    const newTerminalTab = () => {
        if (activeRoot === null) {
            return;
        }

        addTerminalTab(activeRoot);

        closeOverlays();

        setSplitOpen(false);
    };
    const startNewChatTab = () => {
        if (activeRoot === null) {
            startNewChat();
            return;
        }
        const root = activeRoot;
        void ide
            .chatNew(root)
            .then((conversation) => openChatAlone(root, conversation))
            .catch((caught) => toast.error(errorText(caught)));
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
        if (tab.kind === 'file' && gridHas(paneOfTab(tab))) {
            toast.warning(t('titlebar_tabs.close_group_file_blocked'));
            return;
        }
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
        groups.forEach((panes) =>
            panes.forEach((member) => {
                if (!isTabPane(member.conversation)) {
                    ensureChatTab(
                        member.workspace,
                        member.conversation,
                        member.title,
                    );
                }
            }),
        );
    }, [groups]);

    // * A file picked in the editor is the active tab.
    useEffect(() => {
        if (activeRoot !== null && activeState.activeFile !== null) {
            setActiveTab(activeRoot, fileTabKey(activeState.activeFile));
        }
    }, [activeRoot, activeState.activeFile]);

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
            </div>
            {/* * The tabs of the open project fill the titlebar: chats, terminals and files, then "+". */}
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
                    groups={tabGroups}
                    activeKey={projectTabs.active}
                    gitMarks={projectTabs.gitMarks}
                    onActivate={activateTab}
                    onClose={(tab) => void closeWorkbenchTab(tab)}
                    onPin={pinTab}
                    onMove={(key, before) =>
                        activeRoot !== null && moveTab(activeRoot, key, before)
                    }
                    onNewTerminal={newTerminalTab}
                    onNewChat={startNewChatTab}
                    onOpenPanel={openPanel}
                    onOpenGroup={(index) => openGroup(index)}
                    onCloseGroup={(index) => void closeGroup(index)}
                    onDropOnGroup={dropOnGroup}
                    onDropOnStrip={(source, projectChat) => {
                        if (source.kind === 'project') {
                            const lookup =
                                projectChat ??
                                ide
                                    .chatList(source.root)
                                    .then((conversations) => {
                                        const latest = conversations[0];
                                        return latest === undefined
                                            ? null
                                            : {
                                                  workspace: source.root,
                                                  conversation: latest.id,
                                                  title: latest.title,
                                              };
                                    });
                            void lookup
                                .then(
                                    async (chat) =>
                                        chat ?? {
                                            workspace: source.root,
                                            conversation: await ide.chatNew(
                                                source.root,
                                            ),
                                            title: '',
                                        },
                                )
                                .then((chat) => {
                                    if (
                                        groupIndexOf(chat.conversation) !== -1
                                    ) {
                                        closeSplitPane(chat.conversation);
                                    }
                                    ensureChatTab(
                                        chat.workspace,
                                        chat.conversation,
                                        chat.title,
                                    );
                                    openChatAlone(
                                        chat.workspace,
                                        chat.conversation,
                                    );
                                })
                                .catch((caught) =>
                                    toast.error(errorText(caught)),
                                );
                            return;
                        }
                        const chats =
                            source.kind === 'chat'
                                ? [source.chat]
                                : source.kind === 'tabs'
                                  ? source.chats
                                  : [];

                        const grouped = chats.filter(
                            (chat) => groupIndexOf(chat.conversation) !== -1,
                        );
                        grouped.forEach((chat) =>
                            closeSplitPane(chat.conversation),
                        );
                        if (grouped[0] !== undefined) {
                            openPaneAlone(fullPane(grouped[0]));
                        }
                    }}
                    onDropOnTab={dropOnTab}
                    onUngroup={(tab) => {
                        const pane = paneOfTab(tab);

                        if (pane !== null) {
                            closeSplitPane(pane);
                        }
                    }}
                />
            </div>
            {/* * The empty room between the tabs and the actions keeps the window draggable. */}
            <span
                data-testid="titlebar-drop-space"
                data-tauri-drag-region
                className="min-w-4 flex-1"
            />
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
                        (gitWorkspaceOpen ||
                            (rightTabs.includes('history') &&
                                rightActive === 'history'))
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
                                hideConversations={
                                    gitWorkspaceOpen &&
                                    settingsTab === null &&
                                    !usageOpen
                                }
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
                                currentConversation={
                                    showGrid
                                        ? (grid.find(
                                              (member) =>
                                                  member.conversation ===
                                                  pickedSplitConversation,
                                          )?.conversation ??
                                          grid[0]?.conversation ??
                                          null)
                                        : activeState.conversation
                                }
                                onOpenConversation={(id) => {
                                    setSettingsTab(null);
                                    setUsageOpen(false);
                                    setGitWorkspaceOpen(false);
                                    setHomeVisible(false);
                                    const groupIndex = groupIndexOf(id);
                                    if (groupIndex !== -1) {
                                        openGroup(groupIndex);
                                        setPickedSplitConversation(id);
                                        return;
                                    }
                                    if (showGrid && activeRoot !== null) {
                                        const target =
                                            grid.find(
                                                (member) =>
                                                    member.conversation ===
                                                    pickedSplitConversation,
                                            ) ??
                                            grid.find(
                                                (member) =>
                                                    member.workspace ===
                                                    activeRoot,
                                            ) ??
                                            grid[0];
                                        if (target !== undefined) {
                                            const title =
                                                workspace.conversations.find(
                                                    (conversation) =>
                                                        conversation.id === id,
                                                )?.title ?? '';
                                            saveSplit(
                                                grid.map((member) =>
                                                    member === target
                                                        ? {
                                                              ...member,
                                                              workspace:
                                                                  activeRoot,
                                                              conversation: id,
                                                              title,
                                                          }
                                                        : member,
                                                ),
                                            );
                                            setPickedSplitConversation(id);
                                            return;
                                        }
                                    }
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
                                subagents={activeState.subagents}
                                onOpenSubagent={(id) =>
                                    patchPane(activeKey, { viewSubagent: id })
                                }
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
                                            key={activeGroup}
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

                                                return owner.key.startsWith(
                                                    'file:',
                                                ) ? (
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
                                            onOpenSettings={() =>
                                                setSettingsTab('chat')
                                            }
                                            onShowHistory={() =>
                                                showFileHistory()
                                            }
                                            projects={chatProjects}
                                            onChanged={refreshConversations}
                                            onDropChat={dropOnSplit}
                                            onClosePane={(conversation) => {
                                                const member = grid.find(
                                                    (pane) =>
                                                        pane.conversation ===
                                                        conversation,
                                                );
                                                if (member !== undefined) {
                                                    void closeWorkbenchTab(
                                                        tabOfGroupMember(
                                                            member,
                                                        ),
                                                    );
                                                }
                                            }}
                                            onReplaceChat={replaceSplitChat}
                                            onPickPane={
                                                setPickedSplitConversation
                                            }
                                            pickedConversation={
                                                pickedSplitConversation
                                            }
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
                                        // * A chat or project dropped on the start screen opens it (two drops in a row split the screen).
                                        <SplitDropTarget
                                            testId="home-drop-area"
                                            panes={NO_PANES}
                                            onDrop={dropOnSplit}
                                            className="flex min-h-0 min-w-0 flex-1 flex-col"
                                        >
                                            <HomeScreen
                                                projects={projects}
                                                activeProjectId={
                                                    workspace.activeId
                                                }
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
                                                    setMobileProjectsVisible(
                                                        false,
                                                    );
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
                                                    setMobileProjectsVisible(
                                                        false,
                                                    );
                                                    leaveGrid();
                                                    patchPane(activeKey, {
                                                        picked: {
                                                            id,
                                                            n:
                                                                (activeState
                                                                    .picked
                                                                    ?.n ?? 0) +
                                                                1,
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
                                        {isSingleView &&
                                            activeTab?.kind === 'file' && (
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
                                                isTerminalAlone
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
                                                        phoneOpen={phoneOpen}
                                                        codeDetached={isCodeDetached(
                                                            pane.root,
                                                        )}
                                                        onFocusCodeWindow={() =>
                                                            focusCodeWindow(
                                                                pane.root,
                                                            )
                                                        }
                                                        onNewTerminal={
                                                            newTerminalTab
                                                        }
                                                        onShowTerminal={
                                                            showTerminal
                                                        }
                                                        onOpenSettings={() =>
                                                            setSettingsTab(
                                                                'chat',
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
                                    </SplitDropTarget>
                                )}
                            </>
                        )}
                    </main>
                    {rightTabs.length > 0 &&
                        settingsTab === null &&
                        !usageOpen &&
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
