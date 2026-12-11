import type { ReactNode } from 'react';
import type {
    RailGithubPullRequest,
    RailGithubPullRequestDiscussionItem,
} from '@/lib/ide-session-rail';
import {
    PullRequestDiscussionList,
    updatedLabel,
} from '@/components/shell/pull-request-discussion';
import { t } from '@/lib/i18n';

export function PullRequestSummary({
    pullRequest,
    actionBar,
    commentAction,
    description,
    descriptionStatus,
    discussionItems,
    discussionError,
    discussionLoading,
}: {
    pullRequest: RailGithubPullRequest;
    actionBar: ReactNode;
    commentAction: ReactNode;
    description: string | null | undefined;
    descriptionStatus: string | null;
    discussionItems: RailGithubPullRequestDiscussionItem[];
    discussionError: string | null;
    discussionLoading: boolean;
}) {
    const updatedAt = updatedLabel(pullRequest.updatedAt);
    function field(label: string, content: ReactNode, className: string) {
        return (
            <div className="py-3">
                <dt className="text-xs text-muted-foreground">{t(label)}</dt>
                <dd className={className}>{content}</dd>
            </div>
        );
    }
    function branchField(label: string, branch: string) {
        return field(
            label,
            <code className="block truncate rounded bg-muted px-2 py-1 text-xs">
                {branch}
            </code>,
            'mt-1 min-w-0',
        );
    }
    return (
        <div
            id="github-pr-panel"
            role="tabpanel"
            aria-labelledby="github-pr-tab-summary"
            className="space-y-4 p-4 sm:p-5 animate-in duration-150 ease-out fade-in motion-reduce:animate-none"
        >
            {actionBar}
            <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(12rem,16rem)] gap-4 max-[900px]:grid-cols-1">
                <section className="min-w-0 rounded-lg border border-border bg-card/30 p-4">
                    <h3 className="text-sm font-semibold">
                        {t('github_pr.description')}
                    </h3>
                    <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-muted-foreground">
                        {descriptionStatus !== null ? (
                            <span role="status">{descriptionStatus}</span>
                        ) : (
                            description || t('github_pr.no_description')
                        )}
                    </p>
                </section>
                <aside className="h-fit rounded-lg border border-border bg-card/30">
                    <h3 className="border-b border-border px-4 py-3 text-sm font-semibold">
                        {t('github_pr.summary')}
                    </h3>
                    <dl className="divide-y divide-border px-4">
                        {field(
                            'github_pr.author',
                            pullRequest.author || t('github_pr.unknown_author'),
                            'mt-1 break-words text-sm font-medium',
                        )}
                        {branchField(
                            'github_pr.head_branch',
                            pullRequest.headRefName,
                        )}
                        {branchField(
                            'github_pr.base_branch',
                            pullRequest.baseRefName,
                        )}
                        {updatedAt &&
                            field(
                                'github_pr.updated',
                                updatedAt,
                                'mt-1 text-sm',
                            )}
                    </dl>
                </aside>
            </div>
            <section className="overflow-hidden rounded-lg border border-border bg-card/30">
                <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
                    <h3 className="text-sm font-semibold">
                        {t('github_pr.discussion')}
                    </h3>
                    {commentAction}
                </header>
                <div className="grid min-w-0 grid-cols-2 gap-3 p-3 max-[720px]:grid-cols-1">
                    {(['review', 'comment'] as const).map((kind) => (
                        <PullRequestDiscussionList
                            key={kind}
                            kind={kind}
                            items={discussionItems}
                            isLoading={discussionLoading}
                            errorMessage={discussionError}
                        />
                    ))}
                </div>
            </section>
        </div>
    );
}
