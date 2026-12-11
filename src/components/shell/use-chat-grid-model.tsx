import { PanelRightOpen } from 'lucide-react';

import { useEffect, useMemo, useRef, useState } from 'react';

import type { ContextUsage } from '@/components/shell/context-panel';

import { Button } from '@/components/ui/button';

import { usePanelPlacement } from '@/hooks/use-panel-placement';

import { useResizableWidth } from '@/hooks/use-resizable-width';

import type { AgentSelection } from '@/lib/ide';

import { t } from '@/lib/i18n';

import {
    SPLIT_COLUMNS,
    evenTracks,
    tilingKey,
    tracksTemplate,
} from '@/lib/split-layout';

import type { SplitTracks } from '@/lib/split-layout';

import { isTabPane } from '@/lib/workbench-tabs';

import {
    CHAT_CELL_MIN_WIDTH,
    type ChatGrid,
    FILES_MIN_WIDTH,
    GRID_TRACKS,
    GRID_TREE,
    folderName,
} from './chat-grid';

export function useChatGridModel({
    members,
    projects,
    codeDetachedRoots = [],
    filesRequest = 0,
    changesShown = 0,
}: Parameters<typeof ChatGrid>[0]) {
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
    const filesColumn = useRef<HTMLDivElement>(null);
    const filesWidth = useResizableWidth(
        'ide.width.grid-files',
        720,
        320,
        window.innerWidth,
        'x',
        filesOnLeft ? 'trailing' : 'leading',
        filesColumn,
    );
    const key = members
        .map((member) => `${member.workspace}:${member.conversation}`)
        .sort()
        .join(',');
    // * Stable objects: a new one would make a chat reload its conversation.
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
    const codeDetached =
        picked !== undefined && codeDetachedRoots.includes(picked.workspace);
    const editorVisible = editorOpen && !codeDetached;
    const chatColumns = Math.max(
        1,
        ...members.map((member) => SPLIT_COLUMNS / member.tile.columnSpan),
    );
    const filesRoom = Math.max(
        FILES_MIN_WIDTH,
        areaWidth - chatColumns * CHAT_CELL_MIN_WIDTH,
    );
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
    return {
        chatSelections,
        setChatSelections,
        setPickedId,
        attach,
        setAttach,
        contexts,
        setContexts,
        railConversation,
        railRefresh,
        setRailRefresh,
        openRequest,
        setOpenRequest,
        changesRequest,
        openChanges,
        toggleRailOf,
        closeRail,
        nameOf,
        treePlacement,
        tracks,
        changeTracks,
        gridStyle,
        treeClosed,
        setTreeClosed,
        setEditorVisible,
        filesOnLeft,
        gridArea,
        filesColumn,
        filesWidth,
        key,
        opened,
        picked,
        codeDetached,
        editorVisible,
        filesRoom,
        shownFilesWidth,
        openTreeButton,
    };
}
