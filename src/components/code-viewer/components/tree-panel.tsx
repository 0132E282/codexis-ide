import { toast } from 'sonner';
import { FileIcon } from '@/components/ai-chat/file-icon';
import {
    ContextMenu,
    ContextMenuContent,
    ContextMenuItem,
    ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { useFullscreen } from '@/hooks/use-fullscreen';
import { ide } from '@/lib/ide';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import {
    AppWindow,
    Check,
    ChevronDown,
    ChevronsDownUp,
    FilePlus2,
    FolderTree,
    GitCompareArrows,
    MoveHorizontal,
    PanelLeft,
    PanelRight,
    PanelRightOpen,
    X,
} from 'lucide-react';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { ResizeHandle } from '@/components/ai-chat/resize-handle';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Field } from '@/components/form';
import { Input } from '@/components/ui/input';
import { LoadingRows } from '@/components/ai-chat/loading-rows';
import type { FileActions } from '@/components/ai-chat/file-context-menu';
import type { usePanelPlacement } from '@/hooks/use-panel-placement';
import type { useResizableWidth } from '@/hooks/use-resizable-width';
import type { AiChatProposal } from '@/types';
import type { LocalChangeList } from '@/components/ai-chat/local-changes';
import { TreeItems } from '@/components/code-viewer/components/tree-items';
import { useStableCallback } from '@/components/code-viewer/hooks/use-stable-callback';
import type { TreeNode } from '@/components/code-viewer/types/tree';

// * macOS (wry) gives the position of a file dragged in from outside in points, the other systems in physical pixels.
const DRAG_POSITION_IN_POINTS = navigator.userAgent.includes('Mac');
const renderNoCreateRow = () => null;

/** * The far-right column, like an editor's explorer: project switcher, header buttons, the Files / Changes switch, the filter and the file tree. */
export function TreePanel({
    sourceName,
    treeWidth,
    hasAdjacentPanel,
    hasWindowButtons = true,
    placement,
    repo,
    repos,
    onViewRepo,
    headerActions,
    isLocal,
    showChangesView = true,
    view,
    onViewChange,
    changedFileCount,
    localChanges,
    filter,
    onFilterChange,
    onCollapseAll,
    onReload,
    onCloseSelected,
    onClosePanel,
    onOpenSeparateWindow,
    paths,
    error,
    tree,
    openDirs,
    onToggle,
    selected,
    onSelect,
    marked,
    onMark,
    onAttach,
    changed,
    changedDirs,
    actions,
    closed,
    onClosedChange,
    createRequest,
    toolbarInfo,
    showNarrow = false,
}: {
    /** The host holds the closed state and draws the button that opens the tree again (the chat grid puts it in its header): closed, the tree draws nothing. */
    /** Drawn after the tree's tools in its toolbar (the project's branch and folder); it gives way first when the toolbar is narrow. */
    toolbarInfo?: ReactNode;
    showNarrow?: boolean;
    /** The account menu button, drawn right of the filter; none, no button. */
    closed?: boolean;
    onClosedChange?: (closed: boolean) => void;
    /** * A new object each time the editor options menu asks for a new file or folder at the project root (local projects). */
    createRequest?: { isFolder: boolean } | null;
    sourceName: string;
    treeWidth: ReturnType<typeof useResizableWidth>;
    /** Keep the tree at its dragged width while an editor or changes panel uses the remaining space. */
    hasAdjacentPanel: boolean;
    /** The native window buttons overlay the top-left of the window; false where they do not. */
    hasWindowButtons?: boolean;
    /** Left or right of the editor (the Move menu); Fill is the maximize below. */
    placement: ReturnType<typeof usePanelPlacement>;
    repo: string;
    repos: string[];
    onViewRepo: (repo: string) => void;
    headerActions?: ReactNode;
    /** * Local projects also have the Changes view. */
    isLocal: boolean;
    showChangesView?: boolean;
    view: 'files' | 'changes';
    onViewChange: (view: 'files' | 'changes') => void;
    /** * How many files git sees as changed (local projects). */
    changedFileCount: number;
    localChanges: LocalChangeList;
    filter: string;
    onFilterChange: (filter: string) => void;
    onCollapseAll: () => void;
    onReload: () => void;
    onCloseSelected: () => void;
    onClosePanel?: () => void;
    onOpenSeparateWindow?: () => void;
    /** * The project's paths, null while the tree is loading. */
    paths: string[] | null;
    error: string | null;
    tree: TreeNode[];
    openDirs: Set<string>;
    onToggle: (path: string) => void;
    selected: string | null;
    onSelect: (path: string) => void;
    marked: Set<string>;
    onMark: (path: string) => void;
    onAttach?: (path: string) => void;
    changed: Map<string, AiChatProposal['action']>;
    changedDirs: Set<string>;
    actions: FileActions;
}) {
    const filterInput = useRef<HTMLInputElement>(null);
    const [ownClosed, setOwnClosed] = useState(false);
    const isClosed = closed ?? ownClosed;
    const setIsClosed = onClosedChange ?? setOwnClosed;
    // * Closing keeps the full column mounted while it slides out (no wait with reduced motion).
    const [previousClosed, setPreviousClosed] = useState(isClosed);
    const [isLeaving, setIsLeaving] = useState(false);
    const [moveMenuOpen, setMoveMenuOpen] = useState(false);
    const [changesFilter, setChangesFilter] = useState('');
    const moveMenuCloseTimer = useRef<number | undefined>(undefined);
    const moveMenuTrigger = useRef<HTMLButtonElement>(null);
    const moveMenuContent = useRef<HTMLDivElement>(null);

    const openMoveMenu = () => {
        window.clearTimeout(moveMenuCloseTimer.current);
        setMoveMenuOpen(true);
    };
    const closeMoveMenuSoon = () => {
        window.clearTimeout(moveMenuCloseTimer.current);
        moveMenuCloseTimer.current = window.setTimeout(() => {
            if (
                document.activeElement !== moveMenuTrigger.current &&
                !moveMenuContent.current?.contains(document.activeElement)
            ) {
                setMoveMenuOpen(false);
            }
        }, 150);
    };

    useEffect(() => () => window.clearTimeout(moveMenuCloseTimer.current), []);

    if (previousClosed !== isClosed) {
        setPreviousClosed(isClosed);
        setIsLeaving(
            isClosed &&
                !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        );
    }

    useEffect(() => {
        if (!isLeaving) {
            return;
        }

        const timer = window.setTimeout(() => setIsLeaving(false), 300);

        return () => window.clearTimeout(timer);
    }, [isLeaving]);

    const onLeft = placement.placement === 'left';
    const isFloating = placement.placement === 'float';
    // * Where a new file or folder is being named (folder: empty is the project root), and the name typed so far.
    const [creating, setCreating] = useState<{
        folder: string;
        isFolder: boolean;
    } | null>(null);
    const [newName, setNewName] = useState('');
    const localRoot = repo.startsWith('local:') ? repo.slice(6) : null;
    const views = showChangesView
        ? (['files', 'changes'] as const)
        : (['files'] as const);

    // * Relative path of the entry marked by "Copy", waiting to be pasted; forgotten when the project changes.
    const [copiedPath, setCopiedPath] = useState<string | null>(null);
    const [copiedRoot, setCopiedRoot] = useState(localRoot);

    if (copiedRoot !== localRoot) {
        setCopiedRoot(localRoot);
        setCopiedPath(null);
    }

    const isFullscreen = useFullscreen() || !hasWindowButtons;
    const rows = useRef<HTMLDivElement>(null);
    // * Latest values for the drop listener, which is set up once per project.
    const reloadRef = useRef(onReload);

    useEffect(() => {
        reloadRef.current = onReload;
    }, [onReload]);

    // * Files dragged in from outside the app: dropped on a folder (or on a file: its folder, or on the empty area: the project root) they are copied there.
    useEffect(() => {
        if (localRoot === null || isClosed) {
            return;
        }

        // * The drop position is physical pixels, except on macOS where wry reports it in points (already the CSS pixels).
        const scale = DRAG_POSITION_IN_POINTS ? 1 : window.devicePixelRatio;
        const target = (x: number, y: number) => {
            const element = document.elementFromPoint(x / scale, y / scale);

            if (element === null || !rows.current?.contains(element)) {
                return null;
            }

            const item = element.closest<HTMLElement>('li[data-path]');

            if (item === null) {
                return { folder: '', item: null };
            }

            const path = item.dataset.path ?? '';

            return item.hasAttribute('aria-expanded')
                ? { folder: path, item }
                : {
                      folder: path.split('/').slice(0, -1).join('/'),
                      item: null,
                  };
        };
        const clearHighlight = () =>
            rows.current
                ?.querySelectorAll('[data-drop-target]')
                .forEach((item) => item.removeAttribute('data-drop-target'));
        let cancelled = false;
        let stop: (() => void) | null = null;

        void getCurrentWebview()
            .onDragDropEvent(({ payload }) => {
                if (payload.type === 'leave') {
                    clearHighlight();

                    return;
                }

                if (payload.type === 'drop') {
                    clearHighlight();
                } else if (
                    payload.type !== 'over' &&
                    payload.type !== 'enter'
                ) {
                    return;
                }

                const hit = target(payload.position.x, payload.position.y);

                if (payload.type !== 'drop') {
                    clearHighlight();
                    hit?.item?.setAttribute('data-drop-target', '');

                    return;
                }

                if (hit === null || payload.paths.length === 0) {
                    return;
                }

                ide.workspaceImport(hit.folder, payload.paths, localRoot)
                    .then((created) => {
                        reloadRef.current();

                        // * The backend skips what it cannot copy (link, closed folder, too large) and still answers; the gap is told.
                        const skipped = payload.paths.length - created.length;

                        toast.success(
                            skipped > 0
                                ? t('tree_panel.imported_partial', {
                                      count: created.length,
                                      skipped,
                                  })
                                : t('tree_panel.imported', {
                                      count: created.length,
                                  }),
                        );
                    })
                    .catch((caught) =>
                        toast.error(
                            t(
                                typeof caught === 'string'
                                    ? caught
                                    : 'common.something_went_wrong',
                            ),
                        ),
                    );
            })
            .then((unlisten) => {
                if (cancelled) {
                    unlisten();
                } else {
                    stop = unlisten;
                }
            })
            .catch(() => undefined);

        return () => {
            cancelled = true;
            stop?.();
        };
    }, [localRoot, isClosed]);

    const startCreate = (folder: string, isFolder: boolean) => {
        setNewName('');
        setCreating({ folder, isFolder });

        // * The folder opens so the name row shows inside it.
        if (folder !== '' && !openDirs.has(folder)) {
            onToggle(folder);
        }
    };

    // * A new request (not the first value) starts naming an entry at the root; a closed tree opens so the name row shows.
    const [seenCreateRequest, setSeenCreateRequest] = useState(createRequest);

    if (createRequest !== seenCreateRequest) {
        setSeenCreateRequest(createRequest);

        if (createRequest != null && isLocal) {
            startCreate('', createRequest.isFolder);
            setIsClosed(false);
        }
    }

    const submitCreate = async () => {
        const name = newName.trim();

        if (creating === null || name === '') {
            setCreating(null);

            return;
        }

        if (name.includes('/')) {
            toast.error(t('common.name_has_slash'));

            return;
        }

        try {
            const created = await ide.workspaceCreate(
                creating.folder,
                name,
                creating.isFolder,
                localRoot ?? undefined,
            );

            setCreating(null);
            onReload();

            if (!creating.isFolder) {
                onSelect(created);
            }
        } catch (caught) {
            toast.error(
                t(
                    typeof caught === 'string'
                        ? caught
                        : 'common.something_went_wrong',
                ),
            );
        }
    };

    const createRow = (depth: number) => (
        <li key="new-entry" role="none">
            <form
                // * Focused a moment after it appears, once the menu that opened it has finished giving the focus back.
                ref={(form) => {
                    if (form !== null) {
                        window.setTimeout(
                            () => form.querySelector('input')?.focus(),
                            60,
                        );
                    }
                }}
                onSubmit={(event) => {
                    event.preventDefault();
                    void submitCreate();
                }}
                style={{ paddingLeft: `${depth * 12 + 8 + 20}px` }}
                className="flex items-center gap-1.5 py-0.5 pr-2"
            >
                <FileIcon name={newName} dir={creating?.isFolder ?? false} />
                <Field
                    name="new-entry-name"
                    className="min-w-0 flex-1 [&_input]:h-7 [&_input]:text-sm"
                    value={newName}
                    autoComplete="off"
                    aria-label={
                        creating?.isFolder
                            ? t('common.new_folder_name')
                            : t('common.new_file_name')
                    }
                    onChange={(event) => setNewName(event.target.value)}
                    onKeyDown={(event) => {
                        if (event.key === 'Escape') {
                            setCreating(null);
                        }
                    }}
                    onBlur={() => setCreating(null)}
                />
            </form>
        </li>
    );
    const pasteEntry = async (folder: string) => {
        if (copiedPath === null || localRoot === null) {
            return;
        }

        try {
            await ide.workspaceCopy(copiedPath, folder, localRoot);
            onReload();

            // * The folder opens so the pasted copy shows inside it.
            if (folder !== '' && !openDirs.has(folder)) {
                onToggle(folder);
            }
        } catch (caught) {
            toast.error(
                t(
                    typeof caught === 'string'
                        ? caught
                        : 'common.something_went_wrong',
                ),
            );
        }
    };
    // * Ctrl/Cmd+C and Ctrl/Cmd+V on the tree: the focused row, else the selected file, is copied; pasting goes into the focused folder, the parent folder of a file, or the project root.
    const handleTreeKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        const key = event.key.toLowerCase();

        if (
            !(event.metaKey || event.ctrlKey) ||
            event.altKey ||
            event.shiftKey ||
            (key !== 'c' && key !== 'v') ||
            localRoot === null
        ) {
            return;
        }

        const target = event.target as HTMLElement;

        if (
            target.closest('input, textarea, select, [contenteditable]') !==
            null
        ) {
            return;
        }

        const row = target.closest<HTMLElement>('button[data-path]');
        const path = row?.dataset.path ?? selected;
        const isFolder =
            row !== null && row !== undefined && 'folder' in row.dataset;

        if (key === 'c') {
            if (path === null || path === '') {
                return;
            }

            event.preventDefault();
            setCopiedPath(path);

            return;
        }

        if (copiedPath === null) {
            return;
        }

        event.preventDefault();
        void pasteEntry(
            path === null
                ? ''
                : isFolder
                  ? path
                  : path.split('/').slice(0, -1).join('/'),
        );
    };
    // * Menus of the rows (and the empty area) start entries through the shared actions.
    const createFromMenu = useStableCallback(startCreate);
    const pasteFromMenu = useStableCallback(
        (folder: string) => void pasteEntry(folder),
    );
    const treeActions: FileActions = useMemo(
        () => ({
            ...actions,
            create: isLocal ? createFromMenu : undefined,
            copyEntry: localRoot === null ? undefined : setCopiedPath,
            paste: localRoot === null ? undefined : pasteFromMenu,
            canPaste: copiedPath !== null,
        }),
        [
            actions,
            isLocal,
            localRoot,
            copiedPath,
            createFromMenu,
            pasteFromMenu,
        ],
    );
    const matchingChanges = localChanges.files?.filter((file) =>
        file.path
            .toLocaleLowerCase()
            .includes(changesFilter.trim().toLocaleLowerCase()),
    );

    if (isClosed && !isLeaving && closed !== undefined) {
        return null;
    }

    if (isClosed && !isLeaving) {
        return (
            <aside
                aria-label={t('tree_panel.file_tree_name', {
                    name: sourceName,
                })}
                className={cn(
                    'hidden w-10 shrink-0 flex-col items-center pt-2 md:flex',
                    onLeft ? 'mr-auto border-r' : 'ml-auto border-l',
                )}
            >
                <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t('tree_panel.open')}
                    title={t('tree_panel.open')}
                    onClick={() => setIsClosed(false)}
                    className="text-muted-foreground"
                >
                    <PanelRightOpen aria-hidden="true" />
                </Button>
            </aside>
        );
    }

    return (
        <aside
            aria-label={t('tree_panel.file_tree_name', { name: sourceName })}
            style={{ width: treeWidth.width }}
            className={cn(
                // * Without adjacent content, fill the wider bottom-panel column instead of leaving an empty strip.
                '@container/tree relative min-h-0 min-w-0 max-w-full shrink-0 flex-col',
                showNarrow ? 'flex' : 'hidden md:flex',
                !hasAdjacentPanel && 'grow',
                // * It slides in when opened again (it is not mounted while closed), and slides back out for a moment when closing.
                'duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:animate-none',
                isLeaving
                    ? 'animate-out fade-out-0 fill-mode-forwards pointer-events-none'
                    : 'animate-in fade-in-0',
                isLeaving
                    ? onLeft
                        ? 'slide-out-to-left-6'
                        : 'slide-out-to-right-6'
                    : onLeft
                      ? 'slide-in-from-left-6'
                      : 'slide-in-from-right-6',
                // * Floating: a card over the window (it stays mounted, and takes no room from the editor).
                isFloating
                    ? 'bg-background fixed top-16 right-4 bottom-4 z-30 rounded-lg border shadow-xl'
                    : onLeft
                      ? 'mr-auto border-r'
                      : 'ml-auto border-l',
            )}
        >
            {hasAdjacentPanel &&
                (placement.placement === 'left' ||
                    placement.placement === 'right') && (
                    <ResizeHandle
                        label={t('tree_panel.resize_file_tree')}
                        className={
                            onLeft
                                ? 'right-0 left-auto w-4 translate-x-0'
                                : 'w-4 translate-x-0'
                        }
                        {...treeWidth.handleProps}
                    />
                )}
            <div
                role="toolbar"
                aria-label={t('tree_panel.tools')}
                className={cn(
                    'flex h-9 shrink-0 items-center gap-0.5 border-b bg-sidebar/50 px-2',
                    // * On the left the tree is the leftmost column (the sidebar floats over it), so the window buttons sit over its toolbar: start after them.
                    onLeft && !isFullscreen && 'pl-20',
                )}
            >
                <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t('tree_panel.collapse_all')}
                    title={t('tree_panel.collapse_all')}
                    onClick={onCollapseAll}
                    className="text-muted-foreground"
                >
                    <ChevronsDownUp aria-hidden="true" />
                </Button>
                {toolbarInfo !== undefined && (
                    <span className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden pl-1">
                        {toolbarInfo}
                    </span>
                )}
                <DropdownMenu
                    modal={false}
                    open={moveMenuOpen}
                    onOpenChange={(open) => {
                        window.clearTimeout(moveMenuCloseTimer.current);
                        setMoveMenuOpen(open);
                    }}
                >
                    <DropdownMenuTrigger asChild>
                        <Button
                            ref={moveMenuTrigger}
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            draggable
                            aria-label={t('tree_panel.move_to_other_side')}
                            title={t('tree_panel.move_to_other_side')}
                            onPointerEnter={openMoveMenu}
                            onPointerLeave={closeMoveMenuSoon}
                            onBlur={(event) => {
                                if (
                                    !(event.relatedTarget instanceof Node) ||
                                    !moveMenuContent.current?.contains(
                                        event.relatedTarget,
                                    )
                                ) {
                                    setMoveMenuOpen(false);
                                }
                            }}
                            onDragStart={(event) => {
                                setMoveMenuOpen(false);
                                event.dataTransfer.setData(
                                    'application/x-ide-file-tree-panel',
                                    'file-tree',
                                );
                                event.dataTransfer.effectAllowed = 'move';
                            }}
                            className="cursor-grab text-muted-foreground active:cursor-grabbing"
                        >
                            <MoveHorizontal aria-hidden="true" />
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                        ref={moveMenuContent}
                        align="end"
                        side="bottom"
                        className="min-w-0 p-1"
                        onKeyDown={(event) => {
                            if (
                                event.key !== 'ArrowLeft' &&
                                event.key !== 'ArrowRight'
                            ) {
                                return;
                            }
                            const items = Array.from(
                                event.currentTarget.querySelectorAll<HTMLElement>(
                                    '[role="menuitemradio"], [role="menuitem"]',
                                ),
                            );
                            const current = items.indexOf(
                                document.activeElement as HTMLElement,
                            );
                            if (current === -1 || items.length === 0) {
                                return;
                            }
                            event.preventDefault();
                            const offset = event.key === 'ArrowRight' ? 1 : -1;
                            items[
                                (current + offset + items.length) % items.length
                            ]?.focus();
                        }}
                        onPointerEnter={openMoveMenu}
                        onPointerLeave={closeMoveMenuSoon}
                        onBlur={(event) => {
                            if (
                                !(event.relatedTarget instanceof Node) ||
                                (!event.currentTarget.contains(
                                    event.relatedTarget,
                                ) &&
                                    event.relatedTarget !==
                                        moveMenuTrigger.current)
                            ) {
                                setMoveMenuOpen(false);
                            }
                        }}
                    >
                        <div className="flex items-center gap-1">
                            <DropdownMenuItem
                                aria-checked={placement.placement === 'left'}
                                aria-label={t('panel_menu.left')}
                                title={t('panel_menu.left')}
                                role="menuitemradio"
                                onSelect={() => placement.setPlacement('left')}
                                className={cn(
                                    'size-8 justify-center p-0',
                                    placement.placement === 'left' &&
                                        'bg-accent text-accent-foreground ring-1 ring-inset ring-primary/40',
                                )}
                            >
                                <PanelLeft aria-hidden="true" />
                            </DropdownMenuItem>
                            <DropdownMenuItem
                                aria-checked={placement.placement === 'right'}
                                aria-label={t('panel_menu.right')}
                                title={t('panel_menu.right')}
                                role="menuitemradio"
                                onSelect={() => placement.setPlacement('right')}
                                className={cn(
                                    'size-8 justify-center p-0',
                                    placement.placement === 'right' &&
                                        'bg-accent text-accent-foreground ring-1 ring-inset ring-primary/40',
                                )}
                            >
                                <PanelRight aria-hidden="true" />
                            </DropdownMenuItem>
                            {onOpenSeparateWindow !== undefined && (
                                <DropdownMenuItem
                                    onSelect={onOpenSeparateWindow}
                                    aria-label={t('panel_menu.separate_window')}
                                    title={t('panel_menu.separate_window')}
                                    className="size-8 justify-center p-0"
                                >
                                    <AppWindow aria-hidden="true" />
                                </DropdownMenuItem>
                            )}
                        </div>
                    </DropdownMenuContent>
                </DropdownMenu>
                <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={
                        onClosePanel !== undefined
                            ? t('workspace_pane.hide_files')
                            : selected !== null
                              ? t('file_tabs.close_name', {
                                    name:
                                        selected.split(/[\\/]/).pop() ??
                                        selected,
                                })
                              : isLocal && view === 'changes'
                                ? t('changes_panel.close')
                                : t('common.close')
                    }
                    title={
                        onClosePanel !== undefined
                            ? t('workspace_pane.hide_files')
                            : selected !== null
                              ? t('file_tabs.close_name', {
                                    name:
                                        selected.split(/[\\/]/).pop() ??
                                        selected,
                                })
                              : isLocal && view === 'changes'
                                ? t('changes_panel.close')
                                : t('common.close')
                    }
                    disabled={
                        onClosePanel === undefined &&
                        selected === null &&
                        (!isLocal || view !== 'changes')
                    }
                    onClick={onClosePanel ?? onCloseSelected}
                    className="ml-auto text-muted-foreground"
                >
                    <X aria-hidden="true" />
                </Button>
            </div>
            {isLocal && (
                <div
                    role="tablist"
                    aria-label={t('tree_panel.views')}
                    className="flex min-w-0 items-center gap-1 border-b bg-muted/40 p-1.5"
                >
                    {views.map((tab) => {
                        const label = t(
                            tab === 'files'
                                ? 'tree_panel.tree_tab'
                                : 'common.changes',
                        );
                        const hasCount =
                            tab === 'changes' && changedFileCount > 0;
                        const TabIcon =
                            tab === 'files' ? FolderTree : GitCompareArrows;
                        return (
                            <button
                                key={tab}
                                type="button"
                                role="tab"
                                aria-selected={view === tab}
                                aria-label={
                                    hasCount
                                        ? `${label} (${changedFileCount})`
                                        : undefined
                                }
                                tabIndex={view === tab ? 0 : -1}
                                onClick={() => onViewChange(tab)}
                                onKeyDown={(event) => {
                                    let next: (typeof views)[number] | null =
                                        null;
                                    if (
                                        event.key === 'ArrowLeft' ||
                                        event.key === 'ArrowRight'
                                    ) {
                                        const currentIndex = views.findIndex(
                                            (viewItem) => viewItem === tab,
                                        );
                                        const direction =
                                            event.key === 'ArrowRight' ? 1 : -1;
                                        next =
                                            views[
                                                (currentIndex +
                                                    direction +
                                                    views.length) %
                                                    views.length
                                            ] ?? null;
                                    } else if (event.key === 'Home') {
                                        next = views[0] ?? null;
                                    } else if (event.key === 'End') {
                                        next = views[views.length - 1] ?? null;
                                    }
                                    if (next === null) {
                                        return;
                                    }
                                    event.preventDefault();
                                    onViewChange(next);
                                    (
                                        event.currentTarget.parentElement?.querySelector(
                                            `[data-tree-view="${next}"]`,
                                        ) as HTMLButtonElement | null
                                    )?.focus();
                                }}
                                data-tree-view={tab}
                                className={cn(
                                    'flex h-8 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-md border px-2 text-xs font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                                    view === tab
                                        ? 'border-border bg-background text-foreground shadow-sm'
                                        : 'border-transparent text-muted-foreground hover:bg-accent/50 hover:text-foreground',
                                )}
                            >
                                <TabIcon
                                    aria-hidden="true"
                                    className="size-3.5 shrink-0"
                                />
                                <span className="truncate">{label}</span>
                                {hasCount && (
                                    <span
                                        aria-hidden="true"
                                        className="shrink-0 rounded-full bg-primary/15 px-1.5 text-[11px] leading-4 text-primary"
                                    >
                                        {changedFileCount}
                                    </span>
                                )}
                            </button>
                        );
                    })}
                </div>
            )}
            {(repos.length > 1 || headerActions) && (
                <header className="flex h-12 items-center gap-2 border-b bg-sidebar/30 px-3">
                    {repos.length > 1 ? (
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <button
                                    type="button"
                                    aria-label={t(
                                        'tree_panel.choose_aproject_to',
                                    )}
                                    className="flex min-w-0 items-center gap-1 rounded-md px-1 py-1 text-sm font-medium hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                                >
                                    <span className="truncate">
                                        {sourceName}
                                    </span>
                                    <ChevronDown
                                        aria-hidden="true"
                                        className="size-4 shrink-0 text-muted-foreground"
                                    />
                                </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="start">
                                {repos.map((item) => (
                                    <DropdownMenuItem
                                        key={item}
                                        onSelect={() => onViewRepo(item)}
                                        className="justify-between gap-3"
                                    >
                                        <span className="truncate">
                                            {item.startsWith('local:')
                                                ? t(
                                                      'common.local_machine_name',
                                                      {
                                                          name: item.slice(6),
                                                      },
                                                  )
                                                : item}
                                        </span>
                                        {item === repo && (
                                            <Check aria-hidden="true" />
                                        )}
                                    </DropdownMenuItem>
                                ))}
                            </DropdownMenuContent>
                        </DropdownMenu>
                    ) : null}
                    <span className="mx-auto flex shrink-0 items-center gap-0.5">
                        {headerActions}
                    </span>
                </header>
            )}
            {view === 'changes' && isLocal ? (
                <nav
                    aria-label={t('common.changes')}
                    className="flex min-h-0 flex-1 flex-col gap-2 p-2"
                >
                    <Input
                        value={changesFilter}
                        onChange={(event) =>
                            setChangesFilter(event.target.value)
                        }
                        aria-label={t('changes_panel.search_files')}
                        placeholder={t('changes_panel.search_files')}
                        className="h-8"
                    />
                    {localChanges.error !== null ? (
                        <p
                            role="alert"
                            className="px-2 text-sm text-destructive"
                        >
                            {localChanges.error}
                        </p>
                    ) : localChanges.files === null ? (
                        <LoadingRows rows={10} className="px-2" />
                    ) : !localChanges.git ? (
                        <p className="px-2 text-xs text-muted-foreground">
                            {t('local_changes.this_folder_is_not')}
                        </p>
                    ) : localChanges.files.length === 0 ? (
                        <p className="px-2 text-xs text-muted-foreground">
                            {t('local_changes.no_changes_since_the')}
                        </p>
                    ) : matchingChanges?.length === 0 ? (
                        <p className="px-2 text-xs text-muted-foreground">
                            {t('changes_panel.no_matching_files')}
                        </p>
                    ) : (
                        <ul className="min-h-0 flex-1 overflow-y-auto">
                            {matchingChanges?.map((file) => (
                                <li key={file.path}>
                                    <button
                                        type="button"
                                        disabled={file.status === 'D'}
                                        title={
                                            file.status === 'D'
                                                ? t(
                                                      'changes_panel.deleted_cannot_open',
                                                  )
                                                : file.path
                                        }
                                        onClick={() => onSelect(file.path)}
                                        className="flex w-full items-center gap-2 rounded-sm px-2 py-1 text-left text-xs hover:bg-accent disabled:cursor-not-allowed disabled:opacity-60"
                                    >
                                        <FileIcon
                                            name={file.path}
                                            dir={false}
                                        />
                                        <span className="min-w-0 flex-1 truncate">
                                            {file.path}
                                        </span>
                                        <span className="text-muted-foreground">
                                            {file.status}
                                        </span>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                </nav>
            ) : (
                <nav
                    aria-label={t('tree_panel.file_tree')}
                    className="flex min-h-0 flex-1 flex-col gap-2 p-2"
                >
                    <div className="flex items-center gap-1">
                        <Input
                            ref={filterInput}
                            value={filter}
                            onChange={(event) =>
                                onFilterChange(event.target.value)
                            }
                            aria-label={t('tree_panel.filter_files')}
                            placeholder={t('tree_panel.filter_files2')}
                            className="h-8"
                        />
                    </div>
                    <div
                        ref={rows}
                        tabIndex={-1}
                        onKeyDown={handleTreeKeyDown}
                        className="flex min-h-0 flex-1 flex-col overflow-y-auto outline-none [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-muted-foreground/30 [&::-webkit-scrollbar-track]:bg-transparent [&_li[data-drop-target]>button]:bg-accent [&_li[data-drop-target]>button]:ring-1 [&_li[data-drop-target]>button]:ring-ring"
                    >
                        {paths === null ? (
                            <LoadingRows rows={10} className="px-2" />
                        ) : error !== null ? (
                            <p
                                role="alert"
                                className="px-2 text-sm text-destructive"
                            >
                                {error}
                            </p>
                        ) : tree.length === 0 && creating === null ? (
                            <div className="mx-1 flex flex-col items-center gap-2 rounded-md border border-dashed bg-sidebar/20 px-3 py-5 text-center">
                                <FilePlus2
                                    aria-hidden="true"
                                    className="size-5 text-muted-foreground/70"
                                />
                                <p className="text-xs text-muted-foreground">
                                    {t('tree_panel.no_files')}
                                </p>
                                {isLocal && filter.trim() === '' && (
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="xs"
                                        onClick={() => startCreate('', false)}
                                    >
                                        {t('common.new_file')}
                                    </Button>
                                )}
                            </div>
                        ) : (
                            <TreeItems
                                nodes={tree}
                                depth={0}
                                openDirs={openDirs}
                                onToggle={onToggle}
                                selected={selected}
                                onSelect={onSelect}
                                marked={marked}
                                onAttach={onAttach}
                                onMark={onMark}
                                changed={changed}
                                changedDirs={changedDirs}
                                actions={treeActions}
                                createIn={
                                    creating === null ? null : creating.folder
                                }
                                renderCreateRow={
                                    creating === null
                                        ? renderNoCreateRow
                                        : createRow
                                }
                            />
                        )}
                        {/* * The empty area below the rows: a right-click there creates at the project root. */}
                        {isLocal && (
                            <ContextMenu>
                                <ContextMenuTrigger asChild>
                                    <div className="min-h-12 flex-1" />
                                </ContextMenuTrigger>
                                <ContextMenuContent
                                    className="w-56"
                                    onCloseAutoFocus={(event) =>
                                        event.preventDefault()
                                    }
                                >
                                    <ContextMenuItem
                                        onSelect={() => startCreate('', false)}
                                    >
                                        {t('common.new_file')}
                                    </ContextMenuItem>
                                    <ContextMenuItem
                                        onSelect={() => startCreate('', true)}
                                    >
                                        {t('common.new_folder')}
                                    </ContextMenuItem>
                                    <ContextMenuItem
                                        disabled={copiedPath === null}
                                        onSelect={() => void pasteEntry('')}
                                    >
                                        {t('file_context_menu.paste')}
                                    </ContextMenuItem>
                                </ContextMenuContent>
                            </ContextMenu>
                        )}
                    </div>
                </nav>
            )}
        </aside>
    );
}
