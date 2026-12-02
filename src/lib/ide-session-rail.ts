import { invoke } from '@/lib/invoke';

/** The Environment block: the folder (home written as `~`), the current git branch and whether the phone server runs. */
export type RailEnvironment = {
    folder: string;
    branch: string | null;
    remoteRunning: boolean;
};

/** A file the AI created or changed in the conversation (`path` is relative to the project). */
export type RailOutput = { path: string; tool: string };

export type RailPullRequest = { number: number; title: string; url: string };

/** How far the GitHub block got: `ok`, or why there is nothing to show. */
export type RailGithubStatus =
    'ok' | 'no_cli' | 'signed_out' | 'no_remote' | 'failed' | 'conflict';

export type RailGithub = {
    status: RailGithubStatus;
    account: string | null;
    repo: { owner: string; name: string; url: string } | null;
    branch: string | null;
    pullRequest: RailPullRequest | null;
};

export type RailGithubPullRequest = {
    number: number;
    title: string;
    url: string;
    state: string;
    author: string;
    body: string | null;
    baseRefName: string;
    headRefName: string;
    isDraft: boolean;
    updatedAt: string;
};

export type RailGithubPullRequests = {
    status: RailGithubStatus;
    repo: { owner: string; name: string; url: string } | null;
    allCount: number;
    openCount: number;
    mergedCount: number;
    pullRequests: RailGithubPullRequest[];
};

export type RailGithubPullRequestFile = {
    path: string;
    additions: number;
    deletions: number;
    changeType: string;
    patch: string | null;
};

export type RailGithubPullRequestFiles = {
    status: RailGithubStatus;
    files: RailGithubPullRequestFile[];
};

export type RailGithubPullRequestBody = {
    status: RailGithubStatus;
    body: string | null;
};

export type RailGithubPullRequestDiscussionItem = {
    kind: 'comment' | 'review';
    author: string;
    body: string;
    createdAt: string;
    url: string | null;
    state: string | null;
    path: string | null;
    line: number | null;
};

export type RailGithubPullRequestDiscussion = {
    status: RailGithubStatus;
    items: RailGithubPullRequestDiscussionItem[];
};

export type RailGithubPullRequestAction = { status: RailGithubStatus };
export type RailGithubInlineCommentSide = 'LEFT' | 'RIGHT';
export type RailGithubReviewMode = 'comment' | 'approve' | 'request_changes';
export type RailGithubMergeMethod = 'merge' | 'squash' | 'rebase';

/** The Usage block: sizes of the open conversation (null: none open) and of the last 24 hours over every project. Tokens are estimated from text length. */
export type RailUsage = {
    conversation: {
        turns: number;
        failedTurns: number;
        promptTokens: number;
        answerTokens: number;
        /** CLI of the newest turn (the model is not saved). */
        cli: string | null;
    } | null;
    today: { turns: number; tokens: number };
};

/** The Rust commands behind the session rail. */
export const ideSessionRail = {
    environment: (root: string) =>
        invoke<RailEnvironment>('session_rail_environment', { root }),
    outputs: async (root: string, conversation: number) =>
        (
            await invoke<{ files: RailOutput[] }>('session_rail_outputs', {
                root,
                conversation,
            })
        ).files,
    github: (root: string) =>
        invoke<RailGithub>('session_rail_github', { root }),
    githubPullRequests: (root: string) =>
        invoke<RailGithubPullRequests>('session_rail_github_pull_requests', {
            root,
        }),
    githubPullRequestBody: (root: string, number: number) =>
        invoke<RailGithubPullRequestBody>(
            'session_rail_github_pull_request_body',
            { root, number },
        ),
    githubPullRequestDiscussion: (root: string, number: number) =>
        invoke<RailGithubPullRequestDiscussion>(
            'session_rail_github_pull_request_discussion',
            { root, number },
        ),
    githubPullRequestReview: (
        root: string,
        number: number,
        mode: RailGithubReviewMode,
        body: string,
    ) =>
        invoke<RailGithubPullRequestAction>(
            'session_rail_github_pull_request_review',
            { root, number, mode, body },
        ),
    githubPullRequestComment: (root: string, number: number, body: string) =>
        invoke<RailGithubPullRequestAction>(
            'session_rail_github_pull_request_comment',
            { root, number, body },
        ),
    githubPullRequestInlineComment: (
        root: string,
        number: number,
        path: string,
        line: number,
        side: RailGithubInlineCommentSide,
        body: string,
        startLine?: number,
    ) =>
        invoke<RailGithubPullRequestAction>(
            'session_rail_github_pull_request_inline_comment',
            {
                root,
                number,
                path,
                line,
                side,
                body,
                startLine: startLine ?? null,
            },
        ),
    githubPullRequestMerge: (
        root: string,
        number: number,
        method: RailGithubMergeMethod,
    ) =>
        invoke<RailGithubPullRequestAction>(
            'session_rail_github_pull_request_merge',
            { root, number, method },
        ),
    githubPullRequestRevert: (root: string, number: number) =>
        invoke<RailGithubPullRequestAction>(
            'session_rail_github_pull_request_revert',
            { root, number },
        ),
    githubPullRequestAiReview: (
        root: string,
        number: number,
        cliName: string,
        model: string | null,
        patch: string,
    ) =>
        invoke<string>('session_rail_github_pull_request_ai_review', {
            root,
            request: { number, cliName, model, patch },
        }),
    githubPullRequestAiConflictSuggestion: (
        root: string,
        number: number,
        cliName: string,
        model: string | null,
        patch: string,
    ) =>
        invoke<string>(
            'session_rail_github_pull_request_ai_conflict_suggestion',
            { root, request: { number, cliName, model, patch } },
        ),
    githubPullRequestFiles: (root: string, number: number) =>
        invoke<RailGithubPullRequestFiles>(
            'session_rail_github_pull_request_files',
            { root, number },
        ),
    usage: (root: string, conversation: number | null) =>
        invoke<RailUsage>('session_rail_usage', { root, conversation }),
    remoteStatus: () => invoke<boolean>('remote_status'),
};
