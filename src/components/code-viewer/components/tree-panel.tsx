import type { FileActions } from '@/components/ai-chat/file-context-menu';
import { LoadingRows } from '@/components/ai-chat/loading-rows';
import { ResizeHandle } from '@/components/ai-chat/resize-handle';
import { TreeItems } from '@/components/code-viewer/components/tree-items';
import type { TreeNode } from '@/components/code-viewer/types/tree';
import { Button } from '@/components/ui/button';
import {
    ContextMenu,
    ContextMenuContent,
    ContextMenuItem,
    ContextMenuTrigger,
} from '@/components/ui/context-menu';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import type { usePanelPlacement } from '@/hooks/use-panel-placement';
import type { useResizableWidth } from '@/hooks/use-resizable-width';
import { t } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { AiChatProposal } from '@/types';
import {
    Check,
    ChevronDown,
    ChevronsDownUp,
    FilePlus2,
    List,
    PanelRightOpen,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useTreePanelModel } from './use-tree-panel-model';

// * macOS (wry) gives the position of a file dragged in from outside in points, the other systems in physical pixels.
export const DRAG_POSITION_IN_POINTS = navigator.userAgent.includes('Mac');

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
    view,
    onViewChange,
    changedFileCount,
    filter,
    onFilterChange,
    onCollapseAll,
    onReload,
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
}: {
    /** The host holds the closed state and draws the button that opens the tree again (the chat grid puts it in its header): closed, the tree draws nothing. */
    /** Drawn after the tree's tools in its toolbar (the project's branch and folder); it gives way first when the toolbar is narrow. */
    toolbarInfo?: ReactNode;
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
    view: 'files' | 'changes';
    onViewChange: (view: 'files' | 'changes') => void;
    /** * How many files git sees as changed (local projects). */
    changedFileCount: number;
    filter: string;
    onFilterChange: (filter: string) => void;
    onCollapseAll: () => void;
    onReload: () => void;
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
    const {
        filterInput,
        isClosed,
        setIsClosed,
        isLeaving,
        onLeft,
        isFloating,
        creating,
        copiedPath,
        isFullscreen,
        rows,
        startCreate,
        createRow,
        pasteEntry,
        handleTreeKeyDown,
        treeActions,
    } = useTreePanelModel({
        sourceName,
        treeWidth,
        hasAdjacentPanel,
        hasWindowButtons,
        placement,
        repo,
        repos,
        onViewRepo,
        headerActions,
        isLocal,
        view,
        onViewChange,
        changedFileCount,
        filter,
        onFilterChange,
        onCollapseAll,
        onReload,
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
    });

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
                'relative hidden min-h-0 max-w-full shrink-0 flex-col md:flex',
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
            {hasAdjacentPanel && (
                <ResizeHandle
                    label={t('tree_panel.resize_file_tree')}
                    className={cn(
                        'w-2 translate-x-0',
                        onLeft && 'right-0 left-auto',
                    )}
                    {...treeWidth.handleProps}
                />
            )}
            <div
                role="toolbar"
                aria-label={t('tree_panel.tools')}
                className={cn(
                    'flex h-12 shrink-0 items-center gap-0.5 border-b bg-sidebar/50 px-2',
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
                {isLocal && (
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={t('tree_panel.toggle_view')}
                        title={t('tree_panel.toggle_view')}
                        aria-pressed={view === 'changes'}
                        onClick={() =>
                            onViewChange(view === 'files' ? 'changes' : 'files')
                        }
                        // * `sm` (not `icon-sm`): the button grows to fit the count, so the number is not squeezed against the icon.
                        className={cn(
                            'min-w-8 gap-1 px-2',
                            view === 'changes'
                                ? 'bg-accent text-accent-foreground'
                                : 'text-muted-foreground',
                        )}
                    >
                        <List aria-hidden="true" className="size-4" />
                        {changedFileCount > 0 && (
                            <span className="text-xs leading-none tabular-nums">
                                {changedFileCount}
                            </span>
                        )}
                    </Button>
                )}
                {toolbarInfo !== undefined && (
                    <span className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden pl-1">
                        {toolbarInfo}
                    </span>
                )}
            </div>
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
            <nav
                aria-label={t('tree_panel.file_tree')}
                className="flex min-h-0 flex-1 flex-col gap-2 p-2"
            >
                <div className="flex items-center gap-1">
                    <Input
                        ref={filterInput}
                        value={filter}
                        onChange={(event) => onFilterChange(event.target.value)}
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
                            renderCreateRow={createRow}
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
        </aside>
    );
}
