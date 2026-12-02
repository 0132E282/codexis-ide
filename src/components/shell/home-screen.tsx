import {
    Activity,
    ChartColumn,
    Clock3,
    FolderOpen,
    FolderKanban,
    GitBranch,
    House,
    MessageSquare,
    Plus,
    Sparkles,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AccountMenu } from '@/components/shell/sidebar-footer';
import { LimitRingButton } from '@/components/shell/limit-ring-button';
import { useActiveLimits } from '@/hooks/use-active-limits';
import { useShowQuotaRings } from '@/hooks/use-show-quota-rings';
import { useRunningRoots } from '@/components/shell/chat/use-chat-session';
import type { SettingsTab } from '@/components/shell/settings-dialog';
import type { ChatConversation, Project } from '@/lib/ide';
import type { AuthStatus } from '@/lib/ide-auth';
import { t } from '@/lib/i18n';
import { beginSplitDrag } from '@/lib/split-drag';
import { cn } from '@/lib/utils';

export function AppRail({
    isProjectsActive,
    isProjectsOpen,
    isGitOpen,
    isUsageOpen,
    isCompactWindow,
    github,
    onOpenProjects,
    onOpenGit,
    onOpenSettings,
    onOpenUsage,
}: {
    isProjectsActive: boolean;
    isProjectsOpen: boolean;
    isGitOpen: boolean;
    isUsageOpen: boolean;
    isCompactWindow: boolean;
    github: AuthStatus | undefined;
    onOpenProjects: () => void;
    onOpenGit: () => void;
    onOpenSettings: (tab: SettingsTab) => void;
    onOpenUsage: () => void;
}) {
    const showQuotaRings = useShowQuotaRings();
    const limits = useActiveLimits(showQuotaRings);

    return (
        <nav
            aria-label={t('app.navigation')}
            className="relative z-40 flex w-12 shrink-0 flex-col items-center bg-sidebar py-2"
        >
            <div
                aria-hidden="true"
                className={cn('shrink-0', isCompactWindow ? 'h-0' : 'h-10')}
            />
            <div className="flex flex-col items-center gap-1">
                <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={t('app.home')}
                    aria-expanded={isProjectsOpen}
                    aria-current={isProjectsActive ? 'page' : undefined}
                    title={t('app.home')}
                    onClick={onOpenProjects}
                    className={cn(
                        'relative rounded-lg text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
                        isProjectsActive &&
                            'bg-sidebar-accent text-sidebar-accent-foreground before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:rounded-r before:bg-primary',
                    )}
                >
                    <House aria-hidden="true" />
                </Button>
                <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={t('app.git')}
                    aria-current={isGitOpen ? 'page' : undefined}
                    title={t('app.git')}
                    onClick={onOpenGit}
                    className={cn(
                        'relative rounded-lg text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
                        isGitOpen &&
                            'bg-sidebar-accent text-sidebar-accent-foreground before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:rounded-r before:bg-primary',
                    )}
                >
                    <GitBranch aria-hidden="true" />
                </Button>
                <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={t('sidebar.statistics')}
                    aria-current={isUsageOpen ? 'page' : undefined}
                    title={t('sidebar.statistics')}
                    onClick={onOpenUsage}
                    className={cn(
                        'relative rounded-lg text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
                        isUsageOpen &&
                            'bg-sidebar-accent text-sidebar-accent-foreground before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:rounded-r before:bg-primary',
                    )}
                >
                    <ChartColumn aria-hidden="true" />
                </Button>
            </div>
            <div className="mt-auto flex flex-col items-center gap-1 pb-2">
                {showQuotaRings && (
                    <>
                        <LimitRingButton
                            cli="claude"
                            limits={limits.claude}
                            onClick={onOpenUsage}
                        />
                        <LimitRingButton
                            cli="codex"
                            limits={limits.codex}
                            onClick={onOpenUsage}
                        />
                    </>
                )}
            </div>
            <div className="flex w-full justify-center border-t border-sidebar-border pt-2">
                <AccountMenu
                    github={github}
                    onOpenSettings={onOpenSettings}
                    showAvatar
                />
            </div>
        </nav>
    );
}

export function HomeScreen({
    projects,
    activeProjectId,
    conversations,
    isProjectsView = false,
    onOpenProject,
    onOpenConversation,
    onOpenProjects,
    onNewChat,
}: {
    projects: Project[];
    activeProjectId: string | null;
    conversations: ChatConversation[];
    isProjectsView?: boolean;
    onOpenProject: (id: string) => void;
    onOpenConversation: (id: number) => void;
    onOpenProjects: () => void;
    onNewChat: () => void;
}) {
    const runningRoots = useRunningRoots();
    const runningProjects = projects.filter((project) =>
        project.folders.some((folder) => runningRoots.has(folder)),
    );
    const activeProject = projects.find(
        (project) => project.id === activeProjectId,
    );
    const projectList = (
        <ul className="flex flex-col gap-1">
            {projects.map((project) => {
                const isRunning = project.folders.some((folder) =>
                    runningRoots.has(folder),
                );

                return (
                    <li key={project.id}>
                        <button
                            type="button"
                            onClick={() => onOpenProject(project.id)}
                            className="group flex w-full min-w-0 items-center gap-3 rounded-md px-2.5 py-2 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                        >
                            <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground transition-colors group-hover:bg-background">
                                <FolderOpen
                                    aria-hidden="true"
                                    className="size-4"
                                />
                            </span>
                            <span className="min-w-0 flex-1">
                                <span className="flex items-center gap-2">
                                    <span className="truncate text-sm font-medium text-foreground">
                                        {project.name}
                                    </span>
                                    {isRunning && (
                                        <span
                                            aria-label={t(
                                                'sidebar.project_running',
                                            )}
                                            title={t('sidebar.project_running')}
                                            className="size-1.5 shrink-0 rounded-full bg-emerald-500"
                                        />
                                    )}
                                </span>
                                {project.folders[0] !== undefined && (
                                    <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                                        {project.folders[0]}
                                    </span>
                                )}
                            </span>
                        </button>
                    </li>
                );
            })}
        </ul>
    );

    return (
        <section
            aria-labelledby="home-title"
            className="flex min-h-0 w-full flex-1 flex-col overflow-y-auto bg-background"
        >
            {isProjectsView ? (
                <div className="flex min-h-0 flex-1 flex-col px-5 py-6">
                    <header className="mb-5 flex items-center justify-between gap-3">
                        <div>
                            <h1
                                id="home-title"
                                className="text-lg font-semibold tracking-tight text-foreground"
                            >
                                {t('app.projects')}
                            </h1>
                            <p className="mt-1 text-sm text-muted-foreground">
                                {t('app.home_description')}
                            </p>
                        </div>
                        <Button
                            type="button"
                            size="icon"
                            aria-label={t('app.home_open_projects')}
                            title={t('app.home_open_projects')}
                            onClick={onOpenProjects}
                        >
                            <Plus aria-hidden="true" />
                        </Button>
                    </header>
                    {projects.length > 0 ? (
                        <div className="min-h-0 flex-1 overflow-y-auto rounded-xl border border-sidebar-border bg-card/35 p-2">
                            {projectList}
                        </div>
                    ) : (
                        <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed bg-card/50 px-5 py-8 text-center">
                            <FolderKanban
                                aria-hidden="true"
                                className="mb-3 size-5 text-muted-foreground"
                            />
                            <p className="font-medium text-foreground">
                                {t('app.home_empty_title')}
                            </p>
                            <p className="mt-1 text-sm text-muted-foreground">
                                {t('sidebar.no_projects_yet_choose')}
                            </p>
                            <Button
                                type="button"
                                variant="outline"
                                className="mt-4"
                                onClick={onOpenProjects}
                            >
                                {t('app.home_open_projects')}
                            </Button>
                        </div>
                    )}
                </div>
            ) : (
                <div className="flex min-h-0 flex-1 flex-col px-6 sm:px-10">
                    <div
                        className={cn(
                            'mx-auto flex w-full max-w-3xl flex-1 flex-col items-center py-10 text-center',
                            runningProjects.length > 0 ||
                                (activeProject !== undefined &&
                                    conversations.length > 0)
                                ? 'justify-start'
                                : 'justify-center',
                        )}
                    >
                        <div className="mb-5 flex size-12 items-center justify-center rounded-2xl border border-primary/25 bg-primary/10 text-primary shadow-sm shadow-black/10">
                            <Sparkles aria-hidden="true" className="size-5" />
                        </div>
                        <h1
                            id="home-title"
                            className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl"
                        >
                            {t('app.home_title')}
                        </h1>
                        <p className="mt-2 max-w-md text-sm leading-6 text-muted-foreground">
                            {t('app.home_description')}
                        </p>
                        <div className="mt-6 flex flex-wrap justify-center gap-2 rounded-xl border border-sidebar-border bg-sidebar/35 p-2">
                            <Button type="button" onClick={onOpenProjects}>
                                <FolderOpen aria-hidden="true" />
                                {t('app.home_open_projects')}
                            </Button>
                            <Button
                                type="button"
                                variant="outline"
                                onClick={onNewChat}
                            >
                                <MessageSquare aria-hidden="true" />
                                {t('sidebar.new_conversation')}
                            </Button>
                        </div>
                        {projects.length === 0 && (
                            <p className="mt-5 text-xs text-muted-foreground">
                                {t('app.home_empty_title')}
                            </p>
                        )}
                        {runningProjects.length > 0 && (
                            <section
                                aria-labelledby="home-running-title"
                                className="mt-8 w-full max-w-2xl text-left"
                            >
                                <header className="mb-3 flex items-center gap-2">
                                    <Activity
                                        aria-hidden="true"
                                        className="size-4 text-primary"
                                    />
                                    <h2
                                        id="home-running-title"
                                        className="text-sm font-medium text-foreground"
                                    >
                                        {t('app.home_running_title')}
                                    </h2>
                                </header>
                                <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card/35">
                                    {runningProjects.map((project) => (
                                        <li key={project.id}>
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    onOpenProject(project.id)
                                                }
                                                className="flex min-h-12 w-full items-center justify-between gap-4 px-3 py-2 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                                            >
                                                <span className="min-w-0 truncate text-sm font-medium text-foreground">
                                                    {project.name}
                                                </span>
                                                <span className="shrink-0 text-xs text-muted-foreground">
                                                    {t(
                                                        'app.home_agent_running',
                                                    )}
                                                </span>
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            </section>
                        )}
                        {activeProject !== undefined &&
                            conversations.length > 0 && (
                                <section
                                    aria-labelledby="home-recent-title"
                                    className="mt-10 w-full max-w-2xl text-left"
                                >
                                    <header className="mb-3 flex items-center gap-2">
                                        <Clock3
                                            aria-hidden="true"
                                            className="size-4 text-muted-foreground"
                                        />
                                        <h2
                                            id="home-recent-title"
                                            className="text-sm font-medium text-foreground"
                                        >
                                            {t('app.home_recent_sessions', {
                                                project: activeProject.name,
                                            })}
                                        </h2>
                                    </header>
                                    <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card/35">
                                        {conversations
                                            .slice(0, 5)
                                            .map((conversation) => (
                                                <li key={conversation.id}>
                                                    <button
                                                        type="button"
                                                        data-testid="home-recent-session"
                                                        // * A recent session dragged onto the main area opens or splits like a sidebar chat; a click still opens it.
                                                        onPointerDown={(
                                                            event,
                                                        ) => {
                                                            const root =
                                                                activeProject
                                                                    .folders[0];

                                                            if (
                                                                root !==
                                                                undefined
                                                            ) {
                                                                beginSplitDrag(
                                                                    event,
                                                                    {
                                                                        kind: 'chat',
                                                                        chat: {
                                                                            workspace:
                                                                                root,
                                                                            conversation:
                                                                                conversation.id,
                                                                            title: conversation.title,
                                                                        },
                                                                    },
                                                                );
                                                            }
                                                        }}
                                                        onClick={() =>
                                                            onOpenConversation(
                                                                conversation.id,
                                                            )
                                                        }
                                                        className="flex min-h-12 w-full items-center justify-between gap-4 px-3 py-2 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                                                    >
                                                        <span className="min-w-0 truncate text-sm text-foreground">
                                                            {conversation.title}
                                                        </span>
                                                        <time
                                                            className="shrink-0 text-xs text-muted-foreground"
                                                            dateTime={new Date(
                                                                conversation.updatedAt *
                                                                    1000,
                                                            ).toISOString()}
                                                        >
                                                            {new Intl.DateTimeFormat(
                                                                document
                                                                    .documentElement
                                                                    .lang ===
                                                                    'en'
                                                                    ? 'en'
                                                                    : 'vi',
                                                                {
                                                                    dateStyle:
                                                                        'medium',
                                                                    timeStyle:
                                                                        'short',
                                                                },
                                                            ).format(
                                                                conversation.updatedAt *
                                                                    1000,
                                                            )}
                                                        </time>
                                                    </button>
                                                </li>
                                            ))}
                                    </ul>
                                </section>
                            )}
                    </div>
                </div>
            )}
        </section>
    );
}
