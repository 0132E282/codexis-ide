import { t } from '@/lib/i18n';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DragEvent as ReactDragEvent, ReactNode } from 'react';
import { FilePlus2, FolderOpen, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ResizeHandle } from '@/components/ai-chat/resize-handle';
import { cn } from '@/lib/utils';
import { QuickOpen } from '@/components/ai-chat/quick-open';
import type { AssistantIdentity } from '@/components/ai-chat/assistant-avatar';
import type { FileActions } from '@/components/ai-chat/file-context-menu';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { ide, type AgentSelection } from '@/lib/ide';
import { useConfirm } from '@/hooks/use-confirm';
import { useCopyToClipboard } from '@/hooks/use-copy-to-clipboard';
import { useFullscreen } from '@/hooks/use-fullscreen';
import { usePanelPlacement } from '@/hooks/use-panel-placement';
import type { AiChatProposal } from '@/types';
import { ChangesPanel } from '@/components/code-viewer/components/changes-panel';
import { EditorBody } from '@/components/code-viewer/components/editor-body';
import { RenameDialog } from '@/components/code-viewer/components/rename-dialog';
import { EditorToolbar } from '@/components/code-viewer/components/editor-toolbar';
import { FileTabs } from '@/components/code-viewer/components/file-tabs';
import { TreePanel } from '@/components/code-viewer/components/tree-panel';
import type {
    AskReference,
    InlineAskHandler,
} from '@/components/code-viewer/types/ask';
import { useAiEdit } from '@/components/code-viewer/hooks/use-ai-edit';
import { useFileSession } from '@/components/code-viewer/hooks/use-file-session';
import { useBlame } from '@/components/code-viewer/hooks/use-blame';
import { useCursorStore } from '@/components/code-viewer/components/cursor-position';
import { useEditorOptions } from '@/components/code-viewer/hooks/use-editor-options';
import { EditorOptionsMenu } from '@/components/code-viewer/components/editor-options-menu';
import { useFileTree } from '@/components/code-viewer/hooks/use-file-tree';
import {
    isOnScreen,
    useQuickOpenShortcut,
    useSaveShortcut,
} from '@/components/code-viewer/hooks/use-keyboard-shortcuts';
import { usePanelWidths } from '@/components/code-viewer/hooks/use-panel-widths';
import { useStableCallback } from '@/components/code-viewer/hooks/use-stable-callback';

const FILE_TREE_DRAG_TYPE = 'application/x-ide-file-tree-panel';

/** * Code viewer of the selected project: file tree on the right, the open file (editable for local projects) on the left. */
export function CodeViewer({
    repo,
    repos,
    onViewRepo,
    headerActions,
    branch = null,
    changes,
    openRequest = null,
    changesRequest = 0,
    quickOpenRequest = 0,
    onAsk,
    onInlineAsk,
    assistant,
    onChangesUpdate,
    aiSelection,
    onActiveFile,
    onEditorVisible,
    onSendReviewNote,
    chatCollapsed = false,
    fillsColumn = false,
    active = true,
    tabsStart,
    treeToolbarInfo,
    tabsEnd,
    treePlacement,
    treeClosed,
    widthBudget,
    onTreeClosedChange,
    onClosePanel,
    onOpenSeparateWindow,
    detachedWindow = false,
    alwaysShowEditor = false,
    showChangesView = true,
    onAttachFile,
    onMarkedFiles,
    hasWindowButtons = true,
    onFilesReport,
    onGitChanges,
    pollLocalChanges = true,
    closeRequest = null,
    onFileClosed,
    pinRequest = null,
    revealRequest = null,
    restoreTabs,
}: {
    /** * The project whose files are shown. */
    repo: string;
    /** * Every project picked for the chat; with more than one the header offers a dropdown to switch. */
    repos: string[];
    onViewRepo: (repo: string) => void;
    /** * Extra buttons in the tree header (branch and Terminal), next to the project name. */
    headerActions?: ReactNode;
    /** The account menu button, drawn next to the tree filter. */
    /** * GitHub branch to browse (null: the default one). */
    branch?: string | null;
    /** * Files the AI changed in this conversation (shown with M/A marks and a diff). */
    changes: AiChatProposal[];
    /** * A file to open right away (clicked in an edit proposal of the chat). */
    openRequest?: { repo: string; path: string; id: number } | null;
    /** * Counter the host bumps to switch to the Changes view (local projects only). */
    changesRequest?: number;
    quickOpenRequest?: number;
    /** * The person picked lines and chose "Chat với AI": the chat takes them as a reference. */
    onAsk?: (reference: AskReference) => void;
    /** * "Chat với AI về đoạn này" answers in a comment box under the lines: asks about them and returns the answer (the same conversation continues with `conversation`). */
    onInlineAsk?: InlineAskHandler;
    /** * Name and avatar of the assistant, shown on the answers of the comment box. */
    assistant?: AssistantIdentity;
    /** The AI and model picked in the chat for writing a commit message. */
    aiSelection?: AgentSelection;
    /** * An answer's edits changed state (applied or dropped from the header tick): the page's list of changes follows. */
    onChangesUpdate?: (proposals: AiChatProposal[]) => void;
    /** * The file open in the viewer changed (null: none): the chat tags it by itself. */
    onActiveFile?: (path: string | null) => void;
    /** * Whether the editor column (an open file or the change list) is showing; false leaves its room to the host. */
    onEditorVisible?: (visible: boolean) => void;
    /** Sends a private review note to the current session, contextualized to the changed file. */
    onSendReviewNote?: (path: string, note: string) => void;
    /** The chat is closed; when it opens again the columns make room for it. */
    chatCollapsed?: boolean;
    /** The host gives the viewer a column of its own width (a group of chats): an open file or the change list takes all of it next to the tree, and the host's handle sizes it. */
    fillsColumn?: boolean;
    /** The project of this viewer is the one shown: coming back to it opens the file tree, not the change list left from before. */
    active?: boolean;
    /** Buttons pinned to the left end of the tab bar. */
    tabsStart?: ReactNode;
    /** Drawn after the tools in the file tree's toolbar (the project's branch and folder). */
    treeToolbarInfo?: ReactNode;
    /** Buttons pinned to the right end of the tab bar. */
    tabsEnd?: ReactNode;
    /** Left or right of the editor; the owner also moves the whole file area in front of the chat when it is left. */
    treePlacement: ReturnType<typeof usePanelPlacement>;
    /** The host holds whether the file tree is closed (and draws the button that opens it). */
    treeClosed?: boolean;
    /** Whole workspace width when this viewer shares an outer layout with the chat. */
    widthBudget?: number;
    onTreeClosedChange?: (closed: boolean) => void;
    onClosePanel?: () => void;
    onOpenSeparateWindow?: () => void;
    /** The detached code window keeps tree and editor visible at narrow widths. */
    detachedWindow?: boolean;
    /** The editor column is always there: with no file open it shows an empty state instead of hiding. */
    alwaysShowEditor?: boolean;
    /** Whether this viewer exposes the local Changes view. */
    showChangesView?: boolean;
    /** Double click on a file of the tree: the chat attaches it (path inside the project). */
    onAttachFile?: (path: string) => void;
    /** * Files picked together with Cmd/Ctrl+click (empty: none): the chat tags all of them. */
    onMarkedFiles?: (paths: string[]) => void;
    /** The native window buttons overlay the top-left of the window (the main window); false in a window with the standard frame, so no room is kept for them. */
    hasWindowButtons?: boolean;
    /** The open file tabs and the preview tab changed: the titlebar strip lists the same files. */
    onFilesReport?: (tabs: string[], preview: string | null) => void;
    /** The project's changed files as git sees them (the same list the tree marks). */
    onGitChanges?: (
        files: { path: string; status: string; added: number | null }[],
    ) => void;
    /** Whether this mounted viewer should refresh the project's changed files. */
    pollLocalChanges?: boolean;
    /** A file tab closed from outside (the titlebar strip); `id` changes per request. */
    closeRequest?: { path: string; id: number } | null;
    onFileClosed?: (path: string) => void;
    /** A preview tab kept from outside (double-click in the strip). */
    pinRequest?: { path: string; id: number } | null;
    /** A folder to open and show in the tree (a breadcrumb segment). */
    revealRequest?: { path: string; id: number } | null;
    /** Files reopened as tabs on the first mount (the tabs of the last run); only the first is loaded. */
    restoreTabs?: () => string[];
}) {
    // * No room is kept for the window buttons in fullscreen, nor where they are not over the window.
    const isFullscreen = useFullscreen() || !hasWindowButtons;
    const { copy: copyPath } = useCopyToClipboard();
    const layoutRef = useRef<HTMLDivElement>(null);
    const [availableWidth, setAvailableWidth] = useState(
        () => window.innerWidth,
    );
    const [hasMeasuredWidth, setHasMeasuredWidth] = useState(false);
    const [treeDropTarget, setTreeDropTarget] = useState<
        'left' | 'right' | null
    >(null);
    const sizingWidth = widthBudget ?? availableWidth;

    const getTreeDropTarget = (clientX: number) => {
        const bounds = layoutRef.current?.getBoundingClientRect();

        return bounds !== undefined && clientX < bounds.left + bounds.width / 2
            ? 'left'
            : 'right';
    };
    const handleTreeDragOver = (event: ReactDragEvent<HTMLDivElement>) => {
        if (
            !Array.from(event.dataTransfer.types).includes(FILE_TREE_DRAG_TYPE)
        ) {
            return;
        }

        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        setTreeDropTarget(getTreeDropTarget(event.clientX));
    };
    const handleTreeDrop = (event: ReactDragEvent<HTMLDivElement>) => {
        if (event.dataTransfer.getData(FILE_TREE_DRAG_TYPE) !== 'file-tree') {
            return;
        }

        event.preventDefault();
        treePlacement.setPlacement(getTreeDropTarget(event.clientX));
        setTreeDropTarget(null);
    };
    const handleTreeDragLeave = (event: ReactDragEvent<HTMLDivElement>) => {
        if (
            event.relatedTarget instanceof Node &&
            event.currentTarget.contains(event.relatedTarget)
        ) {
            return;
        }

        setTreeDropTarget(null);
    };
    const { fileWidth, changesWidth, treeWidth } = usePanelWidths(
        chatCollapsed || fillsColumn,
        sizingWidth,
        hasMeasuredWidth,
        treePlacement.placement === 'left' ? 'trailing' : 'leading',
        treeClosed !== true,
    );

    useEffect(() => {
        const element = layoutRef.current;

        if (element === null) {
            return;
        }

        const observer = new ResizeObserver(([entry]) => {
            const nextWidth = Math.floor(entry.contentRect.width);

            setAvailableWidth((currentWidth) =>
                currentWidth === nextWidth ? currentWidth : nextWidth,
            );
            setHasMeasuredWidth(true);
        });

        observer.observe(element);

        return () => observer.disconnect();
    }, []);
    const localRoot = repo.startsWith('local:') ? repo.slice(6) : null;
    // * The local repo is addressed by its full path; only the folder name is shown.
    const sourceName = localRoot
        ? t('common.local_machine_name', {
              name: localRoot.split('/').pop() || localRoot,
          })
        : repo;
    const cursorStore = useCursorStore();
    const { options: editorOptions, setOption: setEditorOption } =
        useEditorOptions();
    const {
        paths,
        error,
        filter,
        setFilter,
        changed,
        localChanges,
        changedActions,
        changedDirs,
        tree,
        effectiveOpen,
        toggleDir,
        revealPath,
        reload,
        collapseAll,
    } = useFileTree({
        repo,
        branch,
        localRoot,
        changes,
        pollLocalChanges,
    });
    const {
        selected,
        tabs,
        previewTab,
        setPreviewTab,
        view,
        setView,
        content,
        draft,
        setDraft,
        typing,
        revealAt,
        baseline,
        saveError,
        proposed,
        base,
        fileError,
        image,
        editable,
        openFile,
        save,
        moveTab,
        isDirty,
        closeTab,
        closeTabs,
        discardTabs,
        addTabs,
        confirmDialog,
    } = useFileSession({
        repo,
        branch,
        localRoot,
        paths,
        changed,
        openRequest,
        isPreviewTabEnabled: editorOptions.previewTabs,
        isAutoSaveEnabled: editorOptions.autoSave,
    });
    // Opening a file changes the editor surface without changing its navigation tab.
    const [treeView, setTreeView] = useState<'files' | 'changes'>('files');

    useEffect(() => {
        onFilesReport?.(tabs, previewTab);
    }, [tabs, previewTab, onFilesReport]);

    useEffect(() => {
        if (localChanges.files !== null) {
            onGitChanges?.(localChanges.files);
        }
    }, [localChanges.files, onGitChanges]);

    const isRestored = useRef(false);

    useEffect(() => {
        if (isRestored.current || restoreTabs === undefined || paths === null) {
            return;
        }

        isRestored.current = true;

        const [first, ...rest] = restoreTabs().filter((path) =>
            paths.includes(path),
        );

        if (first !== undefined) {
            void openFile(first).then(() => {
                // * Tabs kept from the last run are kept tabs, not previews.
                setPreviewTab(null);
                addTabs(rest);
            });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the tree is known
    }, [paths]);

    const [seenCloseRequest, setSeenCloseRequest] = useState(closeRequest);

    if (closeRequest !== seenCloseRequest) {
        setSeenCloseRequest(closeRequest);

        if (closeRequest !== null) {
            const { path } = closeRequest;

            void closeTab(path).then((isClosed) => {
                if (isClosed) {
                    onFileClosed?.(path);
                }
            });
        }
    }

    const [seenPinRequest, setSeenPinRequest] = useState(pinRequest);
    // * A file asked to be kept before it was open (an auto tab): kept once the viewer has opened it as its preview.
    const [pendingPin, setPendingPin] = useState<string | null>(null);

    if (pinRequest !== seenPinRequest) {
        setSeenPinRequest(pinRequest);

        if (pinRequest !== null) {
            if (previewTab === pinRequest.path) {
                setPreviewTab(null);
            } else if (!tabs.includes(pinRequest.path)) {
                setPendingPin(pinRequest.path);
            }
        }
    }

    if (pendingPin !== null && previewTab === pendingPin) {
        setPendingPin(null);
        setPreviewTab(null);
    }

    useEffect(() => {
        if (revealRequest === null) {
            return;
        }

        setView('files');
        // * A reveal request must expose its target in the tree.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setTreeView('files');
        // * The tree opens the parents of a path: a child of the folder opens the folder itself too.
        revealPath(`${revealRequest.path}/-`);

        const frame = requestAnimationFrame(() =>
            document
                .querySelector(
                    `[role="treeitem"][data-path="${CSS.escape(revealRequest.path)}"]`,
                )
                ?.scrollIntoView({ block: 'nearest' }),
        );

        return () => cancelAnimationFrame(frame);
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once per request
    }, [revealRequest]);

    // * Blame lines belong to the saved text: unsaved edits (typed or by the AI) hide the note.
    const isBlameVisible = draft === null && typing === null;

    useEffect(() => {
        onActiveFile?.(selected);
    }, [selected, onActiveFile]);

    const [marked, setMarked] = useState<Set<string>>(new Set());

    // * The open file is shown in the tree: its folders open and its row scrolls into view.
    useEffect(() => {
        if (selected === null) {
            return;
        }

        revealPath(selected);

        const frame = requestAnimationFrame(() =>
            document
                .querySelector(
                    `[role="treeitem"][data-path="${CSS.escape(selected)}"]`,
                )
                ?.scrollIntoView({ block: 'nearest' }),
        );

        return () => cancelAnimationFrame(frame);
    }, [selected, revealPath]);

    useEffect(() => {
        onMarkedFiles?.([...marked]);
    }, [marked, onMarkedFiles]);

    // * A markdown file can be read rendered instead of as code (resets when another file opens).
    const [preview, setPreview] = useState(true);
    const isMarkdown = /\.(md|markdown)$/i.test(selected ?? '');

    useEffect(() => setPreview(true), [selected]);

    const blame = useBlame({
        root: localRoot,
        path: selected,
        content,
        isActive:
            proposed === null && image === null && !(preview && isMarkdown),
    });

    const {
        pendingEdit,
        appliedEdit,
        boxHost,
        revealed,
        deciding,
        decideEdit,
    } = useAiEdit({
        repo,
        localRoot,
        selected,
        proposed,
        base,
        content,
        changes,
        openFile,
        onChangesUpdate,
    });

    // * Marks where this viewer sits in the page, so its window-wide shortcuts know whether it is on screen.
    const viewerMarker = useRef<HTMLSpanElement>(null);

    // * Cmd/Ctrl+S: applies the AI's edit when one is waiting, else saves now.
    useSaveShortcut(
        viewerMarker,
        selected,
        () => void (pendingEdit !== undefined ? decideEdit('apply') : save()),
    );

    const [wasActive, setWasActive] = useState(active);

    if (active !== wasActive) {
        setWasActive(active);

        if (active) {
            setView('files');
        }
    }

    // * A bump of the counter (not its first value) opens the Changes view.
    const [seenChangesRequest, setSeenChangesRequest] =
        useState(changesRequest);

    if (changesRequest !== seenChangesRequest) {
        setSeenChangesRequest(changesRequest);

        if (showChangesView && localRoot !== null) {
            setView('changes');
            setTreeView('changes');
        }
    }

    // * The options menu asks the tree to name a new file or folder at the root (a new object per request).
    const [createRequest, setCreateRequest] = useState<{
        isFolder: boolean;
    } | null>(null);
    const requestCreate = (isFolder: boolean) => {
        setView('files');
        setTreeView('files');
        setCreateRequest({ isFolder });
    };

    const showChanges =
        showChangesView && localRoot !== null && view === 'changes';
    const editorVisible = selected !== null || showChanges;
    // * The chat is folded away, or the host sizes the column: the open file or change list takes the room, so no empty gap is left.
    const isFilling = (chatCollapsed || fillsColumn) && editorVisible;
    // * No file open: the editor column stays as a small empty state; the chat keeps the rest of the width.
    const showEmpty = alwaysShowEditor && !editorVisible && treeClosed !== true;

    useEffect(() => {
        onEditorVisible?.(editorVisible);
    }, [editorVisible, onEditorVisible]);

    // * Cmd/Ctrl+P: find a file by name (while this viewer is on screen).
    const [quickOpen, setQuickOpen] = useState(false);
    const openQuickOpen = useCallback(() => setQuickOpen(true), []);

    useQuickOpenShortcut(viewerMarker, openQuickOpen);

    const [seenQuickOpenRequest, setSeenQuickOpenRequest] =
        useState(quickOpenRequest);

    if (quickOpenRequest !== seenQuickOpenRequest) {
        setSeenQuickOpenRequest(quickOpenRequest);
        setQuickOpen(true);
    }

    // * Shift+Cmd/Ctrl+Y: shows or hides the file tree (when the host holds its closed state).
    useEffect(() => {
        if (onTreeClosedChange === undefined) {
            return;
        }

        const onKey = (event: KeyboardEvent) => {
            if (
                (event.metaKey || event.ctrlKey) &&
                event.shiftKey &&
                event.key.toLowerCase() === 'y' &&
                isOnScreen(viewerMarker)
            ) {
                event.preventDefault();
                onTreeClosedChange(treeClosed !== true);
            }
        };

        window.addEventListener('keydown', onKey);

        return () => window.removeEventListener('keydown', onKey);
    }, [treeClosed, onTreeClosedChange]);

    // * Set by the editor: asks about its selection (the whole file when nothing is selected).
    const askTrigger = useRef<(() => void) | null>(null);
    // * The right-click menu of every file row (tree and change list) and of the open-file tabs shares these.
    // * The file whose new name is being asked (null: none).
    const [renaming, setRenaming] = useState<string | null>(null);
    const { confirm: confirmRemove, dialog: removeDialog } = useConfirm();
    // * Deletes for good after asking; the tabs of what was deleted close without saving, then the tree is read again.
    const removeEntry = useStableCallback(
        async (path: string, isFolder: boolean) => {
            if (localRoot === null) {
                return;
            }

            const isConfirmed = await confirmRemove({
                title: t('file_context_menu.delete_title', {
                    name: path.split('/').pop() ?? path,
                }),
                description: isFolder
                    ? t('file_context_menu.delete_folder_description')
                    : t('file_context_menu.delete_file_description'),
                action: t('common.delete'),
            });

            if (!isConfirmed) {
                return;
            }

            try {
                await ide.workspaceDelete(path, localRoot);
                discardTabs(
                    (openPath) =>
                        openPath === path || openPath.startsWith(`${path}/`),
                );
                reload();
            } catch (caught) {
                toast.error(
                    t(
                        typeof caught === 'string'
                            ? caught
                            : 'common.something_went_wrong',
                    ),
                );
            }
        },
    );
    const fileActions: FileActions = useMemo(
        () => ({
            copy: (path) => {
                void copyPath(
                    localRoot === null
                        ? path
                        : `${localRoot.replace(/\/+$/, '')}/${path}`,
                );
            },
            copyName: (path) => {
                void copyPath(path.split('/').pop() ?? path);
            },
            rename: localRoot === null ? undefined : setRenaming,
            remove: localRoot === null ? undefined : removeEntry,
            ask: onAsk
                ? (path) =>
                      onAsk({ path, startLine: 0, endLine: 0, text: path })
                : undefined,
        }),
        [copyPath, onAsk, localRoot, removeEntry],
    );

    // * Stable handlers: the tab bar and the tree rows are memoized, so typing in the editor does not re-render them.
    // * The tab is closed first (that saves what was typed), the file renamed, the tree read again and the file opened under its new name.
    const renameFile = useStableCallback(
        async (path: string, newName: string) => {
            const wasOpen = tabs.includes(path);

            await closeTab(path);

            const { data } = await api.post<string>('/ai-chat/local/rename', {
                root: localRoot,
                path,
                newName,
            });

            reload();

            if (wasOpen) {
                void openFile(data);
            }
        },
    );
    // * A definition in another file: the file opens and the editor scrolls to its line.
    const [jump, setJump] = useState<{
        path: string;
        line: number;
        id: number;
    } | null>(null);
    const openDefinition = useStableCallback((path: string, line: number) => {
        setJump({ path, line, id: Date.now() });
        void openFile(path);
    });
    const openPath = useStableCallback((path: string) => void openFile(path));
    const revealChangedFile = useStableCallback((path: string) => {
        setView('files');
        setTreeView('files');
        onTreeClosedChange?.(false);
        revealPath(`${path}/-`);

        requestAnimationFrame(() =>
            document
                .querySelector(
                    `[role="treeitem"][data-path="${CSS.escape(path)}"]`,
                )
                ?.scrollIntoView({ block: 'nearest' }),
        );
    });
    const selectInTree = useStableCallback((path: string) => {
        // * Keeps the same set when nothing is marked, so the tree rows do not see a new prop on every click.
        setMarked((current) => (current.size === 0 ? current : new Set()));
        void openFile(path);
    });
    const markInTree = useStableCallback((path: string) =>
        setMarked((current) => {
            const next = new Set(current);

            // * The open file joins the first Cmd/Ctrl+click, so a selection starts from what is on screen.
            if (current.size === 0 && selected !== null) {
                next.add(selected);
            }

            if (!next.delete(path)) {
                next.add(path);
            }

            return next;
        }),
    );
    const closeOnePath = useStableCallback(closeTab);
    const closeManyPaths = useStableCallback(closeTabs);
    const moveOnePath = useStableCallback(moveTab);
    const keepPreviewTab = useCallback(
        () => setPreviewTab(null),
        [setPreviewTab],
    );
    // * A string key keeps the set of unsaved tabs the same object until it really changes.
    const dirtyKey = tabs.filter(isDirty).join('\n');
    const dirtyPaths = useMemo(
        () => new Set(dirtyKey === '' ? [] : dirtyKey.split('\n')),
        [dirtyKey],
    );

    // * The chat may be squeezed out by a wide file: give it its 22rem back before it takes the snippet.
    const askFromEditor = onAsk
        ? (reference: AskReference) => {
              fileWidth.shrinkTo(
                  sizingWidth -
                      352 -
                      96 -
                      (treeClosed === true ? 0 : treeWidth.width),
              );
              onAsk(reference);
          }
        : undefined;

    // * File tree: the explorer column, on the right of the editor unless moved to the left.
    const treePanel = (
        <TreePanel
            placement={treePlacement}
            closed={treeClosed}
            onClosedChange={onTreeClosedChange}
            onClosePanel={onClosePanel}
            onOpenSeparateWindow={onOpenSeparateWindow}
            createRequest={createRequest}
            sourceName={sourceName}
            treeWidth={treeWidth}
            hasWindowButtons={hasWindowButtons}
            hasAdjacentPanel={editorVisible || (showEmpty && fillsColumn)}
            showNarrow={detachedWindow}
            repo={repo}
            repos={repos}
            onViewRepo={onViewRepo}
            headerActions={headerActions}
            toolbarInfo={treeToolbarInfo}
            isLocal={localRoot !== null}
            showChangesView={showChangesView}
            view={treeView}
            onViewChange={(next) => {
                setTreeView(next);
                if (next === 'files') {
                    setView('files');
                }
            }}
            changedFileCount={(localChanges.files ?? []).length}
            localChanges={localChanges}
            filter={filter}
            onFilterChange={setFilter}
            onCollapseAll={collapseAll}
            onReload={reload}
            onCloseSelected={() => {
                if (selected !== null) {
                    void closeTab(selected);
                } else if (showChanges) {
                    setView('files');
                }
            }}
            paths={paths}
            error={error}
            tree={tree}
            openDirs={effectiveOpen}
            onToggle={toggleDir}
            selected={selected}
            onSelect={selectInTree}
            marked={marked}
            onMark={markInTree}
            onAttach={onAttachFile}
            changed={changedActions}
            changedDirs={changedDirs}
            actions={fileActions}
        />
    );

    return (
        <>
            <div
                ref={layoutRef}
                className="relative flex min-h-0 min-w-0 flex-1"
                onDragOver={handleTreeDragOver}
                onDrop={handleTreeDrop}
                onDragLeave={handleTreeDragLeave}
                onDragEnd={() => setTreeDropTarget(null)}
            >
                <span ref={viewerMarker} hidden />
                {confirmDialog}
                {removeDialog}
                {treePlacement.placement === 'left' && treePanel}
                <RenameDialog
                    path={renaming}
                    onClose={() => setRenaming(null)}
                    onRename={renameFile}
                />
                <QuickOpen
                    open={quickOpen}
                    onOpenChange={setQuickOpen}
                    paths={paths ?? []}
                    onPick={selectInTree}
                />
                {/* * Open file: its own column between the chat and the tree. */}
                {showChanges && (
                    <ChangesPanel
                        localRoot={localRoot}
                        branch={branch}
                        localChanges={localChanges}
                        aiSelection={aiSelection}
                        actions={fileActions}
                        onOpenFile={openPath}
                        onRevealInExplorer={revealChangedFile}
                        onSendReviewNote={onSendReviewNote}
                        width={changesWidth}
                        isFilling={isFilling}
                        startInset={
                            tabsStart !== undefined &&
                            (treePlacement.placement !== 'left' ||
                                treeClosed === true) &&
                            !isFullscreen
                        }
                        edge={
                            treePlacement.placement === 'left'
                                ? 'trailing'
                                : 'leading'
                        }
                    />
                )}
                {selected !== null && !showChanges && (
                    <section
                        aria-label={t('code_viewer.file_content')}
                        style={
                            isFilling ? undefined : { width: fileWidth.width }
                        }
                        className={cn(
                            '@container relative min-h-0 max-w-full min-w-0 flex-col overflow-hidden [&>*]:@max-[10rem]:hidden',
                            detachedWindow ? 'flex' : 'hidden lg:flex',
                            // * With its own width it still gives way when the room is smaller (a group of chats, a wide column): it would spill over the chat otherwise.
                            isFilling ? 'flex-1' : 'shrink',
                            treePlacement.placement !== 'left' && 'border-l',
                        )}
                    >
                        {!isFilling && (
                            <ResizeHandle
                                label={t('code_viewer.resize_file_panel')}
                                className={
                                    treePlacement.placement === 'left'
                                        ? 'right-0 left-auto w-4 translate-x-0'
                                        : 'w-4 translate-x-0'
                                }
                                {...fileWidth.handleProps}
                            />
                        )}
                        <FileTabs
                            tabs={tabs}
                            selected={selected}
                            previewTab={previewTab}
                            dirtyPaths={dirtyPaths}
                            actions={fileActions}
                            tabsStart={tabsStart}
                            tabsEnd={tabsEnd}
                            tools={
                                <EditorToolbar
                                    preview={preview}
                                    onPreviewChange={setPreview}
                                    showPreviewSwitch={
                                        isMarkdown &&
                                        content !== null &&
                                        proposed === null
                                    }
                                    pendingEdit={pendingEdit}
                                    appliedEdit={appliedEdit}
                                    deciding={deciding}
                                    onDecide={(kind) => void decideEdit(kind)}
                                    showAsk={
                                        Boolean(onInlineAsk) &&
                                        content !== null &&
                                        proposed === null &&
                                        image === null &&
                                        !(preview && isMarkdown)
                                    }
                                    assistant={assistant}
                                    onAskTrigger={() => askTrigger.current?.()}
                                    showBlame={
                                        localRoot !== null &&
                                        content !== null &&
                                        proposed === null &&
                                        image === null &&
                                        !(preview && isMarkdown)
                                    }
                                    blameEnabled={blame.enabled}
                                    cursorStore={cursorStore}
                                    showCursor={
                                        content !== null &&
                                        proposed === null &&
                                        image === null &&
                                        !(preview && isMarkdown)
                                    }
                                    onBlameChange={blame.setEnabled}
                                    optionsMenu={
                                        <EditorOptionsMenu
                                            options={editorOptions}
                                            onOptionChange={setEditorOption}
                                            onQuickOpen={openQuickOpen}
                                            onCreate={
                                                localRoot !== null
                                                    ? requestCreate
                                                    : undefined
                                            }
                                            treeClosed={treeClosed}
                                            onTreeClosedChange={
                                                onTreeClosedChange
                                            }
                                            treePlacement={treePlacement}
                                            canCollapseAll={
                                                effectiveOpen.size > 0
                                            }
                                            onCollapseAll={collapseAll}
                                        />
                                    }
                                />
                            }
                            onOpen={openPath}
                            onClose={closeOnePath}
                            onCloseMany={closeManyPaths}
                            onMove={moveOnePath}
                            onKeepPreview={keepPreviewTab}
                        />

                        {saveError !== null && (
                            <p
                                role="alert"
                                className="border-b px-3 py-1.5 text-xs text-destructive"
                            >
                                {saveError}
                            </p>
                        )}
                        {/* * The comment boxes float in this layer: it stays put while the file reloads, so a box survives the diff opening. */}
                        <div
                            ref={boxHost}
                            className="relative flex min-h-0 flex-1 flex-col"
                        >
                            <EditorBody
                                selected={selected}
                                fileError={fileError}
                                content={content}
                                image={image}
                                preview={preview}
                                isMarkdown={isMarkdown}
                                proposed={proposed}
                                base={base}
                                editable={editable}
                                typing={typing}
                                draft={draft}
                                revealAt={
                                    jump !== null && jump.path === selected
                                        ? {
                                              line: jump.line,
                                              count: 1,
                                              id: jump.id,
                                          }
                                        : revealAt
                                }
                                languageServer={{
                                    root: localRoot,
                                    onOpenDefinition: openDefinition,
                                }}
                                revealed={revealed}
                                baseline={baseline}
                                blame={isBlameVisible ? blame.lines : null}
                                editorOptions={editorOptions}
                                cursorStore={cursorStore}
                                boxHost={boxHost}
                                assistant={assistant}
                                askTrigger={askTrigger}
                                onPreviewChange={setPreview}
                                onDraftChange={setDraft}
                                // * Ctrl/Cmd+S: applies the AI's edit when one is waiting, else saves the typed text now.
                                onSave={() =>
                                    void (pendingEdit !== undefined &&
                                    revealed === null
                                        ? decideEdit('apply')
                                        : save())
                                }
                                onInlineAsk={onInlineAsk}
                                onAsk={askFromEditor}
                            />
                        </div>
                    </section>
                )}
                {showEmpty && (
                    <section
                        aria-label={t('code_viewer.file_content')}
                        style={
                            fillsColumn ? undefined : { width: fileWidth.width }
                        }
                        className={cn(
                            'relative min-h-0 min-w-0 max-w-full flex-col overflow-hidden',
                            detachedWindow ? 'flex' : 'hidden lg:flex',
                            fillsColumn ? 'flex-1' : 'shrink-0',
                            treePlacement.placement !== 'left' && 'border-l',
                        )}
                    >
                        {!fillsColumn && (
                            <ResizeHandle
                                label={t('code_viewer.resize_file_panel')}
                                className={
                                    treePlacement.placement === 'left'
                                        ? 'right-0 left-auto w-4 translate-x-0'
                                        : 'w-4 translate-x-0'
                                }
                                {...fileWidth.handleProps}
                            />
                        )}
                        {(tabsStart !== undefined || tabsEnd !== undefined) && (
                            <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b px-2">
                                <div className="flex items-center">
                                    {tabsStart}
                                </div>
                                <div className="flex items-center gap-1">
                                    {tabsEnd}
                                </div>
                            </div>
                        )}
                        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
                            <FolderOpen
                                aria-hidden="true"
                                className="size-9 text-muted-foreground/60"
                            />
                            <p className="text-sm font-medium text-foreground">
                                {t('code_viewer.empty_title')}
                            </p>
                            <p className="max-w-xs text-xs text-muted-foreground">
                                {t('code_viewer.empty_hint')}
                            </p>
                            <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={openQuickOpen}
                                >
                                    <Search aria-hidden="true" />
                                    {t('quick_open.find_file')}
                                </Button>
                                {localRoot !== null && (
                                    <Button
                                        type="button"
                                        variant="secondary"
                                        size="sm"
                                        onClick={() => requestCreate(false)}
                                    >
                                        <FilePlus2 aria-hidden="true" />
                                        {t('common.new_file')}
                                    </Button>
                                )}
                            </div>
                        </div>
                    </section>
                )}
                {treePlacement.placement !== 'left' && treePanel}
                {treeDropTarget !== null && (
                    <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-1 z-50 flex gap-1"
                    >
                        {(['left', 'right'] as const).map((placement) => (
                            <div
                                key={placement}
                                className={cn(
                                    'flex flex-1 items-center justify-center rounded-lg border-2 border-dashed text-sm font-medium transition-colors',
                                    treeDropTarget === placement
                                        ? 'border-primary bg-primary/15 text-primary'
                                        : 'border-border/70 bg-background/70 text-muted-foreground',
                                )}
                            >
                                {placement === 'left'
                                    ? t('tree_panel.drop_left')
                                    : t('tree_panel.drop_right')}
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </>
    );
}
