import { Folder, FolderOpen, Plus, Trash2 } from 'lucide-react';
import {
    Fragment,
    lazy,
    Suspense,
    useEffect,
    useMemo,
    useState,
    type ReactNode,
} from 'react';
import { useRunningRoots } from '@/components/shell/chat/use-chat-session';
import { SidebarConversationItem } from '@/components/shell/sidebar-conversation-item';
import {
    SidebarGridGroups,
    buildGridGroups,
} from '@/components/shell/sidebar-grid-groups';
import { Button } from '@/components/ui/button';
import Field from '@/components/form/field';
import type { ChatConversation, Project, GridMember } from '@/lib/ide';
import { cn } from '@/lib/utils';
import { t } from '@/lib/i18n';

// * Opened rarely: fetched when the browser is idle after first paint (the button shows meanwhile).
const loadNewProjectDialog = () =>
    import('@/components/shell/new-project-dialog').then((module) => ({
        default: module.NewProjectDialog,
    }));
const NewProjectDialog = lazy(loadNewProjectDialog);

/** Lower case without accents, so "du an" finds "Dự án". */
const plain = (text: string) =>
    text
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .toLowerCase();

/** A line with a label in the middle, between two sections of the sidebar (the group and the projects). */
function SectionDivider({ label }: { label: string }) {
    return (
        <div
            role="separator"
            aria-label={label}
            className="flex items-center gap-2 px-2.5 pt-2 pb-1 text-xs text-muted-foreground select-none"
        >
            <span className="h-px flex-1 bg-border" />
            {label}
            <span className="h-px flex-1 bg-border" />
        </div>
    );
}

/** Left column: brand, the saved projects (or the start-up folder while there are none) and the account footer. */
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
    currentConversation,
    onOpenConversation,
    onDeleteConversation,
    activeRoot,
    grid,
    openGroup,
    targetGroup,
    onToggleGrid,
    onOpenGroup,
    onNewGroup,
    onRemoveGridProject,
    onNewChat,
    toggle,
    hasWindowButtons = true,
    compactTitlebar = false,
}: {
    projects: Project[];
    /** Saved project that is the open workspace, if any. */
    activeId: string | null;
    /** Name of the folder the IDE started in; listed only while there are no saved projects. */
    startupName: string | null;
    selected: boolean;
    error: string | null;
    onSelect: (id: string) => void;
    onSelectStartup: () => void;
    onCreated: (project: Project) => void;
    /** `null` is the startup folder shown while no project is saved: it is only hidden. */
    onRemove: (id: string | null) => void;
    /** Conversations of the open project, the most recently used first. */
    conversations: ChatConversation[];
    /** The conversation shown in the chat; null until it is loaded. */
    currentConversation: number | null;
    onOpenConversation: (id: number) => void;
    onDeleteConversation: (id: number) => void;
    /** Folder of the open project; null for the start-up folder, whose chats cannot join the grid. */
    activeRoot: string | null;
    /** Chats of the grid, across projects, in grid order (the grid shows from two on). */
    grid: GridMember[];
    /** The group shown in the main area; null when none is. */
    openGroup: number | null;
    /** The group a chat is added to next. */
    targetGroup: number;
    /** Adds the chat to a group, or takes it out when it is in one. */
    onToggleGrid: (root: string, conversation: number, group: number) => void;
    /** Shows a group (it needs two chats). */
    onOpenGroup: (group: number, root?: string) => void;
    /** Starts an empty group; the next chats added go to it. */
    onNewGroup: () => void;
    /** Takes every chat of one project out of one group. */
    onRemoveGridProject: (root: string, group: number) => void;
    /** Starts a new conversation with the AI in the open project. */
    onNewChat: () => void;
    /** The button that folds the sidebar away; it ends up at the left edge of the sidebar header. */
    toggle?: ReactNode;
    /** True while the native window buttons sit at the top-left (every case but fullscreen); the header then leaves room for them. */
    hasWindowButtons?: boolean;
    /** The global compact titlebar owns the leading header row at narrow widths. */
    compactTitlebar?: boolean;
}) {
    const [query, setQuery] = useState('');
    // * The project whose conversations the person folded by clicking it again; undefined: none (null is the start-up folder).
    const [foldedId, setFoldedId] = useState<string | null | undefined>(
        undefined,
    );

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
    // * The groups of the chat grid and the chats in it, worked out again only when the grid changes.
    const gridGroups = useMemo(
        () => buildGridGroups(grid, targetGroup),
        [grid, targetGroup],
    );
    const gridConversations = useMemo(
        () => new Set(grid.map((member) => member.conversation)),
        [grid],
    );
    const nextGroup = Math.max(...gridGroups.map((entry) => entry.group)) + 1;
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
            {/* * The native window buttons are always shown at the top-left, so the sidebar toggle starts after them. */}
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
                {grid.length > 0 && (
                    <SectionDivider label={t('sidebar.group_section')} />
                )}
                {grid.length > 0 && (
                    <SidebarGridGroups
                        grid={grid}
                        gridGroups={gridGroups}
                        projects={projects}
                        openGroup={openGroup}
                        targetGroup={targetGroup}
                        onOpenGroup={onOpenGroup}
                        onNewGroup={onNewGroup}
                        onRemoveGridProject={onRemoveGridProject}
                    />
                )}
                {grid.length > 0 && visible.length > 0 && (
                    <SectionDivider label={t('common.projects')} />
                )}
                {visible.map((row) => {
                    const active = selected && row.id === activeId;
                    const folded = foldedId === row.id;

                    return (
                        <Fragment key={row.id ?? 'startup'}>
                            <div className="group/project relative mb-0.5">
                                <button
                                    type="button"
                                    aria-current={active ? 'true' : undefined}
                                    aria-expanded={active ? !folded : undefined}
                                    onClick={() => {
                                        // * Clicking the open project again folds or unfolds its conversations.
                                        if (active) {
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
                                        'flex min-h-9 w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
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
                                        className="absolute top-1/2 right-1.5 -translate-y-1/2 text-muted-foreground opacity-40 transition-opacity group-hover/project:opacity-100 hover:text-destructive focus-visible:opacity-100"
                                    >
                                        <Trash2 aria-hidden="true" />
                                    </Button>
                                )}
                            </div>
                            {active && !folded && (
                                <div className="min-w-0">
                                    <div className="ml-4 border-l border-sidebar-border py-0.5 pl-2">
                                        <button
                                            type="button"
                                            onClick={onNewChat}
                                            className="flex min-h-8 w-full items-center gap-2 rounded-md px-2 text-left text-sm text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                                        >
                                            <Plus
                                                aria-hidden="true"
                                                className="size-3.5 text-primary"
                                            />
                                            {t('sidebar.new_conversation')}
                                        </button>
                                        <ul className="mt-0.5 flex flex-col gap-0.5">
                                            {conversations.map(
                                                (conversation) => (
                                                    <SidebarConversationItem
                                                        key={conversation.id}
                                                        conversation={
                                                            conversation
                                                        }
                                                        isCurrent={
                                                            conversation.id ===
                                                            currentConversation
                                                        }
                                                        inGrid={gridConversations.has(
                                                            conversation.id,
                                                        )}
                                                        activeRoot={activeRoot}
                                                        targetGroup={
                                                            targetGroup
                                                        }
                                                        gridGroups={gridGroups}
                                                        nextGroup={nextGroup}
                                                        onOpenConversation={
                                                            onOpenConversation
                                                        }
                                                        onDeleteConversation={
                                                            onDeleteConversation
                                                        }
                                                        onToggleGrid={
                                                            onToggleGrid
                                                        }
                                                    />
                                                ),
                                            )}
                                        </ul>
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
