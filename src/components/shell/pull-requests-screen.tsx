import { useEffect, useMemo, useState } from 'react';
import {
    CircleAlert,
    FileCode2,
    GitPullRequest,
    LoaderCircle,
    Search,
    X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ideSessionRail } from '@/lib/ide-session-rail';
import type {
    RailGithubPullRequest,
    RailGithubPullRequestFiles,
    RailGithubPullRequests,
} from '@/lib/ide-session-rail';
import { t } from '@/lib/i18n';

type PullRequestFilter = 'all' | 'open' | 'merged';
const EMPTY_PULL_REQUESTS: RailGithubPullRequest[] = [];

function PullRequestStatus({
    pullRequest,
}: {
    pullRequest: RailGithubPullRequest;
}) {
    const state = pullRequest.state.toLowerCase();
    const label = pullRequest.isDraft
        ? 'github_pr.draft'
        : state === 'merged'
          ? 'github_pr.merged'
          : state === 'closed'
            ? 'github_pr.closed'
            : 'github_pr.open';
    const color =
        state === 'merged'
            ? 'bg-violet-500/15 text-violet-300'
            : state === 'closed'
              ? 'bg-rose-500/10 text-rose-400'
              : 'bg-emerald-500/15 text-emerald-400';
    return (
        <span
            className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${color}`}
        >
            {t(label)}
        </span>
    );
}

function updatedLabel(updatedAt: string): string | null {
    const date = new Date(updatedAt);

    if (Number.isNaN(date.getTime())) {
        return null;
    }

    return new Intl.DateTimeFormat(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
    }).format(date);
}

export function PullRequestsScreen({
    root,
    refreshSequence,
}: {
    root: string | null;
    refreshSequence: number;
}) {
    const [request, setRequest] = useState<{
        root: string;
        sequence: number;
        result: RailGithubPullRequests;
    } | null>(null);
    const [search, setSearch] = useState('');
    const [filter, setFilter] = useState<PullRequestFilter>('open');
    const [selected, setSelected] = useState<{
        root: string;
        number: number;
    } | null>(null);
    const [filesRequest, setFilesRequest] = useState<
        | { key: string; status: 'loading' | 'failed' }
        | {
              key: string;
              status: 'loaded';
              result: RailGithubPullRequestFiles;
          }
        | null
    >(null);

    useEffect(() => {
        let isCurrent = true;
        if (!root) return;
        void ideSessionRail
            .githubPullRequests(root)
            .then((response) => {
                if (isCurrent) {
                    setRequest({
                        root,
                        sequence: refreshSequence,
                        result: response,
                    });
                }
            })
            .catch(() => {
                if (isCurrent) {
                    setRequest({
                        root,
                        sequence: refreshSequence,
                        result: {
                            status: 'failed',
                            repo: null,
                            allCount: 0,
                            openCount: 0,
                            mergedCount: 0,
                            pullRequests: [],
                        },
                    });
                }
            });
        return () => {
            isCurrent = false;
        };
    }, [refreshSequence, root]);

    const result =
        request?.root === root && request.sequence === refreshSequence
            ? request.result
            : null;
    const loading = root !== null && result === null;
    const pullRequests = result?.pullRequests ?? EMPTY_PULL_REQUESTS;
    const filteredPullRequests = useMemo(() => {
        const query = search.trim().toLowerCase();
        return pullRequests.filter((pullRequest) => {
            const matchesFilter =
                filter === 'all' ||
                (filter === 'open'
                    ? pullRequest.state.toLowerCase() === 'open'
                    : pullRequest.state.toLowerCase() === 'merged');
            const matchesSearch =
                !query ||
                `${pullRequest.title} ${pullRequest.number} ${pullRequest.author} ${pullRequest.headRefName} ${pullRequest.baseRefName}`
                    .toLowerCase()
                    .includes(query);
            return matchesFilter && matchesSearch;
        });
    }, [filter, pullRequests, search]);
    const selectedPullRequest = pullRequests.find(
        (pullRequest) =>
            selected !== null &&
            selected.root === root &&
            pullRequest.number === selected.number,
    );
    const selectedPullRequestNumber = selectedPullRequest?.number ?? null;
    useEffect(() => {
        let isCurrent = true;
        if (!root || selectedPullRequestNumber === null) {
            setFilesRequest(null);
            return;
        }

        const key = `${root}:${selectedPullRequestNumber}`;
        setFilesRequest({ key, status: 'loading' });
        void ideSessionRail
            .githubPullRequestFiles(root, selectedPullRequestNumber)
            .then((response) => {
                if (isCurrent) {
                    setFilesRequest({
                        key,
                        status: 'loaded',
                        result: response,
                    });
                }
            })
            .catch(() => {
                if (isCurrent) {
                    setFilesRequest({ key, status: 'failed' });
                }
            });

        return () => {
            isCurrent = false;
        };
    }, [root, selectedPullRequestNumber]);
    const selectedUpdatedAt = selectedPullRequest
        ? updatedLabel(selectedPullRequest.updatedAt)
        : null;
    const selectedFilesKey =
        root && selectedPullRequest
            ? `${root}:${selectedPullRequest.number}`
            : null;
    const selectedFilesRequest =
        selectedFilesKey !== null && filesRequest?.key === selectedFilesKey
            ? filesRequest
            : null;
    const filters: { id: PullRequestFilter; label: string; count: number }[] = [
        { id: 'all', label: t('github_pr.all'), count: result?.allCount ?? 0 },
        {
            id: 'open',
            label: t('github_pr.open'),
            count: result?.openCount ?? 0,
        },
        {
            id: 'merged',
            label: t('github_pr.merged'),
            count: result?.mergedCount ?? 0,
        },
    ];

    const statusMessage = !root
        ? t('github_pr.choose_project')
        : loading
          ? t('github_pr.loading')
          : result?.status === 'no_cli'
            ? t('github_pr.no_cli')
            : result?.status === 'signed_out'
              ? t('github_pr.signed_out')
              : result?.status === 'no_remote'
                ? t('github_pr.no_remote')
                : result?.status === 'failed'
                  ? t('github_pr.failed')
                  : filteredPullRequests.length === 0
                    ? search.trim()
                        ? t('github_pr.no_search_results')
                        : t('github_pr.empty')
                    : null;

    return (
        <section
            aria-label={t('github_pr.title')}
            className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden bg-background"
        >
            <aside className="flex w-[min(31vw,500px)] min-w-[320px] shrink-0 flex-col border-r border-border bg-card/30 max-[700px]:w-[42%] max-[700px]:min-w-[220px] max-[520px]:w-[44%] max-[520px]:min-w-[180px]">
                <div className="border-b border-border px-5 pt-3">
                    {result?.repo && (
                        <a
                            href={
                                result.repo.url.startsWith(
                                    'https://github.com/',
                                )
                                    ? result.repo.url
                                    : undefined
                            }
                            target="_blank"
                            rel="noreferrer"
                            className="mb-3 block truncate text-xs text-muted-foreground hover:text-foreground"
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
                                onClick={() => setFilter(item.id)}
                                className={`flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm transition-colors ${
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
                <div className="relative p-4">
                    <Search
                        aria-hidden="true"
                        className="absolute left-7 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                    />
                    <Input
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        placeholder={t('github_pr.search')}
                        aria-label={t('github_pr.search')}
                        className="h-10 pl-9 pr-9"
                    />
                    {search && (
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={t('github_pr.clear_search')}
                            onClick={() => setSearch('')}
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
                                <LoaderCircle className="size-5 animate-spin" />
                            ) : result?.status === 'failed' ? (
                                <CircleAlert className="size-5" />
                            ) : null}
                            <span>{statusMessage}</span>
                        </div>
                    ) : (
                        <ul className="flex flex-col gap-2">
                            {filteredPullRequests.map((pullRequest) => (
                                <li key={pullRequest.number}>
                                    <button
                                        type="button"
                                        aria-pressed={
                                            selected !== null &&
                                            selected.root === root &&
                                            selected.number ===
                                                pullRequest.number
                                        }
                                        onClick={() =>
                                            root &&
                                            setSelected({
                                                root,
                                                number: pullRequest.number,
                                            })
                                        }
                                        className={`w-full rounded-lg border p-3.5 text-left transition-colors hover:bg-accent/60 ${
                                            selected !== null &&
                                            selected.root === root &&
                                            selected.number ===
                                                pullRequest.number
                                                ? 'border-primary/50 bg-accent/70'
                                                : 'border-border bg-card/50'
                                        }`}
                                    >
                                        <span className="flex items-start gap-2">
                                            <GitPullRequest
                                                aria-hidden="true"
                                                className={`mt-0.5 size-4 shrink-0 ${pullRequest.state.toLowerCase() === 'merged' ? 'text-violet-400' : 'text-emerald-400'}`}
                                            />
                                            <span className="min-w-0 flex-1">
                                                <span className="line-clamp-2 block text-sm font-medium leading-5 text-foreground">
                                                    {pullRequest.title}
                                                </span>
                                                <span className="mt-1.5 block text-xs text-muted-foreground">
                                                    #{pullRequest.number} ·{' '}
                                                    {pullRequest.author ||
                                                        t(
                                                            'github_pr.unknown_author',
                                                        )}
                                                </span>
                                            </span>
                                            <PullRequestStatus
                                                pullRequest={pullRequest}
                                            />
                                        </span>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            </aside>
            <div className="flex min-w-0 flex-1 flex-col overflow-y-auto">
                {selectedPullRequest ? (
                    <article className="min-w-0 flex-1">
                        <header className="border-b border-border px-5 py-4 sm:px-7">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <p className="text-xs text-muted-foreground">
                                    {t('github_pr.title')} /{' '}
                                    <span className="font-medium text-foreground">
                                        #{selectedPullRequest.number}
                                    </span>
                                </p>
                                <a
                                    href={
                                        selectedPullRequest.url.startsWith(
                                            'https://github.com/',
                                        )
                                            ? selectedPullRequest.url
                                            : undefined
                                    }
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex h-8 items-center gap-2 rounded-md border border-border px-3 text-xs font-medium hover:bg-accent"
                                >
                                    {t('github_pr.open_on_github')}
                                </a>
                            </div>
                            <div className="mt-4 flex flex-wrap items-center gap-2">
                                <PullRequestStatus
                                    pullRequest={selectedPullRequest}
                                />
                                {result?.repo && (
                                    <span className="text-sm text-muted-foreground">
                                        {result.repo.owner}/{result.repo.name}
                                    </span>
                                )}
                                <span className="text-sm text-muted-foreground">
                                    #{selectedPullRequest.number}
                                </span>
                            </div>
                            <h2 className="mt-3 text-xl font-semibold tracking-tight sm:text-2xl">
                                {selectedPullRequest.title}
                            </h2>
                            <p className="mt-2 text-sm text-muted-foreground">
                                {t('github_pr.by_author', {
                                    author:
                                        selectedPullRequest.author ||
                                        t('github_pr.unknown_author'),
                                })}
                            </p>
                        </header>
                        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(12rem,16rem)] gap-5 p-5 sm:p-7 max-[900px]:grid-cols-1">
                            <div className="min-w-0">
                                <section className="rounded-xl border border-border bg-card/30 p-4 sm:p-5">
                                    <h3 className="text-sm font-semibold">
                                        {t('github_pr.description')}
                                    </h3>
                                    <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-muted-foreground">
                                        {selectedPullRequest.body ||
                                            t('github_pr.no_description')}
                                    </p>
                                </section>
                                <section
                                    aria-labelledby="github-pr-files-title"
                                    className="mt-4 rounded-xl border border-border bg-card/30"
                                >
                                    <h3
                                        id="github-pr-files-title"
                                        className="border-b border-border px-4 py-3 text-sm font-semibold"
                                    >
                                        {t('github_pr.files_changed')}
                                        {selectedFilesRequest?.status ===
                                            'loaded' &&
                                            selectedFilesRequest.result
                                                .status === 'ok' && (
                                                <span className="ml-2 rounded-full bg-muted px-1.5 py-0.5 text-xs font-normal text-muted-foreground">
                                                    {
                                                        selectedFilesRequest
                                                            .result.files.length
                                                    }
                                                </span>
                                            )}
                                    </h3>
                                    {selectedFilesRequest === null ||
                                    selectedFilesRequest.status ===
                                        'loading' ? (
                                        <p
                                            role="status"
                                            className="flex items-center gap-2 px-4 py-5 text-sm text-muted-foreground"
                                        >
                                            <LoaderCircle
                                                aria-hidden="true"
                                                className="size-4 animate-spin"
                                            />
                                            {t('github_pr.files_loading')}
                                        </p>
                                    ) : selectedFilesRequest.status ===
                                          'failed' ||
                                      selectedFilesRequest.result.status !==
                                          'ok' ? (
                                        <p
                                            role="status"
                                            className="flex items-center gap-2 px-4 py-5 text-sm text-muted-foreground"
                                        >
                                            <CircleAlert
                                                aria-hidden="true"
                                                className="size-4"
                                            />
                                            {selectedFilesRequest.status ===
                                                'failed' ||
                                            selectedFilesRequest.result
                                                .status === 'failed'
                                                ? t('github_pr.files_failed')
                                                : selectedFilesRequest.result
                                                        .status === 'no_cli'
                                                  ? t('github_pr.no_cli')
                                                  : selectedFilesRequest.result
                                                          .status ===
                                                      'signed_out'
                                                    ? t('github_pr.signed_out')
                                                    : t('github_pr.no_remote')}
                                        </p>
                                    ) : selectedFilesRequest.result.files
                                          .length === 0 ? (
                                        <p className="px-4 py-5 text-sm text-muted-foreground">
                                            {t('github_pr.files_empty')}
                                        </p>
                                    ) : (
                                        <ul className="max-h-[32rem] divide-y divide-border overflow-y-auto">
                                            {selectedFilesRequest.result.files.map(
                                                (file) => (
                                                    <li
                                                        key={file.path}
                                                        className="flex min-w-0 items-center gap-3 px-4 py-2.5"
                                                    >
                                                        <FileCode2
                                                            aria-hidden="true"
                                                            className="size-4 shrink-0 text-muted-foreground"
                                                        />
                                                        <span
                                                            className="min-w-0 flex-1 truncate font-mono text-xs"
                                                            title={file.path}
                                                        >
                                                            {file.path}
                                                        </span>
                                                        <span className="shrink-0 font-mono text-xs">
                                                            <span className="text-emerald-400">
                                                                +
                                                                {file.additions}
                                                            </span>{' '}
                                                            <span className="text-rose-400">
                                                                −
                                                                {file.deletions}
                                                            </span>
                                                        </span>
                                                    </li>
                                                ),
                                            )}
                                        </ul>
                                    )}
                                </section>
                            </div>
                            <aside className="h-fit rounded-xl border border-border bg-card/30">
                                <h3 className="border-b border-border px-4 py-3 text-sm font-semibold">
                                    {t('github_pr.summary')}
                                </h3>
                                <dl className="divide-y divide-border px-4">
                                    <div className="py-3">
                                        <dt className="text-xs text-muted-foreground">
                                            {t('github_pr.author')}
                                        </dt>
                                        <dd className="mt-1 break-words text-sm font-medium">
                                            {selectedPullRequest.author ||
                                                t('github_pr.unknown_author')}
                                        </dd>
                                    </div>
                                    <div className="py-3">
                                        <dt className="text-xs text-muted-foreground">
                                            {t('github_pr.head_branch')}
                                        </dt>
                                        <dd className="mt-1 min-w-0">
                                            <code
                                                className="block truncate rounded bg-muted px-2 py-1 text-xs"
                                                title={
                                                    selectedPullRequest.headRefName
                                                }
                                            >
                                                {
                                                    selectedPullRequest.headRefName
                                                }
                                            </code>
                                        </dd>
                                    </div>
                                    <div className="py-3">
                                        <dt className="text-xs text-muted-foreground">
                                            {t('github_pr.base_branch')}
                                        </dt>
                                        <dd className="mt-1 min-w-0">
                                            <code
                                                className="block truncate rounded bg-muted px-2 py-1 text-xs"
                                                title={
                                                    selectedPullRequest.baseRefName
                                                }
                                            >
                                                {
                                                    selectedPullRequest.baseRefName
                                                }
                                            </code>
                                        </dd>
                                    </div>
                                    {selectedUpdatedAt && (
                                        <div className="py-3">
                                            <dt className="text-xs text-muted-foreground">
                                                {t('github_pr.updated')}
                                            </dt>
                                            <dd className="mt-1 text-sm">
                                                {selectedUpdatedAt}
                                            </dd>
                                        </div>
                                    )}
                                </dl>
                            </aside>
                        </div>
                    </article>
                ) : (
                    <div className="flex flex-1 flex-col items-center justify-center px-6 text-center text-muted-foreground">
                        <GitPullRequest
                            aria-hidden="true"
                            className="size-12 opacity-70"
                        />
                        <p className="mt-5 text-lg">
                            {t('github_pr.select_prompt')}
                        </p>
                        {result?.repo && (
                            <a
                                href={result.repo.url}
                                target="_blank"
                                rel="noreferrer"
                                className="mt-3 text-sm text-primary hover:underline"
                            >
                                {result.repo.owner}/{result.repo.name}
                            </a>
                        )}
                    </div>
                )}
            </div>
        </section>
    );
}
