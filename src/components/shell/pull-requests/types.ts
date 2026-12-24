import type {
    RailGithubInlineCommentSide,
    RailGithubPullRequest,
    RailGithubPullRequestDiscussionItem,
    RailGithubPullRequestFiles,
    RailGithubPullRequests,
} from '@/lib/ide-session-rail';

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
export const DATE_FORMATTER = new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
});
export const pullRequestCache = new Map<string, RailGithubPullRequests>();
export const MAX_CACHED_PULL_REQUEST_REPOSITORIES = 5;
export const PULL_REQUESTS_LIST_WIDTH_KEY = 'codexis.pull-requests.list-width';
export const CHANGED_FILES_WIDTH_KEY =
    'codexis.pull-requests.changed-files-width';

export function maxPullRequestsListWidth(availableWidth: number) {
    return Math.min(360, Math.max(280, availableWidth - 320));
}

export function maxChangedFilesWidth() {
    return Math.min(600, window.innerWidth * 0.5);
}

export type DiffRow = {
    id: number;
    kind: 'context' | 'change' | 'hunk';
    oldLine: number | null;
    oldText: string;
    newLine: number | null;
    newText: string;
};
