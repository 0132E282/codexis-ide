import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import {
    CircleAlert,
    ChevronDown,
    FileCode2,
    GitPullRequest,
    LoaderCircle,
    MessageSquarePlus,
    Search,
    X,
} from 'lucide-react';
import {
    PullRequestActions,
    PullRequestConversationComment,
} from '@/components/shell/pull-request-actions';
import { FileIcon } from '@/components/ai-chat/file-icon';
import { ResizeHandle } from '@/components/ai-chat/resize-handle';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ideSessionRail } from '@/lib/ide-session-rail';
import { ide } from '@/lib/ide';
import { onAiChatCacheInvalidated } from '@/lib/ai-chat-cache';
import { useResizableWidth } from '@/hooks/use-resizable-width';
import type {
    RailGithubPullRequest,
    RailGithubPullRequestBody,
    RailGithubPullRequestDiscussion,
    RailGithubPullRequestDiscussionItem,
    RailGithubPullRequestFiles,
    RailGithubPullRequests,
    RailGithubInlineCommentSide,
    RailGithubStatus,
} from '@/lib/ide-session-rail';
import { t } from '@/lib/i18n';

type PullRequestFilter = 'not_merged' | 'merged';
type PullRequestTab = 'summary' | 'changes';
type PullRequestDiffMode = 'split' | 'unified';
type InlineCommentSelection = {
    path: string;
    side: RailGithubInlineCommentSide;
    startLine: number;
    endLine: number;
};
type InlineCommentDrag = InlineCommentSelection & {
    pointerId: number;
    moved: boolean;
};
type ResourceRequest<Result> =
    | { key: string; status: 'failed' }
    | { key: string; status: 'loaded'; result: Result };
type ChangedFile = RailGithubPullRequestFiles['files'][number];
const EMPTY_PULL_REQUESTS: RailGithubPullRequest[] = [];
const EMPTY_CHANGED_FILES: ChangedFile[] = [];
const EMPTY_DISCUSSION_ITEMS: RailGithubPullRequestDiscussionItem[] = [];
const SPINNER_CLASS = 'animate-spin motion-reduce:animate-none';
const FADE_IN =
    'animate-in duration-150 ease-out fade-in motion-reduce:animate-none';
const DATE_FORMATTER = new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
});
const pullRequestCache = new Map<string, RailGithubPullRequests>();
const MAX_CACHED_PULL_REQUEST_REPOSITORIES = 5;
const PULL_REQUESTS_LIST_WIDTH_KEY = 'codexis.pull-requests.list-width';
const CHANGED_FILES_WIDTH_KEY = 'codexis.pull-requests.changed-files-width';

function maxPullRequestsListWidth(availableWidth: number) {
    return Math.min(360, Math.max(280, availableWidth - 320));
}

function maxChangedFilesWidth() {
    return Math.min(600, window.innerWidth * 0.5);
}

type DiffRow = {
    id: number;
    kind: 'context' | 'change' | 'hunk';
    oldLine: number | null;
    oldText: string;
    newLine: number | null;
    newText: string;
};

function parseDiffPatch(patch: string): DiffRow[] {
    const rows: DiffRow[] = [];
    let oldLine = 0;
    let newLine = 0;
    let rowId = 0;
    let removed: { line: number; text: string }[] = [];
    let added: { line: number; text: string }[] = [];

    const flushChanges = () => {
        const changedRows = Math.max(removed.length, added.length);
        for (let index = 0; index < changedRows; index += 1) {
            const old = removed[index];
            const next = added[index];
            rows.push({
                id: rowId++,
                kind: 'change',
                oldLine: old?.line ?? null,
                oldText: old?.text ?? '',
                newLine: next?.line ?? null,
                newText: next?.text ?? '',
            });
        }
        removed = [];
        added = [];
    };

    for (const line of patch.split('\n')) {
        if (line.startsWith('@@')) {
            flushChanges();
            const range = line.match(/@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
            if (range) {
                oldLine = Number(range[1]);
                newLine = Number(range[2]);
            }
            rows.push({
                id: rowId++,
                kind: 'hunk',
                oldLine: null,
                oldText: line,
                newLine: null,
                newText: line,
            });
            continue;
        }

        if (line.startsWith('+')) {
            added.push({ line: newLine, text: line.slice(1) });
            newLine += 1;
            continue;
        }

        if (line.startsWith('-')) {
            removed.push({ line: oldLine, text: line.slice(1) });
            oldLine += 1;
            continue;
        }

        if (line.startsWith(' ')) {
            flushChanges();
            const text = line.slice(1);
            rows.push({
                id: rowId++,
                kind: 'context',
                oldLine,
                oldText: text,
                newLine,
                newText: text,
            });
            oldLine += 1;
            newLine += 1;
        }
    }

    flushChanges();
    return rows;
}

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

    return DATE_FORMATTER.format(date);
}

function githubStatusError(
    status: RailGithubStatus,
    fallbackKey = 'github_pr.action_failed',
): string {
    if (status === 'no_cli') return t('github_pr.no_cli');
    if (status === 'signed_out') return t('github_pr.signed_out');
    if (status === 'no_remote') return t('github_pr.no_remote');
    return t(fallbackKey);
}

function requestErrorMessage(
    request: ResourceRequest<{ status: RailGithubStatus }> | null,
    failedKey: string,
): string | null {
    if (request === null) return null;
    if (request.status === 'failed') return t(failedKey);
    return request.result.status === 'ok'
        ? null
        : githubStatusError(request.result.status, failedKey);
}

function fileName(path: string): string {
    return path.split('/').at(-1) ?? path;
}

function groupFilesByDirectory(files: ChangedFile[]) {
    const groups = new Map<string, ChangedFile[]>();

    for (const file of files) {
        const directory = file.path.includes('/')
            ? file.path.slice(0, file.path.lastIndexOf('/'))
            : t('github_pr.root_files');
        const group = groups.get(directory);

        if (group === undefined) {
            groups.set(directory, [file]);
        } else {
            group.push(file);
        }
    }

    return [...groups.entries()];
}

function groupDiffComments(
    rows: DiffRow[],
    comments: RailGithubPullRequestDiscussionItem[],
) {
    const indicesByLine = new Map<number, number[]>();

    comments.forEach((item, index) => {
        if (item.line === null) return;
        const indices = indicesByLine.get(item.line);

        if (indices === undefined) {
            indicesByLine.set(item.line, [index]);
        } else {
            indices.push(index);
        }
    });

    const byRow = new Map<number, RailGithubPullRequestDiscussionItem[]>();
    const shownLines = new Set<number>();

    for (const row of rows) {
        const indices = new Set<number>();

        for (const line of [row.oldLine, row.newLine]) {
            if (line === null) continue;
            shownLines.add(line);
            indicesByLine.get(line)?.forEach((index) => indices.add(index));
        }

        if (indices.size > 0) {
            byRow.set(
                row.id,
                [...indices]
                    .sort((first, second) => first - second)
                    .map((index) => comments[index]),
            );
        }
    }

    return {
        byRow,
        withoutLine: comments.filter(
            (item) => item.line === null || !shownLines.has(item.line),
        ),
    };
}

function usePullRequestResource<Result>(
    root: string | null,
    number: number | null,
    load: (root: string, number: number) => Promise<Result>,
    refreshSequence = 0,
): ResourceRequest<Result> | null {
    const [request, setRequest] = useState<ResourceRequest<Result> | null>(
        null,
    );
    const key = root && number !== null ? `${root}:${number}` : null;

    useEffect(() => {
        let isCurrent = true;
        if (!root || number === null) return;

        const requestKey = `${root}:${number}`;
        void load(root, number)
            .then((result) => {
                if (isCurrent) {
                    setRequest({ key: requestKey, status: 'loaded', result });
                }
            })
            .catch(() => {
                if (isCurrent) {
                    setRequest({ key: requestKey, status: 'failed' });
                }
            });

        return () => {
            isCurrent = false;
        };
    }, [load, number, refreshSequence, root]);

    return key !== null && request?.key === key ? request : null;
}

const loadPullRequestFiles = (root: string, number: number) =>
    ideSessionRail.githubPullRequestFiles(root, number);
const loadPullRequestBody = (root: string, number: number) =>
    ideSessionRail.githubPullRequestBody(root, number);
const loadPullRequestDiscussion = (root: string, number: number) =>
    ideSessionRail.githubPullRequestDiscussion(root, number);

function EmptyLineNumber() {
    return (
        <span className="select-none border-r border-border/50 pr-2 text-right text-muted-foreground" />
    );
}

function PullRequestDiscussionList({
    kind,
    items,
    isLoading,
    errorMessage,
}: {
    kind: RailGithubPullRequestDiscussionItem['kind'];
    items: RailGithubPullRequestDiscussionItem[];
    isLoading: boolean;
    errorMessage: string | null;
}) {
    const visibleItems = items.filter((item) => item.kind === kind);
    const titleKey =
        kind === 'review' ? 'github_pr.reviews' : 'github_pr.comments';
    const emptyKey =
        kind === 'review'
            ? 'github_pr.reviews_empty'
            : 'github_pr.comments_empty';

    return (
        <section
            aria-label={t(titleKey)}
            className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-md border border-border bg-background/30"
        >
            <h3 className="flex items-center border-b border-border px-3 py-2 text-xs font-semibold">
                {t(titleKey)}
                <span className="ml-2 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-normal text-muted-foreground">
                    {visibleItems.length}
                </span>
            </h3>
            {isLoading ? (
                <p
                    role="status"
                    className="px-3 py-3 text-xs text-muted-foreground"
                >
                    {t('github_pr.discussion_loading')}
                </p>
            ) : errorMessage !== null ? (
                <p role="alert" className="px-3 py-3 text-xs text-destructive">
                    {errorMessage}
                </p>
            ) : visibleItems.length === 0 ? (
                <p className="px-3 py-3 text-xs text-muted-foreground">
                    {t(emptyKey)}
                </p>
            ) : (
                <ul className="max-h-72 divide-y divide-border overflow-y-auto">
                    {visibleItems.map((item, index) => {
                        const stateLabel =
                            item.state === 'APPROVED'
                                ? t('github_pr.review_mode_approve')
                                : item.state === 'CHANGES_REQUESTED'
                                  ? t('github_pr.review_mode_request_changes')
                                  : item.state === 'COMMENTED'
                                    ? t('github_pr.review_mode_comment')
                                    : item.state;
                        const dateLabel = updatedLabel(item.createdAt);

                        return (
                            <li
                                key={`${item.kind}:${item.author}:${item.createdAt}:${index}`}
                            >
                                <article className="px-3 py-2">
                                    <header className="flex flex-wrap items-center gap-1.5 text-[10px]">
                                        <span className="font-medium">
                                            {item.author ||
                                                t('github_pr.unknown_author')}
                                        </span>
                                        {item.state && (
                                            <span className="rounded-full bg-muted px-1.5 py-0.5 text-muted-foreground">
                                                {stateLabel}
                                            </span>
                                        )}
                                        {dateLabel && (
                                            <time
                                                dateTime={item.createdAt}
                                                className="ml-auto text-muted-foreground"
                                            >
                                                {dateLabel}
                                            </time>
                                        )}
                                    </header>
                                    {item.body && (
                                        <p className="mt-1.5 whitespace-pre-wrap break-words text-xs leading-5 text-muted-foreground">
                                            {item.body}
                                        </p>
                                    )}
                                    {item.path && (
                                        <p className="mt-1 text-[10px] text-muted-foreground">
                                            <code>
                                                {item.path}
                                                {item.line
                                                    ? `:${item.line}`
                                                    : ''}
                                            </code>
                                        </p>
                                    )}
                                    {item.url?.startsWith(
                                        'https://github.com/',
                                    ) && (
                                        <a
                                            href={item.url}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="mt-1 inline-flex text-[10px] text-primary hover:underline"
                                        >
                                            {t('github_pr.open_on_github')}
                                        </a>
                                    )}
                                </article>
                            </li>
                        );
                    })}
                </ul>
            )}
        </section>
    );
}

function PullRequestInlineComments({
    items,
}: {
    items: RailGithubPullRequestDiscussionItem[];
}) {
    if (items.length === 0) return null;

    return (
        <div
            aria-label={t('github_pr.comments')}
            role="list"
            className="space-y-2 bg-card/40 px-3 py-2 font-sans"
        >
            {items.map((item, index) => {
                const dateLabel = updatedLabel(item.createdAt);

                return (
                    <article
                        key={`${item.author}:${item.createdAt}:${index}`}
                        role="listitem"
                        className="rounded-md border border-border bg-background/80 px-3 py-2"
                    >
                        <header className="flex flex-wrap items-center gap-1.5 text-[10px]">
                            <span className="font-medium">
                                {item.author || t('github_pr.unknown_author')}
                            </span>
                            {dateLabel && (
                                <time
                                    dateTime={item.createdAt}
                                    className="ml-auto text-muted-foreground"
                                >
                                    {dateLabel}
                                </time>
                            )}
                            {item.path && (
                                <code className="w-full truncate text-muted-foreground">
                                    {item.path}
                                    {item.line ? `:${item.line}` : ''}
                                </code>
                            )}
                        </header>
                        {item.body && (
                            <p className="mt-1 whitespace-pre-wrap break-words text-xs leading-5 text-muted-foreground">
                                {item.body}
                            </p>
                        )}
                        {item.url?.startsWith('https://github.com/') && (
                            <a
                                href={item.url}
                                target="_blank"
                                rel="noreferrer"
                                className="mt-1 inline-flex text-[10px] text-primary hover:underline"
                            >
                                {t('github_pr.open_on_github')}
                            </a>
                        )}
                    </article>
                );
            })}
        </div>
    );
}

function DiffLineCommentButton({
    line,
    side,
    selected,
    disabled,
    onSelect,
    onPointerDown,
    onPointerEnter,
}: {
    line: number;
    side: RailGithubInlineCommentSide;
    selected: boolean;
    disabled: boolean;
    onSelect: () => void;
    onPointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => void;
    onPointerEnter: () => void;
}) {
    const sideLabel = t(
        side === 'LEFT'
            ? 'github_pr.inline_side_left'
            : 'github_pr.inline_side_right',
    );
    const label = t('github_pr.add_inline_comment_line', {
        line,
        side: sideLabel,
    });

    return (
        <button
            type="button"
            aria-label={label}
            title={label}
            aria-pressed={selected}
            disabled={disabled}
            onPointerDown={onPointerDown}
            onPointerEnter={onPointerEnter}
            onClick={onSelect}
            className={`group relative flex h-full w-full select-none items-center justify-end border-r border-border/50 pr-2 text-right text-muted-foreground hover:text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:hover:text-muted-foreground ${selected ? 'bg-primary/20 text-primary' : ''}`}
        >
            <span className="transition-opacity group-hover:opacity-0 group-focus-visible:opacity-0">
                {line}
            </span>
            {!disabled && (
                <MessageSquarePlus
                    aria-hidden="true"
                    className="absolute right-1 top-1/2 size-3 -translate-y-1/2 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"
                />
            )}
        </button>
    );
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
    const [actionRefreshSequence, setActionRefreshSequence] = useState(0);
    const [discussionRefreshSequence, setDiscussionRefreshSequence] =
        useState(0);
    const [search, setSearch] = useState('');
    const [filter, setFilter] = useState<PullRequestFilter>('not_merged');
    const [branchFilter, setBranchFilter] = useState<{
        root: string;
        branch: string;
    } | null>(null);
    const [currentBranchInfo, setCurrentBranchInfo] = useState<{
        root: string;
        branch: string | null;
    } | null>(null);
    const [activeTab, setActiveTab] = useState<PullRequestTab>('changes');
    const [fileSearch, setFileSearch] = useState('');
    const [diffMode, setDiffMode] = useState<PullRequestDiffMode>('unified');
    const [selectedFilePath, setSelectedFilePath] = useState<string | null>(
        null,
    );
    const [inlineCommentTarget, setInlineCommentTarget] = useState<{
        path: string;
        line: number;
        side: RailGithubInlineCommentSide;
        startLine?: number;
    } | null>(null);
    const [inlineCommentSelection, setInlineCommentSelection] =
        useState<InlineCommentSelection | null>(null);
    const inlineCommentDrag = useRef<InlineCommentDrag | null>(null);
    const suppressInlineCommentClick = useRef(false);
    const [inlineCommentBody, setInlineCommentBody] = useState('');
    const [inlineCommentPending, setInlineCommentPending] = useState(false);
    const [inlineCommentError, setInlineCommentError] = useState<string | null>(
        null,
    );
    const pullRequestsRegionRef = useRef<HTMLElement>(null);
    const maxListWidth = useCallback(
        () =>
            maxPullRequestsListWidth(
                pullRequestsRegionRef.current?.clientWidth ?? window.innerWidth,
            ),
        [],
    );
    const pullRequestsListWidth = useResizableWidth(
        PULL_REQUESTS_LIST_WIDTH_KEY,
        300,
        280,
        maxListWidth,
        'x',
        'trailing',
    );
    const changedFilesWidth = useResizableWidth(
        CHANGED_FILES_WIDTH_KEY,
        240,
        160,
        maxChangedFilesWidth,
        'x',
        'trailing',
    );
    const [selected, setSelected] = useState<{
        root: string;
        number: number;
    } | null>(null);

    const currentRefreshSequence = refreshSequence + actionRefreshSequence;

    useEffect(() => {
        let isCurrent = true;
        if (!root) return;
        void ideSessionRail
            .githubPullRequests(root)
            .then((response) => {
                if (isCurrent) {
                    if (response.status === 'ok') {
                        pullRequestCache.delete(root);
                        pullRequestCache.set(root, response);
                        if (
                            pullRequestCache.size >
                            MAX_CACHED_PULL_REQUEST_REPOSITORIES
                        ) {
                            const oldestRoot = pullRequestCache
                                .keys()
                                .next().value;
                            if (oldestRoot !== undefined) {
                                pullRequestCache.delete(oldestRoot);
                            }
                        }
                    }
                    setRequest({
                        root,
                        sequence: currentRefreshSequence,
                        result: response,
                    });
                }
            })
            .catch(() => {
                if (isCurrent) {
                    setRequest({
                        root,
                        sequence: currentRefreshSequence,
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
    }, [currentRefreshSequence, root]);

    const currentRequest = request?.root === root ? request : null;
    const freshResult =
        currentRequest?.sequence === currentRefreshSequence
            ? currentRequest.result
            : null;
    const result =
        freshResult ??
        currentRequest?.result ??
        (root ? (pullRequestCache.get(root) ?? null) : null);
    const loading = root !== null && freshResult === null;
    const pullRequests = result?.pullRequests ?? EMPTY_PULL_REQUESTS;
    useEffect(() => {
        if (root === null) return;
        let active = true;
        let generation = 0;
        const refreshCurrentBranch = () => {
            const own = ++generation;
            void ide.gitBranchesInfo(root).then(
                (info) => {
                    if (active && own === generation) {
                        setCurrentBranchInfo({
                            root,
                            branch: info?.current ?? null,
                        });
                    }
                },
                () => {
                    if (active && own === generation) {
                        setCurrentBranchInfo({ root, branch: null });
                    }
                },
            );
        };
        refreshCurrentBranch();
        const unsubscribe = onAiChatCacheInvalidated((prefix) => {
            if (`branches:local:${root}`.startsWith(prefix))
                refreshCurrentBranch();
        });
        return () => {
            active = false;
            unsubscribe();
        };
    }, [root, refreshSequence]);
    const currentBranch =
        currentBranchInfo?.root === root ? currentBranchInfo.branch : null;
    const sourceBranches = useMemo(() => {
        const sorted = [
            ...new Set(
                pullRequests
                    .map((pullRequest) => pullRequest.headRefName)
                    .filter(Boolean),
            ),
        ].sort();
        if (currentBranch && sorted.includes(currentBranch)) {
            return [
                currentBranch,
                ...sorted.filter((branch) => branch !== currentBranch),
            ];
        }
        return sorted;
    }, [pullRequests, currentBranch]);
    const currentBranchWithoutPullRequest =
        result?.status === 'ok' &&
        currentBranch !== null &&
        !sourceBranches.includes(currentBranch);
    const selectedBranch =
        branchFilter?.root === root &&
        (sourceBranches.includes(branchFilter.branch) ||
            (currentBranchWithoutPullRequest &&
                branchFilter.branch === currentBranch))
            ? branchFilter.branch
            : '';
    const filteredPullRequests = useMemo(() => {
        const query = search.trim().toLowerCase();
        return pullRequests.filter((pullRequest) => {
            const isMerged = pullRequest.state.toLowerCase() === 'merged';
            const matchesFilter =
                filter === 'not_merged' ? !isMerged : isMerged;
            const matchesSearch =
                !query ||
                `${pullRequest.title} ${pullRequest.number} ${pullRequest.author} ${pullRequest.headRefName} ${pullRequest.baseRefName}`
                    .toLowerCase()
                    .includes(query);
            return (
                matchesFilter &&
                matchesSearch &&
                (!selectedBranch || pullRequest.headRefName === selectedBranch)
            );
        });
    }, [filter, pullRequests, search, selectedBranch]);
    const selectedPullRequest = pullRequests.find(
        (pullRequest) =>
            selected !== null &&
            selected.root === root &&
            pullRequest.number === selected.number,
    );
    const selectedPullRequestNumber = selectedPullRequest?.number ?? null;
    const selectedFilesRequest =
        usePullRequestResource<RailGithubPullRequestFiles>(
            root,
            selectedPullRequestNumber,
            loadPullRequestFiles,
        );
    const selectedBodyRequest =
        usePullRequestResource<RailGithubPullRequestBody>(
            root,
            selectedPullRequestNumber,
            loadPullRequestBody,
        );
    const selectedDiscussionRequest =
        usePullRequestResource<RailGithubPullRequestDiscussion>(
            root,
            selectedPullRequestNumber,
            loadPullRequestDiscussion,
            discussionRefreshSequence,
        );
    const selectedState = selectedPullRequest?.state.toLowerCase() ?? null;
    const isSelectedMerged = selectedState === 'merged';
    const selectedUpdatedAt = selectedPullRequest
        ? updatedLabel(selectedPullRequest.updatedAt)
        : null;
    const discussionItems = useMemo(
        () =>
            selectedDiscussionRequest?.status === 'loaded' &&
            selectedDiscussionRequest.result.status === 'ok'
                ? selectedDiscussionRequest.result.items
                : EMPTY_DISCUSSION_ITEMS,
        [selectedDiscussionRequest],
    );
    const summaryDiscussionItems = useMemo(
        () => discussionItems.filter((item) => item.path === null),
        [discussionItems],
    );
    const changedFiles =
        selectedFilesRequest?.status === 'loaded' &&
        selectedFilesRequest.result.status === 'ok'
            ? selectedFilesRequest.result.files
            : EMPTY_CHANGED_FILES;
    const selectedFile =
        changedFiles.find((file) => file.path === selectedFilePath) ??
        changedFiles[0] ??
        null;
    const changedFilesSummary = useMemo(
        () => ({
            reviewPatch: changedFiles
                .map(
                    (file) =>
                        `File: ${file.path}\n${file.patch ?? '[GitHub did not provide a text patch for this file.]'}`,
                )
                .join('\n\n'),
            canRunAiReview: changedFiles.some(
                (file) => file.patch !== null && file.patch.trim().length > 0,
            ),
            additions: changedFiles.reduce(
                (total, file) => total + file.additions,
                0,
            ),
            deletions: changedFiles.reduce(
                (total, file) => total + file.deletions,
                0,
            ),
        }),
        [changedFiles],
    );
    const { reviewPatch, canRunAiReview, additions, deletions } =
        changedFilesSummary;
    const fileGroups = useMemo(
        () => groupFilesByDirectory(changedFiles),
        [changedFiles],
    );
    const fileQuery = fileSearch.trim().toLowerCase();
    const visibleFileGroups = useMemo(
        () =>
            fileGroups.flatMap(([directory, files]) => {
                const visibleFiles = files.filter((file) =>
                    file.path.toLowerCase().includes(fileQuery),
                );

                return visibleFiles.length === 0
                    ? []
                    : [{ directory, files: visibleFiles }];
            }),
        [fileGroups, fileQuery],
    );
    const diffRows = useMemo(
        () => (selectedFile?.patch ? parseDiffPatch(selectedFile.patch) : []),
        [selectedFile],
    );
    const diffComments = useMemo(
        () =>
            groupDiffComments(
                diffRows,
                selectedFile
                    ? discussionItems.filter(
                          (item) =>
                              item.kind === 'comment' &&
                              item.path === selectedFile.path,
                      )
                    : EMPTY_DISCUSSION_ITEMS,
            ),
        [diffRows, discussionItems, selectedFile],
    );
    const commentsForDiffRow = (row: DiffRow) =>
        diffComments.byRow.get(row.id) ?? EMPTY_DISCUSSION_ITEMS;
    const commentsWithoutDiffLine = diffComments.withoutLine;
    const filters: { id: PullRequestFilter; label: string; count: number }[] = [
        {
            id: 'not_merged',
            label: t('github_pr.not_merged'),
            count: Math.max(
                0,
                (result?.allCount ?? 0) - (result?.mergedCount ?? 0),
            ),
        },
        {
            id: 'merged',
            label: t('github_pr.merged'),
            count: result?.mergedCount ?? 0,
        },
    ];
    const pullRequestGroups = useMemo(() => {
        const groups = {
            open: [] as RailGithubPullRequest[],
            merged: [] as RailGithubPullRequest[],
            closed: [] as RailGithubPullRequest[],
        };

        for (const pullRequest of filteredPullRequests) {
            const state = pullRequest.state.toLowerCase();
            groups[
                state === 'open' || state === 'merged' ? state : 'closed'
            ].push(pullRequest);
        }

        return (['open', 'merged', 'closed'] as const)
            .map((id) => ({
                id,
                label: t(`github_pr.${id}`),
                requests: groups[id],
            }))
            .filter((group) => group.requests.length > 0);
    }, [filteredPullRequests]);

    const statusMessage = !root
        ? t('github_pr.choose_project')
        : result === null && loading
          ? t('github_pr.loading')
          : result !== null &&
              result.status !== 'ok' &&
              result.status !== 'conflict'
            ? githubStatusError(result.status, 'github_pr.failed')
            : filteredPullRequests.length === 0
              ? search.trim() || selectedBranch
                  ? t(
                        selectedBranch && !search.trim()
                            ? 'github_pr.no_branch_results'
                            : 'github_pr.no_search_results',
                    )
                  : t('github_pr.empty')
              : null;
    const filesErrorMessage = requestErrorMessage(
        selectedFilesRequest,
        'github_pr.files_failed',
    );
    const loadedBodyResponse =
        selectedBodyRequest?.status === 'loaded'
            ? selectedBodyRequest.result
            : null;
    const bodyErrorMessage = requestErrorMessage(
        selectedBodyRequest,
        'github_pr.description_failed',
    );
    const discussionErrorMessage = requestErrorMessage(
        selectedDiscussionRequest,
        'github_pr.discussion_failed',
    );
    const submitInlineComment = async () => {
        if (
            !root ||
            !selectedPullRequest ||
            isSelectedMerged ||
            !inlineCommentTarget
        )
            return;

        setInlineCommentPending(true);
        setInlineCommentError(null);
        try {
            const response =
                await ideSessionRail.githubPullRequestInlineComment(
                    root,
                    selectedPullRequest.number,
                    inlineCommentTarget.path,
                    inlineCommentTarget.line,
                    inlineCommentTarget.side,
                    inlineCommentBody,
                    inlineCommentTarget.startLine,
                );
            if (response.status !== 'ok') {
                setInlineCommentError(githubStatusError(response.status));
                return;
            }
            setInlineCommentTarget(null);
            setInlineCommentBody('');
            setDiscussionRefreshSequence((sequence) => sequence + 1);
        } catch {
            setInlineCommentError(t('github_pr.action_failed'));
        } finally {
            setInlineCommentPending(false);
        }
    };
    const openInlineComment = (
        path: string,
        line: number,
        side: RailGithubInlineCommentSide,
        startLine?: number,
    ) => {
        if (isSelectedMerged) return;
        setInlineCommentTarget({
            path,
            line,
            side,
            ...(startLine !== undefined && startLine < line
                ? { startLine }
                : {}),
        });
        setInlineCommentBody('');
        setInlineCommentError(null);
    };
    const startInlineCommentDrag = (
        event: ReactPointerEvent<HTMLButtonElement>,
        path: string,
        line: number,
        side: RailGithubInlineCommentSide,
    ) => {
        if (event.button !== 0 || isSelectedMerged) {
            return;
        }

        inlineCommentDrag.current = {
            path,
            side,
            startLine: line,
            endLine: line,
            pointerId: event.pointerId,
            moved: false,
        };
        setInlineCommentSelection({
            path,
            side,
            startLine: line,
            endLine: line,
        });
    };
    const updateInlineCommentDrag = (
        path: string,
        line: number,
        side: RailGithubInlineCommentSide,
    ) => {
        const drag = inlineCommentDrag.current;

        if (
            drag === null ||
            drag.path !== path ||
            drag.side !== side ||
            drag.endLine === line
        ) {
            return;
        }

        drag.endLine = line;
        drag.moved = true;
        setInlineCommentSelection({
            path,
            side,
            startLine: Math.min(drag.startLine, line),
            endLine: Math.max(drag.startLine, line),
        });
    };
    const finishInlineCommentDrag = (event: ReactPointerEvent<HTMLElement>) => {
        const drag = inlineCommentDrag.current;

        if (drag === null || drag.pointerId !== event.pointerId) {
            return;
        }

        inlineCommentDrag.current = null;
        setInlineCommentSelection(null);

        if (!drag.moved || drag.startLine === drag.endLine) {
            return;
        }

        suppressInlineCommentClick.current = true;
        window.setTimeout(() => {
            suppressInlineCommentClick.current = false;
        }, 0);
        openInlineComment(
            drag.path,
            Math.max(drag.startLine, drag.endLine),
            drag.side,
            Math.min(drag.startLine, drag.endLine),
        );
    };
    const cancelInlineCommentDrag = (event: ReactPointerEvent<HTMLElement>) => {
        if (inlineCommentDrag.current?.pointerId !== event.pointerId) {
            return;
        }

        inlineCommentDrag.current = null;
        setInlineCommentSelection(null);
    };
    const diffLineCommentProps = (
        path: string,
        line: number,
        side: RailGithubInlineCommentSide,
    ) => ({
        line,
        side,
        disabled: isSelectedMerged,
        selected:
            inlineCommentSelection?.path === path &&
            inlineCommentSelection.side === side &&
            line >= inlineCommentSelection.startLine &&
            line <= inlineCommentSelection.endLine,
        onPointerDown: (event: ReactPointerEvent<HTMLButtonElement>) =>
            startInlineCommentDrag(event, path, line, side),
        onPointerEnter: () => updateInlineCommentDrag(path, line, side),
        onSelect: () => {
            if (suppressInlineCommentClick.current) {
                suppressInlineCommentClick.current = false;

                return;
            }

            openInlineComment(path, line, side);
        },
    });
    const pullRequestActionBar =
        root && selectedPullRequest ? (
            <div className="flex flex-wrap items-center justify-end gap-2">
                <PullRequestActions
                    root={root}
                    number={selectedPullRequest.number}
                    isOpen={selectedState === 'open'}
                    isMerged={isSelectedMerged}
                    showReviewDecisionButtons={!isSelectedMerged}
                    diffMode={activeTab === 'changes' ? diffMode : undefined}
                    onDiffModeChange={setDiffMode}
                    patch={reviewPatch}
                    canRunAiReview={canRunAiReview}
                    onReviewSubmitted={() =>
                        setDiscussionRefreshSequence((sequence) => sequence + 1)
                    }
                    onMerged={() =>
                        setActionRefreshSequence((sequence) => sequence + 1)
                    }
                    onReverted={() =>
                        setActionRefreshSequence((sequence) => sequence + 1)
                    }
                />
            </div>
        ) : null;

    return (
        <section
            ref={pullRequestsRegionRef}
            aria-label={t('github_pr.title')}
            className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden bg-background"
        >
            <aside
                style={
                    {
                        '--pull-requests-list-width': `${pullRequestsListWidth.width}px`,
                    } as CSSProperties
                }
                className="relative flex w-[var(--pull-requests-list-width)] min-w-[280px] shrink-0 flex-col border-r border-border bg-card/30 max-[700px]:w-[42%] max-[700px]:min-w-[220px] max-[520px]:w-[44%] max-[520px]:min-w-[180px]"
            >
                <ResizeHandle
                    label={t('github_pr.resize_pull_requests')}
                    className="right-0 left-auto w-4 translate-x-1/2 max-[700px]:hidden"
                    {...pullRequestsListWidth.handleProps}
                />
                <div className="border-b border-border px-4 pt-3">
                    <div className="flex min-w-0 items-center gap-2 pb-2">
                        <h1
                            className="min-w-0 shrink-0 truncate text-base font-semibold max-[700px]:shrink"
                            title={t('github_pr.title')}
                        >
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
                        <select
                            aria-label={t('github_pr.filter_source_branch')}
                            title={
                                selectedBranch ||
                                t('github_pr.all_source_branches')
                            }
                            value={selectedBranch}
                            disabled={
                                sourceBranches.length === 0 &&
                                !currentBranchWithoutPullRequest
                            }
                            onChange={(event) =>
                                setBranchFilter(
                                    root && event.target.value
                                        ? { root, branch: event.target.value }
                                        : null,
                                )
                            }
                            className="ml-auto h-8 w-36 min-w-16 shrink overflow-hidden rounded-md border border-input bg-background px-2 text-ellipsis whitespace-nowrap text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                        >
                            <option value="">
                                {t('github_pr.all_source_branches')}
                            </option>
                            {currentBranchWithoutPullRequest &&
                                currentBranch !== null && (
                                    <option value={currentBranch}>
                                        {t('github_pr.current_branch_no_pr', {
                                            branch: currentBranch,
                                        })}
                                    </option>
                                )}
                            {sourceBranches.map((branch) => (
                                <option key={branch} value={branch}>
                                    {branch === currentBranch
                                        ? t('github_pr.current_branch', {
                                              branch,
                                          })
                                        : branch}
                                </option>
                            ))}
                        </select>
                    </div>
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
                                onClick={() => setFilter(item.id)}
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
                        onChange={(event) => setSearch(event.target.value)}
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
                                                        aria-pressed={
                                                            isSelected
                                                        }
                                                        onClick={() => {
                                                            if (!root) return;
                                                            setSelectedFilePath(
                                                                null,
                                                            );
                                                            setSelected({
                                                                root,
                                                                number: pullRequest.number,
                                                            });
                                                        }}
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
            <div className="flex min-w-0 flex-1 flex-col overflow-y-auto">
                {selectedPullRequest ? (
                    <article className="flex min-h-0 min-w-0 flex-1 flex-col">
                        <header className="shrink-0 border-b border-border px-4 pt-3 sm:px-5">
                            <div className="flex flex-wrap items-start justify-between gap-3">
                                <div
                                    key={selectedPullRequest.number}
                                    className={`min-w-0 ${FADE_IN}`}
                                >
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="rounded-md border border-border px-2 py-1 font-mono text-xs">
                                            #{selectedPullRequest.number}
                                        </span>
                                        <PullRequestStatus
                                            pullRequest={selectedPullRequest}
                                        />
                                        <h2 className="min-w-0 text-base font-semibold tracking-tight sm:text-lg">
                                            {selectedPullRequest.title}
                                        </h2>
                                    </div>
                                    <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                                        <span>
                                            {selectedPullRequest.author ||
                                                t(
                                                    'github_pr.unknown_author',
                                                )}{' '}
                                            {t('github_pr.wants_to_merge')}
                                        </span>
                                        <code className="max-w-56 truncate rounded bg-muted px-2 py-1 text-[11px] text-foreground">
                                            {selectedPullRequest.headRefName}
                                        </code>
                                        <span aria-hidden="true">→</span>
                                        <code className="max-w-40 truncate rounded bg-muted px-2 py-1 text-[11px] text-foreground">
                                            {selectedPullRequest.baseRefName}
                                        </code>
                                    </p>
                                </div>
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
                                    className="inline-flex h-8 shrink-0 items-center gap-2 rounded-md border border-border px-3 text-xs font-medium transition-colors duration-150 hover:bg-accent motion-reduce:transition-none"
                                >
                                    {t('github_pr.open_on_github')}
                                </a>
                            </div>
                            <nav
                                role="tablist"
                                aria-label={t('github_pr.tabs')}
                                className="mt-3 flex items-center gap-2"
                            >
                                {(['summary', 'changes'] as const).map(
                                    (tab) => (
                                        <button
                                            key={tab}
                                            type="button"
                                            role="tab"
                                            id={`github-pr-tab-${tab}`}
                                            aria-controls="github-pr-panel"
                                            aria-selected={activeTab === tab}
                                            onClick={() => setActiveTab(tab)}
                                            className={`border-b-2 px-3 py-2 text-xs transition-colors duration-150 motion-reduce:transition-none ${activeTab === tab ? 'border-primary font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
                                        >
                                            {t(`github_pr.${tab}`)}
                                        </button>
                                    ),
                                )}
                            </nav>
                        </header>
                        {activeTab === 'summary' ? (
                            <div
                                id="github-pr-panel"
                                role="tabpanel"
                                aria-labelledby="github-pr-tab-summary"
                                className={`space-y-4 p-4 sm:p-5 ${FADE_IN}`}
                            >
                                {pullRequestActionBar}
                                <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(12rem,16rem)] gap-4 max-[900px]:grid-cols-1">
                                    <section className="min-w-0 rounded-lg border border-border bg-card/30 p-4">
                                        <h3 className="text-sm font-semibold">
                                            {t('github_pr.description')}
                                        </h3>
                                        <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-muted-foreground">
                                            {selectedBodyRequest === null ? (
                                                <span role="status">
                                                    {t(
                                                        'github_pr.description_loading',
                                                    )}
                                                </span>
                                            ) : bodyErrorMessage !== null ? (
                                                <span role="status">
                                                    {bodyErrorMessage}
                                                </span>
                                            ) : (
                                                loadedBodyResponse?.body ||
                                                t('github_pr.no_description')
                                            )}
                                        </p>
                                    </section>
                                    <aside className="h-fit rounded-lg border border-border bg-card/30">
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
                                                        t(
                                                            'github_pr.unknown_author',
                                                        )}
                                                </dd>
                                            </div>
                                            <div className="py-3">
                                                <dt className="text-xs text-muted-foreground">
                                                    {t('github_pr.head_branch')}
                                                </dt>
                                                <dd className="mt-1 min-w-0">
                                                    <code className="block truncate rounded bg-muted px-2 py-1 text-xs">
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
                                                    <code className="block truncate rounded bg-muted px-2 py-1 text-xs">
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
                                <section className="overflow-hidden rounded-lg border border-border bg-card/30">
                                    <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
                                        <h3 className="text-sm font-semibold">
                                            {t('github_pr.discussion')}
                                        </h3>
                                        {root && selectedPullRequest && (
                                            <PullRequestConversationComment
                                                root={root}
                                                number={
                                                    selectedPullRequest.number
                                                }
                                                onSubmitted={() =>
                                                    setDiscussionRefreshSequence(
                                                        (sequence) =>
                                                            sequence + 1,
                                                    )
                                                }
                                            />
                                        )}
                                    </header>
                                    <div className="grid min-w-0 grid-cols-2 gap-3 p-3 max-[720px]:grid-cols-1">
                                        <PullRequestDiscussionList
                                            kind="review"
                                            items={summaryDiscussionItems}
                                            isLoading={
                                                selectedDiscussionRequest ===
                                                null
                                            }
                                            errorMessage={
                                                discussionErrorMessage
                                            }
                                        />
                                        <PullRequestDiscussionList
                                            kind="comment"
                                            items={summaryDiscussionItems}
                                            isLoading={
                                                selectedDiscussionRequest ===
                                                null
                                            }
                                            errorMessage={
                                                discussionErrorMessage
                                            }
                                        />
                                    </div>
                                </section>
                            </div>
                        ) : (
                            <div
                                id="github-pr-panel"
                                role="tabpanel"
                                aria-labelledby="github-pr-tab-changes"
                                className={`flex min-h-0 flex-1 flex-col overflow-hidden ${FADE_IN}`}
                            >
                                <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-border px-4 py-2.5 text-xs sm:px-5">
                                    <span className="flex items-center gap-2 font-medium">
                                        <FileCode2
                                            aria-hidden="true"
                                            className="size-4 text-muted-foreground"
                                        />
                                        {t('github_pr.files_changed', {
                                            count: changedFiles.length,
                                        })}
                                    </span>
                                    <span className="font-mono text-emerald-400">
                                        +{additions}
                                    </span>
                                    <span className="font-mono text-rose-400">
                                        −{deletions}
                                    </span>
                                    <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
                                        {pullRequestActionBar}
                                    </div>
                                </div>
                                <div
                                    style={
                                        {
                                            '--changed-files-width': `${changedFilesWidth.width}px`,
                                        } as CSSProperties
                                    }
                                    className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] grid-cols-[minmax(10rem,var(--changed-files-width))_minmax(0,1fr)] max-[760px]:grid-rows-[auto_minmax(24rem,1fr)] max-[760px]:grid-cols-1"
                                >
                                    <aside className="relative flex min-h-0 flex-col max-[760px]:border-b">
                                        <ResizeHandle
                                            label={t(
                                                'github_pr.resize_changed_files',
                                            )}
                                            className="right-0 left-auto w-4 translate-x-1/2 max-[760px]:hidden"
                                            {...changedFilesWidth.handleProps}
                                        />
                                        <div className="relative border-b border-border p-2">
                                            <Search
                                                aria-hidden="true"
                                                className="absolute left-4 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                                            />
                                            <Input
                                                value={fileSearch}
                                                onChange={(event) =>
                                                    setFileSearch(
                                                        event.target.value,
                                                    )
                                                }
                                                placeholder={t(
                                                    'github_pr.filter_files',
                                                )}
                                                aria-label={t(
                                                    'github_pr.filter_files',
                                                )}
                                                className="h-8 pl-8 text-xs"
                                            />
                                        </div>
                                        {selectedFilesRequest === null ? (
                                            <p
                                                role="status"
                                                className="flex items-center gap-2 px-3 py-5 text-xs text-muted-foreground"
                                            >
                                                <LoaderCircle
                                                    aria-hidden="true"
                                                    className={`size-4 ${SPINNER_CLASS}`}
                                                />
                                                {t('github_pr.files_loading')}
                                            </p>
                                        ) : filesErrorMessage !== null ? (
                                            <p
                                                role="status"
                                                className="flex items-center gap-2 px-3 py-5 text-xs text-muted-foreground"
                                            >
                                                <CircleAlert
                                                    aria-hidden="true"
                                                    className="size-4 shrink-0"
                                                />
                                                {filesErrorMessage}
                                            </p>
                                        ) : changedFiles.length === 0 ? (
                                            <p className="px-3 py-5 text-xs text-muted-foreground">
                                                {t('github_pr.files_empty')}
                                            </p>
                                        ) : (
                                            <div
                                                className={`min-h-0 flex-1 overflow-y-auto p-2 ${FADE_IN}`}
                                            >
                                                {visibleFileGroups.map(
                                                    ({ directory, files }) => (
                                                        <section
                                                            key={directory}
                                                            className="mb-2"
                                                        >
                                                            <h3 className="flex items-center gap-1.5 truncate px-1 py-1 text-[11px] font-medium text-muted-foreground">
                                                                <ChevronDown
                                                                    aria-hidden="true"
                                                                    className="size-3 shrink-0"
                                                                />
                                                                <FileIcon
                                                                    name={fileName(
                                                                        directory,
                                                                    )}
                                                                    dir
                                                                    open
                                                                    className="size-3"
                                                                />
                                                                <span className="truncate">
                                                                    {directory}
                                                                </span>
                                                            </h3>
                                                            <ul>
                                                                {files.map(
                                                                    (file) => {
                                                                        const isSelected =
                                                                            selectedFile?.path ===
                                                                            file.path;
                                                                        const name =
                                                                            fileName(
                                                                                file.path,
                                                                            );

                                                                        return (
                                                                            <li
                                                                                key={
                                                                                    file.path
                                                                                }
                                                                            >
                                                                                <button
                                                                                    type="button"
                                                                                    aria-pressed={
                                                                                        isSelected
                                                                                    }
                                                                                    onClick={() =>
                                                                                        setSelectedFilePath(
                                                                                            file.path,
                                                                                        )
                                                                                    }
                                                                                    title={
                                                                                        file.path
                                                                                    }
                                                                                    className={`flex w-full min-w-0 items-center gap-1.5 rounded px-1.5 py-1.5 text-left text-[11px] transition-colors duration-150 hover:bg-accent/60 motion-reduce:transition-none ${isSelected ? 'bg-accent/70' : ''}`}
                                                                                >
                                                                                    <FileIcon
                                                                                        name={
                                                                                            name
                                                                                        }
                                                                                        className="size-3 shrink-0 text-muted-foreground"
                                                                                    />
                                                                                    <span className="min-w-0 flex-1 truncate font-mono">
                                                                                        {
                                                                                            name
                                                                                        }
                                                                                    </span>
                                                                                    <span className="shrink-0 font-mono text-emerald-400">
                                                                                        +
                                                                                        {
                                                                                            file.additions
                                                                                        }
                                                                                    </span>
                                                                                    <span className="shrink-0 font-mono text-rose-400">
                                                                                        −
                                                                                        {
                                                                                            file.deletions
                                                                                        }
                                                                                    </span>
                                                                                </button>
                                                                            </li>
                                                                        );
                                                                    },
                                                                )}
                                                            </ul>
                                                        </section>
                                                    ),
                                                )}
                                            </div>
                                        )}
                                    </aside>
                                    <section
                                        aria-label={t('github_pr.diff_preview')}
                                        onPointerUp={finishInlineCommentDrag}
                                        onPointerCancel={
                                            cancelInlineCommentDrag
                                        }
                                        className="min-h-0 min-w-0 overflow-auto rounded-md border border-border"
                                    >
                                        {selectedFile ? (
                                            <>
                                                <header className="sticky top-0 z-10 flex min-w-[42rem] items-center justify-between gap-3 border-b border-border bg-background px-3 py-2.5">
                                                    <span className="flex min-w-0 items-center gap-2">
                                                        <FileCode2
                                                            aria-hidden="true"
                                                            className="size-4 shrink-0 text-muted-foreground"
                                                        />
                                                        <span
                                                            className="truncate font-mono text-sm font-medium"
                                                            title={
                                                                selectedFile.path
                                                            }
                                                        >
                                                            {selectedFile.path}
                                                        </span>
                                                    </span>
                                                    <span className="shrink-0 font-mono text-sm">
                                                        <span className="text-emerald-400">
                                                            +
                                                            {
                                                                selectedFile.additions
                                                            }
                                                        </span>{' '}
                                                        <span className="text-rose-400">
                                                            −
                                                            {
                                                                selectedFile.deletions
                                                            }
                                                        </span>
                                                    </span>
                                                </header>
                                                {commentsWithoutDiffLine.length >
                                                    0 && (
                                                    <PullRequestInlineComments
                                                        items={
                                                            commentsWithoutDiffLine
                                                        }
                                                    />
                                                )}
                                                {selectedFile.patch === null ? (
                                                    <p className="px-4 py-6 text-sm text-muted-foreground">
                                                        {t(
                                                            'github_pr.diff_unavailable',
                                                        )}
                                                    </p>
                                                ) : diffRows.length === 0 ? (
                                                    <p className="px-4 py-6 text-sm text-muted-foreground">
                                                        {t(
                                                            'github_pr.diff_empty',
                                                        )}
                                                    </p>
                                                ) : diffMode === 'split' ? (
                                                    <div
                                                        key={`split:${selectedFile.path}`}
                                                        className={`min-w-[42rem] font-mono text-sm leading-5 ${FADE_IN}`}
                                                    >
                                                        <div className="sticky top-9 z-[1] grid grid-cols-2 border-b border-border bg-card/80 text-[11px] text-muted-foreground">
                                                            <div className="px-3 py-1.5">
                                                                −{' '}
                                                                {t(
                                                                    'github_pr.removed_lines',
                                                                )}
                                                            </div>
                                                            <div className="border-l border-border px-3 py-1.5">
                                                                +{' '}
                                                                {t(
                                                                    'github_pr.added_lines',
                                                                )}
                                                            </div>
                                                        </div>
                                                        {diffRows.map((row) => (
                                                            <div key={row.id}>
                                                                {row.kind ===
                                                                'hunk' ? (
                                                                    <div className="border-b border-border bg-sky-500/10 px-3 py-1 text-sky-300">
                                                                        {
                                                                            row.oldText
                                                                        }
                                                                    </div>
                                                                ) : (
                                                                    <div className="grid grid-cols-2">
                                                                        <div
                                                                            className={`grid min-w-0 grid-cols-[2.5rem_minmax(0,1fr)] ${row.kind === 'change' && row.oldLine !== null ? 'bg-rose-500/15' : ''}`}
                                                                        >
                                                                            {row.oldLine !==
                                                                            null ? (
                                                                                <DiffLineCommentButton
                                                                                    {...diffLineCommentProps(
                                                                                        selectedFile.path,
                                                                                        row.oldLine,
                                                                                        'LEFT',
                                                                                    )}
                                                                                />
                                                                            ) : (
                                                                                <EmptyLineNumber />
                                                                            )}
                                                                            <pre className="overflow-hidden whitespace-pre px-2">
                                                                                {
                                                                                    row.oldText
                                                                                }
                                                                            </pre>
                                                                        </div>
                                                                        <div
                                                                            className={`grid min-w-0 grid-cols-[2.5rem_minmax(0,1fr)] border-l border-border ${row.kind === 'change' && row.newLine !== null ? 'bg-emerald-500/15' : ''}`}
                                                                        >
                                                                            {row.newLine !==
                                                                            null ? (
                                                                                <DiffLineCommentButton
                                                                                    {...diffLineCommentProps(
                                                                                        selectedFile.path,
                                                                                        row.newLine,
                                                                                        'RIGHT',
                                                                                    )}
                                                                                />
                                                                            ) : (
                                                                                <EmptyLineNumber />
                                                                            )}
                                                                            <pre className="overflow-hidden whitespace-pre px-2">
                                                                                {
                                                                                    row.newText
                                                                                }
                                                                            </pre>
                                                                        </div>
                                                                    </div>
                                                                )}
                                                                <PullRequestInlineComments
                                                                    items={commentsForDiffRow(
                                                                        row,
                                                                    )}
                                                                />
                                                            </div>
                                                        ))}
                                                    </div>
                                                ) : (
                                                    <div
                                                        key={`unified:${selectedFile.path}`}
                                                        className={`min-w-[42rem] font-mono text-sm leading-5 ${FADE_IN}`}
                                                    >
                                                        <div className="sticky top-9 z-[1] border-b border-border bg-card/80 px-3 py-1.5 text-[11px] text-muted-foreground">
                                                            {t(
                                                                'github_pr.diff_view_unified',
                                                            )}
                                                        </div>
                                                        {diffRows.map((row) => {
                                                            if (
                                                                row.kind ===
                                                                'hunk'
                                                            ) {
                                                                return (
                                                                    <div
                                                                        key={
                                                                            row.id
                                                                        }
                                                                        className="border-b border-border bg-sky-500/10 px-3 py-1 text-sky-300"
                                                                    >
                                                                        {
                                                                            row.oldText
                                                                        }
                                                                    </div>
                                                                );
                                                            }

                                                            if (
                                                                row.kind ===
                                                                'change'
                                                            ) {
                                                                return (
                                                                    <div
                                                                        key={
                                                                            row.id
                                                                        }
                                                                    >
                                                                        {row.oldLine !==
                                                                            null && (
                                                                            <div className="grid grid-cols-[1.5rem_3rem_minmax(0,1fr)] bg-rose-500/15">
                                                                                <span className="select-none text-center text-rose-400">
                                                                                    −
                                                                                </span>
                                                                                <DiffLineCommentButton
                                                                                    {...diffLineCommentProps(
                                                                                        selectedFile.path,
                                                                                        row.oldLine,
                                                                                        'LEFT',
                                                                                    )}
                                                                                />
                                                                                <pre className="overflow-hidden whitespace-pre px-2">
                                                                                    {
                                                                                        row.oldText
                                                                                    }
                                                                                </pre>
                                                                            </div>
                                                                        )}
                                                                        {row.newLine !==
                                                                            null && (
                                                                            <div className="grid grid-cols-[1.5rem_3rem_minmax(0,1fr)] bg-emerald-500/15">
                                                                                <span className="select-none text-center text-emerald-400">
                                                                                    +
                                                                                </span>
                                                                                <DiffLineCommentButton
                                                                                    {...diffLineCommentProps(
                                                                                        selectedFile.path,
                                                                                        row.newLine,
                                                                                        'RIGHT',
                                                                                    )}
                                                                                />
                                                                                <pre className="overflow-hidden whitespace-pre px-2">
                                                                                    {
                                                                                        row.newText
                                                                                    }
                                                                                </pre>
                                                                            </div>
                                                                        )}
                                                                        <PullRequestInlineComments
                                                                            items={commentsForDiffRow(
                                                                                row,
                                                                            )}
                                                                        />
                                                                    </div>
                                                                );
                                                            }

                                                            return (
                                                                <div
                                                                    key={row.id}
                                                                >
                                                                    <div className="grid grid-cols-[1.5rem_3rem_minmax(0,1fr)]">
                                                                        <span className="select-none text-center text-muted-foreground">
                                                                            {' '}
                                                                        </span>
                                                                        {(row.newLine ??
                                                                        row.oldLine) ? (
                                                                            <DiffLineCommentButton
                                                                                {...diffLineCommentProps(
                                                                                    selectedFile.path,
                                                                                    row.newLine ??
                                                                                        row.oldLine ??
                                                                                        0,
                                                                                    'RIGHT',
                                                                                )}
                                                                            />
                                                                        ) : (
                                                                            <EmptyLineNumber />
                                                                        )}
                                                                        <pre className="overflow-hidden whitespace-pre px-2">
                                                                            {
                                                                                row.newText
                                                                            }
                                                                        </pre>
                                                                    </div>
                                                                    <PullRequestInlineComments
                                                                        items={commentsForDiffRow(
                                                                            row,
                                                                        )}
                                                                    />
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                )}
                                            </>
                                        ) : (
                                            <p className="px-4 py-6 text-sm text-muted-foreground">
                                                {t('github_pr.select_file')}
                                            </p>
                                        )}
                                    </section>
                                </div>
                            </div>
                        )}
                    </article>
                ) : (
                    <div
                        className={`flex flex-1 flex-col items-center justify-center px-6 text-center text-muted-foreground ${FADE_IN}`}
                    >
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
                                className="mt-3 text-sm text-muted-foreground hover:text-foreground hover:underline"
                            >
                                {result.repo.owner}/{result.repo.name}
                            </a>
                        )}
                    </div>
                )}
            </div>
            <Dialog
                open={inlineCommentTarget !== null && !isSelectedMerged}
                onOpenChange={(open) => {
                    if (!open && !inlineCommentPending) {
                        setInlineCommentTarget(null);
                        setInlineCommentBody('');
                        setInlineCommentError(null);
                    }
                }}
            >
                <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
                    <DialogHeader>
                        <DialogTitle>
                            {t('github_pr.inline_comment_title')}
                        </DialogTitle>
                        <DialogDescription>
                            {inlineCommentTarget &&
                                t('github_pr.inline_comment_description', {
                                    path: inlineCommentTarget.path,
                                    line:
                                        inlineCommentTarget.startLine !==
                                        undefined
                                            ? `${inlineCommentTarget.startLine}–${inlineCommentTarget.line}`
                                            : inlineCommentTarget.line,
                                    side: t(
                                        inlineCommentTarget.side === 'LEFT'
                                            ? 'github_pr.inline_side_left'
                                            : 'github_pr.inline_side_right',
                                    ),
                                })}
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-2">
                        <Label htmlFor="github-pr-inline-comment-body">
                            {t('github_pr.comment_body_label')}
                        </Label>
                        <textarea
                            id="github-pr-inline-comment-body"
                            value={inlineCommentBody}
                            onChange={(event) =>
                                setInlineCommentBody(event.target.value)
                            }
                            maxLength={10_000}
                            rows={8}
                            placeholder={t(
                                'github_pr.comment_body_placeholder',
                            )}
                            className="w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm leading-6 outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
                        />
                    </div>
                    {inlineCommentError && (
                        <p role="alert" className="text-sm text-destructive">
                            {inlineCommentError}
                        </p>
                    )}
                    <DialogFooter>
                        <Button
                            type="button"
                            variant="ghost"
                            onClick={() => {
                                setInlineCommentTarget(null);
                                setInlineCommentBody('');
                            }}
                            disabled={inlineCommentPending}
                        >
                            {t('common.cancel')}
                        </Button>
                        <Button
                            type="button"
                            onClick={() => void submitInlineComment()}
                            disabled={
                                inlineCommentPending ||
                                !inlineCommentBody.trim()
                            }
                        >
                            {inlineCommentPending && (
                                <LoaderCircle
                                    aria-hidden="true"
                                    className={`size-4 ${SPINNER_CLASS}`}
                                />
                            )}
                            {t('github_pr.inline_comment_submit')}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </section>
    );
}
