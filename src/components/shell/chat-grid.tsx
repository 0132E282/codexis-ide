import {
    Folder,
    GripVertical,
    PanelLeftOpen,
    PanelRightOpen,
    X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { CodeViewer } from '@/components/code-viewer';
import { ResizeHandle } from '@/components/ai-chat/resize-handle';
import type { InlineAnswer } from '@/components/ai-chat/inline-ask';
import { LocalBranchPopover } from '@/components/ai-chat/branch-popover';
import { ChatHeaderActions } from '@/components/shell/chat-header-actions';
import type { ContextUsage } from '@/components/shell/context-panel';
import { RailPopup } from '@/components/shell/rail-popup';
import { SessionRail } from '@/components/shell/session-rail';
import { ChatPanel } from '@/components/shell/chat-panel';
import { SplitDropTarget } from '@/components/shell/split-drop-target';
import { SplitGutters } from '@/components/shell/split-gutters';
import type { SplitDrop } from '@/components/shell/split-drop-target';
import { Button } from '@/components/ui/button';
import { usePanelPlacement } from '@/hooks/use-panel-placement';
import { useResizableWidth } from '@/hooks/use-resizable-width';
import { api } from '@/lib/api';
import type { AgentSelection, GridMember } from '@/lib/ide';
import { t } from '@/lib/i18n';
import { beginSplitDrag } from '@/lib/split-drag';
import {
    SPLIT_COLUMNS,
    evenTracks,
    tilingKey,
    tracksTemplate,
} from '@/lib/split-layout';
import type { SplitTracks } from '@/lib/split-layout';
import { isTabPane, setChatSelection, tabOfPane } from '@/lib/workbench-tabs';
import { cn } from '@/lib/utils';

// * The grid's chats report nothing to a pane: each one only talks to its own conversation.
const ignore = () => undefined;
// * The narrowest a chat may get: the files give way before the chats are squeezed below it.
const CHAT_CELL_MIN_WIDTH = 288;
const FILES_MIN_WIDTH = 320;
// * The split is six columns by two rows of equal size: every half, third and quarter is an even share of the screen.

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

// * Whether the file tree of the split is open: one state for every pane and project, kept for the session (closed is the default) so a remount of the grid keeps it.
const GRID_TREE = { isOpen: false };

// * Track sizes the person dragged the dividers to, for the tiling they were dragged on; kept for the session, even again when the tiling changes.
const GRID_TRACKS: { tiling: string; tracks: SplitTracks } = {
    tiling: '',
    tracks: evenTracks(),
};

/** Name of the project of a chat: the saved project with that folder, else the folder's own name. */
const nameOf = (projects: { root: string; name: string }[], root: string) =>
    projects.find((project) => project.root === root)?.name ??
    root.split('/').filter(Boolean).pop() ??
    root;

/** The split screen: each chat has its tile and its own header (drag it to move the chat, X takes it out of the split); chats of one project share their settings. */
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
}: {
    /** The chats with their tiles, in reading order. */
    members: GridMember[];
    /** Saved projects (folder + name). */
    projects: { root: string; name: string }[];
    /** Project folders whose code side is in a window of its own: the files of those are not drawn here. */
    codeDetachedRoots?: string[];
    /** Opens the folder of the picked chat in VS Code. */
    onOpenInVscode?: (root: string) => void;
    /** Opens a new terminal tab (the empty chat's quick action). */
    onNewTerminal?: () => void;
    /** Bumped by "Tệp" of the titlebar "+" menu: shows or hides the file tree. */
    filesRequest?: number;
    /** Bumped by "Thay đổi" of the titlebar "+" menu: the viewer shows its Changes view. */
    changesShown?: number;
    /** What a terminal or file tab's pane shows (its pane id is negative). */
    renderTabPane: (member: GridMember) => ReactNode;
    onOpenSettings?: () => void;
    /** Opens the git history in the right pane. */
    onShowHistory?: () => void;
    /** Told when a turn of a chat was saved, with the project folder, so its conversation list is read again. */
    onChanged: (root: string) => void;
    /** A chat or project dropped on the split. */
    onDropChat: (drop: SplitDrop) => void;
    /** Takes a chat out of the split (the chat itself stays). */
    onClosePane: (conversation: number) => void;
}) {
    const [chatSelections, setChatSelections] = useState<
        Record<number, AgentSelection>
    >({});
    // * The chat the user last clicked: the file tree shows its project, and a file double-clicked there is attached to it.
    const [pickedId, setPickedId] = useState<number | null>(null);
    const [attach, setAttach] = useState<{ path: string; n: number } | null>(
        null,
    );
    // * The context usage each chat reports (for the ring in the header), the session rail popup of the picked chat, and the file the rail asked the viewer to open.
    const [contexts, setContexts] = useState<
        Record<number, ContextUsage | null>
    >({});
    // * The chat whose pane shows the session rail popup (null: closed). Kept by conversation, not as a flag of the picked chat: a press on another pane's toggle picks that pane on pointer down, before the click decides to open or close.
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
    // * A pane's toggle closes the rail it shows, or picks that pane and opens the rail there.
    const toggleRailOf = (conversation: number) => {
        setPickedId(conversation);
        setRailConversation((current) =>
            current === conversation ? null : conversation,
        );
    };
    const closeRail = () => setRailConversation(null);

    // * A pane taken out of the split takes its rail with it.
    if (
        railConversation !== null &&
        !members.some((member) => member.conversation === railConversation)
    ) {
        setRailConversation(null);
    }
    const treePlacement = usePanelPlacement('file-tree', 'left');
    // * The file tree is closed until the person opens it ("+" › Tệp, the header button, a file), for every pane at once; the choice is kept for the session.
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
    // * Opening or closing the tree does it for the whole split: picking another pane only changes whose files it shows.
    const setTreeClosed = (next: boolean | ((closed: boolean) => boolean)) => {
        const closed = typeof next === 'function' ? next(treeClosed) : next;

        GRID_TREE.isOpen = !closed;
        setIsTreeOpen(!closed);
    };
    // * Whether a file (or the list of changes) is open next to the tree: then the width of the chats is the person's to drag.
    const [editorOpen, setEditorVisible] = useState(false);
    const filesOnLeft = treePlacement.placement === 'left';
    const seenFilesRequest = useRef(filesRequest);

    useEffect(() => {
        if (filesRequest !== seenFilesRequest.current) {
            seenFilesRequest.current = filesRequest;
            setTreeClosed((closed) => !closed);
        }
    });
    // * The width the floating files really get: the overlay is clamped to the grid, so the handle must report that, not the stored width.
    const gridArea = useRef<HTMLDivElement>(null);
    const [areaWidth, setAreaWidth] = useState(Infinity);

    useEffect(() => {
        const element = gridArea.current;

        if (element === null) {
            return;
        }

        const observer = new ResizeObserver(() =>
            setAreaWidth(element.clientWidth),
        );

        observer.observe(element);

        return () => observer.disconnect();
    }, []);
    // * The files column: a drag sizes it directly and the grid renders once, on release, so the chats and the editor are not rendered again on every frame.
    const filesColumn = useRef<HTMLDivElement>(null);
    const filesWidth = useResizableWidth(
        'ide.width.grid-files',
        720,
        320,
        window.innerWidth,
        'x',
        // * The bar is on the edge of the files that faces the chats: the left edge when the files are on the right, the right edge when they are on the left.
        filesOnLeft ? 'trailing' : 'leading',
        filesColumn,
    );
    // * Only the chats count, not their tiles: moving a chat to another tile keeps what it opened.
    const key = members
        .map((member) => `${member.workspace}:${member.conversation}`)
        .sort()
        .join(',');
    // * Same objects between renders: a new one would make a chat load its conversation again.
    const opened = useMemo(
        () =>
            new Map(
                members.map((member) => [
                    member.conversation,
                    { id: member.conversation, n: 1 },
                ]),
            ),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [key],
    );
    const picked =
        members.find((member) => member.conversation === pickedId) ??
        members.find((member) => !isTabPane(member.conversation)) ??
        members[0];
    // * The picked project's code is in a window of its own: no files here, so the chats keep the room.
    const codeDetached =
        picked !== undefined && codeDetachedRoots.includes(picked.workspace);
    const editorVisible = editorOpen && !codeDetached;
    // * Chats side by side at most (the narrowest tile), and the room the files may take while each keeps its minimum width.
    const chatColumns = Math.max(
        1,
        ...members.map((member) => SPLIT_COLUMNS / member.tile.columnSpan),
    );
    const filesRoom = Math.max(
        FILES_MIN_WIDTH,
        areaWidth - chatColumns * CHAT_CELL_MIN_WIDTH,
    );
    const shownFilesWidth = Math.min(filesWidth.width, filesRoom);

    const openTreeButton = (Icon: typeof PanelRightOpen, inBar = true) => (
        <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t('tree_panel.open')}
            title={t('tree_panel.open')}
            onClick={() => setTreeClosed(false)}
            className={cn(
                'shrink-0 text-muted-foreground',
                inBar && Icon === PanelRightOpen && 'ml-auto',
            )}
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
                {/* * A file open takes its side of the area and the chats share the rest, so the viewer never covers a chat. */}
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
                            const owner = tabOfPane(member.conversation);
                            // * A file pane names its path; a terminal or chat its own title (none for a new chat).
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
                                    }}
                                    onPointerDownCapture={() =>
                                        setPickedId(member.conversation)
                                    }
                                    className={cn(
                                        'flex min-h-0 min-w-0 flex-col overflow-hidden bg-background ring-1 ring-inset ring-border',
                                        member.conversation ===
                                            picked?.conversation &&
                                            members.length > 1 &&
                                            'ring-primary/30',
                                    )}
                                >
                                    {/* * The header is the handle: dragged onto another tile it moves the chat there. */}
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
                                        className="flex h-9 shrink-0 cursor-grab items-center gap-1 border-b border-sidebar-border bg-sidebar/40 px-2 active:cursor-grabbing"
                                    >
                                        {isTopLeft &&
                                            treeClosed &&
                                            !editorVisible &&
                                            filesOnLeft &&
                                            openTreeButton(
                                                PanelLeftOpen,
                                                false,
                                            )}
                                        <GripVertical
                                            aria-hidden="true"
                                            className="size-3.5 shrink-0 text-muted-foreground"
                                        />
                                        {/* * The project first, then what the pane holds (the chat title, "Terminal N" or the file's path): the title gives way before the project. */}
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
                                                {nameOf(
                                                    projects,
                                                    member.workspace,
                                                )}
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
                                            !editorVisible &&
                                            !filesOnLeft &&
                                            openTreeButton(
                                                PanelRightOpen,
                                                false,
                                            )}
                                        {/* * The same buttons as the header of a single chat, in every pane, for that pane's chat (a terminal or file pane has no chat, so no session rail). */}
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
                                                    isTabPane(
                                                        member.conversation,
                                                    )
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
                                    {isTabPane(member.conversation) ? (
                                        <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden bg-background">
                                            {renderTabPane(member)}
                                        </div>
                                    ) : (
                                        <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden bg-background">
                                            <ChatPanel
                                                root={member.workspace}
                                                onOpenTerminal={onNewTerminal}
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
                                                                projectName={nameOf(
                                                                    projects,
                                                                    member.workspace,
                                                                )}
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
                {picked !== undefined && !codeDetached && (
                    // * The files sit on the side the person put the file tree on (left or right), as in a single chat. With a file open, the file and the tree take that side from the very top, so the header of the files is the one header of that side, at a width the person drags.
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
                                      // * Also caps the width a drag writes straight onto the column, as `shownFilesWidth` does in a render.
                                      maxWidth: `min(100%, ${filesRoom}px)`,
                                  }
                                : undefined
                        }
                        className={cn(
                            'flex min-h-0 min-w-0',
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
                        {/* * The file tree is closed and the files cover the bar that holds its button: the button sits here, on the tree's side of the files. */}
                        {editorVisible && treeClosed && (
                            <div
                                className={cn(
                                    'flex w-10 shrink-0 justify-center pt-2',
                                    filesOnLeft
                                        ? 'order-first border-r'
                                        : 'order-last border-l',
                                )}
                            >
                                {openTreeButton(
                                    filesOnLeft
                                        ? PanelLeftOpen
                                        : PanelRightOpen,
                                    false,
                                )}
                            </div>
                        )}
                        <CodeViewer
                            key={picked.workspace}
                            openRequest={openRequest}
                            changesRequest={changesRequest}
                            treePlacement={treePlacement}
                            treeClosed={treeClosed}
                            fillsColumn
                            // * The app titlebar sits above the grid, so the native window buttons never cover the tree.
                            hasWindowButtons={false}
                            treeToolbarInfo={
                                <LocalBranchPopover root={picked.workspace} />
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
                            changes={[]}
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
