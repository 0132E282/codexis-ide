import {
    ArrowLeft,
    ArrowRight,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    GitBranch,
    MessageSquareText,
    X,
} from 'lucide-react';
import { useId, useMemo, useState, useSyncExternalStore } from 'react';
import type { FormEvent } from 'react';
import { ResizeHandle } from '@/components/ai-chat/resize-handle';
import { LoadingRows } from '@/components/ai-chat/loading-rows';
import type { useResizableWidth } from '@/hooks/use-resizable-width';
import { cn } from '@/lib/utils';
import { OutgoingCommits } from '@/components/code-viewer/components/outgoing-commits';
import { t } from '@/lib/i18n';
import type { AgentSelection } from '@/lib/ide';
import { CommitActions } from '@/components/ai-chat/commit-box';
import type { FileActions } from '@/components/ai-chat/file-context-menu';
import {
    LocalChanges,
    useLocalChanges,
} from '@/components/ai-chat/local-changes';
import type { Change } from '@/components/ai-chat/local-changes';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from '@/components/ui/dialog';
import { DialogClose } from '@/components/ui/dialog';

type ChangeFilter = 'all' | Change['status'];
const DESKTOP_VIEWPORT_QUERY = '(min-width: 64rem)';

function subscribeToDesktopViewport(onChange: () => void) {
    const query = window.matchMedia(DESKTOP_VIEWPORT_QUERY);

    query.addEventListener('change', onChange);

    return () => query.removeEventListener('change', onChange);
}

function isDesktopViewport() {
    return window.matchMedia(DESKTOP_VIEWPORT_QUERY).matches;
}

const FILTERS: { key: ChangeFilter; label: string }[] = [
    { key: 'all', label: 'changes_panel.filter_all' },
    { key: 'M', label: 'changes_panel.filter_modified' },
    { key: 'A', label: 'changes_panel.filter_added' },
    { key: 'D', label: 'changes_panel.filter_deleted' },
];

/** The searchable, filterable changed-file list shared by desktop and mobile. */
function ChangesFilters({
    query,
    onQueryChange,
    filter,
    onFilterChange,
}: {
    query: string;
    onQueryChange: (query: string) => void;
    filter: ChangeFilter;
    onFilterChange: (filter: ChangeFilter) => void;
}) {
    return (
        <div className="flex min-w-0 flex-col gap-2 border-b bg-sidebar/30 p-3">
            <Input
                type="search"
                value={query}
                onChange={(event) => onQueryChange(event.target.value)}
                placeholder={t('changes_panel.search_files')}
                aria-label={t('changes_panel.search_files')}
                className="h-8 text-sm"
            />
            <div
                role="group"
                aria-label={t('changes_panel.filter_status')}
                className="flex min-w-0 gap-1 overflow-x-auto"
            >
                {FILTERS.map(({ key, label }) => (
                    <Button
                        key={key}
                        type="button"
                        size="xs"
                        variant="ghost"
                        aria-pressed={filter === key}
                        onClick={() => onFilterChange(key)}
                        className={cn(
                            'text-muted-foreground',
                            filter === key &&
                                'bg-primary/15 text-foreground ring-1 ring-inset ring-primary/25 hover:bg-primary/20',
                        )}
                    >
                        {t(label)}
                    </Button>
                ))}
            </div>
        </div>
    );
}

function FileNavigation({
    files,
    selectedPath,
    onSelect,
}: {
    files: Change[];
    selectedPath: string | null;
    onSelect: (path: string) => void;
}) {
    const selectedIndex = files.findIndex((file) => file.path === selectedPath);

    if (files.length === 0) {
        return null;
    }

    const selectOffset = (offset: number) => {
        const index = selectedIndex < 0 ? 0 : selectedIndex;
        const nextIndex = (index + offset + files.length) % files.length;

        onSelect(files[nextIndex].path);
    };

    return (
        <div className="flex shrink-0 items-center gap-1">
            <span className="px-1 text-xs text-muted-foreground tabular-nums">
                {t('changes_panel.file_of_count', {
                    current: selectedIndex < 0 ? 1 : selectedIndex + 1,
                    count: files.length,
                })}
            </span>
            <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={t('changes_panel.previous_file')}
                title={t('changes_panel.previous_file')}
                disabled={files.length < 2}
                onClick={() => selectOffset(-1)}
            >
                <ChevronLeft aria-hidden="true" />
            </Button>
            <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={t('changes_panel.next_file')}
                title={t('changes_panel.next_file')}
                disabled={files.length < 2}
                onClick={() => selectOffset(1)}
            >
                <ChevronRight aria-hidden="true" />
            </Button>
        </div>
    );
}

function ReviewNoteComposer({
    path,
    onSend,
}: {
    path: string;
    onSend: (path: string, note: string) => void;
}) {
    const [note, setNote] = useState('');
    const [isOpen, setIsOpen] = useState(false);
    const inputId = useId();

    const send = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const text = note.trim();

        if (text === '') {
            return;
        }

        onSend(path, text);
        setNote('');
        setIsOpen(false);
    };

    return (
        <Dialog open={isOpen} onOpenChange={setIsOpen}>
            <DialogTrigger asChild>
                <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t('changes_panel.review_note_title')}
                    title={t('changes_panel.review_note_title')}
                >
                    <MessageSquareText aria-hidden="true" />
                </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>
                        {t('changes_panel.review_note_title')}
                    </DialogTitle>
                    <DialogDescription className="break-all">
                        {t('changes_panel.review_note_for_file', { path })}
                    </DialogDescription>
                </DialogHeader>
                <form onSubmit={send} className="flex flex-col gap-3">
                    <p className="text-xs text-muted-foreground">
                        {t('changes_panel.review_note_description')}
                    </p>
                    <label htmlFor={inputId} className="sr-only">
                        {t('changes_panel.review_note_title')}
                    </label>
                    <textarea
                        id={inputId}
                        value={note}
                        onChange={(event) => setNote(event.target.value)}
                        placeholder={t('changes_panel.review_note_placeholder')}
                        className="min-h-28 w-full resize-y rounded-sm border border-input bg-card px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
                    />
                    <div className="flex justify-end">
                        <Button
                            type="submit"
                            size="sm"
                            disabled={note.trim() === ''}
                        >
                            {t('changes_panel.send_note_to_agent')}
                        </Button>
                    </div>
                </form>
            </DialogContent>
        </Dialog>
    );
}

/** The column that lists files changed against git HEAD, with commit actions. */
export function ChangesPanel({
    localRoot,
    branch,
    localChanges,
    aiSelection,
    actions,
    onOpenFile,
    onRevealInExplorer,
    width,
    edge,
    isFilling,
    onSendReviewNote,
    startInset = false,
}: {
    localRoot: string;
    branch?: string | null;
    /** Leftmost column of the window: leaves room for the macOS window buttons. */
    startInset?: boolean;
    localChanges: ReturnType<typeof useLocalChanges>;
    /** The AI and model picked in the chat for writing a commit message. */
    aiSelection?: AgentSelection;
    actions: FileActions;
    onOpenFile: (path: string) => void;
    onRevealInExplorer: (path: string) => void;
    /** The column's own width, dragged by its edge; the chat takes the rest. */
    width: ReturnType<typeof useResizableWidth>;
    /** The edge the handle is on: the left one, or the right one when the files sit on the left. */
    edge: 'leading' | 'trailing';
    /** The chat is folded away: the column takes all the room instead of its own width. */
    isFilling: boolean;
    /** Sends a private review note to the current session with the selected file as context. */
    onSendReviewNote?: (path: string, note: string) => void;
}) {
    const isDesktop = useSyncExternalStore(
        subscribeToDesktopViewport,
        isDesktopViewport,
        () => false,
    );
    const [isOpen, setIsOpen] = useState(true);
    const [query, setQuery] = useState('');
    const [filter, setFilter] = useState<ChangeFilter>('all');
    const [selectedPath, setSelectedPath] = useState<string | null>(null);
    const [mobileOpen, setMobileOpen] = useState(false);
    const [mobilePath, setMobilePath] = useState<string | null>(null);

    const filteredFiles = useMemo(() => {
        const needle = query.trim().toLocaleLowerCase();

        return (
            localChanges.files?.filter((file) => {
                const matchesStatus =
                    filter === 'all' || file.status === filter;
                const matchesQuery =
                    needle === '' ||
                    file.path.toLocaleLowerCase().includes(needle);

                return matchesStatus && matchesQuery;
            }) ?? null
        );
    }, [filter, localChanges.files, query]);

    const selectedFile =
        filteredFiles?.find((file) => file.path === selectedPath) ??
        filteredFiles?.[0] ??
        null;
    const mobileFile =
        filteredFiles?.find((file) => file.path === mobilePath) ?? null;

    const displayList = {
        ...localChanges,
        files: filteredFiles,
    };
    const hasFilteredOutAllFiles =
        localChanges.files !== null &&
        localChanges.files.length > 0 &&
        filteredFiles?.length === 0;
    const addedLines = (localChanges.files ?? []).reduce(
        (total, file) => total + (file.added ?? 0),
        0,
    );
    const removedLines = (localChanges.files ?? []).reduce(
        (total, file) => total + (file.removed ?? 0),
        0,
    );

    const renderLocalChanges = (list: typeof displayList) =>
        hasFilteredOutAllFiles ? (
            <p className="m-3 rounded-md border border-dashed bg-sidebar/20 px-3 py-4 text-center text-xs text-muted-foreground">
                {t('changes_panel.no_matching_files')}
            </p>
        ) : (
            <LocalChanges
                root={localRoot}
                list={list}
                onOpenFile={onOpenFile}
                onRevealInExplorer={onRevealInExplorer}
                actions={actions}
                selectedPath={selectedFile?.path ?? null}
                onSelectedPathChange={setSelectedPath}
            />
        );

    const mobileListContent = () => {
        if (localChanges.error !== null) {
            return (
                <p
                    role="alert"
                    className="m-3 rounded-md border border-destructive/20 bg-destructive/5 px-3 py-4 text-center text-xs text-destructive"
                >
                    {localChanges.error}
                </p>
            );
        }

        if (localChanges.files === null) {
            return <LoadingRows rows={8} className="px-4 py-3" />;
        }

        if (!localChanges.git) {
            return (
                <p className="m-3 rounded-md border border-dashed bg-sidebar/20 px-3 py-4 text-center text-xs text-muted-foreground">
                    {t('local_changes.this_folder_is_not')}
                </p>
            );
        }

        if (localChanges.files.length === 0) {
            return (
                <p className="m-3 rounded-md border border-dashed bg-sidebar/20 px-3 py-4 text-center text-xs text-muted-foreground">
                    {t('local_changes.no_changes_since_the')}
                </p>
            );
        }

        if (filteredFiles?.length === 0) {
            return (
                <p className="m-3 rounded-md border border-dashed bg-sidebar/20 px-3 py-4 text-center text-xs text-muted-foreground">
                    {t('changes_panel.no_matching_files')}
                </p>
            );
        }

        return (
            <ul className="min-h-0 flex-1 overflow-y-auto divide-y">
                {(filteredFiles ?? []).map((file) => (
                    <li key={file.path}>
                        <button
                            type="button"
                            aria-label={`${t('local_changes.show_changes')}: ${file.path}`}
                            onClick={() => {
                                setMobilePath(file.path);
                                setSelectedPath(file.path);
                            }}
                            className="flex min-h-12 w-full items-center gap-3 px-4 py-2 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                        >
                            <span
                                aria-hidden="true"
                                className="w-4 shrink-0 text-center text-xs font-medium text-muted-foreground"
                            >
                                {file.status}
                            </span>
                            <span className="min-w-0 flex-1 truncate text-sm">
                                {file.path}
                            </span>
                            <span className="flex shrink-0 gap-2 text-xs tabular-nums">
                                {file.added !== null && file.added > 0 && (
                                    <span className="text-green-700 dark:text-green-400">
                                        +{file.added}
                                    </span>
                                )}
                                {file.removed !== null && file.removed > 0 && (
                                    <span className="text-red-700 dark:text-red-400">
                                        −{file.removed}
                                    </span>
                                )}
                            </span>
                            <ArrowRight
                                aria-hidden="true"
                                className="size-4 shrink-0 text-muted-foreground"
                            />
                        </button>
                    </li>
                ))}
            </ul>
        );
    };

    return (
        <>
            <Button
                type="button"
                variant="secondary"
                className="fixed right-4 bottom-4 z-40 gap-2 shadow-lg lg:hidden"
                onClick={() => {
                    setMobilePath(null);
                    setMobileOpen(true);
                }}
            >
                {t('changes_panel.open_mobile')}
                {(localChanges.files ?? []).length > 0 && (
                    <span className="tabular-nums">
                        {(localChanges.files ?? []).length}
                    </span>
                )}
            </Button>
            <Dialog
                open={mobileOpen}
                onOpenChange={(open) => {
                    setMobileOpen(open);

                    if (!open) {
                        setMobilePath(null);
                    }
                }}
            >
                <DialogContent
                    showCloseButton={false}
                    className="h-[100dvh] max-h-[100dvh] w-screen max-w-none grid-rows-[auto_auto_minmax(0,1fr)] gap-0 overflow-hidden rounded-none p-0 sm:max-w-none"
                >
                    <DialogHeader className="relative border-b bg-sidebar/60 px-4 py-3 pr-12 text-left">
                        <DialogTitle>{t('common.changes')}</DialogTitle>
                        <DialogDescription>
                            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                                <span>
                                    {t('changes_panel.changes_against_git')}
                                </span>
                                {branch != null && (
                                    <span className="inline-flex min-w-0 items-center gap-1 font-mono text-xs">
                                        <GitBranch
                                            aria-hidden="true"
                                            className="size-3.5 shrink-0"
                                        />
                                        <span className="truncate">
                                            {branch}
                                        </span>
                                    </span>
                                )}
                            </span>
                        </DialogDescription>
                        <DialogClose asChild>
                            <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                aria-label={t('changes_panel.close')}
                                className="absolute top-2 right-2"
                            >
                                <X aria-hidden="true" />
                            </Button>
                        </DialogClose>
                    </DialogHeader>
                    <div className="border-b">
                        <ChangesFilters
                            query={query}
                            onQueryChange={setQuery}
                            filter={filter}
                            onFilterChange={setFilter}
                        />
                        {mobileFile !== null && (
                            <div className="flex items-center justify-between border-t px-3 py-2">
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => setMobilePath(null)}
                                >
                                    <ArrowLeft aria-hidden="true" />
                                    {t('changes_panel.back_to_files')}
                                </Button>
                                {onSendReviewNote !== undefined && (
                                    <ReviewNoteComposer
                                        key={mobileFile.path}
                                        path={mobileFile.path}
                                        onSend={onSendReviewNote}
                                    />
                                )}
                                <FileNavigation
                                    files={filteredFiles ?? []}
                                    selectedPath={mobilePath}
                                    onSelect={(path) => {
                                        setMobilePath(path);
                                        setSelectedPath(path);
                                    }}
                                />
                            </div>
                        )}
                    </div>
                    {mobileOpen &&
                        (mobileFile === null ? (
                            mobileListContent()
                        ) : (
                            <div className="min-h-0 overflow-y-auto">
                                {renderLocalChanges({
                                    ...localChanges,
                                    files: [mobileFile],
                                })}
                            </div>
                        ))}
                </DialogContent>
            </Dialog>
            {isDesktop && !mobileOpen && (
                <section
                    aria-label={t('changes_panel.changes_against_git')}
                    style={isFilling ? undefined : { width: width.width }}
                    className={cn(
                        '@container relative hidden min-h-0 max-w-full min-w-0 flex-col overflow-hidden lg:flex [&>*]:@max-[10rem]:hidden',
                        // * With its own width it still gives way when the room is smaller (a group of chats, a wide column): it would spill over the chat otherwise.
                        isFilling ? 'flex-1' : 'shrink',
                        edge === 'leading' && 'border-l',
                    )}
                >
                    {!isFilling && (
                        <ResizeHandle
                            label={t('changes_panel.resize')}
                            className={
                                edge === 'trailing'
                                    ? 'right-0 left-auto translate-x-0'
                                    : 'translate-x-0'
                            }
                            {...width.handleProps}
                        />
                    )}
                    <OutgoingCommits
                        root={localRoot}
                        refreshKey={localChanges.files}
                    />
                    <div
                        className={
                            isOpen
                                ? 'flex min-h-0 flex-1 flex-col'
                                : 'flex shrink-0 flex-col'
                        }
                    >
                        <div
                            className={cn(
                                'flex h-12 shrink-0 items-center gap-1 border-b bg-sidebar/60 px-3 text-sm',
                                startInset && 'pl-[4.5rem]',
                            )}
                        >
                            <button
                                type="button"
                                aria-expanded={isOpen}
                                onClick={() => setIsOpen((current) => !current)}
                                className="flex min-w-0 flex-1 items-center gap-1 rounded-sm text-left font-medium focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                            >
                                {isOpen ? (
                                    <ChevronDown
                                        aria-hidden="true"
                                        className="size-4"
                                    />
                                ) : (
                                    <ChevronRight
                                        aria-hidden="true"
                                        className="size-4"
                                    />
                                )}
                                <span className="truncate">
                                    {t('common.changes')}
                                </span>
                                {(localChanges.files ?? []).length > 0 && (
                                    <span className="rounded-sm bg-accent px-1.5 py-0.5 text-xs font-medium text-primary tabular-nums">
                                        {t('changes_panel.count_files', {
                                            count: (localChanges.files ?? [])
                                                .length,
                                        })}
                                    </span>
                                )}
                            </button>
                            {branch != null && (
                                <span
                                    className="hidden min-w-0 items-center gap-1 rounded-sm border border-border/70 px-1.5 py-0.5 font-mono text-xs text-muted-foreground @min-[36rem]:inline-flex"
                                    title={branch}
                                >
                                    <GitBranch
                                        aria-hidden="true"
                                        className="size-3.5 shrink-0"
                                    />
                                    <span className="max-w-28 truncate">
                                        {branch}
                                    </span>
                                </span>
                            )}
                            {localChanges.files !== null &&
                                (addedLines > 0 || removedLines > 0) && (
                                    <span
                                        aria-label={t(
                                            'changes_panel.line_change_summary',
                                            {
                                                added: addedLines,
                                                removed: removedLines,
                                            },
                                        )}
                                        className="hidden shrink-0 items-center gap-2 text-xs tabular-nums @min-[30rem]:inline-flex"
                                    >
                                        {addedLines > 0 && (
                                            <span className="text-green-700 dark:text-green-400">
                                                +{addedLines}
                                            </span>
                                        )}
                                        {removedLines > 0 && (
                                            <span className="text-red-700 dark:text-red-400">
                                                −{removedLines}
                                            </span>
                                        )}
                                    </span>
                                )}
                            <CommitActions
                                root={localRoot}
                                disabled={
                                    !localChanges.git ||
                                    (localChanges.files ?? []).length === 0
                                }
                                selection={aiSelection ?? null}
                                onCommitted={localChanges.refresh}
                            />
                        </div>
                        {isOpen && (
                            <div className="flex min-h-0 flex-1 flex-col">
                                <ChangesFilters
                                    query={query}
                                    onQueryChange={setQuery}
                                    filter={filter}
                                    onFilterChange={setFilter}
                                />
                                <div className="flex items-center justify-end border-y bg-muted/20 px-2 py-1">
                                    {onSendReviewNote !== undefined &&
                                        selectedFile !== null && (
                                            <ReviewNoteComposer
                                                key={selectedFile.path}
                                                path={selectedFile.path}
                                                onSend={onSendReviewNote}
                                            />
                                        )}
                                    <FileNavigation
                                        files={filteredFiles ?? []}
                                        selectedPath={
                                            selectedFile?.path ?? null
                                        }
                                        onSelect={setSelectedPath}
                                    />
                                </div>
                                {renderLocalChanges(displayList)}
                            </div>
                        )}
                    </div>
                </section>
            )}
        </>
    );
}
