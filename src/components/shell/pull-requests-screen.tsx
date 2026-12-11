import { useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { GitPullRequest, LoaderCircle } from 'lucide-react';
import {
    PullRequestActions,
    PullRequestConversationComment,
} from '@/components/shell/pull-request-actions';
import { PullRequestListPanel } from '@/components/shell/pull-request-list-panel';
import { PullRequestChangesPane } from '@/components/shell/pull-request-changes-pane';
import { PullRequestSummary } from '@/components/shell/pull-request-summary';
import {
    groupDiffComments,
    parseDiffPatch,
    type DiffRow,
} from '@/components/shell/pull-request-diff';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { ideSessionRail } from '@/lib/ide-session-rail';
import { useResizableWidth } from '@/hooks/use-resizable-width';
import type {
    RailGithubPullRequest,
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

const STATUS_COLORS = {
    merged: 'bg-violet-500/15 text-violet-300',
    closed: 'bg-rose-500/10 text-rose-400',
    open: 'bg-emerald-500/15 text-emerald-400',
};

function PullRequestStatus({
    pullRequest,
}: {
    pullRequest: RailGithubPullRequest;
}) {
    const state = pullRequest.state.toLowerCase();
    const status = state === 'merged' || state === 'closed' ? state : 'open';
    const color = STATUS_COLORS[status];
    const label = pullRequest.isDraft
        ? 'github_pr.draft'
        : `github_pr.${status}`;
    return (
        <span
            className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${color}`}
        >
            {t(label)}
        </span>
    );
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
    const selectedPullRequest =
        selected && selected.root === root
            ? pullRequests.find((request) => request.number === selected.number)
            : undefined;
    const selectedPullRequestNumber = selectedPullRequest?.number ?? null;
    const selectedFilesRequest = usePullRequestResource(
        root,
        selectedPullRequestNumber,
        ideSessionRail.githubPullRequestFiles,
    );
    const selectedBodyRequest = usePullRequestResource(
        root,
        selectedPullRequestNumber,
        ideSessionRail.githubPullRequestBody,
    );
    const selectedDiscussionRequest = usePullRequestResource(
        root,
        selectedPullRequestNumber,
        ideSessionRail.githubPullRequestDiscussion,
        discussionRefreshSequence,
    );
    const selectedState = selectedPullRequest?.state.toLowerCase() ?? null;
    const isSelectedMerged = selectedState === 'merged';
    const discussionItems =
        selectedDiscussionRequest?.status === 'loaded' &&
        selectedDiscussionRequest.result.status === 'ok'
            ? selectedDiscussionRequest.result.items
            : EMPTY_DISCUSSION_ITEMS;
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
              ? search.trim()
                  ? t('github_pr.no_search_results')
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
    const refreshDiscussion = () =>
        setDiscussionRefreshSequence((sequence) => sequence + 1);
    const refreshPullRequests = () =>
        setActionRefreshSequence((sequence) => sequence + 1);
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
            refreshDiscussion();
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
            <PullRequestActions
                root={root}
                number={selectedPullRequest.number}
                isOpen={selectedState === 'open'}
                isMerged={isSelectedMerged}
                showReviewDecisionButtons={!isSelectedMerged}
                patch={reviewPatch}
                canRunAiReview={canRunAiReview}
                compact={isSelectedMerged}
                onReviewSubmitted={refreshDiscussion}
                onMerged={refreshPullRequests}
                onReverted={refreshPullRequests}
            />
        ) : null;

    return (
        <section
            aria-label={t('github_pr.title')}
            className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden bg-background"
        >
            <PullRequestListPanel
                listWidth={pullRequestsListWidth.width}
                handleProps={pullRequestsListWidth.handleProps}
                root={root}
                loading={loading}
                result={result}
                filters={filters}
                filter={filter}
                onFilterChange={setFilter}
                search={search}
                onSearchChange={setSearch}
                statusMessage={statusMessage}
                pullRequestGroups={pullRequestGroups}
                selected={selected}
                onSelectPullRequest={(number) => {
                    if (!root) return;
                    setSelectedFilePath(null);
                    setSelected({ root, number });
                }}
            />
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
                            <PullRequestSummary
                                pullRequest={selectedPullRequest}
                                actionBar={pullRequestActionBar}
                                commentAction={
                                    root && (
                                        <PullRequestConversationComment
                                            root={root}
                                            number={selectedPullRequest.number}
                                            onSubmitted={refreshDiscussion}
                                        />
                                    )
                                }
                                description={loadedBodyResponse?.body}
                                descriptionStatus={
                                    selectedBodyRequest === null
                                        ? t('github_pr.description_loading')
                                        : bodyErrorMessage
                                }
                                discussionItems={summaryDiscussionItems}
                                discussionError={discussionErrorMessage}
                                discussionLoading={
                                    selectedDiscussionRequest === null
                                }
                            />
                        ) : (
                            <PullRequestChangesPane
                                pullRequestActionBar={pullRequestActionBar}
                                isSelectedMerged={isSelectedMerged}
                                changedFiles={changedFiles}
                                additions={additions}
                                deletions={deletions}
                                diffMode={diffMode}
                                setDiffMode={setDiffMode}
                                changedFilesWidth={changedFilesWidth.width}
                                changedFilesResizeHandleProps={
                                    changedFilesWidth.handleProps
                                }
                                fileSearch={fileSearch}
                                onFileSearchChange={setFileSearch}
                                filesLoading={selectedFilesRequest === null}
                                filesErrorMessage={filesErrorMessage}
                                visibleFileGroups={visibleFileGroups}
                                selectedFile={selectedFile}
                                onSelectFilePath={setSelectedFilePath}
                                onPointerUp={finishInlineCommentDrag}
                                onPointerCancel={cancelInlineCommentDrag}
                                commentsWithoutDiffLine={
                                    commentsWithoutDiffLine
                                }
                                diffRows={diffRows}
                                getDiffLineCommentProps={diffLineCommentProps}
                                commentsForDiffRow={commentsForDiffRow}
                            />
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
                                className="mt-3 text-sm text-primary hover:underline"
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
