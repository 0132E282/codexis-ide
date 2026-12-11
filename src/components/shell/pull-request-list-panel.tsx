import type { ComponentProps, CSSProperties } from 'react';
import {
    ChevronDown,
    CircleAlert,
    GitPullRequest,
    LoaderCircle,
    Search,
    X,
} from 'lucide-react';
import { ResizeHandle } from '@/components/ai-chat/resize-handle';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type {
    RailGithubPullRequest,
    RailGithubPullRequests,
} from '@/lib/ide-session-rail';
import { t } from '@/lib/i18n';

type PullRequestFilter = 'not_merged' | 'merged';
type PullRequestGroup = {
    id: 'open' | 'merged' | 'closed';
    label: string;
    requests: RailGithubPullRequest[];
};

const SPINNER_CLASS = 'animate-spin motion-reduce:animate-none';
const FADE_IN =
    'animate-in duration-150 ease-out fade-in motion-reduce:animate-none';

export function PullRequestListPanel({
    listWidth,
    handleProps,
    root,
    loading,
    result,
    filters,
    filter,
    onFilterChange,
    search,
    onSearchChange,
    statusMessage,
    pullRequestGroups,
    selected,
    onSelectPullRequest,
}: {
    listWidth: number;
    handleProps: ComponentProps<'div'>;
    root: string | null;
    loading: boolean;
    result: RailGithubPullRequests | null;
    filters: { id: PullRequestFilter; label: string; count: number }[];
    filter: PullRequestFilter;
    onFilterChange: (filter: PullRequestFilter) => void;
    search: string;
    onSearchChange: (search: string) => void;
    statusMessage: string | null;
    pullRequestGroups: PullRequestGroup[];
    selected: { root: string; number: number } | null;
    onSelectPullRequest: (number: number) => void;
}) {
    return (
        <aside
            style={
                {
                    '--pull-requests-list-width': `${listWidth}px`,
                } as CSSProperties
            }
            className="relative flex w-[var(--pull-requests-list-width)] min-w-[280px] shrink-0 flex-col border-r border-border bg-card/30 max-[700px]:w-[42%] max-[700px]:min-w-[220px] max-[520px]:w-[44%] max-[520px]:min-w-[180px]"
        >
            <ResizeHandle
                label={t('github_pr.resize_pull_requests')}
                className="right-0 left-auto w-4 translate-x-1/2 max-[700px]:hidden"
                {...handleProps}
            />
            <div className="border-b border-border px-4 pt-3">
                <div className="flex items-center justify-between pb-2">
                    <h1 className="text-base font-semibold">
                        {t('github_pr.title')}
                    </h1>
                    <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        {loading && result !== null && (
                            <LoaderCircle
                                aria-label={t('github_pr.refreshing')}
                                className={`size-3 ${SPINNER_CLASS}`}
                            />
                        )}
                        {result?.allCount ?? 0}
                    </span>
                </div>
                {result?.repo && (
                    <a
                        href={
                            result.repo.url.startsWith('https://github.com/')
                                ? result.repo.url
                                : undefined
                        }
                        target="_blank"
                        rel="noreferrer"
                        className="mb-2 block truncate text-xs text-muted-foreground hover:text-foreground"
                    >
                        {result.repo.owner}/{result.repo.name}
                    </a>
                )}
                <div className="flex items-center gap-1">
                    {filters.map((item) => (
                        <button
                            key={item.id}
                            type="button"
                            aria-pressed={filter === item.id}
                            onClick={() => onFilterChange(item.id)}
                            className={`flex items-center gap-1.5 border-b-2 px-2.5 py-2 text-xs transition-colors duration-150 motion-reduce:transition-none ${
                                filter === item.id
                                    ? 'border-primary font-medium text-foreground'
                                    : 'border-transparent text-muted-foreground hover:text-foreground'
                            }`}
                        >
                            {item.label}
                            <span className="rounded-full bg-muted px-1.5 py-0.5 text-xs leading-none">
                                {item.count}
                            </span>
                        </button>
                    ))}
                </div>
            </div>
            <div className="relative p-3">
                <Search
                    aria-hidden="true"
                    className="absolute left-7 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                    value={search}
                    onChange={(event) => onSearchChange(event.target.value)}
                    placeholder={t('github_pr.search')}
                    aria-label={t('github_pr.search')}
                    className="h-9 pl-9 pr-9 text-xs"
                />
                {search && (
                    <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={t('github_pr.clear_search')}
                        onClick={() => onSearchChange('')}
                        className="absolute right-5 top-1/2 size-7 -translate-y-1/2"
                    >
                        <X aria-hidden="true" className="size-4" />
                    </Button>
                )}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
                {statusMessage ? (
                    <div className="flex min-h-40 flex-col items-center justify-center gap-3 px-5 text-center text-sm text-muted-foreground">
                        {loading ? (
                            <LoaderCircle
                                className={`size-5 ${SPINNER_CLASS}`}
                            />
                        ) : result?.status === 'failed' ? (
                            <CircleAlert className="size-5" />
                        ) : null}
                        <span>{statusMessage}</span>
                    </div>
                ) : (
                    <div className={`space-y-4 ${FADE_IN}`}>
                        {pullRequestGroups.map((group) => (
                            <section key={group.id}>
                                <h2 className="mb-1 flex items-center gap-2 px-1 text-xs font-semibold text-muted-foreground">
                                    <ChevronDown
                                        aria-hidden="true"
                                        className="size-3.5"
                                    />
                                    {group.label}
                                    <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] leading-none">
                                        {group.requests.length}
                                    </span>
                                </h2>
                                <ul className="flex flex-col">
                                    {group.requests.map((pullRequest) => {
                                        const isSelected =
                                            selected !== null &&
                                            selected.root === root &&
                                            selected.number ===
                                                pullRequest.number;
                                        const state =
                                            pullRequest.state.toLowerCase();
                                        return (
                                            <li key={pullRequest.number}>
                                                <button
                                                    type="button"
                                                    aria-pressed={isSelected}
                                                    onClick={() =>
                                                        onSelectPullRequest(
                                                            pullRequest.number,
                                                        )
                                                    }
                                                    className={`w-full rounded-md px-2.5 py-2 text-left transition-colors duration-150 hover:bg-accent/60 motion-reduce:transition-none ${isSelected ? 'bg-accent/70' : ''}`}
                                                >
                                                    <span className="flex items-start gap-2">
                                                        <GitPullRequest
                                                            aria-hidden="true"
                                                            className={`mt-0.5 size-4 shrink-0 ${state === 'merged' ? 'text-violet-400' : state === 'closed' ? 'text-muted-foreground' : 'text-emerald-400'}`}
                                                        />
                                                        <span className="min-w-0 flex-1">
                                                            <span className="line-clamp-2 block text-sm font-medium leading-5 text-foreground">
                                                                {
                                                                    pullRequest.title
                                                                }
                                                            </span>
                                                            <span className="mt-1 block truncate text-[10px] text-muted-foreground">
                                                                #
                                                                {
                                                                    pullRequest.number
                                                                }
                                                                {' · '}
                                                                {pullRequest.author ||
                                                                    t(
                                                                        'github_pr.unknown_author',
                                                                    )}
                                                            </span>
                                                        </span>
                                                    </span>
                                                </button>
                                            </li>
                                        );
                                    })}
                                </ul>
                            </section>
                        ))}
                    </div>
                )}
            </div>
        </aside>
    );
}
