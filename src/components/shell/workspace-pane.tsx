import {
    Files,
    GitCompareArrows,
    MessageSquare,
    Terminal,
    type LucideIcon,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { CodeViewer } from '@/components/code-viewer';
import type { InlineAnswer } from '@/components/ai-chat/inline-ask';
import { LocalBranchPopover } from '@/components/ai-chat/branch-popover';
import { ChatHeaderActions } from '@/components/shell/chat-header-actions';
import { ChatPanel } from '@/components/shell/chat-panel';
import { useSideChat } from '@/components/shell/chat/use-side-chat';
import { DockLayout } from '@/components/shell/dock-layout';
import type { DockPanel } from '@/components/shell/dock-layout';
import { PanelMenu } from '@/components/shell/panel-menu';
import { RailPopup } from '@/components/shell/rail-popup';
import { SessionRail } from '@/components/shell/session-rail';
import { SideChatDock } from '@/components/shell/side-chat-dock';
import type { ContextUsage } from '@/components/shell/context-panel';
import { Button } from '@/components/ui/button';
import type { Pane, PaneState } from '@/hooks/use-pane-state';
import { ChangesViewerContext } from '@/contexts/changes-viewer-context';
import { usePanelPlacement } from '@/hooks/use-panel-placement';
import { api } from '@/lib/api';
import type { AgentSelection } from '@/lib/ide';
import { cn } from '@/lib/utils';
import { t } from '@/lib/i18n';
import {
    reportGitChanges,
    reportViewerFiles,
    setChatSelection,
    takeRestoreFiles,
} from '@/lib/workbench-tabs';

type MobileWorkspaceTab = 'chat' | 'files' | 'changes' | 'terminal';

// * The viewer's "Hỏi AI về đoạn này" box: the Claude CLI answers about the picked lines, run in the project's folder.
const askAssistant =
    (root: string) =>
    async (
        reference: {
            path: string;
            startLine: number;
            endLine: number;
            text: string;
        },
        question: string,
    ) =>
        (
            await api.post<InlineAnswer>('/ai-chat/inline-ask', {
                root,
                ...reference,
                question,
            })
        ).data;

const noViewerChange = () => undefined;

/** The last two folders of a path, after an ellipsis: "…/developers/project". */
const shortPath = (path: string) => {
    const folders = path.split(/[\\/]/).filter(Boolean);

    return folders.length <= 2 ? path : `…/${folders.slice(-2).join('/')}`;
};

// * Projects whose chat was already shown again in this run.
const REOPENED_CHATS = new Set<string>();

/** The chat and the code viewer of one project. */
export function WorkspacePane({
    pane,
    state,
    active,
    titlebarTarget,
    projects,
    codeDetached,
    onFocusCodeWindow,
    onNewTerminal,
    onShowTerminal,
    onOpenSettings,
    onOpenInVscode,
    onPatch,
    onShowHistory,
    onRefreshConversations,
}: {
    pane: Pane;
    state: PaneState;
    /** The pane of the open project: the only one that accepts the phone's messages. */
    active: boolean;
    /** The global titlebar slot for the active chat's project and workspace controls. */
    titlebarTarget?: HTMLElement;
    projects: { root: string; name: string }[];
    /** The phone-pairing dialog is open (the rail's Remote Control switch follows it). */
    phoneOpen: boolean;
    /** The code side of this project is in a window of its own: the file buttons bring that window forward instead of showing files here. */
    codeDetached: boolean;
    onFocusCodeWindow: () => void;
    /** Opens a new terminal tab (the empty chat's quick action, Cmd/Ctrl+T). */
    onNewTerminal: () => void;
    /** Shows a terminal tab of the project (the narrow layout's Terminal button). */
    onShowTerminal: () => void;
    onOpenSettings: () => void;
    onOpenPhone: () => void;
    onOpenInVscode: () => void;
    onPatch: (key: string, change: Partial<PaneState>) => void;
    /** Opens the history of this file of the project in the right pane. */
    onShowHistory: (path?: string) => void;
    onRefreshConversations: (root: string) => void;
}) {
    // * Kept here, not in the pane state: it follows the pane (which stays mounted) and nothing else needs it.
    const [sideChatOpen, setSideChatOpen] = useState(false);
    const [mobileTab, setMobileTab] = useState<MobileWorkspaceTab>('chat');
    const [isNarrowViewport, setIsNarrowViewport] = useState(false);
    const workspaceLayoutRef = useRef<HTMLDivElement>(null);
    const [workspaceWidth, setWorkspaceWidth] = useState(0);
    const [aiSelection, setAiSelection] = useState<AgentSelection>({
        cli: 'claude',
        model: null,
    });
    const sideChat = useSideChat(pane.root);
    const sideChatPlacement = usePanelPlacement('side-chat', 'bottom');
    // * The session rail: open or not, the context usage the chat reports, a counter bumped when a turn was saved (the rail reads files, branch and pull request again) and the file the rail asked the viewer to open.
    const [railOpen, setRailOpen] = useState(false);
    // * Left of the editor moves the whole file area (tree and editor, with the side chat under them) in front of the main chat.
    const treePlacement = usePanelPlacement('file-tree', 'left');
    const [railContext, setRailContext] = useState<ContextUsage | null>(null);
    const [railRefresh, setRailRefresh] = useState(0);
    const [openRequest, setOpenRequest] = useState<{
        repo: string;
        path: string;
        id: number;
    } | null>(null);
    // * Bumped by the card of changed files in the chat: the viewer then switches to its Changes view.
    const [changesRequest, setChangesRequest] = useState(0);
    // * A plan picked in the Plans tab opens in the viewer, like a file the rail asked for.
    const [seenOpenFile, setSeenOpenFile] = useState(state.openFile);

    if (state.openFile !== seenOpenFile) {
        setSeenOpenFile(state.openFile);

        if (state.openFile !== null) {
            const { path } = state.openFile;

            setOpenRequest((current) => ({
                repo: `local:${pane.root}`,
                path,
                id: (current?.id ?? 0) + 1,
            }));
        }
    }

    // * The whole file area (tree and editor) is folded away: it stays mounted, so its tabs and unsaved edits come back as they were.
    // * The code side in a window of its own counts as hidden here, whatever the stored flag says.
    const filesHidden = state.filesHidden || codeDetached;
    // * The tree is closed from its own header: no strip is left for it, the file button (or Cmd/Ctrl+Shift+Y) opens it again.
    const [treeClosed, setTreeClosed] = useState(false);
    const changesViewer = {
        open: () => {
            if (codeDetached) {
                onFocusCodeWindow();

                return;
            }

            setChangesRequest((count) => count + 1);

            if (filesHidden) {
                onPatch(pane.key, { filesHidden: false });
            }
        },
    };
    const sendReviewNote = (path: string, note: string) => {
        if (!active) {
            return;
        }

        onPatch(pane.key, {
            sendPrompt: {
                text: `[Internal review note for the current session]\nFile: ${path}\nNote: ${note}\n\nTreat this as feedback for the current Codexis session. It is not a GitHub or pull request comment.`,
                n: (state.sendPrompt?.n ?? 0) + 1,
            },
        });
    };
    useEffect(() => {
        const media = window.matchMedia('(max-width: 900px)');
        const updateViewport = () => setIsNarrowViewport(media.matches);

        updateViewport();
        media.addEventListener('change', updateViewport);

        return () => media.removeEventListener('change', updateViewport);
    }, []);

    useEffect(() => {
        const element = workspaceLayoutRef.current;

        if (element === null) {
            return;
        }

        const observer = new ResizeObserver(([entry]) => {
            const nextWidth = Math.floor(entry.contentRect.width);

            setWorkspaceWidth((currentWidth) =>
                currentWidth === nextWidth ? currentWidth : nextWidth,
            );
        });

        observer.observe(element);

        return () => observer.disconnect();
    }, []);

    const selectMobileTab = (tab: MobileWorkspaceTab) => {
        setMobileTab(tab);

        if (tab === 'chat') {
            onPatch(pane.key, { chatCollapsed: false });
        } else if (tab === 'files') {
            if (codeDetached) {
                onFocusCodeWindow();
            } else if (state.filesHidden) {
                onPatch(pane.key, { filesHidden: false });
            }
        } else if (tab === 'changes') {
            changesViewer.open();
        } else if (codeDetached) {
            onFocusCodeWindow();
        } else {
            onShowTerminal();
        }
    };

    // * Requests from the titlebar "+" menu: the Changes view, the side chat.
    // * An effect, not during render: opening the Changes view also tells the app to show the files.
    const seenChangesShown = useRef(state.changesShown);

    useEffect(() => {
        if (state.changesShown !== seenChangesShown.current) {
            seenChangesShown.current = state.changesShown;
            changesViewer.open();
        }
    });

    const [seenSideChatShown, setSeenSideChatShown] = useState(
        state.sideChatShown,
    );

    if (state.sideChatShown !== seenSideChatShown) {
        setSeenSideChatShown(state.sideChatShown);
        setSideChatOpen(true);
    }

    // * The titlebar strip lists the viewer's open files and marks them by git status; the chat's tab names its AI and model.
    const reportFiles = useCallback(
        (tabs: string[], preview: string | null) =>
            reportViewerFiles(pane.root, tabs, preview),
        [pane.root],
    );
    const reportChanges = useCallback(
        (files: { path: string; status: string; added: number | null }[]) =>
            reportGitChanges(pane.root, files),
        [pane.root],
    );
    const restoreTabs = useCallback(
        () => takeRestoreFiles(pane.root),
        [pane.root],
    );

    useEffect(() => {
        setChatSelection(
            pane.root,
            state.conversation,
            aiSelection.cli,
            aiSelection.model,
        );
    }, [pane.root, state.conversation, aiSelection]);

    const toggleRail = () => setRailOpen((open) => !open);
    // * Alone: no file shown and the main chat folded away, so the side chat takes the whole area; any panel coming back puts it in its column again.
    const sideChatAlone =
        sideChatOpen && !state.editorVisible && state.chatCollapsed;
    const isChatCollapsed =
        state.chatCollapsed &&
        !filesHidden &&
        (state.editorVisible || sideChatOpen);
    // * The chat is shown again when the app starts: a chat folded away in an earlier run (squeezed out by a wide file) must not stay gone. Once per project and run, so a chat folded on purpose stays folded afterwards.
    useEffect(() => {
        if (REOPENED_CHATS.has(pane.key)) {
            return;
        }

        REOPENED_CHATS.add(pane.key);

        if (state.chatCollapsed) {
            onPatch(pane.key, { chatCollapsed: false });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps -- only on the first mount of a project
    }, []);

    // * Cmd/Ctrl+; opens and closes the side chat of the open project.
    useEffect(() => {
        if (!active) {
            return;
        }

        const onKey = (event: KeyboardEvent) => {
            if (
                (event.metaKey || event.ctrlKey) &&
                !event.shiftKey &&
                !event.altKey &&
                event.key === ';'
            ) {
                event.preventDefault();
                setSideChatOpen((open) => !open);
            }
        };

        window.addEventListener('keydown', onKey);

        return () => window.removeEventListener('keydown', onKey);
    }, [active]);

    const placementMenu = (
        placement: ReturnType<typeof usePanelPlacement>,
        floatable = false,
    ) => (
        <PanelMenu
            placement={placement.placement}
            dockedPlacement={placement.dockedPlacement}
            floatable={floatable}
            onPlacementChange={placement.setPlacement}
        />
    );

    // * The session rail is a popup over the main chat, above the row under the message box.
    const railPopup =
        active && railOpen ? (
            <RailPopup onClose={() => setRailOpen(false)}>
                <SessionRail
                    root={pane.root}
                    projectName={pane.name}
                    conversation={state.conversation}
                    context={railContext}
                    refreshKey={railRefresh}
                    placementMenu={null}
                    onOpenSettings={onOpenSettings}
                    onOpenFile={(path) => {
                        if (state.filesHidden) {
                            onPatch(pane.key, { filesHidden: false });
                        }

                        setOpenRequest((current) => ({
                            repo: `local:${pane.root}`,
                            path,
                            id: (current?.id ?? 0) + 1,
                        }));
                    }}
                    onShowHistory={() => onShowHistory()}
                    onClearContext={() => {
                        // * A new chat starts without the history, so the old context is no longer sent; the old chat stays in the list.
                        onPatch(pane.key, {
                            newChat: state.newChat + 1,
                            chatCollapsed: false,
                        });
                        setRailOpen(false);
                    }}
                    onClose={() => setRailOpen(false)}
                />
            </RailPopup>
        ) : null;

    const dockPanels: DockPanel[] = [
        {
            id: 'side-chat',
            // * Alone: the side chat takes the whole area, whatever edge it was set to.
            placement: sideChatAlone ? 'fill' : sideChatPlacement.placement,
            open: sideChatOpen,
            // * Default: under the file area (editor and tree), about 40% of the window height, never under the main chat.
            underTrailing: true,
            size: Math.round(window.innerHeight * 0.4),
            content: (
                <SideChatDock
                    chat={sideChat}
                    projectName={pane.name}
                    open={sideChatOpen}
                    placementMenu={placementMenu(sideChatPlacement, true)}
                    floating={sideChatPlacement.placement === 'float'}
                    onFloat={() => sideChatPlacement.setPlacement('float')}
                    onDock={() =>
                        sideChatPlacement.setPlacement(
                            sideChatPlacement.dockedPlacement,
                        )
                    }
                    alone={sideChatAlone}
                    onClose={() => setSideChatOpen(false)}
                    onOpenChat={
                        sideChatAlone
                            ? () => onPatch(pane.key, { chatCollapsed: false })
                            : undefined
                    }
                />
            ),
        },
    ];

    // * The branch and the folder sit in the file tree's toolbar, next to its tools; the folder gives way first.
    const treeToolbarInfo = (
        <>
            <LocalBranchPopover root={pane.root} />
            <span
                data-testid="tree-project-path"
                className="min-w-0 truncate text-xs text-muted-foreground"
                title={pane.root}
            >
                {shortPath(pane.root)}
            </span>
        </>
    );

    return (
        <div
            ref={workspaceLayoutRef}
            className="relative flex min-h-0 min-w-0 flex-1 flex-col"
        >
            <nav
                aria-label={t('workspace_pane.mobile_navigation')}
                className="flex shrink-0 gap-1 overflow-x-auto border-b border-sidebar-border bg-sidebar/70 p-1 min-[601px]:h-9 min-[901px]:hidden"
            >
                {(
                    [
                        {
                            id: 'chat',
                            icon: MessageSquare,
                            label: t('workspace_pane.mobile_chat'),
                        },
                        {
                            id: 'files',
                            icon: Files,
                            label: t('workspace_pane.mobile_files'),
                        },
                        {
                            id: 'changes',
                            icon: GitCompareArrows,
                            label: t('workspace_pane.mobile_changes'),
                        },
                        {
                            id: 'terminal',
                            icon: Terminal,
                            label: t('workspace_pane.mobile_terminal'),
                        },
                    ] satisfies {
                        id: MobileWorkspaceTab;
                        icon: LucideIcon;
                        label: string;
                    }[]
                ).map((tab) => (
                    <button
                        key={tab.id}
                        type="button"
                        aria-pressed={mobileTab === tab.id}
                        onClick={() => selectMobileTab(tab.id)}
                        className={cn(
                            'flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring min-[601px]:min-h-7',
                            mobileTab === tab.id &&
                                'bg-accent text-accent-foreground',
                        )}
                    >
                        <tab.icon
                            aria-hidden="true"
                            className="size-4 shrink-0"
                        />
                        <span className="truncate">{tab.label}</span>
                    </button>
                ))}
            </nav>
            <DockLayout
                panels={dockPanels}
                // * The file and change columns have their own width (dragged) and the chat takes the rest; with the chat folded away they take it all.
                trailingGrows={
                    state.editorVisible && state.chatCollapsed && !filesHidden
                }
                trailingHidden={
                    filesHidden || (isNarrowViewport && mobileTab === 'chat')
                }
                trailingEmpty={!state.editorVisible && treeClosed}
                trailingFirst={treePlacement.placement === 'left'}
                trailing={
                    <div
                        className={cn(
                            'flex min-h-0 min-w-0 flex-1 ring-1 ring-inset ring-border',
                            isNarrowViewport &&
                                mobileTab === 'terminal' &&
                                'hidden',
                        )}
                    >
                        <CodeViewer
                            alwaysShowEditor
                            widthBudget={workspaceWidth || undefined}
                            treeClosed={treeClosed}
                            onTreeClosedChange={setTreeClosed}
                            chatCollapsed={state.chatCollapsed}
                            active={active}
                            treePlacement={treePlacement}
                            // * The app titlebar sits above the pane, so the native window buttons never cover the tree.
                            hasWindowButtons={false}
                            treeToolbarInfo={treeToolbarInfo}
                            tabsEnd={
                                state.chatCollapsed ? (
                                    <>
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon-sm"
                                            aria-label={t(
                                                'workspace_pane.open_chat_panel',
                                            )}
                                            title={t(
                                                'workspace_pane.open_chat_panel',
                                            )}
                                            onClick={() =>
                                                onPatch(pane.key, {
                                                    chatCollapsed: false,
                                                })
                                            }
                                            className="text-muted-foreground"
                                        >
                                            <MessageSquare
                                                aria-hidden="true"
                                                className="size-5"
                                            />
                                        </Button>
                                    </>
                                ) : undefined
                            }
                            onAttachFile={(path) =>
                                onPatch(pane.key, {
                                    attachFile: {
                                        path,
                                        n: (state.attachFile?.n ?? 0) + 1,
                                    },
                                })
                            }
                            openRequest={openRequest}
                            changesRequest={changesRequest}
                            repo={`local:${pane.root}`}
                            repos={[`local:${pane.root}`]}
                            onViewRepo={noViewerChange}
                            changes={[]}
                            assistant={{ name: 'Codexis' }}
                            aiSelection={aiSelection}
                            onInlineAsk={askAssistant(pane.root)}
                            onShowHistory={onShowHistory}
                            onSendReviewNote={sendReviewNote}
                            onActiveFile={(file) =>
                                onPatch(pane.key, { activeFile: file })
                            }
                            // * With no editor, the chat is shown despite a stored collapsed flag; opening a file must keep that visible layout.
                            onFilesReport={reportFiles}
                            onGitChanges={reportChanges}
                            closeRequest={state.closeFile}
                            pinRequest={state.pinFile}
                            revealRequest={state.revealFolder}
                            restoreTabs={restoreTabs}
                            onEditorVisible={(visible) =>
                                onPatch(pane.key, {
                                    editorVisible: visible,
                                    ...(visible &&
                                    state.chatCollapsed &&
                                    !isChatCollapsed
                                        ? { chatCollapsed: false }
                                        : {}),
                                })
                            }
                        />
                    </div>
                }
            >
                <div
                    className={cn(
                        'flex min-h-0 min-w-0 flex-1 ring-1 ring-inset ring-border',
                        isNarrowViewport && mobileTab !== 'chat' && 'hidden',
                    )}
                >
                    <ChangesViewerContext.Provider value={changesViewer}>
                        <ChatPanel
                            root={pane.root}
                            onOpenTerminal={onNewTerminal}
                            headerPortalTarget={
                                active ? titlebarTarget : undefined
                            }
                            acceptsRemote={active}
                            projects={projects}
                            onSelectionChange={setAiSelection}
                            fill
                            headerActions={
                                <ChatHeaderActions
                                    onOpenInVscode={onOpenInVscode}
                                    railOpen={railOpen}
                                    onToggleRail={toggleRail}
                                    contextUsage={railContext}
                                />
                            }
                            canCollapse={!filesHidden}
                            onTooNarrow={() =>
                                onPatch(pane.key, { chatCollapsed: true })
                            }
                            attachFile={state.attachFile}
                            sendRequest={state.sendPrompt}
                            selectedFile={state.activeFile}
                            viewSubagent={state.viewSubagent}
                            onLeaveSubagent={() =>
                                onPatch(pane.key, { viewSubagent: null })
                            }
                            popup={railPopup}
                            onOpenRail={toggleRail}
                            collapsed={isChatCollapsed}
                            newChat={state.newChat}
                            openConversation={state.picked}
                            onConversation={(id) => {
                                onPatch(pane.key, { conversation: id });
                                onRefreshConversations(pane.root);
                            }}
                            onChanged={() => {
                                onRefreshConversations(pane.root);
                                setRailRefresh((count) => count + 1);
                            }}
                            onContext={setRailContext}
                            onRunningPrompts={(runningPrompts) =>
                                onPatch(pane.key, { runningPrompts })
                            }
                            onSubagents={(subagents) =>
                                onPatch(pane.key, { subagents })
                            }
                        />
                    </ChangesViewerContext.Provider>
                </div>
            </DockLayout>
        </div>
    );
}
