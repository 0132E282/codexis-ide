import { useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import type { CSSProperties } from 'react';
import {
    AlignLeft,
    Check,
    CircleAlert,
    ChevronDown,
    Columns2,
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
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ideSessionRail } from '@/lib/ide-session-rail';
import { useResizableWidth } from '@/hooks/use-resizable-width';
import type {
    RailGithubPullRequest,
    RailGithubPullRequestBody,
    RailGithubPullRequestDiscussion,
    RailGithubPullRequestDiscussionItem,
    RailGithubPullRequestFiles,
    RailGithubPullRequests,
    RailGithubInlineCommentSide,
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
const EMPTY_PULL_REQUESTS: RailGithubPullRequest[] = [];
const EMPTY_CHANGED_FILES: RailGithubPullRequestFiles['files'] = [];
const pullRequestCache = new Map<string, RailGithubPullRequests>();
const MAX_CACHED_PULL_REQUEST_REPOSITORIES = 5;
const PULL_REQUESTS_LIST_WIDTH_KEY = 'codexis.pull-requests.list-width';
const CHANGED_FILES_WIDTH_KEY = 'codexis.pull-requests.changed-files-width';

function maxPullRequestsListWidth() {
    return Math.min(520, window.innerWidth * 0.45);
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

    return new Intl.DateTimeFormat(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
    }).format(date);
}

function githubActionError(status: string): string {
    if (status === 'no_cli') return t('github_pr.no_cli');
    if (status === 'signed_out') return t('github_pr.signed_out');
    if (status === 'no_remote') return t('github_pr.no_remote');
    return t('github_pr.action_failed');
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
    const pullRequestsListWidth = useResizableWidth(
        PULL_REQUESTS_LIST_WIDTH_KEY,
        300,
        280,
        maxPullRequestsListWidth,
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
    const [filesRequest, setFilesRequest] = useState<
        | { key: string; status: 'failed' }
        | {
              key: string;
              status: 'loaded';
              result: RailGithubPullRequestFiles;
          }
        | null
    >(null);
    const [bodyRequest, setBodyRequest] = useState<
        | { key: string; status: 'failed' }
        | { key: string; status: 'loaded'; result: RailGithubPullRequestBody }
        | null
    >(null);
    const [discussionRequest, setDiscussionRequest] = useState<
        | { key: string; status: 'failed' }
        | {
              key: string;
              status: 'loaded';
              result: RailGithubPullRequestDiscussion;
          }
        | null
    >(null);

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
        if (!root || selectedPullRequestNumber === null) return;

        const key = `${root}:${selectedPullRequestNumber}`;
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
    useEffect(() => {
        let isCurrent = true;
        if (!root || selectedPullRequestNumber === null) return;

        const key = `${root}:${selectedPullRequestNumber}`;
        void ideSessionRail
            .githubPullRequestDiscussion(root, selectedPullRequestNumber)
            .then((response) => {
                if (isCurrent) {
                    setDiscussionRequest({
                        key,
                        status: 'loaded',
                        result: response,
                    });
                }
            })
            .catch(() => {
                if (isCurrent) {
                    setDiscussionRequest({ key, status: 'failed' });
                }
            });

        return () => {
            isCurrent = false;
        };
    }, [discussionRefreshSequence, root, selectedPullRequestNumber]);
    useEffect(() => {
        let isCurrent = true;
        if (!root || selectedPullRequestNumber === null) return;

        const key = `${root}:${selectedPullRequestNumber}`;
        void ideSessionRail
            .githubPullRequestBody(root, selectedPullRequestNumber)
            .then((response) => {
                if (isCurrent) {
                    setBodyRequest({ key, status: 'loaded', result: response });
                }
            })
            .catch(() => {
                if (isCurrent) {
                    setBodyRequest({ key, status: 'failed' });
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
    const selectedBodyKey =
        root && selectedPullRequest
            ? `${root}:${selectedPullRequest.number}`
            : null;
    const selectedBodyRequest =
        selectedBodyKey !== null && bodyRequest?.key === selectedBodyKey
            ? bodyRequest
            : null;
    const selectedDiscussionKey =
        root && selectedPullRequest
            ? `${root}:${selectedPullRequest.number}`
            : null;
    const selectedDiscussionRequest =
        selectedDiscussionKey !== null &&
        discussionRequest?.key === selectedDiscussionKey
            ? discussionRequest
            : null;
    const discussionItems =
        selectedDiscussionRequest?.status === 'loaded' &&
        selectedDiscussionRequest.result.status === 'ok'
            ? selectedDiscussionRequest.result.items
            : [];
    const summaryDiscussionItems = discussionItems.filter(
        (item) => item.path === null,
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
    const selectedFileComments = selectedFile
        ? discussionItems.filter(
              (item) =>
                  item.kind === 'comment' && item.path === selectedFile.path,
          )
        : [];
    const reviewPatch = changedFiles
        .map(
            (file) =>
                `File: ${file.path}\n${file.patch ?? '[GitHub did not provide a text patch for this file.]'}`,
        )
        .join('\n\n');
    const canRunAiReview = changedFiles.some(
        (file) => file.patch !== null && file.patch.trim().length > 0,
    );
    const fileGroups = useMemo(() => {
        const groups = new Map<string, typeof changedFiles>();
        for (const file of changedFiles) {
            const parentPath = file.path.includes('/')
                ? file.path.slice(0, file.path.lastIndexOf('/'))
                : t('github_pr.root_files');
            groups.set(parentPath, [...(groups.get(parentPath) ?? []), file]);
        }
        return [...groups.entries()];
    }, [changedFiles]);
    const diffRows = useMemo(
        () => (selectedFile?.patch ? parseDiffPatch(selectedFile.patch) : []),
        [selectedFile],
    );
    const commentsForDiffRow = (row: DiffRow) =>
        selectedFileComments.filter(
            (item) =>
                item.line !== null &&
                (item.line === row.oldLine || item.line === row.newLine),
        );
    const commentsWithoutDiffLine = selectedFileComments.filter(
        (item) =>
            item.line === null ||
            !diffRows.some(
                (row) => item.line === row.oldLine || item.line === row.newLine,
            ),
    );
    const additions = changedFiles.reduce(
        (total, file) => total + file.additions,
        0,
    );
    const deletions = changedFiles.reduce(
        (total, file) => total + file.deletions,
        0,
    );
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
    const pullRequestGroups = [
        {
            id: 'open',
            label: t('github_pr.open'),
            requests: filteredPullRequests.filter(
                (pullRequest) => pullRequest.state.toLowerCase() === 'open',
            ),
        },
        {
            id: 'merged',
            label: t('github_pr.merged'),
            requests: filteredPullRequests.filter(
                (pullRequest) => pullRequest.state.toLowerCase() === 'merged',
            ),
        },
        {
            id: 'closed',
            label: t('github_pr.closed'),
            requests: filteredPullRequests.filter(
                (pullRequest) =>
                    !['open', 'merged'].includes(
                        pullRequest.state.toLowerCase(),
                    ),
            ),
        },
    ].filter((group) => group.requests.length > 0);

    const statusMessage = !root
        ? t('github_pr.choose_project')
        : result === null && loading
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
    const filesErrorMessage =
        selectedFilesRequest?.status === 'failed'
            ? t('github_pr.files_failed')
            : selectedFilesRequest?.status === 'loaded' &&
                selectedFilesRequest.result.status !== 'ok'
              ? selectedFilesRequest.result.status === 'failed'
                  ? t('github_pr.files_failed')
                  : selectedFilesRequest.result.status === 'no_cli'
                    ? t('github_pr.no_cli')
                    : selectedFilesRequest.result.status === 'signed_out'
                      ? t('github_pr.signed_out')
                      : t('github_pr.no_remote')
              : null;
    const loadedBodyResponse =
        selectedBodyRequest?.status === 'loaded'
            ? selectedBodyRequest.result
            : null;
    const bodyErrorMessage =
        selectedBodyRequest?.status === 'failed'
            ? t('github_pr.description_failed')
            : loadedBodyResponse !== null && loadedBodyResponse.status !== 'ok'
              ? loadedBodyResponse.status === 'failed'
                  ? t('github_pr.description_failed')
                  : loadedBodyResponse.status === 'no_cli'
                    ? t('github_pr.no_cli')
                    : loadedBodyResponse.status === 'signed_out'
                      ? t('github_pr.signed_out')
                      : t('github_pr.no_remote')
              : null;
    const discussionErrorMessage =
        selectedDiscussionRequest?.status === 'failed'
            ? t('github_pr.discussion_failed')
            : selectedDiscussionRequest?.status === 'loaded' &&
                selectedDiscussionRequest.result.status !== 'ok'
              ? selectedDiscussionRequest.result.status === 'no_cli'
                  ? t('github_pr.no_cli')
                  : selectedDiscussionRequest.result.status === 'signed_out'
                    ? t('github_pr.signed_out')
                    : selectedDiscussionRequest.result.status === 'no_remote'
                      ? t('github_pr.no_remote')
                      : t('github_pr.discussion_failed')
              : null;
    const submitInlineComment = async () => {
        if (
            !root ||
            !selectedPullRequest ||
            selectedPullRequest.state.toLowerCase() === 'merged' ||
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
                setInlineCommentError(githubActionError(response.status));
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
        if (selectedPullRequest?.state.toLowerCase() === 'merged') return;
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
        if (
            event.button !== 0 ||
            selectedPullRequest?.state.toLowerCase() === 'merged'
        ) {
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
        disabled: selectedPullRequest?.state.toLowerCase() === 'merged',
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
                    isOpen={selectedPullRequest.state.toLowerCase() === 'open'}
                    isMerged={
                        selectedPullRequest.state.toLowerCase() === 'merged'
                    }
                    showReviewDecisionButtons={
                        selectedPullRequest.state.toLowerCase() !== 'merged'
                    }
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
                    <div className="flex items-center justify-between pb-2">
                        <h1 className="text-base font-semibold">
                            {t('github_pr.title')}
                        </h1>
                        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                            {loading && result !== null && (
                                <LoaderCircle
                                    aria-label={t('github_pr.refreshing')}
                                    className="size-3 animate-spin"
                                />
                            )}
                            {result?.allCount ?? 0}
                        </span>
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
                                className={`flex items-center gap-1.5 border-b-2 px-2.5 py-2 text-xs transition-colors ${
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
                                <LoaderCircle className="size-5 animate-spin" />
                            ) : result?.status === 'failed' ? (
                                <CircleAlert className="size-5" />
                            ) : null}
                            <span>{statusMessage}</span>
                        </div>
                    ) : (
                        <div className="space-y-4">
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
                                                        className={`w-full rounded-md px-2.5 py-2 text-left transition-colors hover:bg-accent/60 ${isSelected ? 'bg-accent/70' : ''}`}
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
                                <div className="min-w-0">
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
                                    className="inline-flex h-8 shrink-0 items-center gap-2 rounded-md border border-border px-3 text-xs font-medium hover:bg-accent"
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
                                            className={`border-b-2 px-3 py-2 text-xs transition-colors ${activeTab === tab ? 'border-primary font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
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
                                className="space-y-4 p-4 sm:p-5"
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
                                className="flex min-h-0 flex-1 flex-col overflow-hidden"
                            >
                                <div className="shrink-0 px-4 pt-3 sm:px-5">
                                    {pullRequestActionBar}
                                </div>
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
                                    <DropdownMenu>
                                        <DropdownMenuTrigger asChild>
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="xs"
                                                className="ml-auto"
                                            >
                                                {t('github_pr.diff_layout')}
                                                <ChevronDown aria-hidden="true" />
                                            </Button>
                                        </DropdownMenuTrigger>
                                        <DropdownMenuContent align="end">
                                            <DropdownMenuItem
                                                onSelect={() =>
                                                    setDiffMode('unified')
                                                }
                                            >
                                                <AlignLeft aria-hidden="true" />
                                                {t(
                                                    'github_pr.diff_view_unified',
                                                )}
                                                {diffMode === 'unified' && (
                                                    <Check
                                                        aria-hidden="true"
                                                        className="ml-auto"
                                                    />
                                                )}
                                            </DropdownMenuItem>
                                            <DropdownMenuItem
                                                onSelect={() =>
                                                    setDiffMode('split')
                                                }
                                            >
                                                <Columns2 aria-hidden="true" />
                                                {t('github_pr.diff_view_split')}
                                                {diffMode === 'split' && (
                                                    <Check
                                                        aria-hidden="true"
                                                        className="ml-auto"
                                                    />
                                                )}
                                            </DropdownMenuItem>
                                        </DropdownMenuContent>
                                    </DropdownMenu>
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
                                                    className="size-4 animate-spin"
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
                                            <div className="min-h-0 flex-1 overflow-y-auto p-2">
                                                {fileGroups.map(
                                                    ([directory, files]) => {
                                                        const visibleFiles =
                                                            files.filter(
                                                                (file) =>
                                                                    file.path
                                                                        .toLowerCase()
                                                                        .includes(
                                                                            fileSearch
                                                                                .trim()
                                                                                .toLowerCase(),
                                                                        ),
                                                            );
                                                        if (
                                                            visibleFiles.length ===
                                                            0
                                                        ) {
                                                            return null;
                                                        }
                                                        return (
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
                                                                        name={
                                                                            directory
                                                                                .split(
                                                                                    '/',
                                                                                )
                                                                                .at(
                                                                                    -1,
                                                                                ) ??
                                                                            directory
                                                                        }
                                                                        dir
                                                                        open
                                                                        className="size-3"
                                                                    />
                                                                    <span className="truncate">
                                                                        {
                                                                            directory
                                                                        }
                                                                    </span>
                                                                </h3>
                                                                <ul>
                                                                    {visibleFiles.map(
                                                                        (
                                                                            file,
                                                                        ) => (
                                                                            <li
                                                                                key={
                                                                                    file.path
                                                                                }
                                                                            >
                                                                                <button
                                                                                    type="button"
                                                                                    aria-pressed={
                                                                                        selectedFile?.path ===
                                                                                        file.path
                                                                                    }
                                                                                    onClick={() =>
                                                                                        setSelectedFilePath(
                                                                                            file.path,
                                                                                        )
                                                                                    }
                                                                                    title={
                                                                                        file.path
                                                                                    }
                                                                                    className={`flex w-full min-w-0 items-center gap-1.5 rounded px-1.5 py-1.5 text-left text-[11px] hover:bg-accent/60 ${selectedFile?.path === file.path ? 'bg-accent/70' : ''}`}
                                                                                >
                                                                                    <FileIcon
                                                                                        name={
                                                                                            file.path
                                                                                                .split(
                                                                                                    '/',
                                                                                                )
                                                                                                .at(
                                                                                                    -1,
                                                                                                ) ??
                                                                                            file.path
                                                                                        }
                                                                                        className="size-3 shrink-0 text-muted-foreground"
                                                                                    />
                                                                                    <span className="min-w-0 flex-1 truncate font-mono">
                                                                                        {file.path
                                                                                            .split(
                                                                                                '/',
                                                                                            )
                                                                                            .at(
                                                                                                -1,
                                                                                            )}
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
                                                                        ),
                                                                    )}
                                                                </ul>
                                                            </section>
                                                        );
                                                    },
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
                                                    <div className="min-w-[42rem] font-mono text-sm leading-5">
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
                                                                                <span className="select-none border-r border-border/50 pr-2 text-right text-muted-foreground" />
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
                                                                                <span className="select-none border-r border-border/50 pr-2 text-right text-muted-foreground" />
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
                                                    <div className="min-w-[42rem] font-mono text-sm leading-5">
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
                                                                                    <span className="select-none border-r border-border/50 pr-2 text-right text-muted-foreground" />
                                                                                )}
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
                                                                                    <span className="select-none border-r border-border/50 pr-2 text-right text-muted-foreground" />
                                                                                )}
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
                                                                            <span className="select-none border-r border-border/50 pr-2 text-right text-muted-foreground" />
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
            <Dialog
                open={
                    inlineCommentTarget !== null &&
                    selectedPullRequest?.state.toLowerCase() !== 'merged'
                }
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
                                    className="size-4 animate-spin"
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
