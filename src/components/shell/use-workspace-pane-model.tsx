import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { LocalBranchPopover } from '@/components/ai-chat/branch-popover';

import { useStableCallback } from '@/components/shell/chat/use-stable-callback';

import { useSideChat } from '@/components/shell/chat/use-side-chat';

import type { DockPanel } from '@/components/shell/dock-layout';

import { PanelMenu } from '@/components/shell/panel-menu';

import { RailPopup } from '@/components/shell/rail-popup';

import { SessionRail } from '@/components/shell/session-rail';

import { SideChatDock } from '@/components/shell/side-chat-dock';

import type { ContextUsage } from '@/components/shell/context-panel';

import { usePanelPlacement } from '@/hooks/use-panel-placement';

import type { AgentSelection } from '@/lib/ide';

import {
    reportGitChanges,
    reportViewerFiles,
    setChatSelection,
    takeRestoreFiles,
} from '@/lib/workbench-tabs';
import {
    MobileWorkspaceTab,
    REOPENED_CHATS,
    shortPath,
    type WorkspacePane,
} from './workspace-pane';

export function useWorkspacePaneModel({
    pane,
    state,
    active,
    codeDetached,
    onFocusCodeWindow,
    onShowTerminal,
    onOpenSettings,
    onPatch,
    onShowHistory,
}: Omit<Parameters<typeof WorkspacePane>[0], 'phoneOpen' | 'onOpenPhone'>) {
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
    const [railOpen, setRailOpen] = useState(false);
    const treePlacement = usePanelPlacement('file-tree', 'left');
    const [railContext, setRailContext] = useState<ContextUsage | null>(null);
    const [railRefresh, setRailRefresh] = useState(0);
    const [openRequest, setOpenRequest] = useState<{
        repo: string;
        path: string;
        id: number;
    } | null>(null);
    const [changesRequest, setChangesRequest] = useState(0);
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

    const filesHidden = state.filesHidden || codeDetached;
    const [treeClosed, setTreeClosed] = useState(false);
    const openChangesViewer = useStableCallback(() => {
        if (codeDetached) {
            onFocusCodeWindow();

            return;
        }

        setChangesRequest((count) => count + 1);

        if (filesHidden) {
            onPatch(pane.key, { filesHidden: false });
        }
    });
    // * Stable value: a new one re-renders every changed-files card inside the memoised turns.
    const changesViewer = useMemo(
        () => ({ open: openChangesViewer }),
        [openChangesViewer],
    );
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
    const sideChatAlone =
        sideChatOpen && !state.editorVisible && state.chatCollapsed;
    const isChatCollapsed =
        state.chatCollapsed &&
        !filesHidden &&
        (state.editorVisible || sideChatOpen);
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
            placement: sideChatAlone ? 'fill' : sideChatPlacement.placement,
            open: sideChatOpen,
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
    return {
        mobileTab,
        isNarrowViewport,
        workspaceLayoutRef,
        workspaceWidth,
        aiSelection,
        setAiSelection,
        railOpen,
        treePlacement,
        railContext,
        setRailContext,
        setRailRefresh,
        openRequest,
        changesRequest,
        filesHidden,
        treeClosed,
        setTreeClosed,
        changesViewer,
        sendReviewNote,
        selectMobileTab,
        reportFiles,
        reportChanges,
        restoreTabs,
        toggleRail,
        isChatCollapsed,
        railPopup,
        dockPanels,
        treeToolbarInfo,
    };
}
