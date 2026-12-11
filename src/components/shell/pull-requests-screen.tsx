import {
    PullRequestActions,
    PullRequestConversationComment,
} from '@/components/shell/pull-request-actions';
import { PullRequestChangesPane } from '@/components/shell/pull-request-changes-pane';
import { PullRequestListPanel } from '@/components/shell/pull-request-list-panel';
import { PullRequestSummary } from '@/components/shell/pull-request-summary';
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
import { t } from '@/lib/i18n';
import type {
    RailGithubInlineCommentSide,
    RailGithubPullRequest,
    RailGithubPullRequestDiscussionItem,
    RailGithubPullRequestFiles,
    RailGithubPullRequests,
    RailGithubStatus,
} from '@/lib/ide-session-rail';
import { GitPullRequest, LoaderCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { usePullRequestsModel } from './use-pull-requests-model';

export type PullRequestFilter = 'not_merged' | 'merged';
export type PullRequestTab = 'summary' | 'changes';
export type PullRequestDiffMode = 'split' | 'unified';
export type InlineCommentSelection = {
    path: string;
    side: RailGithubInlineCommentSide;
    startLine: number;
    endLine: number;
};
export type InlineCommentDrag = InlineCommentSelection & {
    pointerId: number;
    moved: boolean;
};
export type ResourceRequest<Result> =
    | { key: string; status: 'failed' }
    | { key: string; status: 'loaded'; result: Result };
export type ChangedFile = RailGithubPullRequestFiles['files'][number];
export const EMPTY_PULL_REQUESTS: RailGithubPullRequest[] = [];
export const EMPTY_CHANGED_FILES: ChangedFile[] = [];
export const EMPTY_DISCUSSION_ITEMS: RailGithubPullRequestDiscussionItem[] = [];
export const SPINNER_CLASS = 'animate-spin motion-reduce:animate-none';
export const FADE_IN =
    'animate-in duration-150 ease-out fade-in motion-reduce:animate-none';
export const pullRequestCache = new Map<string, RailGithubPullRequests>();
export const MAX_CACHED_PULL_REQUEST_REPOSITORIES = 5;
export const PULL_REQUESTS_LIST_WIDTH_KEY = 'codexis.pull-requests.list-width';
export const CHANGED_FILES_WIDTH_KEY =
    'codexis.pull-requests.changed-files-width';

export function maxPullRequestsListWidth() {
    return Math.min(520, window.innerWidth * 0.45);
}

export function maxChangedFilesWidth() {
    return Math.min(600, window.innerWidth * 0.5);
}

export const STATUS_COLORS = {
    merged: 'bg-violet-500/15 text-violet-300',
    closed: 'bg-rose-500/10 text-rose-400',
    open: 'bg-emerald-500/15 text-emerald-400',
};

export function PullRequestStatus({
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

export function githubStatusError(
    status: RailGithubStatus,
    fallbackKey = 'github_pr.action_failed',
): string {
    if (status === 'no_cli') return t('github_pr.no_cli');
    if (status === 'signed_out') return t('github_pr.signed_out');
    if (status === 'no_remote') return t('github_pr.no_remote');
    return t(fallbackKey);
}

export function requestErrorMessage(
    request: ResourceRequest<{ status: RailGithubStatus }> | null,
    failedKey: string,
): string | null {
    if (request === null) return null;
    if (request.status === 'failed') return t(failedKey);
    return request.result.status === 'ok'
        ? null
        : githubStatusError(request.result.status, failedKey);
}

export function groupFilesByDirectory(files: ChangedFile[]) {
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

export function usePullRequestResource<Result>(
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
    const {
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
    } = usePullRequestsModel({ root, refreshSequence });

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
