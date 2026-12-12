import { useEffect, useMemo, useRef, useState } from 'react';

import type { PointerEvent as ReactPointerEvent } from 'react';

import {
    groupDiffComments,
    parseDiffPatch,
    type DiffRow,
} from '@/components/shell/pull-request-diff';

import { ideSessionRail } from '@/lib/ide-session-rail';

import { useResizableWidth } from '@/hooks/use-resizable-width';

import type {
    RailGithubInlineCommentSide,
    RailGithubPullRequest,
    RailGithubPullRequests,
} from '@/lib/ide-session-rail';

import { t } from '@/lib/i18n';
import {
    CHANGED_FILES_WIDTH_KEY,
    EMPTY_CHANGED_FILES,
    EMPTY_DISCUSSION_ITEMS,
    EMPTY_PULL_REQUESTS,
    githubStatusError,
    groupFilesByDirectory,
    InlineCommentDrag,
    InlineCommentSelection,
    MAX_CACHED_PULL_REQUEST_REPOSITORIES,
    maxChangedFilesWidth,
    maxPullRequestsListWidth,
    PULL_REQUESTS_LIST_WIDTH_KEY,
    pullRequestCache,
    PullRequestDiffMode,
    PullRequestFilter,
    PullRequestTab,
    requestErrorMessage,
    usePullRequestResource,
    type PullRequestsScreen,
} from './pull-requests-screen';

export function usePullRequestsModel({
    root,
    refreshSequence,
}: Parameters<typeof PullRequestsScreen>[0]) {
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
    return {
        search,
        setSearch,
        filter,
        setFilter,
        activeTab,
        setActiveTab,
        fileSearch,
        setFileSearch,
        diffMode,
        setDiffMode,
        setSelectedFilePath,
        inlineCommentTarget,
        setInlineCommentTarget,
        inlineCommentBody,
        setInlineCommentBody,
        inlineCommentPending,
        inlineCommentError,
        setInlineCommentError,
        pullRequestsListWidth,
        changedFilesWidth,
        selected,
        setSelected,
        result,
        loading,
        selectedPullRequest,
        selectedFilesRequest,
        selectedBodyRequest,
        selectedDiscussionRequest,
        selectedState,
        isSelectedMerged,
        discussionItems,
        summaryDiscussionItems,
        changedFiles,
        selectedFile,
        reviewPatch,
        canRunAiReview,
        additions,
        deletions,
        visibleFileGroups,
        diffRows,
        commentsForDiffRow,
        commentsWithoutDiffLine,
        filters,
        pullRequestGroups,
        statusMessage,
        filesErrorMessage,
        loadedBodyResponse,
        bodyErrorMessage,
        discussionErrorMessage,
        refreshDiscussion,
        refreshPullRequests,
        submitInlineComment,
        finishInlineCommentDrag,
        cancelInlineCommentDrag,
        diffLineCommentProps,
    };
}
