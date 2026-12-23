import {
    Folder,
    GripVertical,
    PanelLeftOpen,
    PanelRightOpen,
    X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { CodeViewer } from '@/components/code-viewer';
import { ResizeHandle } from '@/components/ai-chat/resize-handle';
import { LocalBranchPopover } from '@/components/ai-chat/branch-popover';
import { ChatHeaderActions } from '@/components/shell/chat-header-actions';
import type { ContextUsage } from '@/components/shell/context-panel';
import { RailPopup } from '@/components/shell/rail-popup';
import { SessionRail } from '@/components/shell/session-rail';
import { ChatPanel } from '@/components/shell/chat-panel';
import { OPEN_PROJECT_WINDOW_EVENT } from '@/lib/project-window';
import { SplitDropTarget } from '@/components/shell/split-drop-target';
import { SplitGutters } from '@/components/shell/split-gutters';
import { askAssistant } from '@/components/shell/workspace-pane';
import type { SplitDrop } from '@/components/shell/split-drop-target';
import { Button } from '@/components/ui/button';
import { usePanelPlacement } from '@/hooks/use-panel-placement';
import { useResizableWidth } from '@/hooks/use-resizable-width';
import type { AgentSelection, GridMember } from '@/lib/ide';
import { t } from '@/lib/i18n';
import { beginSplitDrag } from '@/lib/split-drag';
import {
    SPLIT_COLUMNS,
    SPLIT_ROWS,
    evenTracks,
    tilingKey,
    tracksTemplate,
} from '@/lib/split-layout';
import type { SplitTracks } from '@/lib/split-layout';
import {
    isTabPane,
    reportViewerFiles,
    setChatSelection,
    tabOfPane,
    takeRestoreFiles,
    viewerFilesOf,
} from '@/lib/workbench-tabs';
import { cn } from '@/lib/utils';

const ignore = () => undefined;
const CHAT_CELL_MIN_WIDTH = 288;
const FILES_MIN_WIDTH = 320;
const NARROW_FILES_MIN_WIDTH = 120;
const NARROW_CHAT_SHARE = 0.6;
const CHAT_PANE_MIN_HEIGHT = 160;
const CHAT_PANE_KEYBOARD_STEP = 16;

const GRID_TREE = { isOpen: false };

const GRID_TRACKS: { tiling: string; tracks: SplitTracks } = {
    tiling: '',
    tracks: evenTracks(),
};

const NO_CHANGES: never[] = [];

const folderName = (root: string) =>
    root.split('/').filter(Boolean).pop() ?? root;

function lockPaneResize() {
    window.getSelection()?.removeAllRanges();
    document.body.style.userSelect = 'none';
    document.body.style.setProperty('-webkit-user-select', 'none');
    document.body.style.cursor = 'row-resize';
}

function unlockPaneResize() {
    document.body.style.userSelect = '';
    document.body.style.removeProperty('-webkit-user-select');
    document.body.style.cursor = '';
}

export function ChatGrid({
    members,
    projects,
    codeDetachedRoots = [],
    onOpenInVscode,
    onNewTerminal,
    filesRequest = 0,
    changesShown = 0,
    renderTabPane,
    onOpenSettings,
    onShowHistory,
    onChanged,
    onDropChat,
    onClosePane,
    onReplaceChat,
    onPickPane,
    pickedConversation,
}: {
    members: GridMember[];
    projects: { root: string; name: string }[];
    codeDetachedRoots?: string[];
    onOpenInVscode?: (root: string) => void;
    onNewTerminal?: () => void;
    filesRequest?: number;
    changesShown?: number;
    renderTabPane: (member: GridMember) => ReactNode;
    onOpenSettings?: () => void;
    onShowHistory?: () => void;
    onChanged: (root: string) => void;
    onDropChat: (drop: SplitDrop) => void;
    onClosePane: (conversation: number) => void;
    onReplaceChat: (member: GridMember) => void;
    onPickPane: (conversation: number) => void;
    pickedConversation: number | null;
}) {
    const [chatSelections, setChatSelections] = useState<
        Record<number, AgentSelection>
    >({});
    const [pickedId, setPickedId] = useState<number | null>(null);
    const [attach, setAttach] = useState<{ path: string; n: number } | null>(
        null,
    );
    const [contexts, setContexts] = useState<
        Record<number, ContextUsage | null>
    >({});
    // * Keyed by conversation: another pane's toggle picks that pane on pointer down, before its click.
    const [railConversation, setRailConversation] = useState<number | null>(
        null,
    );
    const [railRefresh, setRailRefresh] = useState(0);
    const [openRequest, setOpenRequest] = useState<{
        repo: string;
        path: string;
        id: number;
    } | null>(null);
    const [changesRequest, setChangesRequest] = useState(0);
    const openChanges = () => setChangesRequest((request) => request + 1);
    const [seenChangesShown, setSeenChangesShown] = useState(changesShown);

    if (changesShown !== seenChangesShown) {
        setSeenChangesShown(changesShown);
        setChangesRequest((request) => request + 1);
    }
    const toggleRailOf = (conversation: number) => {
        setPickedId(conversation);
        setRailConversation((current) =>
            current === conversation ? null : conversation,
        );
    };
    const closeRail = () => setRailConversation(null);

    if (
        railConversation !== null &&
        !members.some((member) => member.conversation === railConversation)
    ) {
        setRailConversation(null);
    }
    const projectNames = useMemo(() => {
        const names = new Map<string, string>();

        for (const project of projects) {
            if (!names.has(project.root)) {
                names.set(project.root, project.name);
            }
        }

        return names;
    }, [projects]);
    const nameOf = (root: string) => projectNames.get(root) ?? folderName(root);
    const treePlacement = usePanelPlacement('file-tree', 'left');
    const tiling = tilingKey(members);
    const [trackSizes, setTrackSizes] = useState(() =>
        GRID_TRACKS.tiling === tiling
            ? GRID_TRACKS
            : { tiling, tracks: evenTracks() },
    );

    if (trackSizes.tiling !== tiling) {
        setTrackSizes({ tiling, tracks: evenTracks() });
    }

    const tracks = trackSizes.tracks;
    const changeTracks = (next: SplitTracks) => {
        GRID_TRACKS.tiling = tiling;
        GRID_TRACKS.tracks = next;
        setTrackSizes({ tiling, tracks: next });
    };
    const gridStyle = useMemo(
        () => ({
            gridTemplateColumns: tracksTemplate(tracks.columns),
            gridTemplateRows: tracksTemplate(tracks.rows),
        }),
        [tracks],
    );
    const [isTreeOpen, setIsTreeOpen] = useState(() => GRID_TREE.isOpen);
    const treeClosed = !isTreeOpen;
    const setTreeClosed = (next: boolean | ((closed: boolean) => boolean)) => {
        const closed = typeof next === 'function' ? next(treeClosed) : next;

        GRID_TREE.isOpen = !closed;
        setIsTreeOpen(!closed);
    };
    const [editorOpen, setEditorVisible] = useState(false);
    const filesOnLeft = treePlacement.placement === 'left';
    const seenFilesRequest = useRef(filesRequest);

    useEffect(() => {
        if (filesRequest !== seenFilesRequest.current) {
            seenFilesRequest.current = filesRequest;
            setTreeClosed((closed) => !closed);
        }
    });
    const gridArea = useRef<HTMLDivElement>(null);
    const [areaWidth, setAreaWidth] = useState(Infinity);
    const [areaHeight, setAreaHeight] = useState(() => window.innerHeight);
    const [paneHeights, setPaneHeights] = useState<Record<number, number>>({});
    const paneHeightDrag = useRef<{
        conversation: number;
        pointerId: number;
        startY: number;
        startHeight: number;
        maxHeight: number;
        latestHeight: number;
        panel: HTMLElement;
        handle: HTMLElement;
    } | null>(null);

    useEffect(() => {
        const element = gridArea.current;

        if (element === null) {
            return;
        }

        const observer = new ResizeObserver(() => {
            setAreaWidth(element.clientWidth);
            setAreaHeight(element.clientHeight);
        });

        observer.observe(element);

        return () => observer.disconnect();
    }, []);

    const finishPaneHeightResize = (pointerId: number) => {
        const current = paneHeightDrag.current;

        if (current === null || current.pointerId !== pointerId) {
            return;
        }

        paneHeightDrag.current = null;
        current.panel.style.height = `${current.latestHeight}px`;
        current.panel.style.alignSelf = 'start';
        setPaneHeights((heights) => ({
            ...heights,
            [current.conversation]: current.latestHeight,
        }));
        current.handle.removeAttribute('data-dragging');
        unlockPaneResize();

        if (current.handle.hasPointerCapture(pointerId)) {
            current.handle.releasePointerCapture(pointerId);
        }

        current.handle.blur();
    };

    useEffect(
        () => () => {
            const current = paneHeightDrag.current;

            if (current !== null) {
                paneHeightDrag.current = null;
                unlockPaneResize();
            }
        },
        [],
    );

    const beginPaneHeightResize = (
        event: ReactPointerEvent<HTMLElement>,
        conversation: number,
    ) => {
        const panel = event.currentTarget.parentElement;

        if (event.button !== 0 || panel === null) {
            return;
        }

        event.preventDefault();
        event.stopPropagation();
        event.currentTarget.setPointerCapture(event.pointerId);

        const startHeight = panel.getBoundingClientRect().height;
        const maxHeight = Math.max(CHAT_PANE_MIN_HEIGHT, areaHeight);

        paneHeightDrag.current = {
            conversation,
            pointerId: event.pointerId,
            startY: event.clientY,
            startHeight,
            maxHeight,
            latestHeight: startHeight,
            panel,
            handle: event.currentTarget,
        };
        event.currentTarget.dataset.dragging = 'true';
        lockPaneResize();
    };

    const movePaneHeightResize = (event: ReactPointerEvent<HTMLElement>) => {
        const current = paneHeightDrag.current;

        if (current === null || current.pointerId !== event.pointerId) {
            return;
        }

        const next = Math.min(
            current.maxHeight,
            Math.max(
                CHAT_PANE_MIN_HEIGHT,
                current.startHeight + event.clientY - current.startY,
            ),
        );

        current.latestHeight = next;
        current.panel.style.height = `${next}px`;
        current.panel.style.alignSelf = 'start';
        current.handle.setAttribute('aria-valuenow', String(Math.round(next)));
    };
    const filesColumn = useRef<HTMLDivElement>(null);
    const chatColumns = Math.max(
        1,
        ...members.map((member) => SPLIT_COLUMNS / member.tile.columnSpan),
    );
    // * Reserve the full chat minimum when it fits. On a narrow window keep
    // at least 60% for the chats and let the file panel shrink below 320px.
    const chatReserve = Math.min(
        chatColumns * CHAT_CELL_MIN_WIDTH,
        areaWidth * NARROW_CHAT_SHARE,
    );
    const filesRoom = Math.max(0, Math.floor(areaWidth - chatReserve));
    const minFilesWidth =
        filesRoom >= FILES_MIN_WIDTH
            ? FILES_MIN_WIDTH
            : Math.min(
                  filesRoom,
                  Math.max(NARROW_FILES_MIN_WIDTH, Math.floor(areaWidth * 0.2)),
              );
    const filesWidth = useResizableWidth(
        'ide.width.grid-files',
        720,
        minFilesWidth,
        () => filesRoom,
        'x',
        filesOnLeft ? 'trailing' : 'leading',
    );
    const key = members
        .map((member) => `${member.workspace}:${member.conversation}`)
        .sort()
        .join(',');
    // * Stable objects: a new one would make a chat reload its conversation.
    const [openedState, setOpenedState] = useState<{
        key: string;
        entries: Map<number, { id: number; n: number }>;
    }>({ key: '', entries: new Map() });
    let opened = openedState.entries;
    if (openedState.key !== key) {
        const next = new Map<number, { id: number; n: number }>();
        for (const member of members) {
            next.set(
                member.conversation,
                openedState.entries.get(member.conversation) ?? {
                    id: member.conversation,
                    n: 1,
                },
            );
        }
        opened = next;
        setOpenedState({ key, entries: next });
    }
    const picked =
        members.find((member) => member.conversation === pickedConversation) ??
        members.find((member) => member.conversation === pickedId) ??
        members.find((member) => !isTabPane(member.conversation)) ??
        members[0];
    const viewerRoot = picked?.workspace;
    const restoredRoot = useRef<string | undefined>(undefined);
    const reportViewerTabs = useCallback(
        (tabs: string[], preview: string | null) => {
            if (viewerRoot === undefined) {
                return;
            }

            if (tabs.length === 0 && restoredRoot.current !== viewerRoot) {
                return;
            }

            reportViewerFiles(viewerRoot, tabs, preview);
        },
        [viewerRoot],
    );
    const restoreViewerTabs = useCallback(() => {
        if (viewerRoot === undefined) {
            return [];
        }

        restoredRoot.current = viewerRoot;

        const saved = takeRestoreFiles(viewerRoot);

        return saved.length > 0 ? saved : viewerFilesOf(viewerRoot);
    }, [viewerRoot]);
    const codeDetached =
        picked !== undefined && codeDetachedRoots.includes(picked.workspace);
    const editorVisible = editorOpen && !codeDetached;
    const shownFilesWidth = Math.min(filesWidth.width, filesRoom);

    const openTreeButton = (Icon: typeof PanelRightOpen) => (
        <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t('tree_panel.open')}
            title={t('tree_panel.open')}
            onClick={() => setTreeClosed(false)}
            className="shrink-0 text-muted-foreground"
        >
            <Icon aria-hidden="true" />
        </Button>
    );

    return (
        <div
            data-testid="chat-grid"
            className="flex min-h-0 min-w-0 flex-1 flex-col"
        >
            <div
                ref={gridArea}
                className="relative flex min-h-0 min-w-0 flex-1"
            >
                <div
                    style={
                        editorVisible
                            ? filesOnLeft
                                ? { paddingLeft: shownFilesWidth }
                                : { paddingRight: shownFilesWidth }
                            : undefined
                    }
                    className="relative flex min-h-0 min-w-0 max-w-full flex-1"
                >
                    <SplitDropTarget
                        testId="chat-split"
                        panes={members}
                        onDrop={onDropChat}
                        tracks={tracks}
                        style={gridStyle}
                        className="grid min-h-0 min-w-0 flex-1 gap-px overflow-hidden bg-border"
                    >
                        {members.map((member) => {
                            const { tile } = member;
                            const isTopLeft =
                                tile.column === 0 && tile.row === 0;
                            const isTopRight =
                                tile.row === 0 &&
                                tile.column + tile.columnSpan === SPLIT_COLUMNS;
                            const title =
                                member.title || t('sidebar.conversation');
                            const isTab = isTabPane(member.conversation);
                            const projectName = nameOf(member.workspace);
                            const owner = tabOfPane(member.conversation);
                            const detail =
                                owner !== null && owner.key.startsWith('file:')
                                    ? owner.key.slice('file:'.length)
                                    : member.title;

                            return (
                                <section
                                    key={member.conversation}
                                    data-testid="chat-split-pane"
                                    data-conversation={member.conversation}
                                    data-tile={`${tile.column},${tile.row},${tile.columnSpan},${tile.rowSpan}`}
                                    aria-label={title}
                                    style={{
                                        gridColumn: `${tile.column + 1} / span ${tile.columnSpan}`,
                                        gridRow: `${tile.row + 1} / span ${tile.rowSpan}`,
                                        ...(tile.rowSpan !== SPLIT_ROWS ||
                                        paneHeights[member.conversation] ===
                                            undefined
                                            ? {}
                                            : {
                                                  height: `${paneHeights[member.conversation]}px`,
                                                  alignSelf: 'start',
                                              }),
                                    }}
                                    onPointerDownCapture={() => {
                                        setPickedId(member.conversation);
                                        onPickPane(member.conversation);
                                    }}
                                    className={cn(
                                        'flex min-h-0 min-w-0 flex-col overflow-hidden bg-background ring-1 ring-inset ring-border transition-shadow duration-150 ease-out motion-reduce:transition-none',
                                        member.conversation ===
                                            picked?.conversation &&
                                            members.length > 1 &&
                                            'ring-primary/30',
                                    )}
                                >
                                    {members.length > 1 &&
                                        tile.rowSpan === SPLIT_ROWS && (
                                            <ResizeHandle
                                                label={t(
                                                    'chat_split.resize_rows',
                                                )}
                                                horizontal
                                                role="separator"
                                                aria-orientation="horizontal"
                                                aria-valuenow={Math.round(
                                                    paneHeights[
                                                        member.conversation
                                                    ] ?? areaHeight,
                                                )}
                                                aria-valuemin={
                                                    CHAT_PANE_MIN_HEIGHT
                                                }
                                                aria-valuemax={Math.round(
                                                    Math.max(
                                                        CHAT_PANE_MIN_HEIGHT,
                                                        areaHeight,
                                                    ),
                                                )}
                                                tabIndex={0}
                                                className="top-auto bottom-0 z-20 h-2 translate-y-1/2 cursor-row-resize"
                                                onPointerDown={(event) =>
                                                    beginPaneHeightResize(
                                                        event,
                                                        member.conversation,
                                                    )
                                                }
                                                onPointerMove={
                                                    movePaneHeightResize
                                                }
                                                onPointerUp={(event) =>
                                                    finishPaneHeightResize(
                                                        event.pointerId,
                                                    )
                                                }
                                                onPointerCancel={(event) =>
                                                    finishPaneHeightResize(
                                                        event.pointerId,
                                                    )
                                                }
                                                onLostPointerCapture={(event) =>
                                                    finishPaneHeightResize(
                                                        event.pointerId,
                                                    )
                                                }
                                                onMouseDown={(event) =>
                                                    event.preventDefault()
                                                }
                                                onKeyDown={(event) => {
                                                    const delta =
                                                        event.key ===
                                                        'ArrowDown'
                                                            ? CHAT_PANE_KEYBOARD_STEP
                                                            : event.key ===
                                                                'ArrowUp'
                                                              ? -CHAT_PANE_KEYBOARD_STEP
                                                              : 0;

                                                    if (delta === 0) {
                                                        return;
                                                    }

                                                    event.preventDefault();
                                                    const panel =
                                                        event.currentTarget
                                                            .parentElement;

                                                    if (panel === null) {
                                                        return;
                                                    }

                                                    const next = Math.min(
                                                        Math.max(
                                                            CHAT_PANE_MIN_HEIGHT,
                                                            areaHeight,
                                                        ),
                                                        Math.max(
                                                            CHAT_PANE_MIN_HEIGHT,
                                                            (paneHeights[
                                                                member
                                                                    .conversation
                                                            ] ??
                                                                panel.getBoundingClientRect()
                                                                    .height) +
                                                                delta,
                                                        ),
                                                    );

                                                    setPaneHeights(
                                                        (heights) => ({
                                                            ...heights,
                                                            [member.conversation]:
                                                                next,
                                                        }),
                                                    );
                                                }}
                                            />
                                        )}
                                    <div
                                        onPointerDown={(event) =>
                                            beginSplitDrag(event, {
                                                kind: 'chat',
                                                chat: {
                                                    workspace: member.workspace,
                                                    conversation:
                                                        member.conversation,
                                                    title: member.title,
                                                },
                                            })
                                        }
                                        data-testid="chat-split-pane-header"
                                        className="flex h-9 shrink-0 cursor-grab items-center gap-1 border-b border-sidebar-border bg-sidebar/40 px-2 select-none active:cursor-grabbing"
                                    >
                                        {isTopLeft &&
                                            treeClosed &&
                                            filesOnLeft &&
                                            openTreeButton(PanelLeftOpen)}
                                        <GripVertical
                                            aria-hidden="true"
                                            className="size-3.5 shrink-0 text-muted-foreground"
                                        />
                                        <span
                                            data-testid="chat-split-pane-title"
                                            title={`${member.workspace}${detail === '' ? '' : ` · ${detail}`} · ${t('chat_split.drag_pane')}`}
                                            className="flex min-w-0 flex-1 items-center gap-1 text-xs"
                                        >
                                            <Folder
                                                aria-hidden="true"
                                                className="size-3.5 shrink-0 text-muted-foreground"
                                            />
                                            <span className="min-w-8 truncate font-medium text-foreground">
                                                {projectName}
                                            </span>
                                            {detail !== '' && (
                                                <>
                                                    <span
                                                        aria-hidden="true"
                                                        className="shrink-0 text-muted-foreground"
                                                    >
                                                        ·
                                                    </span>
                                                    <span className="min-w-0 shrink-[100] truncate text-muted-foreground">
                                                        {detail}
                                                    </span>
                                                </>
                                            )}
                                        </span>
                                        {isTopRight &&
                                            treeClosed &&
                                            !filesOnLeft &&
                                            openTreeButton(PanelRightOpen)}
                                        <span className="flex items-center gap-0.5">
                                            <ChatHeaderActions
                                                onOpenInVscode={() =>
                                                    onOpenInVscode?.(
                                                        member.workspace,
                                                    )
                                                }
                                                railOpen={
                                                    railConversation ===
                                                    member.conversation
                                                }
                                                contextUsage={
                                                    contexts[
                                                        member.conversation
                                                    ] ?? null
                                                }
                                                onToggleRail={
                                                    isTab
                                                        ? undefined
                                                        : () =>
                                                              toggleRailOf(
                                                                  member.conversation,
                                                              )
                                                }
                                            />
                                        </span>
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon-sm"
                                            aria-label={t(
                                                'chat_split.close_pane',
                                            )}
                                            title={t('chat_split.close_pane')}
                                            onClick={() =>
                                                onClosePane(member.conversation)
                                            }
                                            className="shrink-0 text-muted-foreground hover:text-foreground"
                                        >
                                            <X aria-hidden="true" />
                                        </Button>
                                    </div>
                                    {isTab ? (
                                        <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden bg-background">
                                            {renderTabPane(member)}
                                        </div>
                                    ) : (
                                        <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden bg-background">
                                            <ChatPanel
                                                root={member.workspace}
                                                onOpenTerminal={onNewTerminal}
                                                onReplaceChat={() =>
                                                    onReplaceChat(member)
                                                }
                                                onOpenChanges={
                                                    codeDetached
                                                        ? undefined
                                                        : openChanges
                                                }
                                                projects={projects}
                                                fill
                                                showHeader={false}
                                                onSelectionChange={(
                                                    selection,
                                                ) => {
                                                    setChatSelections(
                                                        (current) => ({
                                                            ...current,
                                                            [member.conversation]:
                                                                selection,
                                                        }),
                                                    );
                                                    setChatSelection(
                                                        member.workspace,
                                                        member.conversation,
                                                        selection.cli,
                                                        selection.model,
                                                    );
                                                }}
                                                onTooNarrow={ignore}
                                                attachFile={
                                                    member.conversation ===
                                                    picked?.conversation
                                                        ? attach
                                                        : null
                                                }
                                                viewSubagent={null}
                                                onLeaveSubagent={ignore}
                                                collapsed={false}
                                                newChat={0}
                                                openConversation={
                                                    opened.get(
                                                        member.conversation,
                                                    ) ?? null
                                                }
                                                onConversation={ignore}
                                                onChanged={() => {
                                                    onChanged(member.workspace);
                                                    setRailRefresh(
                                                        (count) => count + 1,
                                                    );
                                                }}
                                                onSubagents={ignore}
                                                onContext={(usage) =>
                                                    setContexts((current) => ({
                                                        ...current,
                                                        [member.conversation]:
                                                            usage,
                                                    }))
                                                }
                                                onOpenRail={() =>
                                                    toggleRailOf(
                                                        member.conversation,
                                                    )
                                                }
                                                popup={
                                                    railConversation ===
                                                    member.conversation ? (
                                                        <RailPopup
                                                            onClose={closeRail}
                                                        >
                                                            <SessionRail
                                                                root={
                                                                    member.workspace
                                                                }
                                                                projectName={
                                                                    projectName
                                                                }
                                                                conversation={
                                                                    member.conversation
                                                                }
                                                                context={
                                                                    contexts[
                                                                        member
                                                                            .conversation
                                                                    ] ?? null
                                                                }
                                                                refreshKey={
                                                                    railRefresh
                                                                }
                                                                placementMenu={
                                                                    null
                                                                }
                                                                onOpenSettings={() =>
                                                                    onOpenSettings?.()
                                                                }
                                                                onOpenFile={(
                                                                    path,
                                                                ) =>
                                                                    setOpenRequest(
                                                                        (
                                                                            current,
                                                                        ) => ({
                                                                            repo: `local:${member.workspace}`,
                                                                            path,
                                                                            id:
                                                                                (current?.id ??
                                                                                    0) +
                                                                                1,
                                                                        }),
                                                                    )
                                                                }
                                                                onShowHistory={() =>
                                                                    onShowHistory?.()
                                                                }
                                                                onClearContext={
                                                                    closeRail
                                                                }
                                                                onClose={
                                                                    closeRail
                                                                }
                                                            />
                                                        </RailPopup>
                                                    ) : null
                                                }
                                            />
                                        </div>
                                    )}
                                </section>
                            );
                        })}
                        <SplitGutters
                            panes={members}
                            tracks={tracks}
                            onChange={changeTracks}
                        />
                    </SplitDropTarget>
                </div>
                {picked !== undefined && (
                    <div
                        ref={filesColumn}
                        role={editorVisible ? 'complementary' : undefined}
                        aria-label={
                            editorVisible ? t('common.files') : undefined
                        }
                        style={
                            editorVisible
                                ? {
                                      width: shownFilesWidth,
                                      maxWidth: `min(100%, ${filesRoom}px)`,
                                  }
                                : undefined
                        }
                        className={cn(
                            'flex min-h-0 min-w-0',
                            codeDetached && 'hidden',
                            editorVisible
                                ? cn(
                                      'absolute inset-y-0 z-20 max-w-full bg-background shadow-lg',
                                      filesOnLeft
                                          ? 'left-0 border-r'
                                          : 'right-0 border-l',
                                  )
                                : filesOnLeft && 'order-first border-r',
                        )}
                    >
                        {editorVisible && (
                            <ResizeHandle
                                label={t('chat_grid.resize_chats')}
                                className={
                                    filesOnLeft
                                        ? 'right-0 left-auto translate-x-1/2'
                                        : undefined
                                }
                                {...filesWidth.handleProps}
                                aria-valuenow={Math.round(shownFilesWidth)}
                            />
                        )}
                        <CodeViewer
                            key={picked.workspace}
                            onFilesReport={reportViewerTabs}
                            restoreTabs={restoreViewerTabs}
                            openRequest={openRequest}
                            changesRequest={changesRequest}
                            treePlacement={treePlacement}
                            treeClosed={treeClosed}
                            onClosePanel={() => setTreeClosed(true)}
                            onOpenSeparateWindow={() =>
                                window.dispatchEvent(
                                    new Event(OPEN_PROJECT_WINDOW_EVENT),
                                )
                            }
                            fillsColumn
                            hasWindowButtons={false}
                            treeToolbarInfo={
                                <LocalBranchPopover
                                    root={picked.workspace}
                                    iconOnly
                                />
                            }
                            onEditorVisible={setEditorVisible}
                            onTreeClosedChange={setTreeClosed}
                            onAttachFile={(path) =>
                                setAttach((current) => ({
                                    path,
                                    n: (current?.n ?? 0) + 1,
                                }))
                            }
                            repo={`local:${picked.workspace}`}
                            repos={[`local:${picked.workspace}`]}
                            onViewRepo={ignore}
                            changes={NO_CHANGES}
                            assistant={{ name: 'Codexis' }}
                            aiSelection={chatSelections[picked.conversation]}
                            onInlineAsk={askAssistant(picked.workspace)}
                        />
                    </div>
                )}
            </div>
        </div>
    );
}
