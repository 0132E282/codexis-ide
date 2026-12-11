import { Folder, FolderOpen, Plus, Trash2 } from 'lucide-react';
import {
    Fragment,
    lazy,
    Suspense,
    useEffect,
    useMemo,
    useRef,
    useState,
    type ReactNode,
} from 'react';
import { useRunningRoots } from '@/components/shell/chat/use-chat-session';
import { SidebarConversationItem } from '@/components/shell/sidebar-conversation-item';
import { Button } from '@/components/ui/button';
import Field from '@/components/form/field';
import type { ChatConversation, Project } from '@/lib/ide';
import { beginSplitDrag } from '@/lib/split-drag';
import { cn } from '@/lib/utils';
import { t } from '@/lib/i18n';

const loadNewProjectDialog = () =>
    import('@/components/shell/new-project-dialog').then((module) => ({
        default: module.NewProjectDialog,
    }));
const NewProjectDialog = lazy(loadNewProjectDialog);
const SIDEBAR_CONVERSATION_PAGE_SIZE = 20;

const plain = (text: string) =>
    text
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .toLowerCase();

function SidebarConversationList({
    conversations,
    currentConversation,
    activeRoot,
    onOpenConversation,
    onDeleteConversation,
    onOpenInSplit,
    onNewChat,
    rootRef,
    pinnedConversationIds,
    onTogglePinConversation,
}: {
    conversations: ChatConversation[];
    currentConversation: number | null;
    activeRoot: string | null;
    onOpenConversation: (id: number) => void;
    onDeleteConversation: (id: number) => void;
    onOpenInSplit: (root: string, conversation: number, title: string) => void;
    onNewChat: () => void;
    rootRef: { current: HTMLElement | null };
    pinnedConversationIds: number[];
    onTogglePinConversation: (id: number) => void;
}) {
    const [visibleCount, setVisibleCount] = useState(
        SIDEBAR_CONVERSATION_PAGE_SIZE,
    );
    const sentinelRef = useRef<HTMLLIElement | null>(null);
    const pinOrder = useMemo(
        () => new Map(pinnedConversationIds.map((id, index) => [id, index])),
        [pinnedConversationIds],
    );
    const orderedConversations = useMemo(
        () =>
            [...conversations].sort((left, right) => {
                const leftOrder = pinOrder.get(left.id);
                const rightOrder = pinOrder.get(right.id);

                if (leftOrder === undefined) {
                    return rightOrder === undefined ? 0 : 1;
                }

                return rightOrder === undefined ? -1 : leftOrder - rightOrder;
            }),
        [conversations, pinOrder],
    );
    const visibleConversations = orderedConversations.slice(
        0,
        Math.min(visibleCount, orderedConversations.length),
    );
    const orderedCurrentIndex = orderedConversations.findIndex(
        (conversation) => conversation.id === currentConversation,
    );
    const orderedCurrentOutsideWindow =
        orderedCurrentIndex >= visibleConversations.length &&
        orderedCurrentIndex !== -1
            ? orderedConversations[orderedCurrentIndex]
            : null;

    useEffect(() => {
        const root = rootRef.current;
        const sentinel = sentinelRef.current;

        if (
            root === null ||
            sentinel === null ||
            visibleCount >= orderedConversations.length
        ) {
            return;
        }

        const observer = new IntersectionObserver(
            (entries) => {
                if (entries.some((entry) => entry.isIntersecting)) {
                    setVisibleCount((count) =>
                        Math.min(
                            count + SIDEBAR_CONVERSATION_PAGE_SIZE,
                            orderedConversations.length,
                        ),
                    );
                }
            },
            { root, rootMargin: '160px' },
        );

        observer.observe(sentinel);

        return () => observer.disconnect();
    }, [orderedConversations.length, rootRef, visibleCount]);

    return (
        <>
            <button
                type="button"
                onClick={onNewChat}
                className="flex min-h-8 w-full items-center gap-2 rounded-md px-2 text-left text-sm text-muted-foreground transition-colors duration-150 hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none motion-reduce:transition-none"
            >
                <Plus aria-hidden="true" className="size-3.5 text-primary" />
                {t('sidebar.new_conversation')}
            </button>
            <ul className="mt-0.5 flex flex-col gap-0.5">
                {visibleConversations.map((conversation) => (
                    <SidebarConversationItem
                        key={conversation.id}
                        conversation={conversation}
                        isCurrent={conversation.id === currentConversation}
                        isPinned={pinOrder.has(conversation.id)}
                        activeRoot={activeRoot}
                        onOpenConversation={onOpenConversation}
                        onDeleteConversation={onDeleteConversation}
                        onTogglePinConversation={onTogglePinConversation}
                        onOpenInSplit={onOpenInSplit}
                    />
                ))}
                {orderedCurrentOutsideWindow !== null && (
                    <SidebarConversationItem
                        key={orderedCurrentOutsideWindow.id}
                        conversation={orderedCurrentOutsideWindow}
                        isCurrent
                        isPinned={pinOrder.has(orderedCurrentOutsideWindow.id)}
                        activeRoot={activeRoot}
                        onOpenConversation={onOpenConversation}
                        onDeleteConversation={onDeleteConversation}
                        onTogglePinConversation={onTogglePinConversation}
                        onOpenInSplit={onOpenInSplit}
                    />
                )}
                {visibleCount < orderedConversations.length && (
                    <li ref={sentinelRef} aria-hidden="true" className="h-px" />
                )}
            </ul>
        </>
    );
}

export function Sidebar({
    projects,
    activeId,
    startupName,
    selected,
    error,
    onSelect,
    onSelectStartup,
    onCreated,
    onRemove,
    conversations,
    pinnedConversationIds,
    onTogglePinConversation,
    currentConversation,
    showConversations = true,
    onOpenConversation,
    onDeleteConversation,
    activeRoot,
    onOpenInSplit,
    onNewChat,
    toggle,
    hasWindowButtons = true,
    compactTitlebar = false,
}: {
    projects: Project[];
    activeId: string | null;
    startupName: string | null;
    selected: boolean;
    error: string | null;
    onSelect: (id: string) => void;
    onSelectStartup: () => void;
    onCreated: (project: Project) => void;
    onRemove: (id: string | null) => void;
    conversations: ChatConversation[];
    pinnedConversationIds: number[];
    onTogglePinConversation: (id: number) => void;
    currentConversation: number | null;
    showConversations?: boolean;
    onOpenConversation: (id: number) => void;
    onDeleteConversation: (id: number) => void;
    activeRoot: string | null;
    onOpenInSplit: (root: string, conversation: number, title: string) => void;
    onNewChat: () => void;
    toggle?: ReactNode;
    hasWindowButtons?: boolean;
    compactTitlebar?: boolean;
}) {
    const [query, setQuery] = useState('');
    const [foldedId, setFoldedId] = useState<string | null | undefined>(
        undefined,
    );
    const navRef = useRef<HTMLElement | null>(null);

    useEffect(() => {
        const timer = window.setTimeout(
            () => void loadNewProjectDialog(),
            1500,
        );

        return () => window.clearTimeout(timer);
    }, []);

    const needle = plain(query.trim());
    const runningRoots = useRunningRoots();
    const rows: { id: string | null; name: string; folders?: string[] }[] =
        projects.length > 0
            ? projects
            : startupName !== null
              ? [{ id: null, name: startupName }]
              : [];
    const visible = rows.filter((row) => plain(row.name).includes(needle));

    const newProjectButton = (
        <Button type="button" variant="ghost" size="sm" className="gap-1.5">
            <Plus aria-hidden="true" />
            {t('sidebar.add_new_project')}
        </Button>
    );

    return (
        <aside
            aria-label={t('sidebar.sidebar')}
            className="flex w-full min-w-0 shrink-0 flex-col border-r border-sidebar-border bg-sidebar"
        >
            {!compactTitlebar && (
                <div
                    className={cn(
                        'mb-3 flex h-12 shrink-0 items-center border-b border-sidebar-border select-none',
                        hasWindowButtons ? 'pl-20' : 'pl-3',
                    )}
                >
                    {toggle}
                </div>
            )}
            <div className="flex items-center justify-between px-3 pb-2">
                <h2 className="text-[11px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
                    {t('common.projects')}
                </h2>
                <Suspense fallback={newProjectButton}>
                    <NewProjectDialog onCreated={onCreated}>
                        {newProjectButton}
                    </NewProjectDialog>
                </Suspense>
            </div>
            <div className="px-2.5 pb-3">
                <Field
                    name="sidebar-project-search"
                    autoComplete="off"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    onKeyDown={(event) => {
                        if (event.key === 'Escape') {
                            setQuery('');
                        }
                    }}
                    aria-label={t('common.search_projects')}
                    placeholder={t('common.search_projects2')}
                />
            </div>
            <nav
                ref={navRef}
                aria-label={t('common.projects')}
                className="min-h-0 flex-1 overflow-y-auto px-2 pb-2"
            >
                {error !== null && (
                    <p
                        role="alert"
                        className="px-3 py-2 text-sm text-destructive"
                    >
                        {error}
                    </p>
                )}
                {needle === '' && rows.length === 0 && error === null && (
                    <p className="px-3 py-2 text-sm text-muted-foreground">
                        {t('sidebar.no_projects_yet_choose')}
                    </p>
                )}
                {needle !== '' && visible.length === 0 && (
                    <p className="px-3 py-2 text-sm text-muted-foreground">
                        {t('sidebar.no_project_found')}
                    </p>
                )}
                {visible.map((row) => {
                    const active = selected && row.id === activeId;
                    const folded = foldedId === row.id;
                    const projectRoot = row.folders?.[0];

                    return (
                        <Fragment key={row.id ?? 'startup'}>
                            <div className="group/project relative mb-0.5">
                                <button
                                    type="button"
                                    aria-current={active ? 'true' : undefined}
                                    aria-expanded={
                                        active
                                            ? showConversations && !folded
                                            : undefined
                                    }
                                    onPointerDown={(event) => {
                                        if (projectRoot !== undefined) {
                                            beginSplitDrag(event, {
                                                kind: 'project',
                                                root: projectRoot,
                                                name: row.name,
                                            });
                                        }
                                    }}
                                    onClick={() => {
                                        if (active) {
                                            if (!showConversations) {
                                                return;
                                            }

                                            setFoldedId(
                                                folded ? undefined : row.id,
                                            );

                                            return;
                                        }

                                        setFoldedId(undefined);

                                        if (row.id === null) {
                                            onSelectStartup();
                                        } else {
                                            onSelect(row.id);
                                        }
                                    }}
                                    className={cn(
                                        'flex min-h-9 w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm transition-colors duration-150 ease-out hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none motion-reduce:transition-none',
                                        active &&
                                            'relative bg-sidebar-accent text-sidebar-accent-foreground hover:bg-sidebar-accent before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:rounded-r before:bg-primary',
                                    )}
                                >
                                    {active ? (
                                        <FolderOpen
                                            aria-hidden="true"
                                            className="size-4 shrink-0"
                                        />
                                    ) : (
                                        <Folder
                                            aria-hidden="true"
                                            className="size-4 shrink-0"
                                        />
                                    )}
                                    <span
                                        title={row.name}
                                        className="min-w-0 flex-1 truncate"
                                    >
                                        {row.name}
                                    </span>
                                    <span
                                        title={t(
                                            'sidebar.number_of_conversations',
                                        )}
                                        className="mr-6 shrink-0 text-xs text-muted-foreground tabular-nums"
                                    >
                                        {active ? conversations.length : ''}
                                    </span>
                                </button>
                                {row.folders?.some((folder) =>
                                    runningRoots.has(folder),
                                ) ? (
                                    <span
                                        role="status"
                                        title={t('sidebar.project_running')}
                                        aria-label={t(
                                            'sidebar.project_running',
                                        )}
                                        className="absolute top-1/2 right-3 size-2 -translate-y-1/2 animate-pulse rounded-full bg-primary motion-reduce:animate-none"
                                    />
                                ) : (
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon-xs"
                                        aria-label={t(
                                            'sidebar.remove_project_name_from',
                                            {
                                                name: row.name,
                                            },
                                        )}
                                        title={t(
                                            'sidebar.remove_from_list_the',
                                        )}
                                        onClick={() => onRemove(row.id)}
                                        className="absolute top-1/2 right-1.5 -translate-y-1/2 text-muted-foreground opacity-40 transition-opacity duration-150 group-hover/project:opacity-100 hover:text-destructive focus-visible:opacity-100 motion-reduce:transition-none"
                                    >
                                        <Trash2 aria-hidden="true" />
                                    </Button>
                                )}
                            </div>
                            {active && !folded && showConversations && (
                                <div className="min-w-0 animate-in duration-150 ease-out fade-in slide-in-from-top-1 motion-reduce:animate-none">
                                    <div className="ml-4 border-l border-sidebar-border py-0.5 pl-2">
                                        <SidebarConversationList
                                            key={row.id ?? 'startup'}
                                            conversations={conversations}
                                            pinnedConversationIds={
                                                pinnedConversationIds
                                            }
                                            onTogglePinConversation={
                                                onTogglePinConversation
                                            }
                                            currentConversation={
                                                currentConversation
                                            }
                                            activeRoot={activeRoot}
                                            onOpenConversation={
                                                onOpenConversation
                                            }
                                            onDeleteConversation={
                                                onDeleteConversation
                                            }
                                            onOpenInSplit={onOpenInSplit}
                                            onNewChat={onNewChat}
                                            rootRef={navRef}
                                        />
                                    </div>
                                </div>
                            )}
                        </Fragment>
                    );
                })}
            </nav>
        </aside>
    );
}
